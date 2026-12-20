import "server-only";
import { createHash } from "node:crypto";
import { and, asc, eq, like, sql } from "drizzle-orm";
import type { Allocation } from "../../../features/split/evaluate";
import {
  type ChainAllocation,
  type ChainEvent,
  ChainShapeError,
  type DepositedEvent,
  eventName,
  type PaidEvent,
  type RefundedEvent,
  readDeposited,
  readPaid,
  readRefunded,
  readRulesSet,
  readSent,
  readWithdrawn,
  type SentEvent,
  type WithdrawnEvent,
} from "../../../features/stellar/events";
import { txUrl } from "../../../features/stellar/explorer";
import {
  type ChainRule,
  type ChainTarget,
  fromChainTarget,
  toChainRules,
  toChainTarget,
} from "../../../features/stellar/rules";
import { centsToUnits, unitsToCents } from "../../../features/stellar/units";
import { LOOSENED, tighter, vaultOpen } from "../../../features/stellar/vault";
import { whyNotOurs } from "../../../features/stellar/verify";
import { newId } from "../../../lib/ids";
import {
  auditLog,
  getDb,
  isUniqueViolation,
  ledgerEntries,
  payments,
  payouts,
  refunds,
  stellarAccounts,
  stellarSync,
} from "../../db/client";
import { canonical } from "../guardian/canonical";
import { publicInvoice } from "../invoices/invoices.service";
import { account } from "../ledger/accounts";
import { balance, type Posting, post } from "../ledger/ledger.service";
import { accountFor, activeRules } from "../ledger/split.service";
import { applyInvoicePayment } from "../payments/applyPayment";
import {
  InvoiceNotPayableError,
  PaymentNotFoundError,
} from "../payments/payments.errors";
import {
  type LinkOrderInput,
  linkInvoice,
  recordCapture,
  type StorefrontOrderInput,
  storefrontInvoice,
} from "../payments/payments.service";
import { capturedTotal, refundedForInvoice } from "../payments/totals";
import {
  chainBalance,
  chainBalances,
  chainPlatformBalance,
  chainRefunded,
  chainRules,
  chainVault,
  depositTx,
  payTx,
  refundTx,
  routerUsdc,
  sendTx,
  setRulesTx,
  setVaultTx,
  withdrawTx,
} from "./contract";
import {
  config,
  decodeCall,
  eventsOfTx,
  eventsSince,
  hashAndSource,
  ledgerWindow,
  readTx,
  submit,
  usdcStanding,
  walletHoldings,
} from "./rpc";
import { stellarConfig } from "./stellar.config";
import {
  ChainMismatchError,
  NotActivatedError,
  PayerNotReadyError,
  TxFailedError,
  TxPendingError,
} from "./stellar.errors";

// The Stellar rail. claus_router divides a payment on arrival; this module
// asks the payer's wallet to sign, reads the result back from the chain,
// and hands it to the same `recordCapture` every other payment goes
// through. Three rules hold it together:
//
// - The chain is the source of truth for amounts. A hash or an XDR from a
//   browser is a hint; nothing is recorded until the transaction has been
//   read back and its event matches the payment row.
// - One writer. Submit, confirm and the event watcher all end in
//   `applyTx`, and the ledger's deterministic txn ids make the second
//   arrival a no-op.
// - The server signs nothing. Every transaction is built with the person's
//   own address as its source and signed in their wallet.

// ── activation ─────────────────────────────────────────────────────────────

export type StellarStatus = {
  configured: boolean;
  network: "testnet" | "mainnet" | null;
  contractId: string | null;
  usdcSac: string | null;
  /** Who issues the USDC the rail takes: what a wallet's trustline names. */
  usdcIssuer: string | null;
  activated: null | {
    address: string;
    activatedAt: string;
    activationTx: string;
    /** False once the rules in Postgres no longer match what was signed. */
    rulesInSync: boolean;
  };
};

/** Bigints as strings, so the rules hash the same everywhere. */
const plainRules = (rules: ChainRule[]) =>
  rules.map((r) => ({ ...r, value: r.value.toString() }));

export const rulesHash = (rules: ChainRule[]) =>
  createHash("sha256")
    .update(canonical(plainRules(rules)))
    .digest("hex");

/** The owner's activated wallet, or null: the rail is not on for them yet. */
export async function activation(owner: string) {
  const [row] = await getDb()
    .select()
    .from(stellarAccounts)
    .where(eq(stellarAccounts.owner, owner))
    .limit(1);
  return row ?? null;
}

/** The owner's rules, shaped for the chain. Throws a sentence if they cannot go. */
export async function ownerChainRules(owner: string): Promise<ChainRule[]> {
  const rules = toChainRules(await activeRules(owner));
  if (rules.length === 0)
    throw new InvoiceNotPayableError(
      "Add at least one split rule (tax, a pot, or the platform fee) first: the contract treats a merchant with no rules as not turned on.",
    );
  return rules;
}

export async function stellarStatus(owner: string): Promise<StellarStatus> {
  const c = stellarConfig();
  if (!c)
    return {
      configured: false,
      network: null,
      contractId: null,
      usdcSac: null,
      usdcIssuer: null,
      activated: null,
    };
  const row = await activation(owner);
  let inSync = false;
  if (row) {
    try {
      inSync = rulesHash(await ownerChainRules(owner)) === row.rulesHash;
    } catch {
      inSync = false;
    }
  }
  return {
    configured: true,
    network: c.network,
    contractId: c.contractId,
    usdcSac: c.usdcSac,
    usdcIssuer: c.usdcIssuer,
    activated: row
      ? {
          address: row.address,
          activatedAt: row.activatedAt.toISOString(),
          activationTx: row.activationTx,
          rulesInSync: inSync,
        }
      : null,
  };
}

/** Whether a username can be paid on the Stellar rail. Public. */
export async function railFor(username: string): Promise<{
  enabled: boolean;
  network: "testnet" | "mainnet" | null;
}> {
  const c = stellarConfig();
  if (!c) return { enabled: false, network: null };
  const row = await activation(username);
  return { enabled: Boolean(row), network: c.network };
}

