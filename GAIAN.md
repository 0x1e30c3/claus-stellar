# GAIAN.md: a real Gaian off-ramp for Claus

> The plan for replacing the **simulated** Gaian off-ramp with Gaian's live
> API on Stellar. It was written 2026-12-12 from Gaian's v2 docs
> (developer.gaian.network), read the same day; the facts and their sources
> are in §2.
>
> **[VERIFY]** marks what the docs do not settle. Settle each one with the
> sandbox, write the answer here, and never guess a value.
>
> Follow `CLAUDE.md` for everything else: router → service → schema → errors,
> pure logic in `features/`, flat tests in `web/test/`, commits in Indonesian.

---

## 0. What changes, in one paragraph

Today `gaian.service.ts` writes a `payouts` row with status `simulated`. No
money moves, and every screen says so. After this plan, an owner whose
Gaian KYC is approved can **pay a local QR code** (VietQR, and whatever
other markets Gaian opens) with USDC from their own Stellar wallet. Gaian
pays the recipient in local currency, and Claus follows the order until it
settles.

The server still signs nothing:
- Gaian returns an **unsigned** XDR.
- Claus checks that it is exactly the payment that was quoted.
- The owner's wallet signs it.

The simulated path stays as a fallback when there are no keys.

## 0.1 The final concept (decided with the owner, 2026-12-12)

**Claus is the bridge from digital dollars to local money.** Customers anywhere
pay in USDC on Stellar; the contract splits it into pots; and when the owner
wants local money, Gaian turns USDC into pesos, reais or dong in a bank account
or e-wallet. That is the remittance story the Payments & Remittances track asks for.

```
Customer ──USDC──▶ claus_router (split into pots) ──▶ owner's wallet ──▶ Gaian ──▶ local currency, recipient's account
   [receiving: Stellar, unchanged]                     [paying out: Gaian, optional]
```

What it is and is not:
- **Gaian is only for money going out**, and only when the owner chooses it.
  Payment links, @username, invoices, checkout, storefronts, the widget,
  splits, the ledger, pots, savings, send, deposit, refund and Swap are
  all unchanged. A payer never meets Gaian or its KYC.
- **One direction: USDC → local currency.** Gaian has no on-ramp. Local
  money is never held in Claus; it lands in the recipient's account.
- **Corridors come from the API, never a hard-coded list.** The docs name
  VN, PH, BR, AR, PE and BO as live. Rupiah is not promised. The sandbox demo
  is VietQR.

### Where it lives in the app

| Place | What |
|---|---|
| **Withdraw** (Stellar panel) | One door with two destinations: **To my wallet** (exists) and **To a bank or e-wallet** (Gaian). The second replaces the "To a bank (simulated)" button. It runs the first when the pots hold the money: withdraw to the wallet, then pay Gaian. |
| **Markets** | A fourth panel, **Cash out, via Gaian**: one row per corridor the API returns, showing local currency per 1 USDC. Beside it is Reflector's market rate and the gap, where the oracle has that currency; otherwise it says there is nothing to compare with. The rates are labelled indicative. It needs no KYC. A row opens Withdraw for that country. |
| **Settings** | A **Gaian** section: identity status, each market's status in words, and "continue verification". |
| **Notifications** | One message when an order completes, fails or expires. |
| **CSV export** | Gaian orders as their own rows. They are not ledger entries. |
| **Docs → Balance** | "Cash out (simulated)" becomes the real guide, with its limits. |

Scope, in order:
1. **Core:** pay a QR (§4), parse first, KYC and market status, a limits
   pre-flight ("you can still send $X"), order history and status, and
   webhook + poll.
2. **Cheap add-ons:**
   - **Pay with XLM** (`sourceAsset: "XLM"`), with `checkOrder` taught the
     one path-payment shape;
   - the **Markets rates panel**.
3. **Later:** saved recipients, direct bank transfer (production only),
   the Payer agent paying a QR through the Guardian, an `/api/v1`
   prepare-only endpoint, and scheduled payouts.
4. **Not for Claus:**
   - **cards**, which have no Stellar;
   - **prefund**, which would make Claus front and hold users' money;
   - **shared-KYC import**, which needs a Didit partnership.

### Privacy rules (part of the build, each with a test)

- **KYC is Gaian's hosted flow.** Claus never sees an identity document.
- **The `user.status.updated` webhook carries name, birth date and ID
  number.** Claus keeps the status and drops the rest: not stored, not
  logged, not audited. `gaianWebhook.test.ts` asserts that no
  personal field reaches the database or the audit log.
