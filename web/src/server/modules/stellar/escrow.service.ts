import "server-only";
import { and, desc, eq } from "drizzle-orm";
import {
  escrowRoles,
  whyEscrowNotOurs,
} from "../../../features/stellar/escrow";
import { txUrl } from "../../../features/stellar/explorer";
import { newId } from "../../../lib/ids";
import {
  auditLog,
  escrows,
  getDb,
  invoices,
  isUniqueViolation,
  payments,
  payouts,
  stellarAccounts,
} from "../../db/client";
import type { EscrowStep } from "../../db/schema";
import { account } from "../ledger/accounts";
import { post } from "../ledger/ledger.service";
import {
  InvoiceNotPayableError,
  PaymentNotFoundError,
} from "../payments/payments.errors";
import {
  recordCapture,
  type StorefrontOrderInput,
  storefrontInvoice,
} from "../payments/payments.service";
import { config, hashAndSource, usdcStanding } from "./rpc";
import {
  ChainMismatchError,
  NotActivatedError,
  PayerNotReadyError,
} from "./stellar.errors";
import { tw } from "./trustless";

// A shop order paid into a Trustless Work single-release escrow. The buyer's
// USDC is held by an escrow contract until the buyer says the order arrived;
// then it goes straight to the merchant. claus_router is not involved, so no
// split applies — the item toggle says so.
//
// Five signatures, each in the signer's own wallet: deploy, fund (buyer),
// deliver (merchant), approve and release (buyer). For each, Trustless Work
// builds the transaction, we store its hash, and we send a signed XDR only if
// it hashes to that — exactly the transaction we asked for. After each step
// the escrow is read back from Trustless Work and checked against the order.
//
// The books: funding is the capture (`capture:escrow:<contract>`, cash in
// the `stellar_escrow` account, all of it to merchant_payable); release is a
// payout of the same amount out of it (`withdraw:escrow:<contract>`). Between
// the two the reports show money held in escrow; after, both net to zero.

export type EscrowView = {
  escrowId: string;
  status: string;
  buyer: string;
  merchant: string;
  contractId: string | null;
  amountMinor: string;
  lastTx: string | null;
  lastTxUrl: string | null;
  invoiceToken: string;
  network: "testnet" | "mainnet";
};

type Signer = "buyer" | "merchant";
const SIGNER: Record<EscrowStep, Signer> = {
  deploy: "buyer",
  fund: "buyer",
  deliver: "merchant",
  approve: "buyer",
  release: "buyer",
};

/** Which step may come next from each status. */
const NEXT: Record<string, EscrowStep[]> = {
  deploying: ["deploy"],
  funding: ["fund"],
  funded: ["deliver"],
  delivered: ["approve", "release"],
};

/** Resolves disputes. STELLAR_PLATFORM_ADDRESS, else the read account. */
const platformAddress = (): string => {
  const c = config();
  const address = c.platformAddress ?? c.readAccount;
  if (!address)
    throw new NotActivatedError(
      "Set STELLAR_PLATFORM_ADDRESS to resolve escrow disputes.",
    );
  return address;
};

async function row(escrowId: string) {
  const [r] = await getDb()
    .select()
    .from(escrows)
    .where(eq(escrows.id, escrowId))
    .limit(1);
  if (!r) throw new PaymentNotFoundError("No such escrow order.");
  return r;
}

async function view(r: typeof escrows.$inferSelect): Promise<EscrowView> {
  const [inv] = await getDb()
    .select({ token: invoices.token })
    .from(invoices)
    .where(eq(invoices.id, r.invoiceId))
    .limit(1);
  const network = config().network;
  return {
    escrowId: r.id,
    status: r.status,
    buyer: r.buyer,
    merchant: r.merchant,
    contractId: r.contractId,
    amountMinor: r.amountMinor,
    lastTx: r.lastTx,
    lastTxUrl: r.lastTx ? txUrl(network, r.lastTx) : null,
    invoiceToken: inv?.token ?? "",
    network,
  };
}