/** The `set_rules` transaction for the owner's wallet to sign. */
export async function prepareActivation(owner: string, address: string) {
  const rules = await ownerChainRules(owner);
  const [taken] = await getDb()
    .select()
    .from(stellarAccounts)
    .where(eq(stellarAccounts.address, address))
    .limit(1);
  if (taken && taken.owner !== owner)
    throw new PayerNotReadyError(
      "That Stellar address already receives payments for another account.",
    );
  const xdr = await setRulesTx(address, rules);
  return { xdr, rules: plainRules(rules) };
}

/**
 * Sends the signed `set_rules`, reads its `rules_set` event back, and
 * records the address. The signature on it is the proof the owner holds the
 * address; the hash of the rules they signed is what the dashboard compares.
 */
export async function completeActivation(owner: string, signedXdr: string) {
  const expected = await ownerChainRules(owner);
  const call = decodeCall(signedXdr);
  const c = config();
  if (call.contractId !== c.contractId || call.fn !== "set_rules")
    throw new ChainMismatchError(
      "That transaction does not set rules on the Claus contract.",
    );
  const [merchant, rules] = call.args as [string, unknown];
  if (merchant !== call.source)
    throw new ChainMismatchError(
      "The rules must be signed by the address they are for.",
    );
  if (canonical(nativeRules(rules)) !== canonical(plainRules(expected)))
    throw new ChainMismatchError(
      "Those are not your current rules. Start again so the screen and the chain agree.",
    );

  const hash = await submit(signedXdr);
  const events = await confirmedEvents(hash);
  const set = events
    .filter((e) => eventName(e) === "rules_set")
    .map(readRulesSet)
    .find((e) => e.merchant === merchant);
  if (!set)
    throw new ChainMismatchError("The rules did not land on the contract.");

  const now = new Date();
  await getDb()
    .insert(stellarAccounts)
    .values({
      owner,
      address: merchant,
      rulesHash: rulesHash(expected),
      activationTx: hash,
    })
    .onConflictDoUpdate({
      target: stellarAccounts.owner,
      set: {
        address: merchant,
        rulesHash: rulesHash(expected),
        activationTx: hash,
        updatedAt: now,
      },
    });
  await audit(owner, "stellar.activated", {
    address: merchant,
    tx: hash,
    rules: set.count,
  });
  return stellarStatus(owner);
}

/** The `rules` argument of a decoded set_rules call, in the same plain form. */
function nativeRules(value: unknown) {
  if (!Array.isArray(value))
    throw new ChainMismatchError("Rules were not a list.");
  return value.map((r: Record<string, unknown>) => ({
    id: r.id,
    target: r.target,
    kind: Array.isArray(r.kind) ? r.kind[0] : r.kind,
    value: String(r.value),
    priority: r.priority,
  }));
}

// ── paying ─────────────────────────────────────────────────────────────────

export type StellarOrder = {
  paymentId: string;
  /** The unsigned transaction for the payer's wallet. */
  xdr: string;
  amountMinor: string;
  units: string;
  network: "testnet" | "mainnet";
  token: string;
};

/**
 * Starts a Stellar payment for what is still due on an invoice. The payer
 * names only their own address; the amount and the merchant come from here.
 */
export async function startStellarPayment(
  invoiceToken: string,
  payer: string,
): Promise<StellarOrder> {
  const c = config();
  const invoice = await publicInvoice(invoiceToken);
  if (!invoice) throw new PaymentNotFoundError("No such invoice.");
  if (invoice.status !== "pending")
    throw new InvoiceNotPayableError(
      `This invoice is already ${invoice.status}.`,
    );
  const due = BigInt(invoice.totalMinor) - BigInt(invoice.paidMinor);
  if (due <= 0n)
    throw new InvoiceNotPayableError("Nothing is left to pay on this invoice.");
  if (invoice.currency !== "USD")
    throw new InvoiceNotPayableError("Only USD invoices can be paid in USDC.");

  const merchant = await activation(invoice.username);
  if (!merchant) throw new NotActivatedError();
  if (merchant.address === payer)
    throw new PayerNotReadyError("That is the merchant's own address.");

  const units = centsToUnits(due);
  const standing = await usdcStanding(payer);
  if (!standing.exists)
    throw new PayerNotReadyError(
      c.network === "testnet"
        ? "That account does not exist on testnet yet. Fund it with Friendbot (https://friendbot.stellar.org) first."
        : "That account does not exist yet. It needs XLM before it can pay.",
    );
  if (!standing.trustline)
    throw new PayerNotReadyError(
      "That account cannot hold USDC yet. Add a USDC trustline in the wallet first.",
    );
  if (standing.units < units)
    throw new PayerNotReadyError(
      c.network === "testnet"
        ? "That account does not hold enough USDC. Get testnet USDC at https://faucet.circle.com (choose Stellar)."
        : "That account does not hold enough USDC for this payment.",
    );

  const paymentId = newId();
  const xdr = await payTx(payer, merchant.address, paymentId, units);
  await getDb()
    .insert(payments)
    .values({
      id: paymentId,
      invoiceId: invoice.id,
      owner: invoice.username,
      provider: "stellar",
      orderId: `stellar:${paymentId}`,
      status: "created",
      amountMinor: due.toString(),
      currency: invoice.currency,
      payerAddress: payer,
    });
  return {
    paymentId,
    xdr,
    amountMinor: due.toString(),
    units: units.toString(),
    network: c.network,
    token: invoice.token,
  };
}

export async function startStellarLinkOrder(
  input: LinkOrderInput & { payer: string },
) {
  const invoice = await linkInvoice(input);
  return startStellarPayment(invoice.token, input.payer);
}

export async function startStellarStorefrontOrder(
  input: StorefrontOrderInput & { payer: string },
) {
  const { invoice, product } = await storefrontInvoice(input);
  if (product.escrow)
    throw new InvoiceNotPayableError(
      "This item is sold through escrow; use the escrow checkout instead.",
    );
  return startStellarPayment(invoice.token, input.payer);
}

