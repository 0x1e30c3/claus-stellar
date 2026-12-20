import { z } from "zod";
import { api, list } from "@/server/modules/developer/api";
import { entriesFor } from "@/server/modules/ledger/ledger.service";

export const dynamic = "force-dynamic";

const pagination = z
  .object({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(1_000_000)
      .default(20)
      .transform((n) => Math.min(n, 100)),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  })
  .strict();

export async function GET(request: Request) {
  return api(request, async ({ owner, url }) => {
    const { limit, offset } = pagination.parse({
      limit: url.searchParams.get("limit") ?? undefined,
      offset: url.searchParams.get("offset") ?? undefined,
    });
    // Fetch one extra row to determine whether another page exists.
    const page = await entriesFor(owner, limit + 1, offset);
    const data = page.slice(0, limit).map((row) => ({
      id: row.id,
      txn_id: row.txnId,
      kind: row.kind,
      ref: row.ref,
      memo: row.memo,
      account: row.account,
      debit_minor: row.debitMinor,
      credit_minor: row.creditMinor,
      currency: row.currency,
      created_at: row.createdAt,
    }));
    return { ...list(data, page.length > limit), limit, offset };
  });
}
