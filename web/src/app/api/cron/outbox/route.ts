import { cronAuthorized } from "@/server/lib/cronAuth";
import { pollOpenOrders } from "@/server/modules/gaian/gaian.orders";
import { expireStaleProposals } from "@/server/modules/guardian/guardian.service";
import { drainOutbox } from "@/server/modules/outbox/outbox.service";

// Runs queued money-path work (a capture whose settlement failed inline is
// split here), closes stale Guardian proposals, and asks Gaian about paid
// cash-outs that have not ended (the webhook's backstop). Call it every minute with `Authorization: Bearer $CRON_SECRET`.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!cronAuthorized(request))
    return Response.json({ error: "unauthorized" }, { status: 401 });
  const [jobs, expired, cashOuts] = await Promise.all([
    drainOutbox(),
    expireStaleProposals(),
    pollOpenOrders().catch((e: unknown) => {
      console.error("[gaian] poll failed:", e);
      return 0;
    }),
  ]);
  return Response.json({ ...jobs, expired, cashOuts });
}