/** Builds the transaction for `step` and remembers its hash. */
async function prepare(r: typeof escrows.$inferSelect, step: EscrowStep) {
  if (!NEXT[r.status]?.includes(step))
    throw new InvoiceNotPayableError(
      `This order is ${r.status}; it cannot ${step} now.`,
    );
  const amount = BigInt(r.amountMinor);
  let xdr: string;
  if (step === "deploy") {
    const [inv] = await getDb()
      .select()
      .from(invoices)
      .where(eq(invoices.id, r.invoiceId))
      .limit(1);
    xdr = await tw.deploy({
      signer: r.buyer,
      engagementId: r.invoiceId,
      title: `Order ${inv?.number ?? r.invoiceId}`,
      description: inv?.notes || "Shop order held in escrow until it arrives",
      roles: escrowRoles({
        buyer: r.buyer,
        merchant: r.merchant,
        platform: platformAddress(),
      }),
      amountCents: amount,
      milestone: inv?.items[0]?.description ?? "Order delivered",
      usdcIssuer: config().usdcIssuer,
    });
  } else {
    if (!r.contractId)
      throw new InvoiceNotPayableError("The escrow has not been created yet.");
    xdr =
      step === "fund"
        ? await tw.fund(r.contractId, r.buyer, amount)
        : step === "deliver"
          ? await tw.deliver(
              r.contractId,
              r.merchant,
              `Marked delivered by @${r.owner}`,
            )
          : step === "approve"
            ? await tw.approve(r.contractId, r.buyer)
            : await tw.release(r.contractId, r.buyer);
  }
  const { hash, source } = hashAndSource(xdr);
  const signer = SIGNER[step] === "buyer" ? r.buyer : r.merchant;
  if (source !== signer)
    throw new ChainMismatchError(
      "Trustless Work built that for a different signer.",
    );
  await getDb()
    .update(escrows)
    .set({ pendingStep: step, pendingHash: hash, updatedAt: new Date() })
    .where(eq(escrows.id, r.id));
  return { step, xdr };
}

/**
 * Opens an escrow order for one storefront item. The price comes from the
 * stored item, as for every other road; the buyer names only their address.
 */
export async function startEscrowOrder(
  input: StorefrontOrderInput & { payer: string },
) {
  const { invoice, product } = await storefrontInvoice(input);
  if (!product.escrow)
    throw new InvoiceNotPayableError("This item is not sold through escrow.");
  const [merchant] = await getDb()
    .select()
    .from(stellarAccounts)
    .where(eq(stellarAccounts.owner, invoice.username))
    .limit(1);
  if (!merchant) throw new NotActivatedError();
  if (merchant.address === input.payer)
    throw new PayerNotReadyError("That is the merchant's own address.");
  const standing = await usdcStanding(input.payer);
  if (!standing.trustline)
    throw new PayerNotReadyError(
      "That account cannot hold USDC yet. Add a USDC trustline first.",
    );
  const amount = BigInt(invoice.totalMinor);
  if (standing.units < amount * 100_000n)
    throw new PayerNotReadyError(
      "That account does not hold enough USDC for this order.",
    );

  const id = newId();
  const db = getDb();
  await db.insert(escrows).values({
    id,
    invoiceId: invoice.id,
    owner: invoice.username,
    buyer: input.payer,
    merchant: merchant.address,
    amountMinor: amount.toString(),
    status: "deploying",
  });
  await db.insert(payments).values({
    id: newId(),
    invoiceId: invoice.id,
    owner: invoice.username,
    provider: "escrow",
    orderId: `escrow:${id}`,
    status: "created",
    amountMinor: amount.toString(),
    currency: invoice.currency,
    payerAddress: input.payer,
  });
  const next = await prepare(await row(id), "deploy");
  return { ...(await view(await row(id))), next };
}

/** The next buyer step's transaction (fund, approve, release). Public: the escrow id is the capability. */
export async function prepareBuyerStep(escrowId: string, step: EscrowStep) {
  if (SIGNER[step] !== "buyer")
    throw new InvoiceNotPayableError("That step is the merchant's.");
  return prepare(await row(escrowId), step);
}

export async function prepareDelivered(owner: string, escrowId: string) {
  const r = await row(escrowId);
  if (r.owner !== owner)
    throw new PaymentNotFoundError("No such escrow order of yours.");
  return prepare(r, "deliver");
}

/**
 * Sends a signed step, reads the escrow back, and records what changed.
 * Returns the order and, when the same signer has another step to take
 * straight away (deploy → fund, approve → release), that step's transaction.
 */