- **Claus stores only** Gaian's user id, the per-market status, and the
  order: amounts, rate, and the beneficiary name the QR itself carries.
- **Deleting a Claus account deletes its Gaian link rows.**
- **Settings and docs say plainly what is public.** A Stellar payment's
  amount and addresses are visible to anyone. Client names, invoice items
  and identity data never go on chain.
- **Hiding amounts on chain is out of scope.** Gaian needs plain USDC and
  the ledger reads amounts from the chain. It is research for later, not a
  promise.

The whole of this waits on phase 0 (§3): the sandbox must serve Stellar and
sandbox KYC must be passable. If either fails, the button stays "simulated" and
the README says how far the integration got.

## 1. Read this first: the product is "pay a QR", not "withdraw to a bank"

Three findings from the docs:

1. **The quote is built from a QR code.** `POST /api/v2/quote` *requires*
   `qrString`. The bank-account route (`quote-direct`, bank list, account
   verify) is **production only, not available on sandbox**. So the flow we
   can build and show on sandbox is "pay this QR with USDC".
2. **Indonesia is uncertain.**
   - `supported-countries` lists ID/IDR.
   - The exchange-rate page lists the live corridors as VN, PH, BR, AR, PE
     and BO, with **no ID**.
   - QRIS is not mentioned anywhere.
   - The only sandbox test data is one Vietnamese VietQR string.
   - So the demo is a **VietQR payment**. Indonesia is a [VERIFY], not a
     promise.
3. **Every quote needs a KYC'd Gaian user.** A user who is not eligible for
   the corridor gets `403 USER_NOT_ELIGIBLE`. KYC is a hosted (Didit) flow, so
   it cannot be skipped and we cannot fake it.

The screen copy follows from this:
- It says "Pay a QR code" and names the countries the API reports as
  approved.
- It does not say "withdraw to your bank".

## 2. Facts (Gaian v2 docs, read 2026-12-12)

| Topic | Fact | Source |
|---|---|---|
| Hosts | sandbox `https://sandbox.gaian.network`, production `https://api.gaian.network` | v2 intro |
| Auth | Headers are `X-Gaian-Key`, `X-Gaian-Timestamp` (unix **seconds**) and `X-Gaian-Signature`. The signature is `base64url(HMAC_SHA256(secret, apiKey + METHOD + path + query + body + timestamp))`. **Keep the `=` padding.** `body` is canonical JSON with **top-level keys sorted** and no spaces; send the exact bytes that were signed. | v2/authentication |
| Stellar | `chainId` **148**, "settles in USDC only", `tokenAddress` = `code:issuer`, `fromAddress` = the payer's `G…` | payments/quote |
| Quote | Required: `qrString`, `amount` (> 0, fiat), `chainId`, `settlementCurrency`. Identity: exactly one of `userId`, `email`, `walletAddress`. Response: `quoteId`, `fiatAmount`/`fiatCurrency`, `settlementAmount`, `exchangeRate`, `protocolFeeUsd`, `minimumFeeUsd`, `tenantFeeUsd`, `settlementBaseUsd`, `qrInfo` (beneficiary, bank) and `expiresAt`. **Valid for 120 seconds, and single use.** | payments/quote |
| Order | Request: `{quoteId, sourceAsset?: "USDC" \| "XLM"}`. Response: `orderId`, `depositAddress`, `encodedTransaction` (**unsigned base64 XDR**), `memo` (already set as `MEMO_TEXT`, **must not change**), `settlementAmount`, `settlementAmountBaseUnits`, `tokenAddress`, `expiresAt`. A transaction that lands after `expiresAt` fails with `tx_too_late`. | payments/place-order |
| Verify | `POST /orders/{id}/verify {transactionHash}` answers **HTTP 200 even when verification fails**: branch on `data.status`. `0` pending means resubmit the same hash; `1` verified; `2` failed (`reasonCode`, e.g. `ORDER_EXPIRED`). | payments/verify-order |
| Status | `0` pending, `1` awaiting_deposit, `2` payment_received, `3` queued, `4` processing, then the terminal states `10` completed, `20` failed, `21` cancelled, `22` expired; `99` unknown | payments/order-status |
| Webhooks | `order.status.updated` and `user.status.updated`. The signature is `X-Gaian-Signature: sha256=<hex HMAC(secret, "{timestamp}.{raw body}")>`. Gaian also sends `X-Gaian-Delivery`, which we dedupe on, and retries at 1 min, 5 min, 30 min, 2 h and 24 h. | guides/webhooks |
| Users | `POST /api/v2/users` returns `userId`. `POST /users/{id}/kyc-url {callbackUrl?}` returns a hosted KYC `url`. `GET /users/{id}/markets` gives each market's status: APPROVED, PENDING, NOT_STARTED or REJECTED. | users/register, kyc/generate-link, guides/kyc-status |
| Limits | `GET /api/v2/limits/user?userId&country` returns `canTransact`, `maxNextTransactionUsd` and `dailyRemainingUsd`. It creates nothing. | payments/user-limits |