async function paymentRow(paymentId: string) {
  const [row] = await getDb()
    .select()
    .from(payments)
    .where(eq(payments.id, paymentId))
    .limit(1);
  return row ?? null;
}

/**
 * Sends the payer's signed transaction — but only if it is the payment we
 * built: our contract, `pay`, and exactly this payment's payer, merchant,
 * id and amount. Otherwise this endpoint would relay anything anyone signed.
 */
export async function submitStellarPayment(
  paymentId: string,
  signedXdr: string,
) {
  const row = await paymentRow(paymentId);
  if (row?.provider !== "stellar")
    throw new PaymentNotFoundError("No such Stellar payment.");
  if (row.status === "captured") return confirmedResult(row.id);
  const merchant = await activation(row.owner);
  if (!merchant) throw new NotActivatedError();

  const call = decodeCall(signedXdr);
  const [payer, to, id, units] = call.args as [string, string, string, bigint];
  if (
    call.contractId !== config().contractId ||
    call.fn !== "pay" ||
    payer !== row.payerAddress ||
    call.source !== row.payerAddress ||
    to !== merchant.address ||
    id !== row.id ||
    units !== centsToUnits(BigInt(row.amountMinor))
  )
    throw new ChainMismatchError(
      "That signed transaction is not the payment that was started. Start again.",
    );

  const hash = await submit(signedXdr);
  return confirmStellarPayment(hash, paymentId);
}

/**
 * Reads a transaction back from the chain and records what it did. Safe to
 * call any number of times, from the browser or the watcher.
 */
export async function confirmStellarPayment(hash: string, paymentId?: string) {
  if (!/^[0-9a-f]{64}$/i.test(hash))
    throw new TxFailedError("That is not a transaction hash.");
  const events = await confirmedEvents(hash.toLowerCase());
  const paid = events.filter((e) => eventName(e) === "paid");
  if (paymentId && !paid.some((e) => e.topics[1] === paymentId))
    throw new ChainMismatchError("That transaction did not pay this payment.");
  const applied = await applyTx(hash.toLowerCase(), events, { strict: true });
  const mine = paymentId
    ? applied.paid.find((p) => p.paymentId === paymentId)
    : applied.paid[0];
  if (!mine)
    throw new ChainMismatchError("That transaction paid nothing of ours.");
  return mine;
}

async function confirmedResult(paymentId: string) {
  const row = await paymentRow(paymentId);
  if (!row) throw new PaymentNotFoundError("No such payment.");
  return {
    paymentId,
    invoiceId: row.invoiceId,
    recorded: false,
    becamePaid: false,
    hash: row.captureId?.replace(/^stellar:/, "") ?? null,
  };
}

/** The contract's events in a transaction that the chain says succeeded. */
async function confirmedEvents(hash: string): Promise<ChainEvent[]> {
  const tx = await readTx(hash);
  if (tx.status === "NOT_FOUND") throw new TxPendingError();
  if (tx.status === "FAILED" || tx.ledger === null)
    throw new TxFailedError("That transaction failed on chain; nothing moved.");
  return eventsOfTx(config().contractId, hash, tx.ledger);
}

// ── mirroring the chain into the books ─────────────────────────────────────

const NAMES: Record<string, string> = {
  tax_reserve: "Tax",
  platform_fee: "Platform fee",
  merchant_payable: "Yours",
};

const toAllocations = (shares: ChainAllocation[]): Allocation[] =>
  shares.map((a) => ({
    ruleId: null,
    name: NAMES[a.target] ?? a.target.replace(/^pos:/, ""),
    target: a.target,
    amountMinor: unitsToCents(a.units),
  }));

type Applied = {
  paid: {
    paymentId: string;
    invoiceId: string;
    recorded: boolean;
    becamePaid: boolean;
    hash: string;
  }[];
};

/**
 * Everything one transaction did on claus_router, mirrored into the books.
 * The contract id has already been filtered on by `eventsOfTx` /
 * `eventsSince`, and each event is checked again here before anything is
 * posted. An event that is not ours is written to the audit log; with
 * `strict` (a person is waiting on this transaction) it is also thrown, so
 * they hear why. The watcher is not strict: one stranger's event must not
 * stop it reading the rest.
 */
export async function applyTx(
  hash: string,
  events: ChainEvent[],
  options: { strict?: boolean } = {},
): Promise<Applied> {
  const c = config();
  const out: Applied = { paid: [] };
  for (const e of events) {
    if (e.contractId !== c.contractId) continue;
    const name = eventName(e);
    try {
      if (name === "paid") {
        const result = await applyPaid(hash, readPaid(e), e.contractId);
        if (result) out.paid.push(result);
      } else if (name === "withdrawn") {
        await applyWithdrawn(hash, readWithdrawn(e));
      } else if (name === "sent") {
        await applySent(hash, readSent(e));
      } else if (name === "deposited") {
        await applyDeposited(hash, readDeposited(e));
      } else if (name === "refunded") {
        await applyRefunded(hash, readRefunded(e));
      }
    } catch (error) {
      if (
        error instanceof ChainShapeError ||
        error instanceof ChainMismatchError
      ) {
        await audit(null, "stellar.unmatched", {
          tx: hash,
          event: name,
          why: error.message,
        });
        if (options.strict) throw error;
        continue;
      }
      throw error;
    }
  }
  return out;
}

