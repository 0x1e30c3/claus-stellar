# HACKATHON.md — Claus on Stellar (Build Your Bridge)

> The implementation plan for adding a Stellar/Soroban rail to Claus during the
> **Build Your Bridge** hackathon. Read this file, then `CLAUDE.md`, before
> writing code. Facts from official docs are in §3 with sources. **[VERIFY]**
> marks things no doc confirmed. Settle each one with a probe or test and
> record the answer here. Never guess an id, endpoint or function name.
>
> Written 2026-12-08 (kickoff day). Submission deadline **2026-12-20**.

---

## 0. How to use this file

- **Work in priority order.** Finish P0 (§7) end to end on testnet before
  starting anything in P1 or P2. A working P0 is a valid submission. A broken
  P2 is not.
- **Tick boxes as you go** and add the date. Write each new fact (contract id,
  feed coverage, API units) into §3 when you learn it.
- **Follow `CLAUDE.md` for everything else:**
  - module shape: router → service → schema → errors
  - money parsed only in `features/invoices/money.ts`
  - new env vars go in the zod schema **and** `web/.env.example`
  - Biome, flat tests in `web/test/`
  - commit messages in Indonesian
- **The repo is public.** Never commit a secret key, seed phrase or API key.
  The server in P0 needs **no Stellar secret at all** (§5.6).

---

## Status (2026-12-09)

P0, P1 and P2 are implemented and tested. **On 2026-12-09 PayPal was removed
entirely (D12): Claus is now Stellar-only.** Releases are decided through the
Guardian and then signed by the merchant's wallet as a `withdraw`; refunds are
signed `refund` calls. Plan text below that mentions PayPal describes the
state at kickoff and is kept as history. What is left needs a person, a key or
a browser:

- **Click-through on testnet with a real wallet:** activate, pay, withdraw, lock,
  refund. Every path is covered by tests with only the network stubbed, and the
  contract itself was smoke-tested with the CLI. No browser run with Freighter
  yet.
- **`TRUSTLESS_WORK_API_KEY`** from dapp.trustlesswork.com, then one real escrow
  to settle the `trustline` shape (TODO(verify) in `trustless.ts`).
- **Gaian** stays simulated until it lists a Stellar chain.
- **Submission:** Stellar Passport profiles, `git init` + public repo, deployed
  URL with the Stellar env set, demo video (§10), and the questions in §13 for
  the organisers.

Where the code is: `contracts/claus_router/`, `web/src/features/stellar/`
(pure), `web/src/server/modules/stellar/` (rpc, contract, service, router,
reflector, fx, escrow, trustless, gaian), `web/src/app/api/payments/stellar/*`,
`web/src/app/api/cron/stellar`, `web/src/features/payments/stellar/` (wallet,
pay button, escrow), `components/dashboard/screens/StellarPanel.tsx`. Tests are
`web/test/stellar*.test.ts(x)`.

## 1. The event, in brief

| | |
|---|---|
| Organisers | Stellar Chile, Stellar Türkiye, Rise In. Ecosystem support: Trustless Work, Reflector |
| Judges | Stellar Chile, Rise In, SDF, Trustless Work |
| Dates | Build Dec 8–20 · **submit by Dec 20** · judging Dec 21–29 · demo day Dec 30 |
| Main track ($1,100) | Payments & Remittances (our primary) · DeFi & Savings · Open/Builder Tools |
| Side track ($400) | Stellar Payments with Fystack & Gaian. **No published requirements beyond the title** (checked risein.com 2026-12-08) |

**Hard eligibility (a miss disqualifies the team):**
- [ ] every member has a Stellar Passport builder profile with GitHub connected
- [ ] the repo is public
- [ ] the repo is linked on Stellar Passport

**What judges score:** a working demo, a clear README (what it does, how to run
it, **which Stellar tools are used**), and a real problem for real users. Judges
from SDF and Trustless Work will notice real use of Soroban and of partner
tools.

> The registration page says both "Registration: Nov 30 – Dec 7" and
> "Registration closes Dec 9, 2026". Confirm the team is registered.

---

## 2. Decisions already made

| # | Decision | Why |
|---|---|---|
| D1 | Product name **Claus**. Repo URL stays `github.com/maulana-tech/payus-app` until it is deliberately renamed | Renamed 2026-12-08. Rename the GitHub repo **before** linking it on Passport, if at all |
| D2 | ~~Stellar is a **second rail next to PayPal**, not a rewrite~~ — **superseded by D12** | CLAUDE.md rule: a rail goes behind invoices / paymentLinks / checkouts |
| D3 | **Circle testnet USDC** through its SAC. No self-issued test asset | Wallets, Trustless Work and Circle's faucet all recognise it |
| D4 | Payers and merchants use **external wallets** through Stellar Wallets Kit (Freighter etc.). Privy and the passkey stay as the login | Fastest working demo. Smart wallets and Fystack MPC are P2 |
| D5 | **Testnet by default.** The network comes from env | Rule of the event |
| D6 | **Invoices stay denominated in USD cents. USDC is taken at 1 USDC = 1 USD** | `CURRENCIES = ["USD"]` today. Changing the ledger's currency model is not worth the risk in 12 days. State this in the README |
| D7 | **The contract splits in whole cents** (1 cent = 100 000 USDC base units) | The on-chain split then gives exactly the same numbers as `evaluate.ts`, and the ledger mirrors it with no rounding gap (§5.1) |
| D8 | **The split happens on chain; the ledger mirrors the contract's event**, not today's rules | The chain is the truth for amounts. Rules in Postgres and on chain can drift, and the books must follow what actually happened |
| D9 | A merchant **turns the rail on by signing `set_rules` with their own wallet** | `require_auth(merchant)` proves they own the address, so no challenge/response scheme and no admin key are needed |
| D10 | **The merchant withdraws with their own wallet signature** | The Guardian guards agents, not the owner (CLAUDE.md). Agents never hold a Stellar key |
| D11 | Reflector is used **off chain at invoice creation** (P1): the local price is converted to USD and the rate, timestamp and oracle id are stored on the invoice | Simple, auditable, and safe from FX moving while the payer is paying |
| D12 | **Fully Stellar** (2026-12-09): PayPal is removed — routes, webhook, SDK button, env, `paypal_cash`. A release becomes `pending` (Guardian-approved) and is carried out by the merchant's signed `withdraw`; it posts only when the event is read back | The owner's call, to align with the event. The rail already carried every money path; two rails meant two sets of claims to keep true |

---

## 3. Facts sheet (checked 2026-12-08)

### 3.0 Deployed (testnet)

