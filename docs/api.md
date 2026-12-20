# The Claus API

Everything the dashboard does with money you can also do from your own
server, or hand to an AI agent: take payments, send invoices, make payment
links, read balances and the settlement report, and build deposits, sends
and withdrawals for a wallet to sign. Paid in USDC on Stellar.

- **Website widget**: one `<script>` tag, no server code. For tips, donations,
  simple products.
- **REST API** (`/api/v1`): checkouts, invoices, payment links, balances,
  reports and wallet-signed Stellar transactions, with signed webhooks.
- **`claus-sdk`**: the same API as a dependency-free library.
- **For agents**: an Agent Skill in [`skills/claus`](../skills/claus/SKILL.md)
  and `/llms.txt` on every deployment.

| Method and path | What it does |
|---|---|
| `POST /api/v1/checkouts` | Create a checkout for one order |
| `GET /api/v1/checkouts` | List checkouts (`status`, `reference`, `limit`) |
| `GET /api/v1/checkouts/:id` | Read one back |
| `POST /api/v1/checkouts/:id/void` | Close an unpaid checkout |
| `POST /api/v1/invoices` | Create an invoice |
| `GET /api/v1/invoices` | List invoices (`status`, `limit`) |
| `GET /api/v1/invoices/:id` | Read one |
| `POST /api/v1/invoices/:id/void` | Close an unpaid invoice |
| `POST /api/v1/payment_links` | Create a payment link |
| `GET /api/v1/payment_links` | List payment links (`active`, `limit`) |
| `GET /api/v1/payment_links/:id` | Read one |
| `POST /api/v1/payment_links/:id` | Change it, or switch it off and on |
| `GET /api/v1/balances` | Each balance, from the books and from the contract |
| `GET /api/v1/ledger/summary` | This owner's ledger accounts and balances |
| `GET /api/v1/ledger/entries` | This owner's ledger postings (`limit`, `offset`) |
| `GET /api/v1/reports/settlement` | The settlement report for `from`..`to` |
| `POST /api/v1/stellar/transactions` | Build a deposit, send or withdrawal, unsigned |
| `POST /api/v1/stellar/transactions/submit` | Send it once a wallet has signed it |

## How "paid" is known

A checkout becomes `paid` when the payer's USDC payment has been read back
from Stellar and recorded against it, and the `checkout.paid` webhook fires
then, once.

## Website widget

```html
<script src="https://YOUR-CLAUS/embed.js" async
        data-to="@yourname" data-link="coffee"></script>
```

| Attribute | Meaning |
|---|---|
| `data-to` | `@username` to pay (required unless `data-invoice`) |
| `data-link` | one of your payment links (fixed amount, its own address) |
| `data-amount` | suggested amount for open-amount pages |
| `data-invoice` | a public invoice or checkout token, instead of `data-to` |
| `data-mode` | `button` (default, opens a dialog) or `inline` |
| `data-label` | button text |
| `data-theme` | `light` or `dark` |

Several widgets on one page: put the attributes on any element with
`data-claus-pay` and load `embed.js` once.

Events bubble to `document` as `CustomEvent`s:

| Event | When |
|---|---|
| `claus:ready` | the widget loaded |
| `claus:payer-says-paid` | the payer pressed "I've paid" (a claim, not a confirmation) |
| `claus:paid` | an invoice/checkout was confirmed paid (`detail.invoice`) |
| `claus:close` | the dialog closed |

`/embed-demo.html?to=yourname` shows it on a sample shop page.

## Checkout API

Create a key in **Developers → API keys**. Send it as
`Authorization: Bearer claus_sk_…` from your server only.

### Create a checkout

`POST /api/v1/checkouts`

```json
{
  "amount": "25.00",
  "currency": "USD",
  "reference": "order_1042",
  "description": "Coffee x2",
  "customer_name": "Ada",
  "customer_email": "ada@example.com",
  "due_date": "2026-11-01"
}
```

Only `amount` is required, with up to 2 decimals. `currency` is `USD` for
now. Returns `201` with a checkout:

```json
{
  "id": "Q7…",
  "object": "checkout",
  "status": "open",
  "currency": "USD",
  "amount": "25.00",
  "amount_minor": "2500",
  "paid_minor": "0",
  "reference": "order_1042",
  "description": "Coffee x2",
  "url": "https://YOUR-CLAUS/i/…",
  "embed_url": "https://YOUR-CLAUS/embed/i/…",
  "created_at": "2026-10-15T10:00:00.000Z",
  "paid_reported_at": null,
  "rails": ["stellar"],
  "stellar": { "network": "testnet", "contract_id": "CC4NA3IY…LSR2" },
  "payments": []
}
```

Send the buyer to `url`, or show it on your page with the widget
(`data-invoice` = the token at the end of `url`) or an iframe of `embed_url`.

