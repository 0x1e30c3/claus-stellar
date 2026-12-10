import "server-only";
import { getServerEnv } from "../../../env.server";
import { toDecimal } from "../../../features/invoices/money";
import { StellarOffError, TxFailedError } from "./stellar.errors";

// Trustless Work's REST API, called from the server so the `x-api-key`
// never reaches a browser (their React SDK's NEXT_PUBLIC_ example would
// publish it). Shapes are from their OpenAPI document at
// https://dev.api.trustlesswork.com/docs-json, read on 2026-12-09:
//
// - every write returns `{ status, unsignedTransaction }`; the wallet signs
//   it and `POST /helper/send-transaction { signedXdr }` sends it;
// - sending a deploy returns `{ status, contractId, escrow }`;
// - `amount` is a number in whole token units (their sample escrow holds
//   `amount: 50`), and `platformFee` is a percentage ("cannot exceed 99%").
//
// TODO(verify): the spec types `trustline` as "array of objects" without
// fields. We send `{ address, symbol }` as their docs show; the first real
// deploy on testnet settles it.

export type Roles = {
  approver: string;
  serviceProvider: string;
  platformAddress: string;
  releaseSigner: string;
  disputeResolver: string;
  receiver: string;
};

export type EscrowRead = {
  contractId: string;
  engagementId: string;
  amount: number;
  roles: Roles;
  milestones: {
    description: string;
    status?: string;
    approved?: boolean;
    flags?: { approved?: boolean };
  }[];
  flags?: { disputed?: boolean; released?: boolean; resolved?: boolean };
  balance?: number;
};

export function trustlessConfigured(): boolean {
  return Boolean(getServerEnv().TRUSTLESS_WORK_API_KEY);
}

const base = () =>
  (
    getServerEnv().TRUSTLESS_WORK_API_URL ?? "https://dev.api.trustlesswork.com"
  ).replace(/\/$/, "");

async function call<T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<T> {
  const key = getServerEnv().TRUSTLESS_WORK_API_KEY;
  if (!key)
    throw new StellarOffError(
      "Escrow orders are not set up on this deployment.",
    );
  const response = await fetch(`${base()}${path}`, {
    method,
    headers: { "content-type": "application/json", "x-api-key": key },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as
    | (T & { status?: string; message?: string })
    | null;
  if (!response.ok || !data || data.status === "FAILED")
    throw new TxFailedError(
      `Trustless Work refused: ${data?.message ?? `HTTP ${response.status}`}`,
    );
  return data;
}

type Unsigned = { unsignedTransaction: string };

const unsigned = async (path: string, body: unknown) =>
  (await call<Unsigned>("POST", path, body)).unsignedTransaction;

/**
 * Cents → the whole-unit number Trustless Work's JSON takes (2500n → 25).
 * Made from the exact decimal string, not by dividing: their API wants a
 * number, and this boundary is the only place one exists.
 */
export const toTwAmount = (cents: bigint) => Number(toDecimal(cents));

export const tw = {
  deploy: (input: {
    signer: string;
    engagementId: string;
    title: string;
    description: string;
    roles: Roles;
    amountCents: bigint;
    milestone: string;
    usdcIssuer: string;
  }) =>
    unsigned("/deployer/single-release", {
      signer: input.signer,
      engagementId: input.engagementId,
      title: input.title,
      description: input.description,
      roles: input.roles,
      amount: toTwAmount(input.amountCents),
      platformFee: 0,
      milestones: [{ description: input.milestone }],
      trustline: { address: input.usdcIssuer, symbol: "USDC" },
    }),
  fund: (contractId: string, signer: string, amountCents: bigint) =>
    unsigned("/escrow/single-release/fund-escrow", {
      contractId,
      signer,
      amount: toTwAmount(amountCents),
    }),
  deliver: (contractId: string, serviceProvider: string, evidence: string) =>
    unsigned("/escrow/single-release/change-milestone-status", {
      contractId,
      milestoneIndex: "0",
      newEvidence: evidence,
      newStatus: "Completed",
      serviceProvider,
    }),
  approve: (contractId: string, approver: string) =>
    unsigned("/escrow/single-release/approve-milestone", {
      contractId,
      milestoneIndex: "0",
      approver,
    }),
  release: (contractId: string, releaseSigner: string) =>
    unsigned("/escrow/single-release/release-funds", {
      contractId,
      releaseSigner,
    }),
  send: (signedXdr: string) =>
    call<{ contractId?: string; escrow?: EscrowRead }>(
      "POST",
      "/helper/send-transaction",
      {
        signedXdr,
      },
    ),
  read: async (contractId: string): Promise<EscrowRead | null> => {
    const q = new URLSearchParams({ validateOnChain: "true" });
    q.append("contractIds[]", contractId);
    const rows = await call<EscrowRead[]>(
      "GET",
      `/helper/get-escrow-by-contract-ids?${q}`,
    );
    return Array.isArray(rows)
      ? (rows.find((r) => r.contractId === contractId) ?? null)
      : null;
  },
};
