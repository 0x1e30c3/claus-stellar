import "server-only";
import { desc, eq } from "drizzle-orm";
import { getServerEnv } from "../../../env.server";
import { formatMinor } from "../../../features/invoices/money";
import { type FxCurrency, usdCentsToLocal } from "../../../features/stellar/fx";
import { newId } from "../../../lib/ids";
import { auditLog, getDb, payouts } from "../../db/client";
import { balance } from "../ledger/ledger.service";
import { accountFor } from "../ledger/split.service";
import { InvoiceNotPayableError } from "../payments/payments.errors";
import { quote } from "./reflector";
import { StellarOffError } from "./stellar.errors";

// Withdraw to a bank account through Gaian — simulated.
//
// Gaian's flow is quote → order with a deposit address → send the stablecoin
// there on chain → `POST /orders/{id}/verify {transactionHash}`. On
// 2026-12-08 its v2 docs listed no Stellar chain. On 2026-12-12 they do
// (chainId 148, USDC, an unsigned XDR the payer signs), but a quote is built
// from a QR code and needs a KYC'd Gaian user, and whether the sandbox serves
// Stellar is unverified. Until that is probed with a key (docs/GAIAN.md, phase 0)
// this records the off-ramp as **simulated**: the quote is real arithmetic
// at Reflector's rate, and nothing else happens.
//
// Nothing is posted to the ledger: no
// money left the contract, so the books must keep agreeing with the chain.
// The payouts row (status `simulated`, rail `gaian`) and the audit entry are
// the record, and every screen that shows it says "simulated".
//
// GAIAN_MODE=live is refused until the live path in docs/GAIAN.md is built: a
// withdrawal to the owner's own wallet, then Gaian's own unsigned payment,
// checked before and after the wallet signs it.

export type OffRampQuote = {
  amountMinor: string;
  /** "USD", or a currency Reflector prices. */
  currency: string;
  /** What the bank account would receive, in `currency`'s minor units. */
  receiveMinor: string;
  rate: {
    price: string;
    decimals: number;
    timestamp: number;
    oracle: string;
  } | null;
  simulated: true;
};

function mode(): "simulated" {
  const m = getServerEnv().GAIAN_MODE ?? "simulated";
  if (m !== "simulated")
    throw new StellarOffError(
      "The live Gaian path is not built yet (see docs/GAIAN.md), so only GAIAN_MODE=simulated is supported.",
    );
  return m;
}

export async function offRampQuote(input: {
  amountMinor: bigint;
  currency: "USD" | FxCurrency;
}): Promise<OffRampQuote> {
  mode();
  if (input.amountMinor <= 0n)
    throw new InvoiceNotPayableError("Withdraw more than nothing.");
  if (input.currency === "USD")
    return {
      amountMinor: input.amountMinor.toString(),
      currency: "USD",
      receiveMinor: input.amountMinor.toString(),
      rate: null,
      simulated: true,
    };
  const q = await quote(input.currency);
  return {
    amountMinor: input.amountMinor.toString(),
    currency: q.currency,
    receiveMinor: usdCentsToLocal(
      input.amountMinor,
      q.price,
      q.decimals,
    ).toString(),
    rate: {
      price: q.price.toString(),
      decimals: q.decimals,
      timestamp: q.timestamp,
      oracle: q.oracle,
    },
    simulated: true,
  };
}

export async function simulateOffRamp(
  owner: string,
  input: {
    target: string;
    amountMinor: bigint;
    currency: "USD" | FxCurrency;
    bank: string;
  },
) {
  const q = await offRampQuote(input);
  const held = await balance(accountFor(owner, input.target));
  if (held < input.amountMinor)
    throw new InvoiceNotPayableError(
      `That pot holds ${formatMinor(held)}; it cannot send ${formatMinor(input.amountMinor)}.`,
    );
  const id = newId();
  const memo = `Simulated Gaian off-ramp: ${formatMinor(input.amountMinor)} → ${formatMinor(BigInt(q.receiveMinor), q.currency)} to ${input.bank}. No money moved.`;
  const [row] = await getDb()
    .insert(payouts)
    .values({
      id,
      owner,
      senderBatchId: `gaian-sim:${id}`,
      destination: input.bank,
      amountMinor: input.amountMinor.toString(),
      currency: "USD",
      status: "simulated",
      rail: "gaian",
      error: memo,
    })
    .returning();
  await getDb()
    .insert(auditLog)
    .values({
      id: newId(),
      owner,
      proposalId: null,
      action: "gaian.simulated",
      actor: "owner",
      detail: { payoutId: row.id, target: input.target, quote: q },
    });
  return { payoutId: row.id, memo, quote: q };
}

export async function offRamps(owner: string) {
  const rows = await getDb()
    .select()
    .from(payouts)
    .where(eq(payouts.owner, owner))
    .orderBy(desc(payouts.createdAt))
    .limit(50);
  return rows
    .filter((r) => r.rail === "gaian")
    .map((r) => ({
      id: r.id,
      amountMinor: r.amountMinor,
      note: r.error,
      at: r.createdAt.toISOString(),
      status: r.status,
    }));
}
