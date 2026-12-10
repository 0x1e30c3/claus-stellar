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
// there on chain → `POST /orders/{id}/verify {transactionHash}`. Its v2 docs
// (developer.gaian.network, read 2026-12-08) list no Stellar chain, and the
// sandbox sample is VietQR only, so there is no Stellar USDC route to call.
// Rather than invent one, this records the off-ramp as **simulated**, the
// way an unapproved PayPal payout is: the quote is real arithmetic at
// Reflector's rate, and nothing else happens.
//
// Unlike a simulated PayPal payout, nothing is posted to the ledger: no
// money left the contract, so the books must keep agreeing with the chain.
// The payouts row (status `simulated`, rail `gaian`) and the audit entry are
// the record, and every screen that shows it says "simulated".
//
// GAIAN_MODE=live is refused until Gaian lists a Stellar chain id
// (TODO(verify) in HACKATHON.md §3.7); then the live path is the router's
// `withdraw` to Gaian's deposit address, mirrored as `withdraw:stellar:<tx>`
// with the Gaian order id in the memo.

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
      "Gaian has no Stellar route to call yet, so only GAIAN_MODE=simulated is supported.",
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