### Get a checkout

`GET /api/v1/checkouts/:id` returns the same object. `status` is `open`,
`partially_paid`, `paid` or `void`. `amount_minor` and `paid_minor` are
integer minor units (cents) of `currency`.

### List and void checkouts

`GET /api/v1/checkouts?status=open&reference=order_1042&limit=20` returns
`{ "object": "list", "data": [checkout, …], "has_more": false }`, newest
first. `limit` is 1 to 100, 20 by default; every list in the API takes it.

### Read the ledger

`GET /api/v1/ledger/summary` returns this key owner's accounts and their
normal-direction balances in integer minor units (`balance_minor` strings).
`GET /api/v1/ledger/entries?limit=20&offset=0` returns the owner's postings,
newest first, with both sides of each transaction. `limit` defaults to 20 and
is capped at 100; `offset` defaults to 0. Each response uses `{ "object":
"list", "data": [...], "has_more": boolean, "limit": n, "offset": n }`.
Both endpoints require the `read` scope. Amounts are strings to preserve
integer precision.

```json
{
  "object": "ledger_summary",
  "currency": "USD",
  "accounts": [
    { "account": "merchant_payable:shop", "kind": "merchant_payable", "owner": "shop", "label": "Yours", "balance_minor": "2500", "currency": "USD" }
  ]
}
```

A ledger-entry row contains `id`, `txn_id`, `kind`, `ref`, `memo`, `account`,
`debit_minor`, `credit_minor`, `currency` and `created_at`.

`POST /api/v1/checkouts/:id/void` closes a checkout nobody has paid and
returns it with `status: "void"`. A paid checkout answers `409`.

### Errors

`{ "error": { "code": "…", "message": "…" } }`, where `message` is a sentence
meant to be shown:

| Status | `code` | When |
|---|---|---|
| `400` | `invalid_request`, `invalid_json`, `invalid_amount` | The request is not one the API accepts |
| `401` | `unauthorized` | Missing, revoked or expired key |
| `403` | `insufficient_scope` | The key was not given the scope this request needs |
| `413` | `too_large` | The body is over 64 KiB |
| `404` | `not_found` | No such object **for this key's account** |
| `409` | `conflict` | A number or slug already taken, or the object is already closed |
| `409` | `rail_off` | USDC on Stellar is not turned on for this account |
| `422` | `refused` | Understood and refused: a wallet without USDC, a locked pot, a pot the contract does not hold |
| `202` | `pending` | The transaction was sent and is not confirmed yet; ask again |
| `429` | `rate_limited` | Over a limit (see Security); `Retry-After` says when to come back |

## Invoices

`POST /api/v1/invoices`

```json
{
  "number": "INV-014",
  "client_name": "Acme",
  "client_email": "billing@acme.example",
  "due_date": "2027-01-31",
  "notes": "Thanks!",
  "recurrence": "none",
  "items": [
    { "description": "Design", "quantity": 2, "unit_price": "60.00" },
    { "description": "Revisions", "quantity": 1, "unit_price": "15.50" }
  ]
}
```

`client_name`, `due_date` and `items` are required; `number` is made up when
left out and must be unique per account (`409` otherwise). `recurrence` is
`none`, `weekly` or `monthly`. Returns `201`:

```json
{
  "id": "…", "object": "invoice", "number": "INV-014", "status": "open",
  "client_name": "Acme", "currency": "USD",
  "amount": "135.50", "amount_minor": "13550", "paid_minor": "0",
  "due_date": "2027-01-31", "recurrence": "none", "notes": "Thanks!",
  "items": [{ "description": "Design", "quantity": 2, "unit_price": "60.00" }, "…"],
  "url": "https://YOUR-CLAUS/i/…",
  "created_at": "…", "paid_reported_at": null
}
```

Send your client `url`. `GET /api/v1/invoices`, `GET /api/v1/invoices/:id`
and `POST /api/v1/invoices/:id/void` work as they do for checkouts. A
checkout is not an invoice: each id is found only under its own path.

## Payment links

`POST /api/v1/payment_links` with `{ "slug": "logo-design", "title": "Logo
design", "description": "…", "amount": "40.00" }`. Leave `amount` out and the
payer chooses. The slug is lowercase letters, numbers and single hyphens,
unique per account. Returns `201`:

```json
{
  "id": "…", "object": "payment_link", "slug": "logo-design",
  "title": "Logo design", "description": null,
  "amount": "40.00", "amount_minor": "4000", "currency": "USD",
  "active": true, "url": "https://YOUR-CLAUS/pay/yourname/logo-design",
  "created_at": "…"
}
```

`POST /api/v1/payment_links/:id` with any of `title`, `description`,
`amount` (or `null` for payer chooses) and `active` changes it; `active:
false` switches it off without losing it.

## Balances and reports