async function applyPaid(hash: string, event: PaidEvent, contractId: string) {
  const row = await paymentRow(event.paymentId);
  if (!row) {
    // Someone paid an activated merchant with an id we never issued. The
    // money is in the contract; the books cannot say for what. Said, not
    // hidden: the reconciliation line will show the difference too.
    throw new ChainMismatchError(
      `Payment ${event.paymentId} was paid on chain but is not one of ours.`,
    );
  }
  const merchant = await activation(row.owner);
  const why = whyNotOurs(
    event,
    {
      paymentId: row.id,
      provider: row.provider,
      amountMinor: BigInt(row.amountMinor),
      merchantAddress: merchant?.address ?? null,
    },
    config().contractId,
    contractId,
  );
  if (why) throw new ChainMismatchError(why);

  const result = await recordCapture({
    provider: "stellar",
    captureId: `stellar:${hash}`,
    orderId: null,
    paymentId: row.id,
    status: "COMPLETED",
    grossMinor: unitsToCents(event.units),
    feeMinor: 0n,
    currency: row.currency,
    allocations: toAllocations(event.allocations),
  });
  return {
    paymentId: row.id,
    invoiceId: result.invoiceId,
    recorded: result.recorded,
    becamePaid: result.becamePaid,
    hash,
  };
}

async function ownerOfAddress(address: string) {
  const [row] = await getDb()
    .select()
    .from(stellarAccounts)
    .where(eq(stellarAccounts.address, address))
    .limit(1);
  return row?.owner ?? null;
}

/**
 * Money put straight into one of the merchant's balances, from their own
 * wallet or anyone else's. Cash in, credited where the contract put it, and
 * posted as a `deposit`: it is not income, so it is not a capture, it does
 * not touch an invoice, and the settlement report counts it on its own line.
 */
async function applyDeposited(hash: string, event: DepositedEvent) {
  const owner = await ownerOfAddress(event.merchant);
  if (!owner)
    throw new ChainMismatchError(
      "A deposit to an address that is not one of ours.",
    );
  const cents = unitsToCents(event.units);
  const own = event.from === event.merchant;
  const { posted } = await post(
    {
      id: `deposit:stellar:${hash}`,
      kind: "deposit",
      owner,
      ref: `stellar:${hash}`,
      memo: own
        ? `Deposit from your wallet (tx ${hash})`
        : `Deposit from ${event.from} (tx ${hash})`,
      currency: "USD",
    },
    [
      { account: account.stellarUsdc(), debitMinor: cents },
      { account: accountFor(owner, event.target), creditMinor: cents },
    ],
  );
  if (posted)
    await audit(owner, "stellar.deposit", {
      tx: hash,
      from: event.from,
      target: event.target,
      cents: cents.toString(),
    });
  return { posted, owner, cents };
}

/**
 * One owner sent another part of a balance. No USDC left the contract, so
 * the cash account is untouched: the sender's balance is debited and what is
 * the recipient's to withdraw is credited, in one transaction across both.
 */
async function applySent(hash: string, event: SentEvent) {
  const [from, to] = await Promise.all([
    ownerOfAddress(event.merchant),
    ownerOfAddress(event.to),
  ]);
  if (!from || !to)
    throw new ChainMismatchError("A send between addresses that are not ours.");
  const cents = unitsToCents(event.units);
  const { posted } = await post(
    {
      id: `send:stellar:${hash}`,
      kind: "transfer",
      owner: from,
      ref: `stellar:${hash}`,
      memo: `@${from} sent @${to} (tx ${hash})`,
      currency: "USD",
    },
    [
      { account: accountFor(from, event.target), debitMinor: cents },
      { account: account.merchantPayable(to), creditMinor: cents },
    ],
  );
  if (posted) {
    await audit(from, "stellar.sent", {
      tx: hash,
      to,
      cents: cents.toString(),
    });
    await audit(to, "stellar.received", {
      tx: hash,
      from,
      cents: cents.toString(),
    });
  }
  return { posted, from, to, cents };
}

/** Money left a pot for the merchant's own wallet (or a bank, via Gaian). */
async function applyWithdrawn(
  hash: string,
  event: WithdrawnEvent,
  memo?: string,
) {
  const owner = await ownerOfAddress(event.merchant);
  if (!owner)
    throw new ChainMismatchError(
      "A withdrawal by an address that is not one of ours.",
    );
  const cents = unitsToCents(event.units);
  const { posted } = await post(
    {
      id: `withdraw:stellar:${hash}`,
      kind: "payout",
      owner,
      ref: `stellar:${hash}`,
      memo: memo ?? `Stellar withdrawal to ${event.to} (tx ${hash})`,
      currency: "USD",
    },
    [
      { account: accountFor(owner, event.target), debitMinor: cents },
      { account: account.stellarUsdc(), creditMinor: cents },
    ],
  );
  await settlePayoutRow(owner, hash, event, cents);
  return { posted, owner, cents };
}

/**
 * The payouts row for a withdrawal. A release decided earlier (by the owner
 * or an approved proposal) waits as `pending` for exactly this: same owner,
 * same address, same amount, out of what is theirs. The oldest such row is
 * the one carried out. A withdrawal nobody released first gets a row of its
 * own. Either road, whoever reads the event first — the browser or the
 * watcher — one transaction makes one paid row.
 */
