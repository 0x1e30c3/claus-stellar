# @claus/js

The Claus checkout API and webhook verification, with no dependencies.
Works anywhere `fetch` and Web Crypto exist: Node 18+, Bun, Deno, Workers.

```sh
pnpm add @claus/js
```

Not on npm yet: until it is, build it from this repository
(`pnpm build:sdk`, output in `packages/js/dist`) and depend on that folder.

## Take a payment

```ts
import { Claus } from "@claus/js";

const claus = new Claus({
  apiKey: process.env.CLAUS_SECRET_KEY!, // claus_sk_… — server side only
  baseUrl: "https://pay.example.com",
});

const checkout = await claus.createCheckout({
  amount: "25.00",
  reference: "order_1042",
  description: "Coffee x2",
});

redirect(checkout.url);
```

`amount` is a decimal string and `amount_minor` comes back as integer minor
units, also a string. No amount is ever a float in this library.

## Trust the webhook, not the request

```ts
import { constructEvent, SignatureError } from "@claus/js";

export async function POST(request: Request) {
  const raw = await request.text(); // the raw bytes, not a parsed object
  try {
    const event = await constructEvent(
      process.env.CLAUS_WEBHOOK_SECRET!,
      raw,
      request.headers.get("claus-signature"),
    );
    if (event.type === "checkout.paid") await fulfil(event.data.reference);
  } catch (error) {
    if (error instanceof SignatureError) return new Response(null, { status: 400 });
    throw error;
  }
  return new Response(null, { status: 204 });
}
```

`constructEvent` throws rather than returning null: the mistake worth
preventing is acting on an event nobody verified. Deliveries are
at-least-once, so use `data.id` or your own `reference` to ignore repeats.

## Reading one back

```ts
const latest = await claus.getCheckout(checkout.id);
latest.status; // "open" | "partially_paid" | "paid" | "void"
```

The checkout is the authority on whether something is paid — a webhook you
missed does not change what it says.

## USDC on Stellar

A merchant who has turned on the Stellar rail is paid in USDC through the
`claus_router` Soroban contract, which divides each payment on arrival. The
checkout says so, and the hosted page at `url` is where the buyer signs that
USDC payment in their own wallet, with nothing to change on your side:

```ts
latest.rails; // ["stellar"] once the merchant takes USDC
latest.stellar; // { network: "testnet", contract_id: "CC4N…LSR2" }
for (const p of latest.payments)
  if (p.tx_hash) console.log(stellarExplorerUrl(p.tx_hash, latest.stellar?.network));
```

`stellarExplorerUrl` is a plain string helper: this package still has no
dependencies, and no Stellar SDK.