export async function sendEscrowStep(
  escrowId: string,
  signedXdr: string,
  as: { signer: Signer; owner?: string },
) {
  const r = await row(escrowId);
  if (as.signer === "merchant" && r.owner !== as.owner)
    throw new PaymentNotFoundError("No such escrow order of yours.");
  const step = r.pendingStep;
  if (!step || !r.pendingHash)
    throw new InvoiceNotPayableError("Nothing is waiting for a signature.");
  if (SIGNER[step] !== as.signer)
    throw new ChainMismatchError("That step is not yours to sign.");
  const { hash, source } = hashAndSource(signedXdr);
  if (
    hash !== r.pendingHash ||
    source !== (as.signer === "buyer" ? r.buyer : r.merchant)
  )
    throw new ChainMismatchError(
      "That signed transaction is not the one this order is waiting for. Start the step again.",
    );

  const sent = await tw.send(signedXdr);
  const contractId = r.contractId ?? sent.contractId ?? null;
  if (!contractId)
    throw new ChainMismatchError(
      "Trustless Work did not say which escrow it created.",
    );

  // Read back before recording: the API's answer is checked, not trusted.
  const read = (await tw.read(contractId)) ?? sent.escrow ?? null;
  if (!read) throw new ChainMismatchError("The escrow could not be read back.");
  const why = whyEscrowNotOurs(read, {
    invoiceId: r.invoiceId,
    amountMinor: BigInt(r.amountMinor),
    buyer: r.buyer,
    merchant: r.merchant,
    platform: platformAddress(),
  });
  if (why) {
    await getDb()
      .update(escrows)
      .set({ status: "failed", error: why, updatedAt: new Date() })
      .where(eq(escrows.id, r.id));
    throw new ChainMismatchError(why);
  }

  const status =
    step === "deploy"
      ? "funding"
      : step === "fund"
        ? "funded"
        : step === "deliver" || step === "approve"
          ? "delivered"
          : "released";
  if (step === "release" && read.flags && read.flags.released === false)
    throw new ChainMismatchError(
      "Trustless Work does not show the funds as released yet.",
    );

  try {
    await getDb()
      .update(escrows)
      .set({
        status,
        contractId,
        lastTx: hash,
        pendingStep: null,
        pendingHash: null,
        error: null,
        updatedAt: new Date(),
      })
      .where(eq(escrows.id, r.id));
  } catch (error) {
    if (isUniqueViolation(error))
      throw new ChainMismatchError("That escrow belongs to another order.");
    throw error;
  }

  if (step === "fund") await bookFunded(r, contractId);
  if (step === "release") await bookReleased(r, contractId, hash);
  await getDb()
    .insert(auditLog)
    .values({
      id: newId(),
      owner: r.owner,
      proposalId: null,
      action: `escrow.${step}`,
      actor: as.signer,
      detail: { escrowId: r.id, contractId, tx: hash },
    });

  const fresh = await row(r.id);
  const next =
    step === "deploy"
      ? await prepare(fresh, "fund")
      : step === "approve"
        ? await prepare(fresh, "release")
        : null;
  return { ...(await view(await row(r.id))), next };
}

/** The buyer's money is in the escrow: the order is paid, the merchant does not hold it yet. */
async function bookFunded(r: typeof escrows.$inferSelect, contractId: string) {
  const [payment] = await getDb()
    .select()
    .from(payments)
    .where(eq(payments.orderId, `escrow:${r.id}`))
    .limit(1);
  if (!payment)
    throw new PaymentNotFoundError("The order's payment row is missing.");
  const amount = BigInt(r.amountMinor);
  await recordCapture({
    provider: "escrow",
    captureId: `escrow:${contractId}`,
    orderId: null,
    paymentId: payment.id,
    status: "COMPLETED",
    grossMinor: amount,
    feeMinor: 0n,
    currency: payment.currency,
    allocations: [
      {
        ruleId: null,
        name: "Yours",
        target: "merchant_payable",
        amountMinor: amount,
      },
    ],
  });
}

/** The buyer released it: the USDC left the escrow for the merchant's wallet. */
async function bookReleased(
  r: typeof escrows.$inferSelect,
  contractId: string,
  hash: string,
) {
  const amount = BigInt(r.amountMinor);
  await post(
    {
      id: `withdraw:escrow:${contractId}`,
      kind: "payout",
      owner: r.owner,
      ref: `escrow:${contractId}`,
      memo: `Escrow released to ${r.merchant} (tx ${hash})`,
      currency: "USD",
    },
    [
      { account: account.merchantPayable(r.owner), debitMinor: amount },
      { account: account.stellarEscrow(), creditMinor: amount },
    ],
  );
  try {
    await getDb()
      .insert(payouts)
      .values({
        id: newId(),
        owner: r.owner,
        senderBatchId: `escrow:${contractId}`,
        destination: r.merchant,
        amountMinor: amount.toString(),
        currency: "USD",
        status: "paid",
        rail: "stellar",
        txHash: hash,
      });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
}

/** The escrow behind an invoice, for its public page. */
export async function escrowForInvoice(
  token: string,
): Promise<EscrowView | null> {
  const [inv] = await getDb()
    .select()
    .from(invoices)
    .where(eq(invoices.token, token))
    .limit(1);
  if (!inv) return null;
  const [r] = await getDb()
    .select()
    .from(escrows)
    .where(eq(escrows.invoiceId, inv.id))
    .limit(1);
  return r ? view(r) : null;
}

export async function ownerEscrows(owner: string): Promise<EscrowView[]> {
  const rows = await getDb()
    .select()
    .from(escrows)
    .where(and(eq(escrows.owner, owner)))
    .orderBy(desc(escrows.createdAt))
    .limit(50);
  return Promise.all(rows.map(view));
}