`GET /api/v1/balances`

```json
{
  "object": "balances",
  "currency": "USD",
  "stellar": { "network": "testnet", "address": "GCUJ…YO3X" },
  "balances": [
    { "target": "tax_reserve", "label": "Tax reserve", "books_minor": "500", "chain_minor": "500", "lock": null },
    { "target": "pos:emergency", "label": "emergency", "books_minor": "250", "chain_minor": "250",
      "lock": { "until": "2027-03-01T00:00:00.000Z", "goal_minor": "50000", "open": false } },
    { "target": "merchant_payable", "label": "Yours", "books_minor": "1750", "chain_minor": "1750", "lock": null }
  ]
}
```

Each balance twice, as the books hold it and as the contract does, because a
balance you cannot check against its source is a claim. Before USDC is on,
`stellar` and every `chain_minor` are `null`.

`GET /api/v1/reports/settlement?from=2026-12-01&to=2026-12-31` returns the
report the dashboard, the CSV and the PDF render: `days[]` and `totals` with
`taken_minor`, `deposited_minor`, `transfers_minor`, `fees_minor`,
`refunded_minor`, `set_aside_minor`, `yours_minor`, `paid_out_minor`,
`simulated_out_minor` and `platform_minor`, then `reconciliation` with
`cash_movement_minor`, `expected_minor`, `difference_minor` and `balanced`.

## Moving money: built here, signed by a wallet

Claus signs nothing, and neither does an API key. Moving USDC is two calls
with a signature in between, made by the wallet the money moves from:

1. `POST /api/v1/stellar/transactions` builds it, unsigned:

   | `action` | Body | Who signs |
   |---|---|---|
   | `deposit` | `target`, `amount`, `from` (any G-address) | the `from` wallet; not split, all of it lands in `target` |
   | `send` | `target`, `amount`, `to` (`@username`) | your rail address; moves inside the contract to their balance |
   | `withdraw` | `target`, `amount`, `to` (optional G-address) | your rail address; to your own wallet by default |

   `target` is `merchant_payable`, `tax_reserve` or `pos:<name>`. A locked pot
   cannot be sent or withdrawn from until its lock opens. The answer is
   `{ "object": "stellar_transaction", "status": "unsigned", "network",
   "network_passphrase", "signer", "xdr" }`.
   It also carries `summary`, one sentence built from the same values as the
   transaction ("Withdraw 50.00 USDC from your balance to your own wallet."),
   to show the person before they sign.
2. Sign `xdr` with that wallet (Freighter, a hardware wallet, or your own
   signer holding the key, never Claus).
3. `POST /api/v1/stellar/transactions/submit` with `{ "action", "signed_xdr" }`
   (and `to` again for a `send`). It is checked to be exactly that kind of
   move for this account before it is sent, and the books follow the
   contract's own event. Returns `{ "status": "confirmed", "hash", "url" }`.

An agent that holds an API key can therefore *prepare* a withdrawal but can
never *make* one: the signature is the owner's. Through the API a withdrawal
may only go to the owner's own wallet or to an address a release was already
**paid** to (`422` otherwise), checked when it is built and again when it is
submitted: the first payment to someone new is made in the dashboard, by a
person who can see it.

## Security

What keeps a key safe to hand to an integration or an agent:

- **Scopes.** A key is made with any of `read` (every `GET`), `write`
  (creating, changing and voiding checkouts, invoices and links) and `move`
  (`/api/v1/stellar/*`). The scope a request needs comes from its method and
  path, so no route can forget to ask. Keys made before scopes existed have
  `read` and `write`. A key cannot be widened; make another.
- **Expiry.** 30 days, 90 days, a year, or until revoked. An expired key is
  refused exactly as a revoked one is.
- **Stored as a hash.** The secret is shown once and kept as SHA-256,
  compared in constant time.
- **Limits.** 120 requests a minute per key, of which at most 10 may be
  money moves; 30 failed authentications from one address make that address
  wait 10 minutes; bodies over 64 KiB are refused before they are parsed.
- **Answers are not cached.** Every response carries `Cache-Control: no-store`
  and `X-Content-Type-Options: nosniff`.
- **An audit trail.** Every request that changes something, and every one
  refused after authentication, is written to the owner's audit log under
  the key that made it (method, path, status, and for a money move its
  action, target, amount and counterparty). Bodies are not stored, because
  they may hold a client's details.
- **Nobody signs but the wallet.** Claus, the API and the SDK hold no wallet
  key; see above.

The SDK and the skill's CLI refuse a `baseUrl` that is not `https://` (plain
http only to localhost) and a key in the URL, and the SDK refuses to run in
a browser unless told `dangerouslyAllowBrowser`, because a secret key in a
web page is a key anyone can read.

## API versioning and idempotency

Send `Claus-Version: 2026-12-18` on requests. The API currently serves that
version.