### 2.1 What reading the whole of it settled (2026-12-12)

The whole docs set was read: guides, every API reference page, both SDKs,
self-serve, legal, and the OpenAPI specs `openapi-{payments,user,webhook}-v2.json`.

- **Two products, and only one speaks Stellar.**
  - **QR payments** take `chainId 148`.
  - **Cards** list Ethereum, BSC, Solana, Polygon and Base. In sandbox,
    cards take only USDC on Ethereum Sepolia, so they are **out of scope**.
- **We do not need Create Wallet.** Its `chain` field is free text with no
  Stellar example. `fromAddress` on the quote "replaces the wallet linked to
  the user" and is documented for Stellar `G…`. We send that instead.
- **Prefund exists and is not for us.** It settles from the tenant's own
  balance, so Claus would be the one paying Gaian. We use the on-chain flow,
  where the owner's wallet pays.
- **The quote is kept until verify consumes it.** That is Place Order's own
  wording. The 120 s is the window for *placing*. The transaction's own
  time bound (`expiresAt` on the order) is the window for *paying*.
- **Two error shapes.**
  - Payment endpoints answer `{success:false, error:{code, message, details}}`.
  - User, KYC and wallet endpoints answer a flat `{message}`.
  - The gateway answers `{message}` on 401/403/429.
  - `gaian.client.ts` normalises all three. Codes worth their own sentence:
    `USER_NOT_ELIGIBLE`, `ERR_KYC_REQUIRED`, `CONFLICT` (quote used or
    expired), `ERR_DAILY_LIMIT_EXCEEDED`, `ERR_SPEND_LIMIT_EXCEEDED`,
    `ERR_TENANT_NON_KYB_LIMIT_EXCEEDED`, `ERR_USER_RATE_LIMIT_EXCEEDED`,
    `ERR_AMOUNT_BELOW_MIN`/`ABOVE_MAX`, `DESTINATION_NOT_AVAILABLE`,
    `PROVIDER_UNAVAILABLE` and `RATE_UNAVAILABLE`.
- **Limits that will be met in a demo.**
  - A non-KYB tenant has a lifetime spend cap of **USD 4,000**.
  - Velocity limits allow N orders per window; the example is 4 per 60 s.
  - The limits pre-flight reports both, and `canTransact` already folds
    them together.
- **Market gating is two calls, not one.**
  - Pay only when `markets[country].status === "APPROVED"`.
  - `GET /users/{id}/markets/requirements` lists the KYC fields still
    missing per market.
  - `NOT_STARTED` together with `action: contact_support` means Gaian has
    not provisioned that market for the user. The user cannot fix it, and
    the screen must say so rather than send them to KYC again.
- **Parse QR needs no identity in Vietnam or the Philippines.** It returns
  the full details there. In Indonesia it returns **no recipient name**
  without an identity. So step 2 of the screen works before KYC for a
  VietQR.
- **Exchange rates are indicative only.**
  - `GET /api/v2/exchange-rate` is read-only, with a 30 s cache.
  - It lists the live corridors as **VN, PH, BR, AR, PE, BO**: no ID, and a
    BO that `supported-countries` does not have. The docs call the
    endpoint's answer authoritative, so the screen renders what it returns.
  - It is for display only. The quote is the only binding number.
- **Webhooks need an `https://` URL**, so they wait for a deployed build.
  Locally, polling is the only path, and the plan already treats the
  webhook as the part to cut.
- **Refunds are not a crypto flow.** The refund policy covers *fees*
  (duplicates, outages, regulatory reversals), by email, within 30 days.
  Nothing documents what happens to USDC sent for an order whose settlement
  then fails. The screen says this before the payment is signed.
- **There is an official Node SDK** (`@gaian-network/sdk`). We still write
  our own client:
  - its chain constants stop at Solana;
  - the signing recipe is 15 lines;
  - the rest of this repo calls outside services through one small file
    each.
  
  `scripts/gaian-probe.mjs` already implements the recipe, without
  dependencies.
