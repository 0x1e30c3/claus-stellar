import "server-only";
import { z } from "zod";
import { invoiceInput } from "../../../features/invoices/input";
import { toDecimal, toMinor } from "../../../features/invoices/money";
import { FX_CURRENCIES, localToUsdCents } from "../../../features/stellar/fx";
import { createInvoice } from "../invoices/invoices.service";
import { quote } from "./reflector";

// An invoice priced in a local currency. The merchant types MXN (say); one
// Reflector quote turns every line into US cents; the invoice is stored in
// USD, which is what both rails settle in, with the quote beside it so the
// conversion can be checked later. The payer sees both figures and the time
// of the rate.

export const localInvoiceInput = z.object({
  pricedIn: z.enum(FX_CURRENCIES),
  /** The ordinary invoice form, with unit prices in `pricedIn`. */
  invoice: z
    .object({
      items: z
        .array(
          z
            .object({
              description: z.string(),
              quantity: z.number(),
              unitPrice: z.string(),
            })
            .passthrough(),
        )
        .min(1)
        .max(25),
    })
    .passthrough(),
});

export class LocalPriceError extends Error {
  name = "LocalPriceError";
}

/** The lines in USD at one quote, and what the merchant typed in total. */
export function convertLines(
  items: { description: string; quantity: number; unitPrice: string }[],
  price: bigint,
  decimals: number,
) {
  let localTotal = 0n;
  const converted = items.map((item) => {
    let local: bigint;
    try {
      local = toMinor(item.unitPrice);
    } catch {
      throw new LocalPriceError(
        `"${item.unitPrice}" is not a price. Use digits with up to 2 decimals.`,
      );
    }
    const cents = localToUsdCents(local, price, decimals);
    if (cents === 0n && local > 0n)
      throw new LocalPriceError(
        `${item.description || "A line"} comes to less than one US cent.`,
      );
    localTotal += local * BigInt(Math.max(0, Math.trunc(item.quantity)));
    return { ...item, unitPrice: toDecimal(cents) };
  });
  return { items: converted, amountLocal: toDecimal(localTotal) };
}

export async function createLocalPricedInvoice(
  owner: string,
  input: z.infer<typeof localInvoiceInput>,
) {
  const q = await quote(input.pricedIn);
  const { items, amountLocal } = convertLines(
    input.invoice.items,
    q.price,
    q.decimals,
  );
  const parsed = invoiceInput.safeParse({
    ...input.invoice,
    items,
    currency: "USD",
  });
  if (!parsed.success)
    throw new LocalPriceError(
      parsed.error.issues[0]?.message ??
        "That invoice is not valid once converted.",
    );
  return createInvoice(owner, {
    ...parsed.data,
    fx: {
      currency: q.currency,
      amountLocal,
      price: q.price.toString(),
      decimals: q.decimals,
      timestamp: q.timestamp,
      oracle: q.oracle,
    },
  });
}

/** A preview for the form: what one unit is worth now, and when the rate is from. */
export async function fxRate(currency: (typeof FX_CURRENCIES)[number]) {
  const q = await quote(currency);
  return {
    currency: q.currency,
    price: q.price.toString(),
    decimals: q.decimals,
    timestamp: q.timestamp,
    oracle: q.oracle,
  };
}