For `POST` write requests, you can send an `Idempotency-Key` header (1–255
visible ASCII characters). When a key is provided, Claus stores the first
successful response for that API key + key + method + path + request payload,
and replays it for retries with the same payload. Reusing the same key with a
different payload returns `422` with code `idempotency_key_reused`.

Use a fresh idempotency key for each logically distinct operation (for
example, one checkout create attempt). This makes retries safe when a network
error leaves you unsure whether Claus received the request.

## Stellar rail

Claus is paid in USDC on Stellar, and only that. A merchant turns it on
from the dashboard (*USDC on Stellar* → **Turn on USDC**, which signs their
split rules onto the `claus_router` Soroban contract). The hosted page at
`url` and the widget then offer **Pay with USDC**: the payer signs one
transaction in their own wallet, and the same webhook fires when it is paid.
Until the merchant has turned it on, the page says they do not take payments
yet and `rails` is empty.

What the checkout adds:

- `rails` — `["stellar"]` once this merchant takes USDC, `[]` until then.
- `stellar` — `{ network, contract_id }` when the rail is on, else `null`.
- `payments` — each captured payment, newest first:
  `{ rail, reference, amount_minor, tx_hash }`. For a Stellar payment,
  `rail` is `"stellar"` and `tx_hash` is the transaction that paid it, which
  anyone can check on a block explorer; the split it made (tax, pots, the
  platform fee) is in that transaction's `paid` event.

```sh
curl -s https://YOUR-CLAUS/api/v1/checkouts/Q7… \
  -H "Authorization: Bearer $CLAUS_KEY" | jq '{status, rails, payments}'
```

```json
{
  "status": "paid",
  "rails": ["stellar"],
  "payments": [
    {
      "rail": "stellar",
      "reference": "stellar:c7aeb0bc…8d8e",
      "amount_minor": "2500",
      "tx_hash": "c7aeb0bc…8d8e"
    }
  ]
}
```

`checkout.paid` carries the same object as `data`, so a webhook handler can
read `data.payments[0].rail` and `tx_hash` without a second request. USDC is
priced 1:1 with USD, so `amount_minor` is cents on both rails.

The payer-facing routes the hosted page uses
(`/api/payments/stellar/{orders,submit,confirm}`) are public and need no
key, but they are not an integration surface: they return a transaction for
the payer's own wallet to sign and accept only that exact transaction back.

## Webhooks

Set an endpoint in **Developers → Webhook** (`https://`; `http://localhost`
works in development). Events are POSTed as JSON:

```json
{
  "id": "evt_…",
  "type": "checkout.paid",
  "created": 1792000000,
  "data": { "id": "Q7…", "object": "checkout", "status": "paid", "reference": "order_1042", "…": "…" }
}
```

Types: `checkout.paid` (API checkouts), `invoice.paid` (dashboard invoices)
and `test`. A failed delivery is retried twice (after 2 s and 8 s); the last
20 deliveries are listed in the dashboard.

Every request has a `Claus-Signature: t=<unix seconds>,v1=<hex>` header, where
`v1 = HMAC-SHA256(secret, "<t>.<raw body>")`. Verify it before trusting the
event, and reject timestamps more than 5 minutes old:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

function verify(secret, rawBody, header) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return v1?.length === expected.length &&
    timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
}
```

Treat events as at-least-once: use `data.id` or `data.reference` to ignore
duplicates.

The webhook endpoint can also be managed from your server:

| Method and path | What it does |
|---|---|
| `GET /api/v1/webhook` | Read the endpoint URL (never the secret) |
| `PUT /api/v1/webhook` | Set or replace the endpoint: `{ "url": "https://…" }` |
| `POST /api/v1/webhook/rotate` | Rotate the signing secret; the new secret is returned once |
| `DELETE /api/v1/webhook` | Remove the endpoint |

These routes use the normal `read`/`write` scopes and accept `Idempotency-Key`
for safe retries.

## The library

`claus-sdk` (in `packages/js`) is the whole API above with the mistakes
taken out: no dependencies, amounts never floats, and `constructEvent`
*throws* rather than returning null, because the one error worth preventing
is acting on an event nobody verified.

```ts
import { Claus, constructEvent } from "claus-sdk";

const claus = new Claus({ apiKey: process.env.CLAUS_SECRET_KEY!, baseUrl });
const checkout = await claus.createCheckout({ amount: "25.00", reference: "order_1042" });

// …and in your webhook route, with the raw body, not a parsed object:
const event = await constructEvent(secret, raw, request.headers.get("claus-signature"));
```

Its tests verify a signature produced by *this server's* own signer, and
`web/test/sdkEndToEnd.test.ts` drives every method against the real route
handlers and a real Postgres, so the two cannot drift apart.
`packages/js/README.md` has the rest.
