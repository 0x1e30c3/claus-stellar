import { z } from "zod";
import { api } from "@/server/modules/developer/api";
import { settlementFor } from "@/server/modules/ledger/reports.service";

export const dynamic = "force-dynamic";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const range = z
  .object({ from: day, to: day })
  .refine((r) => r.from <= r.to, "`from` must not be after `to`.");

const minor = (n: bigint) => n.toString();

/**
 * GET /api/v1/reports/settlement?from=YYYY-MM-DD&to=YYYY-MM-DD: the same
 * report the dashboard, the CSV and the PDF render, by day and in total,
 * ending in the reconciliation of the cash the period moved.
 */
export async function GET(request: Request) {
  return api(request, async ({ owner, url }) => {
    const r = range.parse({
      from: url.searchParams.get("from"),
      to: url.searchParams.get("to"),
    });
    const report = await settlementFor(owner, r);
    const totals = (t: typeof report.totals) => ({
      taken_minor: minor(t.takenMinor),
      deposited_minor: minor(t.depositedMinor),
      transfers_minor: minor(t.transfersMinor),
      fees_minor: minor(t.feesMinor),
      refunded_minor: minor(t.refundedMinor),
      set_aside_minor: minor(t.setAsideMinor),
      yours_minor: minor(t.yoursMinor),
      paid_out_minor: minor(t.paidOutMinor),
      simulated_out_minor: minor(t.simulatedOutMinor),
      platform_minor: minor(t.platformMinor),
    });
    return {
      object: "settlement_report",
      currency: "USD",
      from: report.from,
      to: report.to,
      days: report.days.map((d) => ({ day: d.day, ...totals(d) })),
      totals: totals(report.totals),
      reconciliation: {
        cash_movement_minor: minor(report.reconciliation.cashMovementMinor),
        expected_minor: minor(report.reconciliation.expectedMinor),
        difference_minor: minor(report.reconciliation.differenceMinor),
        balanced: report.reconciliation.balanced,
      },
    };
  });
}
