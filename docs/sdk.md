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

- Checkouts: create, get, list (`limit`, `offset`, `status`, `reference`), void.
- Invoices: create, get, list (`limit`, `offset`, `status`), void.
- Payment links: create, get, list (`limit`, `offset`, `active`), update.
- Webhook management: `getWebhook`, `setWebhook`, `rotateWebhookSecret`, `deleteWebhook`.
- Balances, settlement report, ledger summary, ledger entries (`limit`, `offset`).
- Prepare and submit wallet-signed Stellar transactions.
- Verify signed webhook events using `constructEvent` / `verifyWebhook` (`WebhookEvent` is a discriminated union over `checkout.paid`, `invoice.paid`, and `test`).

The SDK only wraps public Claus REST endpoints. It does not expose dashboard-only tRPC procedures.

## Versioning, retries, and idempotency

Every API call sends `Claus-Version: 2026-12-18`. The server currently supports that version; unsupported explicit versions return HTTP 400.

Write methods accept `{ idempotencyKey, timeoutMs, signal }` and read methods accept `{ timeoutMs, signal }`:

```ts
const claus = new Claus({
  apiKey: process.env.CLAUS_SECRET_KEY!,
  baseUrl: "https://pay.example.com",
  timeoutMs: 10_000,
  maxRetries: 2, // retries GET and idempotent writes on 429 / 5xx / network errors
});

await claus.createCheckout(
  { amount: "25.00", reference: "order_1042" },
  { idempotencyKey: "checkout-order_1042" },
);
```

On supported `POST` / `PUT` / `DELETE` write routes (including checkouts, invoices, payment links, webhook management, and Stellar transaction submission), Claus stores the response for that key (scoped to the API key, method, path, and request payload) and replays it on retries. Reusing the key with a different payload returns HTTP 422 (`idempotency_key_reused`), and concurrent in-flight retries return HTTP 409 (`idempotency_in_progress`). Generate one stable key per logical operation; do not reuse it for a different operation.

When `maxRetries > 0`, the SDK only retries `GET` requests and write requests that include an `idempotencyKey`, so unkeyed writes are never duplicated. Webhook delivery is at-least-once; deduplicate events in the consumer by `event.data.id` or `event.data.reference`.

## Amounts and errors

Use decimal strings for amounts; response minor-unit values are integer strings, not floating-point numbers. API errors throw `ClausError` with `status`, `code`, `message`, `requestId`, and `details`. Webhook signature failures throw `SignatureError`.

## More documentation

- Package reference and examples: [`packages/js/README.md`](../packages/js/README.md)
- API reference: [`docs/api.md`](./api.md)
- Webhook and REST details: [`docs/api.md`](./api.md)