- **Two sandbox gaps remain.** No sandbox test users are documented, and
  whether hosted KYC (Didit) can pass in sandbox is not stated. Phase 0 has
  to find out, because a quote is impossible without an approved user.

### 2.2 Phase 0, step 1: `rate` (2026-12-12, sandbox)

- **The signing recipe is right.** `GET /api/v2/exchange-rate` answered `200`.
- **`X-Request-ID` is required, not optional.** The docs list it as optional.
  Without it the sandbox gateway answers
  `400 {"message":"missing required header: X-Request-ID"}`. The client sends
  a fresh UUID on every call.
- **The sandbox quotes nine corridors**, more than the docs' list of live
  corridors:

  | Country | Currency | Rate per 1 USDC |
  |---|---|---|
  | VN | VND | 25 805.0000 |
  | PH | PHP | 63.5840 |
  | BR | BRL | 5.3500 |
  | TH | THB | 33.7700 |
  | ID | IDR | 18 158.0147 |
  | AR | ARS | 1 537.9999 |
  | PE | PEN | 3.4500 |
  | BO | BOB | 11.8600 |
  | CO | COP | 3 142.9996 |

  **IDR is quoted.** That is a rate, not proof that an Indonesian QR can be
  paid. It stays a [VERIFY] until a quote succeeds. VN is on route 4, PH on
  route 7, and every other corridor on route 5.

### 2.3 Phase 0, step 2: `user` and `status` (2026-12-14, sandbox)

One sandbox user was created. Its id is kept only in the gitignored
`web/.gaian-probe.json`. Everything below was read back with GETs.

- **A new user starts empty:** `kycStatus: NOT_STARTED`, all 8 markets
  `NOT_STARTED`, and `QR_PAYMENT` and `CARD_PAYMENT` both `NOT_STARTED`.
- **KYC needs two different amounts of data.**
  - **Profile only.** AR, BR, CO, ID, PE and TH need the 12 required
    profile fields and **no images**. The fields are: first and last name,
    national ID, its type, nationality, occupation, country of residence,
    email, date of birth, address line 1, city and ID expiry date.
  - **Profile plus documents.** **VN** adds issue date, gender, phone, the
    front, back and hold-ID images, and a `kycReport` PDF. **PH** adds the
    same except the issue date.
  - The only sandbox QR is a VietQR, so the demo corridor is the one that
    asks the most.
- **Limits, as the sandbox reports them for this user:**
  - every corridor caps the next transaction at **USD 4,000**, the tenant
    cap, except **ID at USD 559** and **TH at USD 650**;
  - per day: BR allows USD 100,000; ID and TH USD 6,500; the rest USD
    50,000;
  - velocity: 4 orders per 60 s.
- **`limits` reports a tenth country, KH, with `supported: false`.**
  Markets has 8 keys and the rate endpoint has 9 corridors, so the three
  lists differ again. The screen keys everything by country code and
  renders only what `supported` and the rate endpoint agree on.
- **`limits` lists BO, but `markets` does not.** So a Bolivian user's market
  status cannot be read.

Still open, and decided by step 3:
- what a quote answers before KYC;
- whether sandbox KYC can pass, through the hosted link or through
  submitted test data.

### 2.4 Phase 0, step 3: `quote` before KYC (2026-12-14, sandbox)

These calls used a throwaway testnet account, funded by friendbot.

- **`parseQr` on the sandbox VietQR worked with no identity.** It returned
  `200` with:
  - `qrProvider: vietqr`, `bankBin 970407`;
  - `beneficiaryName: TRAN MINH QUANG`;
  - `bankName: Ngân hàng TMCP Kỹ thương Việt Nam` (Techcombank);
  - `amount: null`.

  So the screen asks for the amount in VND.
- **`POST /api/v2/quote` with `chainId 148` was refused on KYC, not on the
  chain.** It answered
  `403 NATIONALITY_REQUIRED "KYC nationality is required to transact"`.
  - The request passed validation with `chainId 148`, `settlementCurrency
    USDC` and a `G…` `fromAddress`. So the sandbox takes the Stellar shape.
  - The first gate is nationality, which is part of KYC.
- **Verdict: go for every part that does not need KYC.** That is the
  client, the pure checks, the Markets rates panel, and parse-first in the
  flow. The order flow itself waits on one approved sandbox user.

