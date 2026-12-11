import { cronAuthorized } from "@/server/lib/cronAuth";
import { watchGrow } from "@/server/modules/stellar/savings/savings.service";

// Grow's watch: a daily reading of every Blend position, and an email when
// one cannot be paid out in full or its pool is nearly fully lent (at most
// one a day per owner and kind). Call it with `Authorization: Bearer $CRON_SECRET`.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!cronAuthorized(request))
    return Response.json({ error: "unauthorized" }, { status: 401 });
  return Response.json(await watchGrow());
}
