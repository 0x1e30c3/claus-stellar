# Claus JavaScript SDK

Published on npm as [`claus-sdk@0.2.0`](https://www.npmjs.com/package/claus-sdk). Install:

```sh
npm install claus-sdk
```

Use it from a server-side Node.js 18+ app. The package is dependency-free, ESM, and MIT-licensed.

```ts
import { Claus } from "claus-sdk";

const claus = new Claus({
  apiKey: process.env.CLAUS_API_KEY!,
  baseUrl: "https://pay.example.com",
});

const checkout = await claus.createCheckout({
  amount: "25.00",
  reference: "order_1042",
});
console.log(checkout.url);
```

Keep the secret API key on the server. Never put it in browser code or a public URL. Use a dedicated key with only the required `read`, `write`, or `move` scope and an expiry.

## Current surface

- Checkouts: create, get, list, void.
- Invoices: create, get, list, void.
- Payment links: create, get, list, update.
- Balances, settlement report, ledger summary, ledger entries.
- Prepare and submit wallet-signed Stellar transactions.
- Verify signed webhook events using `constructEvent`.

The SDK only wraps public Claus REST endpoints. It does not expose dashboard-only tRPC procedures.

## Versioning and idempotency

Every API call sends `Claus-Version: 2026-12-18`. The server currently supports that version; unsupported explicit versions return HTTP 400.

Write methods accept an optional second options argument:

```ts
await claus.createCheckout(
  { amount: "25.00", reference: "order_1042" },
  { idempotencyKey: "checkout-order_1042" },
);
```

Server-side idempotency currently covers create requests to invoices, payment links, and checkouts. A repeat using the same API key, key, method, path, and equivalent validated request replays the original HTTP status and JSON body. Reusing the key with a different request returns HTTP 422 (`idempotency_key_reused`). Generate one stable key per logical operation; do not reuse it for a different operation.

This guarantee does **not** cover void/update methods or Stellar transaction submission. Stellar has an external-chain crash/reconciliation boundary and must not be treated as exactly-once by a database idempotency key. Webhook delivery is at-least-once; deduplicate events in the consumer by `event.data.id` or the business reference.

## Amounts and errors

Use decimal strings for amounts; response minor-unit values are integer strings, not floating-point numbers. API errors throw `ClausError` with `status`, `code`, and a safe message. Webhook signature failures throw `SignatureError`.

## More documentation

- Package reference and examples: [`packages/js/README.md`](../packages/js/README.md)
- API reference: [`docs/api.md`](./api.md)
- Webhook and REST details: [`docs/api.md`](./api.md)
