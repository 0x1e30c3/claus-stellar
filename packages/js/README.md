# claus-sdk

The Claus API (checkouts, invoices, payment links, balances, reports and
wallet-signed Stellar moves) and webhook verification, with no dependencies.
Works anywhere `fetch` and Web Crypto exist: Node 18+, Bun, Deno, Workers.

```sh
npm install claus-sdk
```

Published on npm as [`claus-sdk`](https://www.npmjs.com/package/claus-sdk).

MIT licensed. See [`LICENSE`](./LICENSE).

## API version and retries

The SDK sends `Claus-Version: 2026-12-18` on API requests. It accepts an
optional `{ idempotencyKey }` on write methods and forwards it as
<<<<<<< HEAD
`Idempotency-Key`.

On supported `POST /api/v1/*` write routes, Claus stores the first successful
response for that key (scoped to the API key) and replays it for retries with
the same method, path, and payload. Reusing the same key with a different
payload returns a `422 idempotency_key_reused` error. Use a new key for each
logically distinct operation.

Additional API usage and release notes are documented in the repository at
[`docs/sdk.md`](../../docs/sdk.md).

## Take a payment

```ts
import { Claus } from "claus-sdk";

const claus = new Claus({
  apiKey: process.env.CLAUS_SECRET_KEY!, // claus_sk_… — server side only
  baseUrl: "https://pay.example.com",
});

const checkout = await claus.createCheckout(
  {
    amount: "25.00",
    reference: "order_1042",
    description: "Coffee x2",
  },
  { idempotencyKey: "order_1042" }, // safe retries for this logical operation
);

redirect(checkout.url);
```

`amount` is a decimal string and `amount_minor` comes back as integer minor
units, also a string. No amount is ever a float in this library.

## Trust the webhook, not the request

```ts
import { constructEvent, SignatureError } from "claus-sdk";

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

## Errors

```ts
import { ClausError } from "claus-sdk";

try {
  await claus.getCheckout("missing");
} catch (err) {
  if (err instanceof ClausError) {
    // err.status, err.code, err.message, err.requestId, err.details
  }
}
```

## Safe by default

- `baseUrl` must be `https://` (plain http only to `localhost`), and a key
  in the URL is refused, so the key is never sent in the clear.
- The constructor refuses to run in a browser: a secret key in a web page is
  a key anyone can read. Call Claus from your server. (`dangerouslyAllowBrowser`
  exists for private internal tools, and is named for what it is.)
- Make the key with only the scopes you need (`read`, `write`, `move`) and an
  expiry. A missing scope is `ClausError` with `status: 403` and
  `code: "insufficient_scope"`.

## Everything else the API does

```ts
// Checkouts: list by status or your own reference, close an unpaid one.
const open = await claus.listCheckouts({ status: "open", limit: 50 });
await claus.voidCheckout(open.data[0].id);

// Invoices, the same ones the dashboard sends.
const invoice = await claus.createInvoice({
  client_name: "Acme",
  due_date: "2027-01-31",
  items: [{ description: "Design", quantity: 2, unit_price: "60.00" }],
});
invoice.url; // send this to your client

// Payment links: a fixed price, or leave `amount` out to let the payer choose.
const link = await claus.createPaymentLink({ slug: "tips", title: "Tips" });
await claus.updatePaymentLink(link.id, { active: false });

// Webhook endpoint: the secret is returned only by rotate, so store it once.
await claus.setWebhook({ url: "https://yourapp.example/hooks/claus" });
const hook = await claus.getWebhook(); // { url } — never the secret
const { secret } = await claus.rotateWebhookSecret();
await claus.deleteWebhook();

// Balances, from the books and from the contract, and the settlement report.
const { balances } = await claus.getBalances();
const report = await claus.getSettlementReport({ from: "2026-12-01", to: "2026-12-31" });
report.reconciliation.balanced; // true when every posting is accounted for
```

Every list is `{ object: "list", data, has_more }`, and every amount is a
decimal string or integer minor units in a string.

## Moving money: you build it, a wallet signs it

Claus signs nothing, and neither does this library or your API key. A
deposit, a send to another `@username` or a withdrawal is built here and
signed by the wallet the money moves from:

```ts
const tx = await claus.prepareTransaction({
  action: "withdraw",
  target: "merchant_payable", // or "tax_reserve", or "pos:<name>"
  amount: "50.00",
});
// tx.signer is null: your own rail address signs. tx.network_passphrase says where.
const signed_xdr = await yourWallet.sign(tx.xdr, tx.network_passphrase);
const done = await claus.submitTransaction({ action: "withdraw", signed_xdr });
done.url; // the transaction on stellar.expert
```

A `deposit` names the paying wallet as `from` (anyone may top up your pots);
a `send` names the recipient as `to: "@username"` on both calls. A locked
pot refuses until its lock opens, and the error says so (`ClausError`,
`status: 422`).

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