| | |
|---|---|
| `claus_router` | **`CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2`** (deployed 2026-12-09; upgraded 2026-12-11 to tighten-only locks, wasm `3fcd2ef3…767fb3`, tx `628c4730…2f2844`; upgraded again 2026-12-11 with `deposit` and `send`, wasm hash `defb664e…8fa0ce`, 29 205 bytes, tx `14ba4d6f…ee8ac2`. Simulated live after the upgrade: `deposit` into Payable and into the `emergency` pot both emit `deposited`; a deposit into an unknown pot is refused with #20, a `send` to a non-activated address with #1 and to oneself with #21) · https://stellar.expert/explorer/testnet/contract/CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2 |
| Blend pool (Grow) | `TestnetV2` **`CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF`**, USDC reserve `CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU` (index 3, 7 decimals). Probed 2026-12-11: Circle testnet USDC is **not** a reserve, so on testnet Grow lends Blend's test USDC from the wallet. `submit` simulated against the live pool: the encoding is accepted (it fails only on the random account's missing trustline, as it should). Faucet for Blend's test USDC: TODO(verify) |
| admin | `GCS3J6OYLOY4DIG7HRFLTA6E2EBB6TCEWC62V6IDT5PM7OZUHNLFOPZU` (CLI identity `claus-admin`, in `~/.config/stellar`, never in the repo) |
| token | testnet USDC SAC `CBIELTK6…DAMA` |
| smoke test | demo merchant `GCUJDWOE…YO3X` set 20% tax / 10% `emergency`; a $25.00 `pay` split into 50 000 000 / 25 000 000 / 175 000 000 base units ([tx c7aeb0bc…](https://stellar.expert/explorer/testnet/tx/c7aeb0bc1873422caf90bcc18a109497f90f90d7bb64c790819a072049378d8e)); paying `smoke_1` again failed with `Error(Contract, #2)` = `AlreadyPaid`; contract USDC balance = Σ pots; withdrawing Payable sent 17.50 USDC to the merchant ([tx 1cbffcce…](https://stellar.expert/explorer/testnet/tx/1cbffcce854606f04dcc83772f48ad294f557cbc93d7ea843cbdb2154d499c78)) |
| event names | `#[contractevent]` topics are the struct name in snake_case: **`paid`**, **`rules_set`**, **`withdrawn`**, `vault_set`, `platform_withdrawn`. `Paid` has 3 topics: `["paid", payment_id, merchant]` |
| ScVal JSON shapes (CLI) | `Target` is `"Tax"` / `"Payable"` / `"Platform"` / `{"Pot":"emergency"}`; `RuleKind` is `"Percent"` / `"Fixed"`; i128 as a string |

**Testnet USDC without the browser faucet:** add a trustline, then swap XLM on
the testnet DEX: `stellar tx new change-trust --line USDC:GBBD47… ` and
`stellar tx new path-payment-strict-send --send-asset native --send-amount 1000000000 --destination <self> --dest-asset USDC:GBBD47… --dest-min 1000000000`
(100 XLM gave 241 USDC on 2026-12-09). Check the path first with Horizon
`/paths/strict-send`.

### 3.1 Toolchain

| Item | Value | Source |
|---|---|---|
| `soroban-sdk` | **30.0.0** (2026-11-24, rust ≥ 1.91). Pinned and **compiles and tests cleanly** with CLI 30.0.1 (2026-12-09). `update_current_contract_wasm` is deprecated: use `update_current_contract(ContractExecutable::Wasm(hash))` | crates.io API; compiled |
| Wasm target | **`wasm32v1-none`** (`rustup target add wasm32v1-none`), installed 2026-12-09 | getting-started/setup |
| Build | `stellar contract build` sets target and profile. Output goes to `target/wasm32v1-none/release/<crate>.wasm`. A plain `cargo build --target wasm32v1-none` fails on sdk ≥ 28 | hello-world |
| `stellar` CLI | **v30.0.1**, installed 2026-12-09 from the GitHub release binary into `~/.local/bin`. `brew install stellar-cli` **fails on this Mac** (it wants newer Xcode Command Line Tools) | stellar-cli releases |
| Rust here | rustc/cargo 1.99.1. Postgres 17 is installed | local |
| Release profile | `opt-level="z"`, `overflow-checks=true`, `debug=0`, `strip="symbols"`, `debug-assertions=false`, `panic="abort"`, `codegen-units=1`, `lto=true` | hello-world |
| Events | `#[contractevent]` on a struct, `#[topic]` on topic fields, `Event{..}.publish(&env)`. This changed with Protocol 23 | guides/events/publish |
| Token client | `soroban_sdk::token::TokenClient`. **`transfer(from, to: MuxedAddress, amount)`**: passing `&Address` compiles as is (checked 2026-12-09) | tokens/token-interface |
| Test SAC | `env.register_stellar_asset_contract_v2(issuer)` → `.address()`. Mint with `StellarAssetClient::new(&e,&addr).mint(&to,&amt)`. Use `e.mock_all_auths()` | guides/tokens/stellar-asset-contract |
| SAC events | carry an extra trailing SEP-11 asset topic. Do not parse them as plain SEP-41 | token-interface |
| JS SDK | `@stellar/stellar-sdk` (examples use v16; Wallets Kit 2.6+ moved to **v17**, so use v17). `rpc.Server`, `TransactionBuilder`, `Contract(id).call(..)`, `server.prepareTransaction`, `sendTransaction`, `pollTransaction`, `getTransaction`, `getEvents` | invoke-contract-tx-sdk |

**CLI commands we will use:**

```sh
stellar keys generate claus-admin --network testnet --fund
stellar contract build
stellar contract deploy --wasm <file> --source-account claus-admin --network testnet --alias claus_router \
  -- --admin <G...> --token <USDC SAC C...>
stellar contract invoke --id claus_router --source-account claus-admin --network testnet -- <fn> --arg value
stellar contract id asset --network testnet --asset USDC:<issuer>
```

Constructor arguments go after `--` and are passed to `__constructor`.

### 3.2 Network (testnet)

| | |
|---|---|
| RPC | `https://soroban-testnet.stellar.org` |
| Horizon | `https://horizon-testnet.stellar.org` |
| Passphrase | `Test SDF Network ; September 2015` |
| Friendbot | `https://friendbot.stellar.org` (10 000 XLM; can fund C-addresses too) |
| Resets | none scheduled for the rest of 2026 |
| RPC retention | **120 960 ledgers ≈ 7 days** for both `getEvents` and `getTransaction`. `getHealth` returns `oldestLedger` |
| `getEvents` | `startLedger` (inclusive), `filters` (≤ 5; `type:"contract"`, `contractIds` ≤ 5, `topics` as base64 ScVal segments, `"*"`, `"**"`), `pagination{cursor,limit≤10000}`. Results come back in ascending order |
| `getTransaction` | `status` is `SUCCESS` / `NOT_FOUND` / `FAILED`. Returns `resultMetaXdr`. The `events` field exists only on RPC v23+, so **fall back to decoding `resultMetaXdr`** |
| Explorer | `https://stellar.expert/explorer/testnet/tx/<hash>` and `/contract/<id>` |

### 3.3 USDC

| | Testnet | Mainnet |
|---|---|---|
| Issuer | `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` (Trustless Work docs) | `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN` |
| SAC | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (Stellar CCTP docs) | `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75` |
| Decimals | **7** | 7 |
| Faucet | `https://faucet.circle.com` (select Stellar) | — |

- [x] **The issuer and SAC belong together** (2026-12-09):
  `stellar contract id asset --network testnet --asset USDC:GBBD47…` printed
  `CBIELTK6…`. `deploy.sh` re-checks it every time.
- A G-account needs a USDC trustline (0.5 XLM reserve) to hold USDC. **A
  contract does not**: the router holds USDC in the SAC's own storage.

### 3.4 Reflector (P1)

| Feed | Testnet | Mainnet |
|---|---|---|
| Stellar DEX | `CAVLP5DH2GJPZMVO7IJY4CVOD5MWEFTJFVPD2YY2FQXOQHRGHK4D6HLP` | `CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M` |
| External CEX/DEX | `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63` | `CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN` |
| **Fiat FX** (ours) | `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` | `CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC` |

Source: developers.stellar.org/docs/data/oracles/oracle-providers. The
`CBRV5ZEQ…` id in the old version of this file does not appear in that table
and is dropped.

- **Interface** (reflector-contract README): `base() -> Asset`,
  `assets() -> Vec<Asset>`, `decimals() -> u32`, `resolution() -> u32`,
  `lastprice(asset) -> Option<PriceData>`, `prices(asset, records)`,
  `price(asset, ts)`, `last_timestamp()`.
  - `Asset = Stellar(Address) | Other(Symbol)`
  - `PriceData { price: i128, timestamp: u64 }`
  - real value = `price / 10^decimals()`
- **Pulse feeds are free to read.** Beam feeds need a paid `track()`.
  [VERIFY that the FX feed is Pulse]
- [x] **Probed 2026-12-09** (`web/scripts/stellar/reflector-probe.mjs`, testnet
  FX feed `CCSSOHTB…NV4W`): `base()` = `Other("USD")`, `decimals()` = **14**,
  `resolution()` = **300** s, prices were 243 s old at probe time. `assets()` =
  EUR, GBP, CHF, CAD, MXN, ARS, BRL, THB, XAU. `lastprice` is **USD per one
  unit** of the local currency (EUR 1.0868, MXN 0.0504, BRL 0.175, ARS
  0.000617). **IDR, TRY, CLP, PHP, NGN, KES return `None`**, so the demo
  prices in MXN/BRL/EUR, not rupiah. The FX feed answered `lastprice` by plain
  simulation, with no `track()` needed.
  Original question: which symbols `assets()` lists (IDR, MXN,
  TRY, CLP, BRL, PHP, ARS, EUR?), `base()` (USD?), `decimals()`,
  `resolution()`, and whether the price is "USD per 1 unit". The
  `reflector-fx-connector` repo holds the source list.

### 3.5 Trustless Work (P2)

- **Base URLs:** dev `https://dev.api.trustlesswork.com`, mainnet
  `https://api.trustlesswork.com`. Swagger is at `/docs`.
- **Auth:** header `x-api-key`. The key comes from `https://dapp.trustlesswork.com`
  → Settings → API Keys → Testnet. Fill in the profile and "Use Case" first.
  The key is shown once.
- **Rate limit:** 50 requests per 60 s. Mainnet charges a 0.3% protocol fee.
- **Single-release endpoints.** Every POST returns `{ unsignedTransaction, status }`.
  The wallet signs, then the client sends `POST /helper/send-transaction {signedXdr}`.
  - `POST /deployer/single-release`
  - `POST /escrow/single-release/fund-escrow` `{contractId, signer, amount}`
  - `POST /escrow/single-release/change-milestone-status` `{contractId, milestoneIndex, newEvidence, newStatus, serviceProvider}`
  - `POST /escrow/single-release/approve-milestone` `{contractId, milestoneIndex, approver}`
  - `POST /escrow/single-release/release-funds` `{contractId, releaseSigner}`
  - `POST /escrow/single-release/dispute-escrow`, `.../resolve-dispute`
  - `GET /helper/get-escrow-by-contract-ids?contractIds[]=…`
- **Deploy body:** `signer, engagementId, title, description,
  roles{approver, serviceProvider, platformAddress, releaseSigner,
  disputeResolver, receiver}, amount, platformFee, milestones[{description}],
  trustline{address, symbol}`.
- [x] **Read from the published OpenAPI** (`https://dev.api.trustlesswork.com/docs-json`,
  2026-12-09): `amount` is a number in **whole token units** (sample escrow
  `amount: 50`); `platformFee` is a **percentage** ("cannot exceed 99%");
  **`/helper/send-transaction` returns `contractId` and the escrow** after a
  deploy. Still open: the fields of `trustline` (the spec says "array of
  objects"; we send `{address, symbol}`, marked TODO(verify) in `trustless.ts`).
  No live call yet: needs a testnet API key from the dapp.
- Original questions:
  - Is `amount` in human units ("25.00") or base units?
  - Is `platformFee` a percentage?
  - Does the deploy response carry `contractId`? (`send-transaction` returns
    only `{status, message}`.)
- **SDK:** `@trustless-work/escrow` 3.0.5 is React-only and breaks under SSR.
  **Call the REST API from our server instead**, and keep the key server-side
  (the docs' `NEXT_PUBLIC_API_KEY` example would leak it).

### 3.6 Stellar Wallets Kit

- **Version 2.8.0**, published on **JSR** as `@creit-tech/stellar-wallets-kit`.
  The npm name `@creit.tech/stellar-wallets-kit` is legacy but still published.
- **API:**
  - `StellarWalletsKit.init({ modules: defaultModules() })`. Imports come from
    `@creit-tech/stellar-wallets-kit/sdk` and `/modules/utils`.
  - `authModal()` replaces the old `openModal` and returns the address.
  - `getAddress()` throws until `authModal` has been used.
  - `signTransaction(xdr, { networkPassphrase, address }) → { signedTxXdr }`.
- The Freighter module was renamed `VarialModule` in 2.8.0.
- [VERIFY] how to set the network at init.
- **Client-only:** dynamic-import it inside the click handler, never at module
  top level, or SSR breaks.

### 3.7 Gaian and Fystack (side track, P2)

- **Gaian:**
  - Docs at `https://developer.gaian.network/v2`. Sandbox
    `https://sandbox.gaian.network`, production `https://api.gaian.network`.
  - Flow: `POST /api/v2/quote` → `POST /api/v2/orders` → broadcast the transfer
    on chain → `POST /api/v2/orders/{id}/verify {transactionHash}` → poll
    `GET /api/v2/orders/{id}`.
  - Auth is HMAC: `X-Gaian-Key`, `X-Gaian-Signature`, `X-Gaian-Timestamp`.
  - API keys are self-serve.
  - ~~Stellar `chainId` not found~~ **Checked 2026-12-12: Stellar is listed.**
    `chainId` `148`, "Stellar settles in USDC only", `tokenAddress` is
    `code:issuer`, the payer's `G…` goes in `fromAddress`. Place-order returns
    `encodedTransaction`, an **unsigned** base64 XDR the payer signs and sends
    (a `MEMO_TEXT` that must not change, valid until `expiresAt`; optional
    `sourceAsset: "XLM"` makes it a path payment). Payout markets: VN, PH, BR,
    AR, PE, TH, **ID (IDR)**, CO. Quote and order need a **KYC'd user**.
    Whether the **sandbox** serves Stellar is not stated [VERIFY with a key].
    Sources: developer.gaian.network/v2/api-reference/payments/quote.md and
    place-order.md#paying-on-stellar.
- **Fystack:**
  - Hosted REST API (Wallets, Transfers, Web3 Sign, Approval Group, Policies)
    with SDKs for JS, Python and Go. Sign up at `https://app.fystack.io/auth`.
  - Open-source `fystack/mpcium` and `fystack/stellar-wallet` (Go, 2-of-3,
    **unaudited, testnet only**).
  - **Checked 2026-12-12:** the hosted API's networks page lists 8 mainnets
    and **no Stellar**; Web3 sign is EVM and Solana only. Stellar appears only
    on the marketing homepage and in `fystack/stellar-wallet` (self-run on
    mpcium with NATS/Consul, Go, "Unaudited — testnet only", payments and path
    payments, no Soroban or arbitrary XDR). The homepage says to ask the team
    for a network that is not listed.

---

## 4. Architecture

```
            ┌──────────── doors (unchanged) ────────────┐
            @username   payment link   invoice   shop   checkout API / embed
                 └──────────────┬────────────────────────┘
                                ▼
                    invoice (USD cents) + payments row (provider = "stellar")
                                │
   Payer browser                │  POST /api/payments/stellar/orders {token, payer}
   (Wallets Kit) ◄──── unsigned XDR: router.pay(payer, merchant, paymentId, amount)
        │ sign
        └─► POST /api/payments/stellar/submit {paymentId, signedXdr}
                                │  sendTransaction → pollTransaction
                                ▼
          ┌─────────────── claus_router (Soroban) ───────────────┐
          │ pay: USDC payer → contract; split in cents by rules   │
          │   tax · pot:<slug> · platform · payable (remainder)   │
          │ emits Paid{payment_id, merchant, payer, amount,       │
          │            allocations}                               │
          │ withdraw (merchant auth) · balances · rules · payment │
          └───────────────────────────────────────────────────────┘
                                │  read back by hash (getTransaction), or
                                │  found by /api/cron/stellar (getEvents + cursor)
                                ▼
          verifyPaid() ── chain is truth ──► recordCapture()  (the one writer)
                                               ├─ capture:stellar:<hash>  stellar_usdc ↔ in_flight
                                               ├─ settle:stellar:<hash>   in_flight → the event's allocations
                                               └─ applyInvoicePayment → webhooks, receipts, claus:paid
```

### 4.1 Rules carried over from Claus (do not break them)

1. **The chain is the source of truth for amounts.** A client-sent hash or XDR
   is a hint. Nothing is recorded until the transaction has been read back
   from RPC, the contract id matches `CLAUS_ROUTER_CONTRACT_ID`, and the
   event's `payment_id`, merchant and amount match our row.
2. **One writer.** Both arrival roads (submit/confirm and the cron watcher)
   call `recordCapture()`. The ledger txn id `capture:stellar:<txHash>` makes
   the second arrival a no-op.
3. **No unit lost.** Σ allocations = amount, on chain and in the ledger.
   Rust tests and vitest run the **same vectors** (§6.4).
4. **Agents never sign** and never hold a Stellar key.
5. **Simulated stays labelled.** Anything mocked (Gaian, Fystack) says
   `simulated` in the UI, the ledger memo and the README.
6. **The server holds no Stellar secret in P0.** It builds and simulates
   transactions with the payer's or merchant's address as the source.
   Read-only views are simulated with `STELLAR_READ_ACCOUNT`, any funded
   public G-address.

---

## 5. Design details that matter

### 5.1 Units (D6, D7)

- `UNIT = 100_000n` base units per cent (7 decimals − 2).
- `centsToUnits(c) = c * UNIT`.
- `unitsToCents(u)` **throws** if `u % UNIT != 0`. A sub-cent amount is never
  rounded silently.
- The contract refuses `pay` unless `amount % UNIT == 0`. It splits
  `cents = amount / UNIT` with the exact `evaluate.ts` algorithm, then
  multiplies each share back by `UNIT`.
- Result: the event's allocations, divided by `UNIT`, equal `evaluateSplit`
  in cents for the same rules. The ledger stays in cents, with currency "USD".
- These helpers live in `web/src/features/stellar/units.ts`. That file is the
  only place base units appear in TypeScript. They are converted at the
  boundary and never stored in money columns.

### 5.2 Rules on chain

- **On-chain `Rule`:** `{ id: String, target: Target, kind: Percent|Fixed,
  value: i128, priority: u32 }`. `value` is basis points for a percent rule
  and **cents** for a fixed one, the same as `split_rules`.
- **`Target` mirrors `split.service.ts` `accountFor`:**

  | On chain | Postgres target |
  |---|---|
  | `Tax` | `tax_reserve` |
  | `Platform` | `platform_fee` |
  | `Payable` | `merchant_payable` |
  | `Pot(String)` | `pos:<slug>` |

  `Pot` takes a String rather than a Symbol because slugs contain `-` and can
  be 41 characters, and a Symbol allows neither.
- **Ordering:** `evaluate.ts` breaks ties by comparing rule ids as strings,
  and string ordering is awkward to reproduce on chain. So **the server sends
  rules already sorted by `byPriority`**. The contract keeps them in the order
  given, checks that priorities never decrease, and uses that order for the
  largest-remainder tie-break. Because the server sorts with the same
  `byPriority`, the result is identical. Export `byPriority` from `evaluate.ts`
  so `features/stellar/rules.ts` uses the same function.
- **Validation, on chain and in zod:**
  - at most 10 rules
  - `value > 0`
  - percent total ≤ 10 000 bp
  - pot name matches `^[a-z0-9][a-z0-9-]{0,40}$`
  - priorities never decrease
  - no `Payable` target (the remainder is always Payable)
- **`rulesHash`:** sha256 over `canonical()` of the sorted chain-shaped rules.
  It is stored in `stellar_accounts` on activation. The dashboard compares it
  with the hash of the current Postgres rules and shows "Rules changed since
  you activated — sync" when they differ.

### 5.3 Two roads for a payment to arrive (like PayPal's capture route + webhook)

1. **Submit.** The browser posts the signed XDR. The server then:
   - checks that the transaction inside it is **the one we built** for that
     `paymentId` (same contract, function and args; compare the
     `invokeHostFunction` args, not the full hash, because signing adds
     signatures only)
   - calls `sendTransaction`, then `pollTransaction`
   - calls `confirmStellarPayment(hash)`
2. **Confirm.** If the submit response was lost, the client retries with
   `POST /confirm {paymentId, txHash}`.
3. **Watcher.** `GET /api/cron/stellar` (Bearer `CRON_SECRET`) calls
   `getEvents` from the stored cursor, filtered by our contract id and the
   `Paid` topic. Each event goes through `confirmStellarPayment(txHash)`.
   - The cursor is saved after every page.
   - If the cursor has fallen behind `oldestLedger`, start from `oldestLedger`
     and record `stellar.gap` in the audit log. Say it, do not hide it.
   - Also run it when a merchant opens the dashboard (throttled to once per
     30 s), the same pattern as `claimOne`.
   - Add it to `.github/workflows/outbox.yml` or a sibling workflow, because
     Vercel's free cron will not run it often enough.

`confirmStellarPayment(hash)`:
1. `getTransaction(hash)`. Require `status === "SUCCESS"`.
2. Decode the contract events. Use the `events` field if it is there,
   otherwise decode `resultMetaXdr`.
3. Find `Paid` events where `contractId === CLAUS_ROUTER_CONTRACT_ID`. Ignore
   anything else.
4. Load the `payments` row by `payment_id`. Require:
   - `provider === "stellar"`
   - `merchant ==` the owner's activated address
   - `amount == centsToUnits(row.amountMinor)`
   - Σ allocations == amount
   - every allocation target maps through `accountFor`
5. Call `recordCapture({ provider: "stellar", captureId: "stellar:<hash>",
   paymentId, grossMinor: cents, feeMinor: 0n, currency: "USD",
   status: "COMPLETED", allocations })`.

### 5.4 Generalising `recordCapture` (keep the PayPal path byte-identical)

- **The capture type.** Introduce
  `type Capture = paypal.Capture & { provider?: "paypal" | "stellar"; allocations?: Allocation[] }`,
  or a small union.
- **The cash leg.** `provider === "stellar"` posts to `account.stellarUsdc()`
  instead of `paypalCash()`, and the memo becomes `Stellar tx <hash>`.
- **Settlement.** `settleCapture()` takes an optional `allocations`. When it is
  given (Stellar), they are posted as they are, in cents, and `planSplit` is
  **not** consulted (D8). The outbox `settleCapture` payload carries them too,
  as strings.
- **Row lookup.** `orderId` is null for Stellar (`paymentById`). The
  `payments.order_id` column is `NOT NULL UNIQUE`, so store
  `order_id = "stellar:" + paymentId`.
- **Tests.** `moneyPath.test.ts` must pass unchanged. Add the Stellar cases
  in a new file (§6.3).

### 5.5 Ledger additions

- A new `AccountKind` **`stellar_usdc`** (asset, normal side **debit**): the
  USDC the router contract holds for us. Add it to `schema.ts`'s type, to
  `KINDS` and `NORMAL_SIDE` in `accounts.ts`, and an `account.stellarUsdc()`
  helper. The `kind` column is text, so no SQL is needed for this.
- **Withdraw** (merchant takes money out of the contract) posts
  `withdraw:stellar:<hash>`: debit the pot's account
  (`merchant_payable:<owner>`, `tax_reserve:<owner>` or `pos:<owner>:<slug>`),
  credit `stellar_usdc`. Read `payouts.service.ts` first and reuse its posting
  shape and kind, so reports count it as a payout. Add a `payouts` row with
  provider `stellar` if that table needs one.
- **Reconciliation:** the SAC's `balance(contract)` in cents is compared with
  `balance("stellar_usdc")`, and any difference is shown. This is the
  `paypal_cash` line from `features/reports/settlement.ts`, applied to the
  chain. A difference is normal if someone sends USDC to the contract
  directly, so say that in the UI.

### 5.6 Keys and who signs what

| Action | Signed by | Where |
|---|---|---|
| deploy / `__constructor` | `claus-admin` CLI identity | developer laptop, once |
| `set_rules` (activation) | merchant wallet | dashboard |
| `pay` | payer wallet | invoice / link / shop page |
| `withdraw`, `set_vault` | merchant wallet | dashboard |
| `platform_withdraw` | admin (later: Fystack MPC, P2) | CLI |

The server never sees a secret. Its env holds only public ids and addresses.

---

## 6. P0: the core demo (target: done by **Dec 14**)

### 6.1 Contract: `contracts/claus_router/`

**Layout.**
- `contracts/Cargo.toml` is a workspace with `members = ["claus_router"]`,
  `soroban-sdk = "30.0.0"` in `[workspace.dependencies]`, and the release
  profile from §3.1.
- `claus_router/Cargo.toml` has `crate-type = ["lib","cdylib"]`,
  `doctest = false`. Its dev-deps are `soroban-sdk` with `testutils`, plus
  `serde`/`serde_json` for the vectors.
- `src/lib.rs` (entry points), `src/split.rs` (pure, no `Env` needed beyond
  types), `src/types.rs`, `src/errors.rs`, `src/events.rs`, `src/test.rs`.

**Types.**
```rust
#[contracttype] pub enum Target { Tax, Platform, Payable, Pot(String) }
#[contracttype] pub enum RuleKind { Percent, Fixed }
#[contracttype] pub struct Rule { pub id: String, pub target: Target, pub kind: RuleKind, pub value: i128, pub priority: u32 }
#[contracttype] pub struct Allocation { pub target: Target, pub amount: i128 }   // base units
#[contracttype] pub struct PaidRecord { pub merchant: Address, pub payer: Address, pub amount: i128, pub allocations: Vec<Allocation>, pub ledger: u32 }
#[contracttype] pub struct Vault { pub lock_until: u64, pub goal: i128 }          // P1
#[contracttype] enum DataKey { Admin, Token, Rules(Address), Balance(Address, Target), Platform, Paid(String), Vault(Address, String) }
#[contracterror] #[repr(u32)] pub enum Error {
  NotActivated = 1, AlreadyPaid = 2, BadAmount = 3, NotWholeCents = 4, TooManyRules = 5,
  BadRule = 6, PercentOver100 = 7, BadPotName = 8, PriorityOrder = 9, Insufficient = 10,
  Locked = 11, PayableIsRemainder = 12, UnknownPayment = 13, RefundTooLarge = 14,
}
```

**Storage.**
- `Admin` and `Token` are instance storage.
- Everything else is persistent. Extend the TTL on every write and on read
  paths that matter (`extend_ttl`). Pick thresholds from the docs and write
  them down here.

**Functions.**

| fn | auth | does |
|---|---|---|
| `__constructor(admin: Address, token: Address)` | — | stores both |
| `set_rules(merchant, rules: Vec<Rule>)` | merchant | validates (§5.2), stores, emits `RulesSet{merchant (topic), count}` |
| `rules(merchant) -> Vec<Rule>` | — | view. Empty = not activated |
| `pay(payer, merchant, payment_id: String, amount: i128) -> Vec<Allocation>` | payer | see below |
| `withdraw(merchant, target: Target, to: Address, amount: i128)` | merchant | refuses `Platform`. `Pot` checks the vault lock (P1). Balance ≥ amount. `token.transfer(contract → to)`. Emits `Withdrawn{merchant (topic), target, to, amount}` |
| `platform_withdraw(to, amount)` | admin | from `Platform` |
| `balance(merchant, target) -> i128` / `balances(merchant) -> Vec<Allocation>` | — | views. `balances` lists Tax, Payable and each Pot named in the current rules |
| `platform_balance() -> i128` | — | view |
| `payment(payment_id) -> Option<PaidRecord>` | — | view |

**What `pay` does, in order:**
1. `payer.require_auth()`
2. `amount > 0`, otherwise `BadAmount`
3. `amount % 100_000 == 0`, otherwise `NotWholeCents`
4. no existing `Paid(payment_id)`, otherwise `AlreadyPaid`. This makes paying
   the same invoice attempt twice impossible on chain
5. the merchant's rules are not empty, otherwise `NotActivated`
6. `token.transfer(payer → contract, amount)`
7. `split::evaluate(amount / 100_000, &rules)`, each share × 100_000
8. credit each `Balance(merchant, target)`, or `Platform`
9. store a `PaidRecord`
10. emit `Paid { #[topic] payment_id, #[topic] merchant, payer, amount, allocations }`
11. return the allocations

**`split.rs`** is a line-for-line port of `evaluateSplit` and
`percentShares`. The remainder goes to `Payable`. Use `i128` with checked
arithmetic, and put a comment on each line pointing at the TS line it mirrors.

**Rust tests (`src/test.rs`):**
- [x] pay splits 20% tax / 10% pot / remainder; balances and the
  contract's USDC balance agree
- [x] Σ allocations == amount for every vector in `contracts/test-vectors/split.json`
- [x] largest-remainder tie-break follows the given order
- [x] fixed rule larger than what is left gets what is left
- [x] percent total > 100% is refused at `set_rules`
- [x] `AlreadyPaid` on a repeated `payment_id`
- [x] `NotWholeCents`, `BadAmount`, `NotActivated`
- [x] `withdraw` needs the merchant's auth (use `env.auths()` to check exactly
  who authorised), refuses an overdraw, and refuses `Platform`
- [x] `platform_withdraw` needs the admin
- [x] invariant after every test: Σ balances + platform == `token.balance(contract)`
- [x] the event is published with the expected topics (see
  `guides/testing/test-contract-events`)

**Commands.**
- Add to the root `package.json`:
  - `"contracts:test": "cargo test --manifest-path contracts/Cargo.toml"`
  - `"contracts:build": "cd contracts && stellar contract build"`
- [x] Add a CI job that runs `contracts:test`.

### 6.2 Deploy (testnet)

`scripts/stellar/deploy.sh` (bash, no secrets in the file):
1. `stellar keys generate claus-admin --network testnet --fund` (skip if it exists)
2. `stellar contract id asset --asset USDC:$ISSUER` and assert it equals
   `$STELLAR_USDC_SAC`
3. `stellar contract build`
4. `stellar contract deploy … --alias claus_router -- --admin $(stellar keys address claus-admin) --token $STELLAR_USDC_SAC`
5. Print the contract id and the stellar.expert link.

Then:
- [x] Record the contract id in §3 of this file (done 2026-12-09, §3.0), in `README.md` and in
  `web/.env.example` (it is public, so it is fine to commit).
- [x] Smoke test with the CLI: `set_rules` and `pay` with a funded test
  account that holds faucet USDC; check `balances`.

### 6.3 Server

**Environment.** Add to `env.server.ts` and `web/.env.example`. All are
public values, none is secret.

| Var | Default / example |
|---|---|
| `STELLAR_NETWORK` | `testnet` \| `mainnet` (default `testnet`). The passphrase and default RPC are derived from it in `stellar.config.ts` |
| `STELLAR_RPC_URL` | defaults per network |
| `CLAUS_ROUTER_CONTRACT_ID` | when unset, the Stellar rail is **off and says so**, the way the agents are without `ANTHROPIC_API_KEY` |
| `STELLAR_USDC_SAC`, `STELLAR_USDC_ISSUER` | §3.3 |
| `STELLAR_READ_ACCOUNT` | any funded G-address, used as the source for read simulations |

Also add to `env.ts`: `NEXT_PUBLIC_STELLAR_NETWORK` (Next inlines it at build
time: add it as a Dockerfile `ARG`, like the PayPal one).

**Schema** (migration `0014_*` via `pnpm --filter web db:generate`):
- `payments.provider` type becomes `"paypal" | "stellar"` (TS only; the column
  is text). Add `payer_address text` (nullable).
- `stellar_accounts`:
  - `owner text pk` (username)
  - `address text unique not null`
  - `rules_hash text not null`
  - `activation_tx text not null`
  - `activated_at`, `updated_at`
- `stellar_sync`:
  - `id text pk` (`'events'`)
  - `cursor text`
  - `last_ledger integer`
  - `updated_at`

**Pure logic, `web/src/features/stellar/`:**
- `units.ts`: `UNIT`, `centsToUnits`, `unitsToCents` (throws), `formatUsdc`
- `rules.ts`: `toChainRules(rules)` (sort by `byPriority`, map targets,
  validate), `rulesHash`, `fromChainTarget`/`toChainTarget`
- `events.ts`: `readPaid(native)`. It turns the `scValToNative` output of a
  `Paid` event into `{paymentId, merchant, payer, amount: bigint,
  allocations: {target, amount}[]}` and throws on any shape it does not
  recognise
- `verify.ts`: `checkPaid(event, row, activatedAddress)`. Pure; returns the
  first reason it refuses, as a sentence

**Module, `web/src/server/modules/stellar/`:**
- `stellar.config.ts`: env → `{network, passphrase, rpcUrl, contractId, usdcSac}` or `null` (off)
- `rpc.ts`: the `rpc.Server` singleton, plus:
  - `simulateView(contractId, fn, args)`
  - `prepareInvoke(source, contractId, fn, args) → xdr` (uses `prepareTransaction`)
  - `submit(signedXdr) → hash` (`sendTransaction` + `pollTransaction`)
  - `readTx(hash) → {status, events[]}` (`events` field, falling back to `resultMetaXdr`)
  - `paidEventsSince(cursor)`
- `router.contract.ts`: typed wrappers that build `xdr`/`ScVal` args and read
  views: `payTx`, `setRulesTx`, `withdrawTx`, `balances`, `rules`, `payment`,
  `tokenBalance`
- `stellar.service.ts`:
  - `startStellarPayment(invoiceToken, payer)`. Same checks as
    `startPaypalOrder` (pending, `due > 0`), plus: the owner is activated and
    the payer account exists with a USDC trustline and enough balance. Each
    refusal is a sentence that names the fix ("Add a USDC trustline",
    "Get testnet USDC at faucet.circle.com"). Inserts the `payments` row and
    returns `{paymentId, xdr, amount, explorerBase}`.
  - `startStellarLinkOrder` / `startStellarStorefrontOrder`. Refactor
    `startLinkOrder`/`startStorefrontOrder` so the invoice creation is shared
    and only the rail-specific last step differs. Do not copy their
    validation.
  - `submitStellarPayment(paymentId, signedXdr)`, `confirmStellarPayment(hash)` (§5.3)
  - `syncStellarEvents()` (the watcher)
  - `prepareActivation(owner, address)` → set_rules XDR; `completeActivation(owner, signedXdr)`
    → submit, read back the `RulesSet` event, upsert `stellar_accounts`
  - `potBalances(owner)`: the contract's balances next to the ledger's,
    per pot
  - `prepareWithdraw` / `completeWithdraw`: after read-back, post the
    withdraw (§5.5)
  - `reconcile()`: §5.5
- `stellar.errors.ts`: `StellarOffError`, `NotActivatedError`,
  `PayerNotReadyError`, `ChainMismatchError`, `TxFailedError`
- `stellar.router.ts`: tRPC procedures `status`, `prepareActivation`,
  `completeActivation`, `balances`, `prepareWithdraw`, `completeWithdraw`,
  `reconcile`. Register it in `root.ts`. Errors map to `TRPCError` with the
  sentence intact.

**Routes** (public; the invoice token or `paymentId` is the capability; rate
limit them with `server/lib/rateLimit.ts` like the PayPal ones):
- `POST /api/payments/stellar/orders` `{token, payer}`
- `POST /api/payments/stellar/links` and `/storefront`, mirroring `paypal/links` and `paypal/storefront`
- `POST /api/payments/stellar/submit` `{paymentId, signedXdr}`
- `POST /api/payments/stellar/confirm` `{paymentId, txHash}`
- `GET /api/cron/stellar` (`cronAuth`)

**Public views.** `publicInvoice` and the link/shop views gain
`rails: { paypal: boolean, stellar: boolean }`. `stellar` is true only when
the rail is configured **and** the owner is activated. A button that can only
fail is never shown.

**Tests** (`web/test/`):
- [x] `stellarUnits.test.ts`: round trips; sub-cent throws
- [x] `stellarRules.test.ts`: sorting matches `byPriority`; target mapping;
  validation sentences; hash is stable under key order
- [x] `stellarSplitVectors.test.ts`: regenerating the vectors from
  `evaluate.ts` equals the committed `contracts/test-vectors/split.json`
- [x] `stellarEvents.test.ts`: `readPaid` accepts the real shape (capture one
  from testnet into a fixture) and refuses junk
- [x] `stellarPayment.test.ts` (uses `pgTestDb`, stubs only `server/modules/stellar/rpc.ts`,
  like `moneyPath.test.ts` stubs `paypal.ts`):
  - a confirmed payment posts `capture:stellar:*` and `settle:stellar:*`
    with **the event's** allocations, even when Postgres rules differ
  - the invoice becomes paid and the receipt/webhook fire once
  - confirming twice, or submit followed by the watcher, posts nothing the
    second time
  - wrong contract id, wrong merchant, amount mismatch, `FAILED` tx,
    unknown `payment_id`: each refused with its sentence and nothing posted
  - `trialBalance() === 0n` after every case
- [x] (folded into `stellarPayment.test.ts`: a payment found only by the
  watcher, a redelivery changing nothing, a stranger's event audited and
  skipped) `stellarWatcher.test.ts`: cursor advances and is saved per page; a cursor
  older than `oldestLedger` records `stellar.gap`
- [x] `stellarPayButton.test.tsx`: states connect → sign → submitting → paid,
  and each error sentence renders

### 6.4 Shared split vectors

- `web/scripts/gen-split-vectors.ts` writes `contracts/test-vectors/split.json`:
  about 200 cases of `{amountCents, rules (already sorted), expected:
  [{target, cents}]}` from `evaluateSplit`. Include edge cases: 0 rules, 1
  cent, percent total 100%, fixed above amount, equal remainders, 10 rules,
  plus seeded random cases.
- The Rust test reads it with `include_str!` and `serde_json` (a dev
  dependency only).
- The vitest test regenerates the file in memory and asserts it equals the
  committed one, so neither side can change alone.

### 6.5 Client

- **`web/src/features/payments/stellar/wallet.ts`.** A lazy
  `import("@creit-tech/stellar-wallets-kit/…")` inside the functions, with
  `init` called once.
  - `connect(): Promise<string>` uses `authModal`.
  - `sign(xdr, address): Promise<string>` uses `signTransaction(…, {networkPassphrase, address})`.
  - The passphrase comes from `NEXT_PUBLIC_STELLAR_NETWORK`.
  - Install from JSR (`pnpm dlx jsr add @creit-tech/stellar-wallets-kit`). If
    pnpm/JSR gives trouble, fall back to the npm name and note it here.
- **`StellarPayButton.tsx`.** Same contract as `PayPalButton`: the caller
  passes `start(payer) => {paymentId, xdr}` and `onPaid`.
  - Flow: connect → `start` → sign → `submit` → on network error `confirm`
    → paid.
  - Shows the amount in USDC and a stellar.expert link to the transaction.
  - Each failure is a sentence, never a raw RPC error.
  - Styled with our own button, following the dashboard/landing rules (no new hues).
- **Wire it into** `InvoicePanel.tsx`, `PayPanel.tsx` and `StorefrontPanel.tsx`
  next to `PayPalButton`.
  - Add a two-option rail chooser ("PayPal" | "USDC on Stellar"), shown only
    when `rails.stellar`.
  - A panel rendered with `embed` still posts `claus:paid`.
  - [VERIFY] whether wallet extensions work inside the cross-origin embed
    iframe. If not, the embed's Stellar option opens `/i/<token>` in a new tab.
- **Dashboard.** Add `components/dashboard/screens/StellarPanel.tsx`, mounted
  on `OverviewScreen` (no new route, so no four-place route change).
  - Not activated: "Accept USDC on Stellar". Connect wallet → preview of the
    rules that will go on chain → sign → activated.
  - Activated:
    - the address, with a link
    - pot balances (contract next to ledger, with a ✓ when equal)
    - a reconciliation line
    - a "rules changed — sync" prompt when the hash differs
    - a Withdraw dialog (pot, amount, destination defaults to the
      merchant's own address)
  - Invalidate `ledger.summary` after any withdraw.

### 6.6 P0 done means

- [ ] Fresh testnet merchant activates from the dashboard with Freighter
  (the path is covered end to end in `stellarPayment.test.ts` with only the
  RPC stubbed; **not yet clicked through in a browser with a real wallet**)
- [ ] A payer pays a $25.00 invoice with Freighter and testnet USDC; the page
  turns paid with a stellar.expert link
- [ ] The dashboard shows Tax $5.00 · Emergency $2.50 · Yours $17.50, chain ==
  ledger, reconciliation difference $0.00
- [ ] Closing the tab before the response arrives still ends with the payment
  recorded (the watcher)
- [ ] Withdraw "Yours" to the merchant wallet; ledger and chain agree
- [x] All Rust and vitest tests green, typecheck and `biome:check` clean
  (2026-12-09: 17 Rust, 541 vitest in 79 files, `tsc` clean, `next build` ok)

---

## 7. P1: the three-category story (Dec 15–16)

### 7.1 Savings vaults (DeFi & Savings)

- **Contract.** Add `set_vault(merchant, pot: String, lock_until: u64,
  goal: i128)` (merchant auth; `goal` in base units, 0 = none) and
  `vault(merchant, pot) -> Option<Vault>`.
- **Unlock rule.** A withdraw from a `Pot` with a vault is allowed when
  `ledger().timestamp() >= lock_until` **or** (`goal > 0` and the balance ≥
  `goal`). Otherwise it fails with `Locked`. This is enforced by the contract,
  not by our UI: that is the point.
- **Tests:** locked refuse, unlock by time (`env.ledger().set_timestamp`),
  unlock by goal.
- **UI.** The pot row in `StellarPanel` gets "Lock until / goal", a progress
  bar, and the unlock date. Its copy says: "Locked by the contract — not even
  Claus can move it early."

### 7.2 Reflector FX (local-currency pricing)

- [x] **Probe first.** `web/scripts/stellar/reflector-probe.mjs` simulates
  `base`, `assets`, `decimals`, `resolution` and `lastprice(Other(sym))` for
  IDR, MXN, TRY, CLP, BRL, PHP, ARS, EUR on the testnet FX feed. Fill in §3.4
  and pick the supported list.
- **`features/stellar/fx.ts`** (pure):
  - `localToUsdCents(localMinor, localDecimals, price, priceDecimals, base)`,
    in bigint, rounded half up, with documented direction
  - `isStale(ts, now, maxAge)`
  - Tests use fixtures from the probe.
- **`server/modules/stellar/reflector.ts`:** `quote(symbol)` returns
  `{price, decimals, timestamp, contractId}`. It refuses when the result is
  `None` or stale (`REFLECTOR_MAX_AGE_SECONDS`, measured from the probe:
  fiat feeds may not move at weekends).
- **Invoice form.** Add a "Price in local currency" option: the amount in IDR
  (etc.) → the live USD equivalent → saved as USD with
  `invoices.fx jsonb = {currency, amountLocal, rate, decimals, timestamp, oracle}`
  (migration). The invoice and pay page show "Rp 395.000 ≈ $25.00 · Reflector
  rate at 14:05 UTC".
- **Env:** `REFLECTOR_FX_CONTRACT_ID`, `REFLECTOR_MAX_AGE_SECONDS`.

### 7.3 Builder Tools: checkout API, SDK, embed

- `toCheckout()` adds `rails: ["paypal","stellar"]` (what this merchant
  accepts) and `stellar: { network, contract_id }` when active. The `url` is
  unchanged, because the hosted page already offers both rails.
- **`claus-sdk`:** update the types, and add `rails` to `Checkout`. Add a
  tiny dependency-free helper `stellarExplorerUrl(hash, network)`. The SDK
  must stay dependency-free: **no stellar-sdk in `packages/js`**.
- **Docs:** `docs/api.md` gets a "Stellar rail" section with a curl example
  and the webhook that fires when it is paid (the same
  `Claus-Signature` event, with `rail: "stellar"` and `tx_hash` in the payload).
- **Tests:** add the field to `test/sdk.test.ts` and the checkout tests.

---

## 8. P2: partner and side-track depth (Dec 17–18, cut from the bottom)

### 8.1 Trustless Work escrow for shop orders

- [ ] Get the testnet API key (§3.5). Settle the `amount` and `platformFee`
  units with one manual deploy through Swagger or curl, and write the answer here.
- **Data.** A storefront item gets `escrow: boolean` (config schema +
  `StorefrontScreen`).
- **Flow.** Buying an escrow item writes the invoice as today, then:
  1. Server: `POST /deployer/single-release` with:
     - `signer` = buyer
     - roles: `approver` = buyer, `serviceProvider` = merchant address,
       `releaseSigner` = buyer, `disputeResolver` = platform address,
       `platformAddress` = platform address, `receiver` = merchant address
     - `amount` = invoice total
     - `platformFee` = 0
     - `milestones` = `[{description: item name}]`
     - `trustline` = `{address: USDC issuer, symbol: "USDC"}`
     - `engagementId` = invoice id
  2. Buyer signs; the client calls `/helper/send-transaction`.
  3. `fund-escrow`; buyer signs.
  4. Merchant marks the milestone done from the dashboard (merchant wallet
     signs `change-milestone-status`).
  5. Buyer opens `/i/<token>`, sees "Delivered? Approve & release", and signs
     `approve-milestone` then `release-funds`.
- **Read back.** Before anything is recorded, read the escrow back with
  `get-escrow-by-contract-ids` (and on chain).
- **Ledger.** The money goes straight to the merchant, not through the
  router, so it is posted as a capture whose cash leg is a new asset kind
  `stellar_escrow`, plus an immediate payout of the same amount. Txn ids are
  `capture:escrow:<contractId>` and `withdraw:escrow:<contractId>`, so
  `merchant_payable` nets to zero and reports show both lines. No split
  applies to escrow orders: say so on the item toggle.
- **Code.** `server/modules/stellar/trustless.ts` (REST client, `x-api-key`
  server-only). Env: `TRUSTLESS_WORK_API_URL`, `TRUSTLESS_WORK_API_KEY`,
  `STELLAR_PLATFORM_ADDRESS`.
- **Tests:** stub the REST client. Cover the role mapping, refusing on a
  read-back mismatch, and idempotency per contract id.

### 8.2 Gaian off-ramp (side track)

- [x] (decided 2026-12-09: no Stellar route in the docs, so **simulated** mode is
  built: `gaian.service.ts`, quote at Reflector's rate, `payouts` row with
  status `simulated` and rail `gaian`, **no ledger posting**, because no money
  left the contract. Live mode refuses with a sentence.) Self-serve sandbox key.
  Probe whether the sandbox supports a Stellar
  `chainId` and USDC.
- **If supported:** the merchant's "Withdraw to bank" runs as follows.
  1. Gaian quote: `depositAddress` must be a Stellar address.
  2. Router `withdraw(merchant, Payable, depositAddress, amount)`, signed by
     the merchant.
  3. `POST /orders/{id}/verify {transactionHash}`, then poll the order.
  4. Ledger: the same `withdraw:stellar:<hash>` posting. The memo carries the
     Gaian order id.
- **If not:** the same UI and code path with `GAIAN_MODE=simulated`. The
  order is recorded as **simulated** everywhere (UI badge, memo, README),
  exactly like `payout.simulated`. No real transfer is claimed.
- **Code.** `server/modules/stellar/gaian.ts` (HMAC signing per their
  `authentication` page). Env: `GAIAN_API_URL`, `GAIAN_API_KEY`,
  `GAIAN_API_SECRET`, `GAIAN_MODE`.

### 8.3 Fystack (side track, stretch)

- Goal: the platform/admin key (`platform_withdraw`, the Trustless Work
  dispute resolver) lives in a Fystack MPC wallet instead of a CLI keyfile.
- [x] (decided 2026-12-09: future work, written in the README's tools table)
  Check whether Fystack's hosted API signs Stellar transactions on testnet
  (`docs.fystack.io/wallets.md`, `/sdks.md`). If not, mention self-hosting
  `fystack/stellar-wallet` in the README as future work and **do not** spend
  demo time on it.

### 8.4 On-chain refunds

- **Contract.** `refund(merchant, payment_id, amount, to)` (merchant auth).
  It takes the refund from the pots the payment went into. The arithmetic
  ports `features/refunds/reverse.ts`: each step is the difference between two
  whole-amount allocations, read from the stored `PaidRecord`, and the total
  is capped at the amount paid. Emits `Refunded`.
- **Server.** Mirror the event into `recordRefund()` with the refund id
  `stellar:<hash>`.

---

## 9. Schedule

| Day | Work | Exit check |
|---|---|---|
| **Mon 8** | Plan (this file). Install `stellar-cli` and `wasm32v1-none`. `git init` + push to the public repo. Passport profiles. Request Trustless Work / Gaian / Fystack keys. Ask organisers about reuse (§12) | toolchain builds hello-world |
| Tue 9 | Contract types, `split.rs`, vectors generator, Rust tests | `contracts:test` green |
| Wed 10 | `pay`/`withdraw`/events finished; deploy to testnet; CLI smoke test; README ids | a CLI `pay` on stellar.expert |
| Thu 11 | Schema 0014, `features/stellar/*`, `recordCapture` / `settleCapture` generalised, rpc + contract wrappers | vitest green incl. `moneyPath` |
| Fri 12 | Payment routes, `confirmStellarPayment`, watcher, `stellarPayment.test.ts` | server-side pay through stubbed RPC |
| Sat 13 | Wallet + `StellarPayButton` on invoice / link / shop | **first real browser payment on testnet** |
| Sun 14 | `StellarPanel`: activation, balances, withdraw, reconciliation | **P0 checklist (§6.6) all ticked** |
| Mon 15 | Vaults (contract + UI) + Reflector probe and pricing | locked pot refuses; IDR invoice |
| Tue 16 | Checkout API / SDK / embed, `docs/api.md`, README draft | curl → pay → webhook |
| Wed 17 | Trustless Work escrow | one escrow released on testnet |
| Thu 18 | Gaian (real or labelled simulated); refunds if time. **Feature freeze at end of day** | — |
| Fri 19 | Deploy demo, seed data, record video, README final, bug bash | demo URL works from a clean browser |
| Sat 20 | Buffer, then submit | submitted |

If a day slips, cut from P2 upward. Never cut §6.6.

---

## 10. Demo script (also the video outline, ≤ 3 min)

1. **Problem (15 s).** A freelancer in Jakarta or Santiago gets paid through a
   link, an invoice and a shop; setting tax aside and saving happen late, by
   hand, if at all.
2. **Activate (20 s).** Dashboard → "Accept USDC on Stellar" → Freighter signs
   rules: 20% tax, 10% "emergency" locked for 30 days, rest is mine.
3. **Pay (40 s).** A second browser opens the invoice, priced Rp 395.000 ≈
   $25.00 through Reflector. "USDC on Stellar" → Freighter → paid. Show the
   stellar.expert link: one transaction, split inside the contract.
4. **See it land (30 s).** Dashboard pots $5.00 / $2.50 / $17.50: chain equals
   ledger, reconciliation $0.00. Try to withdraw the emergency pot: the
   contract refuses, locked. Withdraw "Yours".
5. **Developers (30 s).** `curl POST /api/v1/checkouts` → hosted page with
   both rails → paid → signed `Claus-Signature` webhook arrives (run
   `web/scripts/webhook-receiver.mjs` on screen).
6. **Escrow (30 s, if built).** A shop item with escrow: the buyer funds it,
   the merchant marks it delivered, the buyer releases it.
7. **Close (15 s).** Stellar tools used, open source, testnet contract id.

**Seed script.** `web/scripts/stellar/seed-demo.mjs` creates the merchant
user, rules, a $25 invoice with the IDR price and a shop item. It reads keys
from env and never writes them to a file.

---

## 11. README changes (part of the score)

- [x] Top: one paragraph on what Claus does and the problem, plus the testnet
  contract id with a stellar.expert link
- [x] **"Built during Build Your Bridge (Dec 8–20)"**: the Stellar rail,
  contract, vaults, Reflector pricing, escrow, etc. **"Existed before"**: the
  ledger, agents, storefront (and a PayPal rail, removed on 2026-12-09)
- [x] **"Stellar tools used"**, an explicit list: Soroban (soroban-sdk 30),
  Stellar CLI, `@stellar/stellar-sdk`, Stellar Wallets Kit, Circle USDC
  (SAC), Stellar RPC (`getTransaction`, `getEvents`), Reflector FX feed,
  Trustless Work, Gaian / Fystack (marked real or simulated)
- [x] **How to run on testnet**, step by step: env, `contracts:test`,
  `deploy.sh`, Freighter on testnet, friendbot, USDC trustline,
  faucet.circle.com, `pnpm dev`
- [ ] The architecture diagram (§4) and the design rules (§4.1)
- [x] The 1 USDC = 1 USD assumption (D6) and the whole-cent rule (D7)
- [x] Demo URL + video link ([youtu.be/H3ttM43kVwE](https://youtu.be/H3ttM43kVwE))

---

## 11b. Grow: what is built, and what is next

**Built (2026-12-11).** Grow per pot: a Blend supply set aside for a pot, its
share kept in bTokens; the pot's goal counts what grows; Claus keeps the pot's
lock for its Grow money (refusing to build the withdrawal, at prepare and at
submit); move a pot into Grow in one flow on mainnet; an hourly watch with
liquidity and crowding emails and a daily history. Honest limit: the lock in
Blend is a promise Claus keeps, not one the chain enforces.

**Next, deliberately not before the deadline:**

1. *A pot that grows on the contract.* `claus_router` supplies a pot's balance
   to Blend itself and holds bTokens per merchant, so the split lands where it
   earns and the lock is enforced by the chain. It is the optimal design and
   the riskiest: the contract would carry Blend's risk for every merchant,
   per-merchant interest accounting moves on-chain, and a fully-lent pool
   would freeze pot withdrawals. Needs an audit before real money.
2. ~~*More than one venue.*~~ **Built (2026-12-11), see below.** Grow was shaped as one pool
   (`BLEND_POOL_ID`). The candidates on Stellar, to be checked before any is
   wired: other Blend pools (chosen by backstop size and utilisation, not by
   the highest rate); DeFindex vaults, which rebalance across Soroban
   strategies including Blend (TODO(verify): which USDC vaults are live on
   mainnet, audits); and tokenized treasuries issued on Stellar, Franklin
   Templeton's BENJI (FOBXX), Ondo's USDY (on Stellar since 2025-09-17) and
   Etherfuse Stablebonds, which pay a T-bill rate rather than a borrowing
   rate but come with KYC and eligibility limits (USDY and Stablebonds are
   not for US persons) that a payments app cannot paper over. AMM liquidity
   (Soroswap, Aquarius) is not savings: impermanent loss is a loss.

**Several venues, built (2026-12-11).** `features/savings/venues.ts` lists
them per network; `server/modules/stellar/savings/` holds one adapter per
kind behind one interface, and `savings.service.ts` keeps pots, locks,
allowances, snapshots and warnings once for all of them. Checked on chain
before wiring:

| Venue | Network | Id | Notes |
|---|---|---|---|
| Blend Regional Starter Pack | testnet | `CAPBMXIQTICKWFPWFDJWMAKBXBPJZUKLNONQH3MLPLLBKQ643CYN5PRW` | reserve is **Circle** testnet USDC (index 1), so a pot moves straight in on testnet |
| Blend TestnetV2 | testnet | `CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF` | Blend's own test USDC |
| DeFindex USDC vault | testnet | `CBMVK2JK6NTOT2O4HNQAIQFJY232BHKGLIMXDVQVHIIZKDACXDFZDWHN` | asset Blend test USDC, strategy lends in Blend; audits OtterSec, Runtime Verification, Halborn |
| Etherfuse USTRY | testnet | `USTRY:GC3CW7EDYRTWQ635VDIGY6S4ZUF5L6TQ7AA4MWS7LEQDBLUSZXV7UPS4` | sandbox issuer; USDC→USTRY strict-send path quoted 10 → 9.019 |
| Blend Fixed v2.1 | mainnet | `CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO` | the one pool in the v2.1 reward zone |
| Etherfuse USTRY | mainnet | `USTRY:GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC` | ~50k of DEX depth; issuer price from `api.etherfuse.com/lookup/stablebonds` |

Left out on purpose: a mainnet DeFindex vault (only third parties' exist;
choose one in `SAVINGS_VENUES` on purpose), USDY (DEX too thin to sell back),
BENJI (issuer KYC, no DEX market). Every bond issuer can freeze or claw back,
and the screen says so; buying asks the owner to confirm they are not a US
person, and that statement is audited (`savings.eligible`).

**Verified live on testnet (2026-12-11)**, `LIVE_STELLAR=1 pnpm --filter web
exec vitest run test/savingsLive.test.ts`, with a throwaway friendbot key
playing the wallet: USTRY bought with 20 USDC and sold back; Blend Regional
20 USDC in, "everything" (i128::MAX) out, 19.9999999 back; DeFindex 50 USDC in,
half the shares out for 24.9999999 (the event data is the struct the source
says); TestnetV2 30 USDC in and out with interest. Found and fixed on the way:
SDK 17 hands results back as a class read through `toXdrObject()`; a
withdrawal simulated in the deposit's own ledger misses the pool's `EmisData`
and fails on chain ("outside of the footprint"), now a sentence telling the
owner to start again; Blend Regional's rate rounds to 0 bps (ir_mod at its
floor, 6.7% lent), now shown as "under 0.01%".

**Mainnet, read-only (2026-12-11)**, `LIVE_STELLAR=mainnet`: nothing signed or
sent. Blend Fixed v2.1 read 2.11% a year at 79% lent with ~2.64M USDC of cash,
and a 10 USDC deposit from a public USDC holder *simulated* successfully;
USTRY's DEX price was 1.0830 against Etherfuse's own 1.08326, 10 USDC quoted
9.229 USTRY, and the path payment with its 1% floor built and read back.
Mainnet needs `STELLAR_RPC_URL` (SDF runs no public one; `mainnet.sorobanrpc.com`,
`soroban-rpc.mainnet.stellar.gateway.fm` and `rpc.lightsail.network` answered).
What is *not* done on mainnet: claus_router is not deployed there, and no real
money has moved through any of this.

## 12. Risks and fallbacks

| Risk | Fallback |
|---|---|
| Reuse of the existing codebase not allowed | Ask organisers on Dec 8. Either way, the README separates before and during (§11) |
| soroban-sdk 30 does not compile with the CLI's template expectations | Pin 28 like the template, and note it in §3.1 |
| `MuxedAddress` conversion in `transfer` | Check docs.rs for soroban-sdk 30; `Address` should convert with `.into()` [VERIFY] |
| `getTransaction` has no `events` field | Decode `resultMetaXdr` (already in the plan) |
| Event retention is 7 days | The watcher runs at least hourly; a gap is recorded, not hidden |
| Wallets Kit SSR / JSR install problems | Dynamic import; fall back to the npm package name; worst case call Freighter's API directly behind the same `wallet.ts` |
| Faucet limits on testnet USDC | Prepare two funded payer accounts before recording |
| The Reflector FX feed lacks IDR or other target currencies | Use a covered currency (e.g. EUR or MXN) in the demo and say which ones are supported |
| Trustless Work units or response unclear | One manual Swagger run on Dec 17 morning before writing code |
| Gaian has no Stellar sandbox | Labelled simulated (§8.2) |
| Demo hosting: needs Postgres + a real Privy app id | Render (`render.yaml`) or Vercel + Neon. `NEXT_PUBLIC_*` vars are build-time |

---

## 13. Open questions (answer them, then move them into §2 or §3)

- [ ] Is reusing the existing Claus codebase allowed? (ask organisers)
- [ ] Exact Fystack & Gaian side-track requirements (ask organisers)
- [ ] Final public repo URL; is the folder put under git now? (currently not a git repo)
- [x] Testnet USDC issuer ↔ SAC pair confirmed by CLI (§3.3)
- [x] Reflector FX coverage, base and staleness (§3.4)
- [x] Trustless Work `amount` / `platformFee` units (§3.5), from their OpenAPI
- [x] Wallets Kit network option at init (§3.6): `init({ modules, network: <passphrase> })`, read from the 2.8.0 typings
- [ ] Wallet extensions inside the embed iframe (§6.5)

---

## 14. Submission checklist

- [ ] All team members: Stellar Passport builder profile + GitHub connected
- [ ] Repo public and linked on Stellar Passport; no secrets in history
- [ ] Working demo: deployed URL and video
- [ ] README: what, how to run, Stellar tools used, contract ids, before vs during
- [ ] Clear real-user problem statement
- [ ] Submitted before Dec 20
