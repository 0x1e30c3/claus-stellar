import { api } from "@/server/modules/developer/api";
import { balances } from "@/server/modules/ledger/ledger.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return api(request, async ({ owner }) => ({
    object: "ledger_summary",
    currency: "USD",
    accounts: (await balances(owner)).map((row) => ({
      account: row.account,
      kind: row.kind,
      owner: row.owner,
      label: row.label,
      balance_minor: row.balanceMinor,
      currency: row.currency,
    })),
  }));
}
