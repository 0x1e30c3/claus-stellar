import "server-only";
import { and, asc, eq, gte, inArray, lt, or } from "drizzle-orm";
import type { Posting } from "../../../features/reconcile/match";
import {
  type Entry,
  type SettlementReport,
  settlementReport,
} from "../../../features/reports/settlement";
import { getDb, ledgerEntries, ledgerTxns } from "../../db/client";
import { account, parseAccount } from "./accounts";

// The settlement report: the ledger, grouped by day, for one owner. The
// arithmetic lives in `features/reports/settlement.ts`; this file only
// fetches, so the screen, the CSV and the PDF all read the same numbers.

/** `to` is inclusive: the query runs to the end of that day, in UTC. */
export async function settlementFor(
  owner: string,
  range: { from: string; to: string },
): Promise<SettlementReport> {
  const from = new Date(`${range.from}T00:00:00.000Z`);
  const to = new Date(`${range.to}T00:00:00.000Z`);
  to.setUTCDate(to.getUTCDate() + 1);

  const rows = await getDb()
    .select({
      kind: ledgerTxns.kind,
      account: ledgerEntries.account,
      debitMinor: ledgerEntries.debitMinor,
      creditMinor: ledgerEntries.creditMinor,
      createdAt: ledgerEntries.createdAt,
    })
    .from(ledgerEntries)
    .innerJoin(ledgerTxns, eq(ledgerTxns.id, ledgerEntries.txnId))
    .where(
      and(
        // A transfer between two owners is filed under the sender, so the
        // recipient's side is fetched by kind and both are narrowed below.
        or(eq(ledgerTxns.owner, owner), eq(ledgerTxns.kind, "transfer")),
        gte(ledgerEntries.createdAt, from),
        lt(ledgerEntries.createdAt, to),
      ),
    )
    .orderBy(asc(ledgerEntries.createdAt));

  // Of a transfer, each owner sees only their own side: the sender's
  // balance going down, the recipient's going up. Read whole, it would net
  // to nothing for the sender and be missing for the recipient.
  const mine = rows.filter(
    (row) =>
      row.kind !== "transfer" || parseAccount(row.account).owner === owner,
  );

  const entries: Entry[] = mine.map((row) => ({
    day: row.createdAt.toISOString().slice(0, 10),
    kind: row.kind,
    account: row.account,
    debitMinor: BigInt(row.debitMinor),
    creditMinor: BigInt(row.creditMinor),
  }));
  return settlementReport(entries, range);
}

/**
 * The cash account's own movements, as a statement would see them.
 *
 * `stellar_usdc` (and `stellar_escrow`) are the only accounts an outside
 * statement — the chain's own history of this merchant's transactions — can
 * be put against: everything else in these books is a category this app
 * made up, and nothing outside knows about them.
 */
export async function cashPostings(
  owner: string,
  range: { from: string; to: string },
): Promise<Posting[]> {
  const from = new Date(`${range.from}T00:00:00.000Z`);
  const to = new Date(`${range.to}T00:00:00.000Z`);
  to.setUTCDate(to.getUTCDate() + 1);

  const rows = await getDb()
    .select({
      id: ledgerEntries.id,
      kind: ledgerTxns.kind,
      debitMinor: ledgerEntries.debitMinor,
      creditMinor: ledgerEntries.creditMinor,
      createdAt: ledgerEntries.createdAt,
    })
    .from(ledgerEntries)
    .innerJoin(ledgerTxns, eq(ledgerTxns.id, ledgerEntries.txnId))
    .where(
      and(
        eq(ledgerTxns.owner, owner),
        inArray(ledgerEntries.account, [
          account.stellarUsdc(),
          account.stellarEscrow(),
        ]),
        gte(ledgerEntries.createdAt, from),
        lt(ledgerEntries.createdAt, to),
      ),
    )
    .orderBy(asc(ledgerEntries.createdAt));

  // A debit to cash is money arriving, a credit is money leaving — which is
  // the sign a statement shows.
  return rows.map((row) => ({
    id: String(row.id),
    date: row.createdAt.toISOString().slice(0, 10),
    amountMinor: BigInt(row.debitMinor) - BigInt(row.creditMinor),
    description: row.kind,
  }));
}