### 2.5 Verification, built (2026-12-14, sandbox)

- **An empty JSON object is signed as an empty body.** `POST
  /users/{id}/kyc-url` with `{}`:
  - signed over `"{}"`, it was refused with `401 Signature verification failed`;
  - signed over `""`, it was accepted;
  - with no body at all, it was accepted.

  So `canonicalBody({})` is `""` and the client sends nothing. The docs do
  not say this. It is the case every local, http deployment meets, because
  the callback is sent only over https.
- **The hosted link is Didit's.** `data.url` is
  `https://verify.didit.me/…`. It is a short-lived session, so it is made
  per click and never stored or logged.
- **`GET /users/{id}` answers with personal data** (name, birth date,
  address, ID number, per the spec), so Claus never calls it. Status comes
  from `/users/{id}/markets` alone.
- **What is built:**
  - migration 0021 (`gaian_users`, `gaian_orders`);
  - `ensureGaianUser`: one Gaian user per owner, under an advisory lock;
    tested with three simultaneous clicks;
  - `verification`: markets read fresh, and when Gaian does not answer the
    last reading is shown and said to be old;
  - `verificationLink`;
  - the **Settings → Cash out through Gaian** section.

**Not documented, so each is a [VERIFY]:**
- the Stellar `depositAddress`;
- whether the sandbox serves `chainId 148`;
- sandbox test users;
- how much clock drift the signature timestamp tolerates;
- what happens to a payment that fails after it was sent (refunds);
- minimum and maximum amounts;
- Indonesia and QRIS;
- the response's `status: 0` example label, which contradicts the status
  table. We follow the table.

### 2.6 The order flow, built (2026-12-14)

Everything in §4 is built. What has run live and what has only run against
stubs, stated separately:

- **Live against the sandbox:** signing, rates, creating a user, the hosted
  KYC link, `/markets`, `parseQr` on the sandbox VietQR, and a quote that
  reached `403 NATIONALITY_REQUIRED` with the Stellar shape accepted.
- **Against stubs that follow the OpenAPI (`openapi-payments-v2.json`,
  re-read 2026-12-14):** quote → order → check → sign → submit → verify →
  status, the webhook and the poll. `test/gaianCashOut.test.ts` runs that
  path on a real Postgres with only `fetch` and `rpc.ts` stubbed.
- **Not yet live:** the first order. It needs one sandbox user APPROVED for
  VN, which is the owner's KYC step. When it passes, a VietQR order on
  testnet is the proof, and its hash goes in the checklist below.

Decisions made while building it:

- **Quotes are stored (`gaian_quotes`, migration 0022).** The order is built
  from the stored row, never from what a browser sends back, so the amount
  and recipient the owner saw are what the order is held to. A quote is
  claimed atomically (`used_at`), so two tabs cannot place two orders.
- **The wallet is checked before the quote is spent.** A short wallet is a
  sentence ("move the difference first") and costs nothing; the screen then
  offers the withdrawal from a pot and asks for a fresh price.
- **The XLM ceiling is stored (`send_max_units`).** The signed copy is held
  to the ceiling the owner was shown, not to its own `sendMax`, which would
  let a changed transaction vouch for itself.
- **Gaian's `tokenAddress` must be our USDC.** If the sandbox settles in a
  different testnet USDC from the one `STELLAR_USDC_ISSUER` names, the order
  is refused with a sentence saying so, before anything is signed. That is
  the first thing the live order will tell us.
- **One status rule for the screen, the poll and the webhook:** a terminal
  status (10, 20, 21, 22) is never left, so a late or replayed event cannot
  reopen a finished order. That is also why deliveries need no dedupe table.
- **Webhook:** `POST /api/gaian/webhook`, `sha256=` HMAC over
  `{timestamp}.{raw body}`, refused outside ±5 minutes. Register it with
  `node scripts/gaian-probe.mjs webhook https://<deployment>`: the secret goes
  to the gitignored `.gaian-probe.json`, never to the terminal; copy it into
  `GAIAN_WEBHOOK_SECRET`. `webhook-test` asks Gaian to send a test event.
- **Poll:** `/api/cron/outbox` asks about paid orders that have not ended and
  were last touched over two minutes ago.
- **Email:** one per order when it ends (`cashOut`, on unless turned off).

## 3. Phase 0: the go/no-go probe (needs the owner, about 0.5 day)

Nothing in phases 1–6 starts until this answers.