async function settlePayoutRow(
  owner: string,
  hash: string,
  event: WithdrawnEvent,
  cents: bigint,
) {
  const db = getDb();
  const [done] = await db
    .select()
    .from(payouts)
    .where(eq(payouts.txHash, hash))
    .limit(1);
  if (done) return;
  if (event.target === "merchant_payable") {
    const [waiting] = await db
      .select()
      .from(payouts)
      .where(
        and(
          eq(payouts.owner, owner),
          eq(payouts.status, "pending"),
          eq(payouts.destination, event.to),
          eq(payouts.amountMinor, cents.toString()),
        ),
      )
      .orderBy(asc(payouts.createdAt))
      .limit(1);
    if (waiting) {
      await db
        .update(payouts)
        .set({ status: "paid", txHash: hash, updatedAt: new Date() })
        .where(and(eq(payouts.id, waiting.id), eq(payouts.status, "pending")));
      return;
    }
  }
  try {
    await db.insert(payouts).values({
      id: newId(),
      owner,
      senderBatchId: `stellar:${hash}`,
      destination: event.to,
      amountMinor: cents.toString(),
      currency: "USD",
      status: "paid",
      rail: "stellar",
      txHash: hash,
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
}

/** Money went back to a payer, out of the pots the contract says it came from. */
async function applyRefunded(hash: string, event: RefundedEvent) {
  const payment = await paymentRow(event.paymentId);
  if (payment?.provider !== "stellar" || !payment.captureId)
    throw new ChainMismatchError(
      `Refund of ${event.paymentId}, which is not one of ours.`,
    );
  const cents = unitsToCents(event.units);
  const refundId = `stellar:${hash}`;
  try {
    await getDb().insert(refunds).values({
      id: newId(),
      owner: payment.owner,
      paymentId: payment.id,
      invoiceId: payment.invoiceId,
      captureId: payment.captureId,
      refundId,
      amountMinor: cents.toString(),
      feeReturnedMinor: "0",
      currency: payment.currency,
      source: "owner",
      status: "completed",
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
  const postings: Posting[] = [
    ...toAllocations(event.allocations).map((a) => ({
      account: accountFor(payment.owner, a.target),
      debitMinor: a.amountMinor,
    })),
    { account: account.stellarUsdc(), creditMinor: cents },
  ];
  await post(
    {
      id: `refund:stellar:${hash}`,
      kind: "refund",
      owner: payment.owner,
      ref: `invoice:${payment.invoiceId}`,
      memo: `Stellar refund (tx ${hash})`,
      currency: payment.currency,
    },
    postings,
  );
  const net =
    (await capturedTotal(payment.invoiceId)) -
    (await refundedForInvoice(payment.invoiceId));
  await applyInvoicePayment(
    payment.owner,
    payment.invoiceId,
    (net > 0n ? net : 0n).toString(),
    {
      await: true,
    },
  );
}

// ── the watcher ────────────────────────────────────────────────────────────

const STREAM = "events";

/**
 * Reads the contract's events from where it last stopped and applies each
 * transaction. It is the slow road: the payer's browser normally gets there
 * first, and then this changes nothing. If the RPC no longer holds the
 * ledgers since the cursor (about seven days), it says so in the audit log
 * and carries on from the oldest it has.
 */
export async function syncStellarEvents(maxPages = 10) {
  const c = stellarConfig();
  if (!c) return { configured: false as const };
  const db = getDb();
  const [state] = await db
    .select()
    .from(stellarSync)
    .where(eq(stellarSync.id, STREAM))
    .limit(1);
  const window = await ledgerWindow();
  let from: { cursor: string } | { startLedger: number };
  let gap = false;
  if (!state?.cursor || state.lastLedger === null) {
    from = { startLedger: window.oldest };
  } else if (state.lastLedger < window.oldest) {
    gap = true;
    from = { startLedger: window.oldest };
  } else {
    from = { cursor: state.cursor };
  }
  if (gap)
    await audit(null, "stellar.gap", {
      lastLedger: state?.lastLedger,
      oldestAvailable: window.oldest,
    });

  let seen = 0;
  let applied = 0;
  let failed = 0;
  const limit = 200;
  for (let page = 0; page < maxPages; page++) {
    const res = await eventsSince(c.contractId, from, limit);
    const byTx = new Map<string, ChainEvent[]>();
    for (const e of res.events)
      byTx.set(e.txHash, [...(byTx.get(e.txHash) ?? []), e]);
    for (const [hash, events] of byTx) {
      seen += events.length;
      try {
        const r = await applyTx(hash, events);
        applied += r.paid.filter((p) => p.recorded).length;
      } catch {
        failed++;
      }
    }
    const lastLedger = res.events.at(-1)?.ledger ?? res.latestLedger;
    await db
      .insert(stellarSync)
      .values({ id: STREAM, cursor: res.cursor, lastLedger })
      .onConflictDoUpdate({
        target: stellarSync.id,
        set: { cursor: res.cursor, lastLedger, updatedAt: new Date() },
      });
    // A short page is the last one; the next run starts from this cursor.
    if (res.events.length < limit) break;
    from = { cursor: res.cursor };
  }
  return { configured: true as const, seen, applied, failed, gap };
}

let lastSync = 0;
/** Runs the watcher at most every 30 s; for dashboard visits. Never throws. */
export async function syncSoon() {
  if (Date.now() - lastSync < 30_000) return;
  lastSync = Date.now();
  try {
    await syncStellarEvents(3);
  } catch {
    // The cron road will try again; a dashboard visit must not fail on it.
  }
}

// ── balances, withdrawals, vaults, refunds ─────────────────────────────────

export type PotView = {
  target: string;
  label: string;
  chainMinor: string;
  ledgerMinor: string;
  vault: {
    lockUntil: string | null;
    goalMinor: string | null;
    open: boolean;
  } | null;
};

export async function stellarBalances(owner: string) {
  const row = await activation(owner);
  if (!row) throw new NotActivatedError();
  const chain = await chainBalances(row.address);
  const now = BigInt(Math.floor(Date.now() / 1000));
  const pots: PotView[] = [];
  for (const b of chain) {
    const target = fromChainTarget(b.target);
    const ledgerMinor = await balance(accountFor(owner, target));
    let vault: PotView["vault"] = null;
    if (b.target[0] === "Pot") {
      const v = await chainVault(row.address, b.target[1]);
      if (v && (v.lockUntil > 0n || v.goalUnits > 0n))
        vault = {
          lockUntil:
            v.lockUntil > 0n
              ? new Date(Number(v.lockUntil) * 1000).toISOString()
              : null,
          goalMinor:
            v.goalUnits > 0n ? unitsToCents(v.goalUnits).toString() : null,
          open: vaultOpen(v, b.units, now),
        };
    }
    pots.push({
      target,
      label: NAMES[target] ?? target.replace(/^pos:/, ""),
      chainMinor: unitsToCents(b.units).toString(),
      ledgerMinor: ledgerMinor.toString(),
      vault,
    });
  }
  const [reconciliation, holdings] = await Promise.all([
    reconcile(),
    walletHoldings(row.address, `USDC:${config().usdcIssuer}`).catch(() => null),
  ]);
  return {
    address: row.address,
    pots,
    reconciliation,
    wallet: holdings
      ? {
          exists: holdings.exists,
          trustline: holdings.trustline,
          usdcMinor: (holdings.assetUnits / 100_000n).toString(),
          xlm: formatXlmUnits(holdings.xlmUnits),
        }
      : null,
  };
}

function formatXlmUnits(units: bigint): string {
  const whole = units / 10_000_000n;
  const frac = ((units % 10_000_000n) / 100_000n).toString().padStart(2, "0");
  return `${whole}.${frac}`;
}

/**
 * What the token says the contract holds, against what the books say it
 * should. A difference is shown, not explained away: USDC sent straight to
 * the contract, or a payment the books could not match, both land here.
 */
export async function reconcile() {
  const [held, platform] = await Promise.all([
    routerUsdc(),
    chainPlatformBalance(),
  ]);
  // A demo account's sample payment is posted like a real one so its
  // screens have something to show, but it never touched the contract; it
  // is left out here (`capture:stellar:demo-…`) or every real merchant would
  // see a difference that is not there.
  const [[demo], total] = await Promise.all([
    getDb()
      .select({
        net: sql<string>`coalesce(sum(${ledgerEntries.debitMinor} - ${ledgerEntries.creditMinor}), 0)`,
      })
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.account, account.stellarUsdc()),
          like(ledgerEntries.txnId, "capture:stellar:demo-%"),
        ),
      ),
    balance(account.stellarUsdc()),
  ]);
  const ledger = total - BigInt(demo?.net ?? "0");
  const chainMinor = unitsToCents(held - (held % 100_000n));
  return {
    chainMinor: chainMinor.toString(),
    ledgerMinor: ledger.toString(),
    differenceMinor: (chainMinor - ledger).toString(),
    platformMinor: unitsToCents(platform - (platform % 100_000n)).toString(),
  };
}

async function requireActivation(owner: string) {
  const row = await activation(owner);
  if (!row) throw new NotActivatedError();
  return row;
}

/**
 * Where this owner's money has already gone with their signature: their own
 * activated wallet, and every address a release was actually *paid* to. A
 * pending release does not count; the same rule the Guardian and the Payer
 * use. Lower-cased keys, original spelling as values.
 */
export async function knownDestinations(owner: string): Promise<Set<string>> {
  const db = getDb();
  const [wallet, paid] = await Promise.all([
    db
      .select({ address: stellarAccounts.address })
      .from(stellarAccounts)
      .where(eq(stellarAccounts.owner, owner))
      .limit(1),
    db
      .select({ destination: payouts.destination })
      .from(payouts)
      .where(and(eq(payouts.owner, owner), eq(payouts.status, "paid"))),
  ]);
  return new Set(
    [...wallet.map((w) => w.address), ...paid.map((p) => p.destination)].map(
      (a) => a.toUpperCase(),
    ),
  );
}

const UNKNOWN_DESTINATION =
  "Through the API, money can be withdrawn only to your own wallet or to an address you have already paid from the dashboard. Make the first payment to a new address there, where you can see it.";

export async function prepareWithdraw(
  owner: string,
  input: { target: string; amountMinor: bigint; to?: string },
  options: { knownOnly?: boolean } = {},
) {
  if (
    options.knownOnly &&
    input.to &&
    !(await knownDestinations(owner)).has(input.to.toUpperCase())
  )
    throw new InvoiceNotPayableError(UNKNOWN_DESTINATION);
  const row = await requireActivation(owner);
  const target: ChainTarget = toChainTarget(input.target);
  if (target[0] === "Platform")
    throw new InvoiceNotPayableError(
      "The platform's share is not yours to withdraw.",
    );
  if (input.amountMinor <= 0n)
    throw new InvoiceNotPayableError("Withdraw more than nothing.");
  const to = input.to ?? row.address;
  if (to !== row.address) {
    const standing = await usdcStanding(to);
    if (!standing.trustline)
      throw new PayerNotReadyError(
        "That address cannot receive USDC (no trustline).",
      );
  }
  return {
    xdr: await withdrawTx(
      row.address,
      target,
      to,
      centsToUnits(input.amountMinor),
    ),
  };
}

/**
 * A top-up for whichever wallet is connected: the owner's own, or anyone
 * else's. Only the targets the contract would accept are offered — what is
 * yours, the tax reserve, or a pot the current rules name — and the wallet
 * is checked for USDC before it is asked to sign.
 */
export async function prepareDeposit(
  owner: string,
  input: { target: string; amountMinor: bigint; from: string },
) {
  const row = await requireActivation(owner);
  const target: ChainTarget = toChainTarget(input.target);
  if (target[0] === "Platform")
    throw new InvoiceNotPayableError("Deposit into one of your own balances.");
  if (target[0] === "Pot") {
    // The contract checks the rules it holds, which may be behind the
    // dashboard's, so this asks the chain too.
    const named = (await chainRules(row.address)).some(
      (r) => r.target[0] === "Pot" && r.target[1] === target[1],
    );
    if (!named)
      throw new InvoiceNotPayableError(
        "That pot is not in the rules your contract holds. Sync your rules first.",
      );
  }
  if (input.amountMinor <= 0n)
    throw new InvoiceNotPayableError("Deposit more than nothing.");
  const units = centsToUnits(input.amountMinor);
  const standing = await usdcStanding(input.from);
  if (!standing.exists)
    throw new PayerNotReadyError(
      "That wallet's account does not exist on this network yet.",
    );
  if (!standing.trustline)
    throw new PayerNotReadyError(
      "That wallet cannot hold USDC yet. Add a USDC trustline first.",
    );
  if (standing.units < units)
    throw new PayerNotReadyError(
      config().network === "testnet"
        ? "That wallet does not hold enough USDC. Get testnet USDC at https://faucet.circle.com (choose Stellar)."
        : "That wallet does not hold enough USDC.",
    );
  return { xdr: await depositTx(input.from, row.address, target, units) };
}

/**
 * Sends a signed deposit after checking it is one: to this contract, into
 * this owner's balance, signed by the wallet it takes from. The books follow
 * the `deposited` event, as for every other move.
 */
export async function completeDeposit(owner: string, signedXdr: string) {
  const row = await requireActivation(owner);
  const call = decodeCall(signedXdr);
  const [from, merchant] = call.args as [string, string];
  if (
    call.contractId !== config().contractId ||
    call.fn !== "deposit" ||
    merchant !== row.address ||
    call.source !== from
  )
    throw new ChainMismatchError(
      "That is not the deposit you were given. Start again.",
    );
  const hash = await submit(signedXdr);
  await applyTx(hash, await confirmedEvents(hash), { strict: true });
  return {
    hash,
    url: txUrl(config().network, hash),
    fromSelf: from === row.address,
  };
}

const handle = (username: string) =>
  username.trim().replace(/^@/, "").toLowerCase();

/** Who a send goes to: an account that has turned the rail on, not you. */
async function recipient(owner: string, username: string) {
  const name = handle(username);
  if (!name) throw new InvoiceNotPayableError("Say who to send to.");
  if (name === owner)
    throw new InvoiceNotPayableError(
      "You cannot send to yourself. Withdraw instead.",
    );
  const row = await activation(name);
  if (!row)
    throw new PaymentNotFoundError(
      `@${name} cannot receive yet: they have not turned on USDC payments.`,
    );
  return row;
}

/**
 * A send from one of the owner's balances to another account's, by
 * @username. The address comes from that account's own activation, never
 * from what was typed, so a send cannot be pointed at an address by hand.
 */
export async function prepareSend(
  owner: string,
  input: { username: string; target: string; amountMinor: bigint },
) {
  const row = await requireActivation(owner);
  const to = await recipient(owner, input.username);
  const target: ChainTarget = toChainTarget(input.target);
  if (target[0] === "Platform")
    throw new InvoiceNotPayableError(
      "The platform's share is not yours to send.",
    );
  if (input.amountMinor <= 0n)
    throw new InvoiceNotPayableError("Send more than nothing.");
  return {
    xdr: await sendTx(
      row.address,
      target,
      to.address,
      centsToUnits(input.amountMinor),
    ),
    to: { username: to.owner, address: to.address },
  };
}

/** Sends the signed send after checking it is to the account that was named. */
export async function completeSend(
  owner: string,
  username: string,
  signedXdr: string,
) {
  const to = await recipient(owner, username);
  const call = decodeCall(signedXdr);
  if (call.fn !== "send" || call.args[2] !== to.address)
    throw new ChainMismatchError(
      "That is not the send you were given. Start again.",
    );
  const { hash, events } = await sendOwners(owner, signedXdr, "send");
  await applyTx(hash, events, { strict: true });
  return { hash, url: txUrl(config().network, hash), to: to.owner };
}

/** Sends a signed transaction the merchant was given, after checking it is theirs. */
async function sendOwners(owner: string, signedXdr: string, fn: string) {
  const row = await requireActivation(owner);
  const call = decodeCall(signedXdr);
  if (
    call.contractId !== config().contractId ||
    call.fn !== fn ||
    call.args[0] !== row.address ||
    call.source !== row.address
  )
    throw new ChainMismatchError(
      "That is not the transaction you were given. Start again.",
    );
  const hash = await submit(signedXdr);
  return { hash, events: await confirmedEvents(hash), call };
}

/** The withdrawal a pending release waits for, for the owner's wallet to sign. */
export async function preparePayout(owner: string, payoutId: string) {
  const [row] = await getDb()
    .select()
    .from(payouts)
    .where(and(eq(payouts.id, payoutId), eq(payouts.owner, owner)))
    .limit(1);
  if (row?.status !== "pending")
    throw new PaymentNotFoundError("No release of yours is waiting for that.");
  return prepareWithdraw(owner, {
    target: "merchant_payable",
    amountMinor: BigInt(row.amountMinor),
    to: row.destination,
  });
}

/**
 * Sends the signed withdrawal for a pending release, after checking it is
 * that release — what is yours, to that address, that amount — and reads it
 * back. The release becomes `paid` when the event is mirrored.
 */
export async function completePayout(
  owner: string,
  payoutId: string,
  signedXdr: string,
) {
  const [row] = await getDb()
    .select()
    .from(payouts)
    .where(and(eq(payouts.id, payoutId), eq(payouts.owner, owner)))
    .limit(1);
  if (row?.status !== "pending")
    throw new PaymentNotFoundError("No release of yours is waiting for that.");
  const call = decodeCall(signedXdr);
  const [, target, to, units] = call.args as [string, unknown, string, bigint];
  if (
    !Array.isArray(target) ||
    target[0] !== "Payable" ||
    to !== row.destination ||
    units !== centsToUnits(BigInt(row.amountMinor))
  )
    throw new ChainMismatchError(
      "That withdrawal is not the release that was approved.",
    );
  const result = await completeWithdraw(owner, signedXdr);
  const [after] = await getDb()
    .select()
    .from(payouts)
    .where(eq(payouts.id, row.id))
    .limit(1);
  return { ...result, status: after?.status ?? "pending" };
}

export async function completeWithdraw(
  owner: string,
  signedXdr: string,
  options: { knownOnly?: boolean } = {},
) {
  if (options.knownOnly) {
    // Checked again on the way back: an API caller could hand in a signed
    // withdrawal that this API never built.
    const to = decodeCall(signedXdr).args[2];
    if (
      typeof to !== "string" ||
      !(await knownDestinations(owner)).has(to.toUpperCase())
    )
      throw new InvoiceNotPayableError(UNKNOWN_DESTINATION);
  }
  const { hash, events } = await sendOwners(owner, signedXdr, "withdraw");
  await applyTx(hash, events, { strict: true });
  return { hash, url: txUrl(config().network, hash) };
}

/**
 * Recovery for a two-phase idempotent submit: if the signed transaction is
 * already confirmed on chain, apply it (idempotently) and return the same
 * response the original submit would have. Returns null while it is not
 * confirmed yet, so the caller keeps the pending answer.
 *
 * Checks that need no chain are done first: a key that was never allowed to
 * make this move must hear the refusal on a retry, not wait forever for a
 * transaction that was never sent.
 */
export async function recoverSubmittedTransaction(
  owner: string,
  payload:
    | { action: "deposit"; signed_xdr: string }
    | { action: "send"; signed_xdr: string; to: string }
    | { action: "withdraw"; signed_xdr: string },
) {
  const { hash } = hashAndSource(payload.signed_xdr);
  const call = decodeCall(payload.signed_xdr);
  const row = await requireActivation(owner);
  if (call.contractId !== config().contractId)
    throw new ChainMismatchError(
      "That is not the transaction you were given. Start again.",
    );

  const confirmed = (action: "deposit" | "send" | "withdraw") => ({
    status: 200,
    body: {
      object: "stellar_transaction" as const,
      action,
      status: "confirmed" as const,
      hash,
      url: txUrl(config().network, hash),
    },
  });

  if (payload.action === "deposit") {
    const [from, merchant] = call.args as [string, string];
    if (
      call.fn !== "deposit" ||
      merchant !== row.address ||
      call.source !== from
    )
      throw new ChainMismatchError(
        "That is not the deposit you were given. Start again.",
      );
  } else if (payload.action === "send") {
    const to = await recipient(owner, payload.to);
    if (
      call.fn !== "send" ||
      call.args[0] !== row.address ||
      call.args[2] !== to.address ||
      call.source !== row.address
    )
      throw new ChainMismatchError(
        "That is not the send you were given. Start again.",
      );
  } else {
    if (
      call.fn !== "withdraw" ||
      call.args[0] !== row.address ||
      call.source !== row.address
    )
      throw new ChainMismatchError(
        "That is not the transaction you were given. Start again.",
      );
    const to = call.args[2];
    if (
      typeof to !== "string" ||
      !(await knownDestinations(owner)).has(to.toUpperCase())
    )
      throw new InvoiceNotPayableError(UNKNOWN_DESTINATION);
  }

  let events: ChainEvent[];
  try {
    events = await confirmedEvents(hash);
  } catch (e) {
    if (e instanceof TxPendingError) return null;
    throw e;
  }
  await applyTx(hash, events, { strict: true });
  return confirmed(payload.action);
}

export async function prepareVault(
  owner: string,
  input: { pot: string; lockUntil: Date | null; goalMinor: bigint | null },
) {
  const row = await requireActivation(owner);
  const target = toChainTarget(input.pot);
  if (target[0] !== "Pot")
    throw new InvoiceNotPayableError("Only a pot can be locked.");
  const lock = input.lockUntil
    ? BigInt(Math.floor(input.lockUntil.getTime() / 1000))
    : 0n;
  const goal = input.goalMinor ? centsToUnits(input.goalMinor) : 0n;
  // The contract refuses a looser lock on a pot that is still locked
  // (Error::Loosened); say so now rather than after the wallet has signed.
  const current = await chainVault(row.address, target[1]);
  if (current) {
    const held = await chainBalance(row.address, target);
    const now = BigInt(Math.floor(Date.now() / 1000));
    if (
      !vaultOpen(current, held, now) &&
      !tighter(current, { lockUntil: lock, goalUnits: goal })
    )
      throw new InvoiceNotPayableError(LOOSENED);
  }
  return { xdr: await setVaultTx(row.address, target[1], lock, goal) };
}

export async function completeVault(owner: string, signedXdr: string) {
  const { hash } = await sendOwners(owner, signedXdr, "set_vault");
  await audit(owner, "stellar.vault", { tx: hash });
  return { hash, url: txUrl(config().network, hash) };
}

export async function prepareRefund(
  owner: string,
  input: { paymentId: string; amountMinor: bigint },
) {
  const row = await requireActivation(owner);
  const payment = await paymentRow(input.paymentId);
  if (
    !payment ||
    payment.owner !== owner ||
    payment.provider !== "stellar" ||
    payment.status !== "captured"
  )
    throw new PaymentNotFoundError("No such Stellar payment of yours.");
  const already = unitsToCents(await chainRefunded(payment.id));
  if (input.amountMinor <= 0n)
    throw new InvoiceNotPayableError("Refund more than nothing.");
  if (already + input.amountMinor > BigInt(payment.capturedMinor ?? "0"))
    throw new InvoiceNotPayableError(
      "That is more than is left to refund on this payment.",
    );
  return {
    xdr: await refundTx(
      row.address,
      payment.id,
      centsToUnits(input.amountMinor),
    ),
  };
}

export async function completeRefund(owner: string, signedXdr: string) {
  const { hash, events } = await sendOwners(owner, signedXdr, "refund");
  await applyTx(hash, events, { strict: true });
  return { hash, url: txUrl(config().network, hash) };
}

/** The owner's Stellar payments that can still be refunded. */
export async function refundableStellarPayments(owner: string) {
  const rows = await getDb()
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.owner, owner),
        eq(payments.provider, "stellar"),
        eq(payments.status, "captured"),
      ),
    );
  return rows.map((r) => ({
    paymentId: r.id,
    invoiceId: r.invoiceId,
    capturedMinor: r.capturedMinor ?? "0",
    hash: r.captureId?.replace(/^stellar:/, "") ?? null,
  }));
}

// ── audit ──────────────────────────────────────────────────────────────────

async function audit(
  owner: string | null,
  action: string,
  detail: Record<string, unknown>,
) {
  await getDb()
    .insert(auditLog)
    .values({
      id: newId(),
      owner: owner ?? "system",
      proposalId: null,
      action,
      actor: "stellar",
      detail,
    });
}

/** Exposed for the Gaian path, which withdraws to a deposit address. */
export { applyWithdrawn as recordStellarWithdrawal };
