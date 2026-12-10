import { cronAuthorized } from "@/server/lib/cronAuth";
import { syncStellarEvents } from "@/server/modules/stellar/stellar.service";

// The Stellar rail's slow road: reads claus_router's events from where it
// last stopped and records any payment, withdrawal or refund the browser
// did not. Call it with `Authorization: Bearer $CRON_SECRET`.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!cronAuthorized(request))
    return Response.json({ error: "unauthorized" }, { status: 401 });
  return Response.json(await syncStellarEvents());
}