1. **The owner** signs up at Gaian and creates a **sandbox** API key and
   secret in the Client Admin portal.
   - They go in `web/.env.local` only: `GAIAN_API_URL`, `GAIAN_API_KEY`,
     `GAIAN_API_SECRET` (and later `GAIAN_WEBHOOK_SECRET`).
   - Never paste them into chat or commit them.
2. `web/scripts/gaian-probe.mjs` (no dependencies, like
   `reflector-probe.mjs`):
   - signs a `GET /api/v2/limits/user` and a `POST /api/v2/users`, which
     proves that the signature is right;
   - asks for a quote with the sandbox VietQR, `chainId: 148`,
     `settlementCurrency: "USDC"` and a testnet `fromAddress`;
   - prints what came back, with no secrets.
3. Write the answers into §2:
   - Does the sandbox take 148?
   - What `depositAddress` does a sandbox order return?
   - Which USDC issuer does it expect (Circle's testnet issuer, or another)?
   - Does a sandbox user need KYC, and can a test user pass it?

**If the sandbox does not serve Stellar:**
- Stop.
- Keep `GAIAN_MODE=simulated` and keep the probe.
- Write one honest README paragraph: the live path is specified here, and
  the sandbox has no Stellar route yet.

That is still a better answer than a half-built integration.

## 4. Design

### 4.1 Money and the books

USDC sits in the contract, in the owner's pots, so paying Gaian is **two
signatures**:

1. **Withdraw** `Payable → own wallet`, through the existing
   `prepareWithdraw`/`completeWithdraw`. This is already posted as
   `withdraw:stellar:<hash>`, and the owner's own wallet is a known
   destination, so no Guardian `ask` is needed. This step is skipped when
   the wallet already holds enough USDC.
2. **Pay Gaian**, by signing Gaian's own `encodedTransaction` from the
   wallet.

The ledger is **not** posted for step 2. The money left the books in step 1,
and from then on it is the owner's wallet paying a third party, exactly like
a Swap. The record is the `gaian_orders` row plus the audit log, so
`trialBalance()` and the chain-vs-books reconciliation stay untouched.

We do not send the contract's `withdraw` straight to Gaian's deposit address.
Gaian matches a payment by the `MEMO_TEXT` of a payment it built itself, and
whether it recognises a Soroban `withdraw` carrying that memo is unknown. We
use their transaction rather than guess.

### 4.2 The check before anyone signs (pure, the guard)

`features/gaian/checkOrder.ts` is pure, like `readSignedTrade` in Swap. It
decodes `encodedTransaction` and refuses anything other than this shape:

- the transaction source is the owner's activated wallet, and the quote was
  made with that `fromAddress`;
- it carries exactly one operation:
  - `payment` of USDC (`tokenAddress` = our configured USDC
    `code:issuer`), for exactly `settlementAmountBaseUnits`, to exactly
    `depositAddress`; or
  - when `sourceAsset: "XLM"`, a path payment whose destination asset and
    amount are those same values, and whose `sendMax` is no more than the
    quote plus 1%;
- the memo is `MEMO_TEXT`, equal to the order's `memo`;
- the time bounds end at or before `expiresAt`, and the fee is no more than
  a small cap;
- it is not a fee bump, and no operation has a source of its own.

**The same check runs again on the signed transaction in
`completeGaianOrder`**, before it is submitted, because a wallet signs what
it signs. One sentence per failure. `test/gaianCheck.test.ts` builds each bad
variant with the SDK and asserts that it is refused.

`depositAddress` comes from Gaian, so we cannot "know" it the way the
Guardian knows a paid-before address. What we can hold is that it is the
**same** address on every Stellar order: "all Stellar orders pay into one
shared deposit address".
- Phase 0 records it.
- It is configured as `GAIAN_STELLAR_DEPOSIT` (optional).
- When set, an order naming any other address is refused.

### 4.3 Data (migration 0021)

```
gaian_users   owner (pk, fk) · gaian_user_id · kyc_status · markets jsonb · updated_at
gaian_orders  id · owner · gaian_order_id (unique) · quote jsonb (fiat, rate, fees, beneficiary)
              · settlement_units numeric(20,0) · deposit_address · memo · expires_at
              · status int · status_label · tx_hash (unique, nullable) · reason
              · created_at · updated_at
```

Two rules:
- Money is stored in base units, as strings.
- Gaian's `status` is stored as the integer it sent, with a pure
  `features/gaian/status.ts` that maps it to `terminal`, `ok` and a
  sentence. An unknown code is kept and shown, never coerced.

The `payouts` row with `rail: "gaian"` stays for the simulated mode only.
The live path does not pretend to be a payout, because no money left the
contract in that step.

### 4.4 Server (`server/modules/gaian/`)

Gaian is its own module now, not a corner of `stellar/`.

- **`gaian.client.ts`** is the only file that talks to Gaian:
  - `sign()` and `request()`;
  - canonical JSON;
  - base64url **with** padding;
  - a timeout, and errors mapped to `GaianError` with Gaian's message;
  - no retries on a POST, because placing an order twice is two orders.
- **`gaian.service.ts`**:
  - `ensureUser(owner)` creates the Gaian user once and stores its id
    (`SELECT … FOR UPDATE`, so two tabs cannot make two users);
  - `kycLink(owner)` returns the hosted url, with `callbackUrl` set to
    `/settings?gaian=done`;
  - `markets(owner)` reads the markets and caches them on `gaian_users`;
  - `parseQr(owner, qr)` shows the beneficiary before any money is
    mentioned;
  - `quote(owner, {qr, amount})` calls the limits pre-flight first, so a
    "you can send at most $X today" refusal comes before the quote;
  - `placeOrder(owner, quoteId)` runs the check in §4.2 and stores the row;
  - `completeOrder(owner, orderId, signedXdr)` checks again, then
    `submit`s, then `verify`s. A `0 pending` verify is retried with the
    **same** hash (up to N times, with backoff);
  - `refresh(orderId)` handles `GET /orders/{id}`.
- **`gaian.router.ts`** maps domain errors to sentences (the `speak` pattern).
- **Webhook**: `app/api/gaian/webhook/route.ts`.
  - Verify `sha256=` over the **raw** body, with a constant-time compare.
  - Reject a timestamp more than 5 minutes old.
  - Dedupe on `X-Gaian-Delivery`, via a unique key in `audit_log` or a
    small table.
  - Then update the row and answer 2xx.
- **Fallback poll**: `/api/cron/outbox` refreshes non-terminal orders older
  than two minutes, so a lost webhook cannot leave an order "processing"
  forever.
- **Notifications**: tell the owner once, on reaching `10` (completed) or
  20/21/22 (failed, cancelled, expired).

`GAIAN_MODE` gains its real meaning:
- `live` needs all three keys;
- `simulated` keeps today's behaviour;
- `env.server.ts` refuses `live` without the keys.

### 4.5 Screen

The flow lives under **Withdraw → To a bank or e-wallet** (§0.1), and replaces
the "To a bank (simulated)" button. Its states, in order:

1. **Not set up.** "Verify your identity with Gaian" opens the hosted KYC
   link. Afterwards it shows each market's status from Gaian, in words.
2. **Paste or scan a QR.** Show the beneficiary name and bank from
   `parseQr`. If the QR carries no amount, ask for one in that currency.
3. **Quote.**
   - Show "You pay X USDC", "they receive Y VND", the rate, each fee
     line, and a countdown from `expiresAt` (120 s).
   - Show the Reflector rate beside Gaian's when the currency is one
     `FX_CURRENCIES` covers.
   - The figures are Gaian's, labelled as Gaian's.
4. **Confirm.** If the wallet holds less USDC than the settlement amount,
   step 1 (withdraw) runs first, with its own wallet prompt, and then the
   order is placed. The quote is fetched *after* the withdrawal, so the 120
   seconds are not spent waiting for the first signature.
5. **Track.** Show the status ladder from `status.ts`, the Stellar
   transaction link, and the terminal outcome. An expired quote or order
   says to start again.

The order list sits under it, and the CSV export gains the Gaian rows.

## 5. Phases and estimates

| # | Work | Estimate | Done when |
|---|---|---|---|
| 0 | Probe (§3) | 0.5 d | §2 has the sandbox answers; go or no-go |
| 1 | `gaian.client.ts` + `features/gaian/{checkOrder,status}.ts` + tests | 0.5 d | signature unit-tested (against a probe-verified request), every bad XDR refused |
| 2 | Migration 0021, users + KYC link + markets | 0.5 d | a sandbox user reaches its markets list from the dashboard |
| 3 | Parse → quote → order → sign → submit → verify | 1 d | one sandbox order reaches `verified` with a testnet transaction hash |
| 4 | Webhook + poll + notifications | 0.5 d | a status change arrives both ways; replay and stale timestamp refused |
| 5 | Screen (§4.5) | 0.5–1 d | the whole flow at 390 px and desktop, a11y checked |
| 5b | Add-ons: pay with XLM in `checkOrder`; the Markets "Cash out, via Gaian" panel; Settings section | 0.5 d | XLM order refused unless it is the one path-payment shape; the panel renders the API's corridors and says when a source failed |
| 6 | Docs, `test/gaianLive.test.ts` (`GAIAN_LIVE=1`), README, CLAUDE.md, HACKATHON §3.7 | 0.5 d | everything below ticked |

That is about **4 days** after a "go" from phase 0. Build Your Bridge closes
on 2026-12-20, and the deploy comes first (HACKATHON.md), so the cut order
if time runs short is:

- **5 → minimal**: the quote card and the order status, without the
  Reflector comparison.
- **4 → poll only**, with no webhook.

Phases 1–3 are the integration. Without them there is nothing to claim.

## 6. Tests

- `gaianSign.test.ts`:
  - canonical JSON sorts the top-level keys;
  - padding is kept;
  - the same body bytes are signed and sent;
  - one vector recorded from a request the sandbox accepted in phase 0.
- `gaianCheck.test.ts`: for every variant in §4.2, a real XDR built with the
  SDK is refused with its sentence, and the good one passes.
- `gaianStatus.test.ts`: every documented code, an unknown code, and the
  terminal set.
- `gaianWebhook.test.ts`:
  - a good signature passes;
  - a bad signature, a stale timestamp and a replayed delivery id are
    refused;
  - the raw body, not re-serialised JSON, is what is verified.
- `gaianService.test.ts` (pgTestDb, with `fetch` stubbed at the client):
  - `ensureUser` is idempotent;
  - a `verify` that answers `0` is retried with the same hash;
  - HTTP 200 with `status: 2` is a failure;
  - the ledger is untouched (trial balance 0, no new `ledger_txns`).
- `gaianLive.test.ts` (opt-in, `GAIAN_LIVE=1`): the sandbox round trip with
  a throwaway testnet key, the same way `savingsLive` and `swapLive` work.

## 7. Risks, stated plainly

- **The sandbox may not serve Stellar.** Phase 0 exists for this.
- **KYC is real.** A judge cannot complete it in a minute, so the demo needs
  a pre-verified sandbox user, and the video shows the KYC step, not a
  bypass of it.
- **Gaian holds the money between the deposit and the payout.** Claus can
  show the order's status but cannot reverse it, and refunds are not
  documented. The screen says this before the second signature.
- **Gaian's rate is not ours.** It is shown as Gaian's, with fees itemised.
  Claus adds no fee, and `tenantFeeUsd` is shown as whatever Gaian returns.
- **Indonesia** is not promised until the API reports it APPROVED for a
  user.

## 8. Checklist

- [x] Sandbox key in `.env.local` (owner)
- [x] Phase 0 probe; answers written into §2 (steps 1–3; KYC still open)
- [x] Client + pure checks + tests (2026-12-14):
  - `features/gaian/{sign,status,errors,rates,checkOrder,countries}.ts`;
  - `server/modules/gaian/{gaian.client,gaian.service,gaian.router,gaian.errors}.ts`;
  - `readPayment` in `rpc.ts`;
  - tests `gaian{Sign,Status,Check,Client}`.
  
  The client was called live against the sandbox: 9 corridors, all read.
  `checkOrder` caught a real bug in testing: SDK 17 returns a text memo as
  a `Uint8Array`, so every genuine order would have been refused.
- [x] Markets: "Cash out, via Gaian" panel, with the Reflector gap
- [ ] KYC path for one sandbox user (hosted link, or submitted test data):
      owner's decision
- [x] Migration 0021, users and KYC (Settings section; tests `gaianVerification`, `gaianVerificationPanel`)
- [x] Order flow built: read QR, quote (stored, single use), order, check,
      sign, submit, verify with retry, status (`gaian.orders.ts`,
      `GaianCashOut.tsx`; tests `gaianOrder`, `gaianCashOut`)
- [ ] **One sandbox order `verified`, tx hash recorded here** (waits on KYC)
- [x] Webhook + poll (`/api/gaian/webhook`, `/api/cron/outbox`)
- [ ] Webhook registered on the deployed URL (`gaian-probe.mjs webhook`)
- [ ] Screen at 390 px and desktop (Withdraw, Markets panel, Settings)
- [x] Privacy: webhook PII never stored or logged (test); "what is public" copy
- [x] README, docs (Balance), `CLAUDE.md` updated; `HACKATHON.md` §3.7 still to do
