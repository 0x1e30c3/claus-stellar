<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="web/public/assets/claus-white.svg" />
    <img src="web/public/assets/claus.svg" alt="Claus" width="120" />
  </picture>
</p>

<h1 align="center">Claus</h1>

<p align="center">
  <b>Get paid once. Split on arrival.</b><br/>
  A @username, payment links, invoices, a shop and a checkout API, paid in USDC on Stellar,
  with a team of AI agents doing the paperwork around the money without ever being the thing that moves it.
</p>

<p align="center">
  <a href="https://payus-plum.vercel.app"><img src="https://img.shields.io/badge/LIVE%20DEMO-VERCEL-000000?style=flat-square&labelColor=555555&logo=vercel&logoColor=white" alt="Live demo" /></a>
  <a href="https://youtu.be/H3ttM43kVwE"><img src="https://img.shields.io/badge/DEMO%20VIDEO-YOUTUBE-FF0000?style=flat-square&labelColor=555555&logo=youtube&logoColor=white" alt="Demo video" /></a>
  <a href="https://github.com/0x1e30c3/claus-stellar"><img src="https://img.shields.io/badge/SOURCE-GITHUB-000000?style=flat-square&labelColor=555555&logo=github&logoColor=white" alt="Source on GitHub" /></a>
  <a href="#the-money-path"><img src="https://img.shields.io/badge/PAYMENTS-USDC%20ON%20STELLAR-0F0F0F?style=flat-square&labelColor=555555&logo=stellar&logoColor=white" alt="USDC on Stellar" /></a>
  <a href="#the-council-of-twelve"><img src="https://img.shields.io/badge/AGENTS-CLAUDE-D97757?style=flat-square&labelColor=555555&logo=anthropic&logoColor=white" alt="Claude" /></a>
  <a href="#the-ledger-in-eight-accounts"><img src="https://img.shields.io/badge/LEDGER-DOUBLE%20ENTRY-166534?style=flat-square&labelColor=555555" alt="Double-entry ledger" /></a>
  <a href="#build-your-bridge-claus-on-stellar"><img src="https://img.shields.io/badge/SOROBAN-CLAUS__ROUTER-0F0F0F?style=flat-square&labelColor=555555&logo=stellar&logoColor=white" alt="Soroban: claus_router" /></a>
  <a href="#does-the-guard-actually-hold"><img src="https://img.shields.io/badge/TESTS-524%20%2B%2017%20CONTRACT-16a34a?style=flat-square&labelColor=555555&logo=vitest&logoColor=white" alt="524 web tests and 17 contract tests" /></a>
  <a href="#hackathon-submission"><img src="https://img.shields.io/badge/BUILT%20FOR-BUILD%20YOUR%20BRIDGE-8B5CF6?style=flat-square&labelColor=555555" alt="Build Your Bridge" /></a>
</p>

<p align="center">
  <a href="https://youtu.be/H3ttM43kVwE" title="Tonton demo Claus di YouTube">
    <img src="https://img.youtube.com/vi/H3ttM43kVwE/maxresdefault.jpg" alt="Demo video Claus di YouTube" width="720" />
  </a>
</p>

| | |
| --- | --- |
| **Try it** | **[payus-plum.vercel.app](https://payus-plum.vercel.app)** |
| **Demo video** | [youtu.be/H3ttM43kVwE](https://youtu.be/H3ttM43kVwE) |
| Code | [github.com/0x1e30c3/claus-stellar](https://github.com/0x1e30c3/claus-stellar) |
| Contract (testnet) | [`CC4NA3IY…LSR2`](https://stellar.expert/explorer/testnet/contract/CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2) on stellar.expert |
| Plan and checked facts | [`docs/HACKATHON.md`](docs/HACKATHON.md) |
| Development notes | [`docs/development.md`](docs/development.md) |
| DEMO Video | [`Video Demo`](https://youtu.be/H3ttM43kVwE) |


**Everything here runs on the Stellar testnet.** Every contract call and every screen is live,
and none of it touches real money. Bring a testnet wallet
(Freighter, xBull, Albedo, Lobstr) with test USDC; [Run it on testnet](#run-it-on-testnet)
says where to get it.

---

Claus is a payments app with **twelve seats at one table**. Six of them are plain
deterministic code and they are the ones on the money path: taking the payment,
reading it back from the Stellar chain, posting double entry, signing your webhook,
issuing the recurring invoice, refusing what breaks a rule. The other six are
**Claude**, and every one of them writes something down and stops — a split, a
payout, a report, a shop page, a follow-up letter, an answer out of your own books.

> **No model moves money in this application, and that is structural rather than
> promised.** Every movement is written as a **proposal** and decided by
> `features/guardian/decide.ts` — a pure function given the proposal, the limits
> you set and the facts, answering `allow`, `ask` or `refuse` with the reason it
> used.
>
> - An agent **holds no limits of its own.** A second copy of the limits inside a
>   prompt would be a second, drifting source of truth
> - Every figure comes from the ledger. The Reporter may not state a number it was
>   not handed — including a correct subtraction, because working one out is the
>   thing that seat must not do
> - A destination must be one we already showed it. That is a check after parsing,
>   not a line in the prompt
> - Consent is bound to `sha256` of the proposal it was given for, so a proposal
>   amended after approval cannot inherit it
> - A prompt injection's best case is a **proposal that gets refused, with the
>   refusal written down**

**Status:** the rail works end to end on the Stellar **testnet**. A payer signs one
USDC payment in their own wallet, a Soroban contract splits it on arrival, and Claus
reads it back from the chain, posts it to the ledger and settles the invoice: once,
however many times it is reported. Releases and refunds are signed by the merchant's
own wallet; the server holds no Stellar key at all. Cash-out to a local bank or
e-wallet goes through **Gaian** (pay a QR with USDC); without Gaian keys it falls back
to a labelled simulation.

---

## What makes Claus different

### Who this is for

Meet Arif, who roasts and sells coffee in Bandung and takes on a little design work
on the side. He is paid four ways in a month: a transfer from a regular café, an
invoice to a client abroad, a link he drops in a WhatsApp chat, and cash at a market
stall. Three of those four end with him squinting at a screenshot to decide whether
he has actually been paid.

The money lands in one balance. He knows roughly what he owes in tax, and he knows
he should put it aside the moment a payment arrives, but the moment a payment
arrives is also when the gas bottle needs refilling. Two clients are late; writing
the second reminder costs him more than the invoice is worth, so he does not write
it. He would like a shop page, has no designer, and the page builders he tried want
his whole catalogue typed into their database.

He has read about AI agents that manage money. Every one of them wanted a key.

Arif's problem is not a missing feature. It is that **everything around a payment —
knowing it landed, dividing it, chasing it, writing it up — is work he has to redo
for every single payment**, at the worst possible moment, and the tools that offer
to help want custody.

### The problem

- **Being paid and knowing you were paid are two different jobs.** The second one is
  usually done by eye, from a screenshot, late
- **Money that arrives in one pot gets spent.** Tax worked out at the end of the
  quarter is a guess against money that is already gone
- **Chasing a late invoice is emotional labour**, so it is done badly, or not at all
- **A shop page is a project.** Most sellers want one page with four things on it and
  a button that works
- **A refund quietly breaks the arithmetic.** Tax set aside on a sale that was undone
  is not tax, but almost nothing reverses a split properly
- **"AI finance agents" ask for your keys.** A prompt is not a security boundary, and
  a model that can send money is a model that can be talked into sending money

**How might we put a team of agents around someone's money — doing the dividing, the
chasing, the writing and the building — while making it structurally impossible for
any of them to move a cent?**

### The solution

**1. One rail, four doors.** A `@username`, a reusable payment link, an invoice with a
public page, a shop page, and a checkout API for someone else's site. All of them
end at the same writer: `recordCapture()`, fed only by a transaction read back from
the chain. There is no second path into the books.

**2. A ledger that is the source of truth, not a report.** Double entry in integer
minor units. A transaction that does not balance is refused before the database is
touched; a transaction id posts exactly once, so a payment reported twice writes
nothing the second time. `trialBalance()` is `0n` or the suite fails.

**3. Six deterministic seats on the money path.** Everything that touches money is
code you can read: the payment built and checked, the read-back from the chain, the posting, the
signed webhook, the schedule, the Guardian. The clever ones sit beside the rail, not
on it.

**4. A Guardian that is a function.** Per-payment and per-day ceilings, an
approval threshold, a recipient the Guardian has not met, every rule evaluated —
not just the first to fire — so the audit says everything that was wrong. Consent is
bound to a hash. The owner's own Release button goes through it, so the road the
agents will take is already the one in daily use.

**5. Everything on the record.** Proposals with their verdict and reason, an audit
log, a webhook delivery log, the rows an answer was computed from printed under the
answer, and a settlement report whose last line compares the USDC accounts'
own movement against what the categories say it should have been — and **shows the
difference** when they disagree, because a posting the report has no category for is
exactly the thing worth hearing about.

---

## Build Your Bridge: Claus on Stellar

Claus already let a merchant get paid and **divide the money by rules**: so much
set aside for tax, so much into savings pots, the rest theirs. On a card processor
that division is only bookkeeping: the merchant holds all of it, and the "tax pot"
is a row in a database. During **Build Your Bridge (Dec 8–20, 2026)** Claus moved
**entirely onto Stellar**, where the division is **enforced on chain**. A payer pays
in **USDC**, a Soroban contract called **`claus_router`** splits the payment in the
same transaction, and a savings pot can be locked until a date or a goal, so the
contract refuses a withdrawal while the lock holds. A lock can only be made
stricter until it opens, so not even its owner can talk their way out of it early.
Savings can also **grow**, in more than one place and *for a pot*: a Blend
lending pool, a DeFindex vault (which lends on through its strategies), or
Etherfuse's USTRY, a tokenized US Treasury bond bought and sold on the
Stellar DEX. Money in any of them can be set aside for the emergency fund,
counts toward that pot's goal wherever it is, and keeps the pot's lock inside
Claus (Claus will not build the withdrawal early; the venue itself would pay
it, and the screen says so). Each pot's share is tracked in the venue's own
share unit (bTokens, vault shares, bond tokens), so it is exact. An hourly
watch emails the owner when the pool cannot pay out the whole position or is
nearly fully lent, and keeps one reading a day for the history chart. The
owner lends from their own
wallet and Claus reads the position and what it earned back from the chain. The
PayPal rail Claus started with has been removed.

**Testnet contract:**
[`CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2`](https://stellar.expert/explorer/testnet/contract/CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2)
(first real payment:
[`c7aeb0bc…8d8e`](https://stellar.expert/explorer/testnet/tx/c7aeb0bc1873422caf90bcc18a109497f90f90d7bb64c790819a072049378d8e):
$25.00 split $5.00 tax · $2.50 emergency pot · $17.50 to the merchant).
Upgraded in place on 2026-12-11 (same contract id, same storage) to tighten-only
locks, `deposit` from any wallet and `send` to another account: wasm
`defb664e…8fa0ce`, upgrade tx
[`14ba4d6f…ee8ac2`](https://stellar.expert/explorer/testnet/tx/14ba4d6f69fdb4636e0b148cfc7071350b265c177ff01715640903ffb3ee8ac2).

### Built during the hackathon vs. before

| Built during Build Your Bridge | Existed before |
|---|---|
| `contracts/claus_router`: `pay` with a whole-cent largest-remainder split, `withdraw`, savings **vaults** (lock until a date or a goal, tighten-only), **deposits** from any wallet straight into a pot, **send** to another account inside the contract, on-chain **refunds** out of the same pots, `upgrade`, 28 Rust tests | A PayPal rail — **removed** during the event, so every payment is now USDC on Stellar |
| Split arithmetic held to the TypeScript engine by **shared test vectors** (`contracts/test-vectors/*.json`, generated from `features/split/evaluate.ts`) | Double-entry ledger, split engine, refunds arithmetic |
| Stellar rail server: build, check and relay the payer's signed transaction, read it back, mirror `paid` / `withdrawn` / `refunded` events into the ledger, event watcher with cursor and gap detection | Invoices, payment links, storefronts, checkout API, embed widget |
| **Pay with USDC** on invoices, payment links and shops; dashboard panel to activate, see each pot (chain vs. books), receive (pay link or address, with QR), send to @username, deposit, withdraw, lock a pot, refund, grow | The Guardian and the six Claude agents |
| **Reflector** FX: price an invoice in EUR / GBP / CHF / CAD / MXN / ARS / BRL / THB, billed in USD at the on-chain rate, rate stored with the invoice | `claus-sdk` SDK, webhook signatures |
| **Trustless Work** escrow for shop items, checkout API `rails` / `payments[].tx_hash`, SDK `stellarExplorerUrl`, simulated **Gaian** off-ramp | |
| Releases as **Guardian-approved, wallet-signed withdrawals**, wallet-signed refunds | |

### Stellar tools used

| Tool | Where | Status |
|---|---|---|
| **Soroban** (soroban-sdk 30, `wasm32v1-none`) | `contracts/claus_router` | real, deployed on testnet |
| **Stellar CLI** 30 | build, deploy, upgrade (`scripts/stellar/deploy.sh`) | real |
| **`@stellar/stellar-sdk`** 17 | `server/modules/stellar/{rpc,contract}.ts`: simulate, prepare, decode, send | real |
| **Stellar RPC** | `simulateTransaction`, `sendTransaction`, `getTransaction`, `getEvents` | real |
| **Stellar Wallets Kit** 2.8 | `features/payments/stellar/wallet.ts`: Freighter, xBull, Albedo, Lobstr… | real |
| **Circle USDC** (Stellar Asset Contract) | the token `claus_router` moves | real (testnet USDC) |
| **Blend** v2 lending pool | `server/modules/stellar/savings/blend.ts`, `features/stellar/blend.ts` | real: `submit` built for the owner's wallet and simulated against the live `TestnetV2` pool; position, `b_rate` and the rate curve read from the pool |
| **Reflector** fiat FX feed | `server/modules/stellar/reflector.ts`, probed by `web/scripts/stellar/reflector-probe.mjs` | real (testnet feed) |
| **Trustless Work** single-release escrow | `server/modules/stellar/{trustless,escrow.service}.ts` | built against their published OpenAPI; needs a `TRUSTLESS_WORK_API_KEY` to run |
| **Gaian** off-ramp (pay a QR with USDC) | `server/modules/gaian/`, `features/gaian/`, `app/api/gaian/webhook` | **built against the sandbox**: rates, hosted KYC, market status, read QR, quote, order, the owner's wallet signs Gaian's transaction after Claus checks it, verify, webhook + poll, email on the outcome. Signing and the read calls are checked live; a quote is refused until a sandbox user passes KYC, so the first live order is still to come ([docs/GAIAN.md](docs/GAIAN.md) §2.6). Without keys it falls back to a labelled simulation |
| **Fystack** MPC | (none) | future work: the platform key could live in an MPC wallet; the hosted API shows no Stellar signing yet |

### How it holds together

- **The chain is the source of truth for amounts.** A hash or a signed XDR from a
  browser is a hint. Nothing is recorded until the transaction has been read back
  and its `paid` event matches the payment row: same contract, payment id, merchant
  and amount.
- **The server signs nothing.** Every transaction is built with the person's own
  address as its source and signed in their wallet. `submit` relays a signed
  transaction only if it is exactly the payment that was started.
- **One writer.** The browser's submit, the `confirm` retry and the
  `/api/cron/stellar` watcher all end in the same `recordCapture`. The
  ledger's deterministic transaction ids (`capture:stellar:<hash>`) make the second
  arrival a no-op.
- **The books mirror the chain.** Settlement uses the split the contract actually
  made, read from the event, not today's rules. The dashboard shows each pot twice,
  as the chain holds it and as the books say. The reconciliation line compares the
  token balance of the contract with the `stellar_usdc` account and shows any
  difference.
- **A release is two acts.** The Guardian decides it (the owner's own button and
  the agents take the same road), and it waits as `pending` until the merchant
  signs the `withdraw` in their wallet. It posts to the books only when the
  `withdrawn` event is read back, and the row becomes `paid` with its hash.
- **Moving a balance is a contract call, not a promise.** A **deposit** takes USDC
  from whichever wallet signs it and puts all of it into the pot named, unsplit,
  because a top-up is not a sale. A **send** to `@username` debits one of your
  balances and credits theirs without the token ever leaving the contract, under
  the same guards as a withdrawal: a locked pot stays locked. The recipient's
  address is looked up from their own activation, never typed.
- **Savings can earn, outside the books, in three kinds of place.** A Blend pool
  (`submit` with the owner as `from`, `spender` and `to`), a DeFindex vault
  (`deposit` / `withdraw` by shares, with a 0.5% floor), or an Etherfuse bond (a
  classic strict-send path payment from the owner to the owner, with a 1% floor).
  Each signed move is held to the exact shape Claus built; what moved is read from
  the venue's own event or the trade's result; worth is read each time it is shown.
  A vault's or bond's rate is measured from a daily price, never guessed. None of
  it is a ledger posting and the screen says so.
- **Two money assumptions, stated.** Invoices stay in USD cents and **1 USDC = 1 USD**.
  The contract splits in **whole cents** (100 000 base units each), so the chain
  and the ledger can agree exactly.

### Run it on testnet

1. `cp web/.env.example web/.env.local`, then set the Stellar section:
   `CLAUS_ROUTER_CONTRACT_ID=CC4NA3IY…LSR2` and
   `STELLAR_READ_ACCOUNT=<any funded testnet G-address>`. Everything else
   defaults to testnet.
2. `pnpm install`, `pnpm --filter web db:migrate`, `pnpm dev`.
3. In Freighter (or any Wallets Kit wallet), switch to **testnet**. Fund the account
   with [Friendbot](https://friendbot.stellar.org), add a **USDC** trustline
   (issuer `GBBD47IF…FLA5`), and get testnet USDC at
   [faucet.circle.com](https://faucet.circle.com) (choose Stellar).
4. As the merchant: add a split rule (e.g. 20% tax), then on the dashboard press
   **Turn on USDC** and sign. As the payer, in another wallet: open an invoice and
   press **Pay … in USDC**.
5. Your balance: **Receive** shows your pay link or wallet address as a QR,
   **Deposit** tops up a pot from any connected wallet, **Send** moves part of a
   balance to another `@username`, and **Grow** lends from your wallet in Blend's
   testnet pool (it lends Blend's own test USDC, not Circle's; the screen says so).
6. Contract work: `pnpm contracts:test` (28 tests), `pnpm contracts:build`, and
   `pnpm contracts:deploy` (`scripts/stellar/deploy.sh`) for your own deployment.

The full plan, the facts checked against each tool, and what was verified live are
in [`docs/HACKATHON.md`](docs/HACKATHON.md).

---

## The council of twelve

Twelve seats in the order a payment travels. The table on the landing page is
generated from `web/src/components/landing/claus/agents.ts`, so a claim there is
a claim about this repository.

| # | Seat | Role | Runs on | What it may do |
|---|---|---|---|---|
| 1 | **Teller** | Takes the payment | Code | Builds an unsigned Soroban payment for exactly what an invoice still owes; relays only that payment once the payer has signed it |
| 2 | **Courier** | Carries the news | Code | Reads every transaction back from the chain before anything is believed; a watcher with a cursor finds the payer who closed the tab |
| 3 | **Ledger** | Keeps the books | Code | Posts double entry in minor units; refuses an unbalanced transaction, posts an id once |
| 4 | **Herald** | Tells your server | Code | Signs and delivers `invoice.paid` / `checkout.paid`, retries, keeps the log |
| 5 | **Scribe** | Writes the invoices | Code | Issues the next recurring invoice and the overdue reminder, claimed not merely read |
| 6 | **Guardian** | Refuses what breaks a rule | Code | Decides every proposal. Cannot write one, cannot edit one |
| 7 | **Allocator** | Proposes the split | Claude | Writes a `split.change` proposal. Rounding is settled in code |
| 8 | **Payer** | Pays what is due | Claude | Writes a `payout` proposal for a destination we showed it |
| 9 | **Reporter** | Writes the day down | Claude | Prose over figures it was handed. One unknown number throws the report away |
| 10 | **Builder** | Builds the storefront | Claude | Proposes a shop: config plus a page written as blocks. The owner applies and publishes |
| 11 | **Collector** | Chases the overdue | Claude | Drafts the follow-up. Whether to write at all is decided in code; you send it |
| 12 | **Advisor** | Answers from the books | Claude | Picks one of six queries by name; we run it scoped to you and show the rows |

### What each limit actually is, and where it lives

A limit written in a prompt is a request. Every one of these is a check in code that
runs whether or not the model cooperated.

| Seat | The limit | Where it lives |
|---|---|---|
| **Payer** | The destination must be one we showed it | A lookup after parsing, in `payer.agent.ts` |
| **Payer** | Amount, day total, new recipient, expiry | `decide()` — the agent holds none of them |
| **Allocator** | A total share across rules; the daily total | `decide()`, because only the Guardian sees across rules |
| **Allocator** | A per-item bound | The agent's own zod schema |
| **Reporter** | Every figure must have been handed over | `unknownNumbers(report, figures)` |
| **Collector** | Whether to write at all | `stopReason(invoice, now)` — pure, reached before the model |
| **Collector** | Three letters, then silence; a quiet week between | The same function; the count rises where **you** press send |
| **Advisor** | Cannot write the query | An `enum` of six names, then a `Map` lookup |
| **Advisor** | No write path of any kind | There is no mutation on that router |
| **Builder** | Cannot write markup | It writes **blocks**; `toHtml()` is the only writer |
| **Builder** | Cannot write a web address | It names one of your pay links; we resolve the key |
| **Builder** | Cannot decide what is wrong with a page | `findings.ts` computes them; it is handed one by id |
| **Builder** | Cannot delete your hand-written design | `mergeEdit()` puts those blocks back by index |
| **Everyone** | The shape is validated twice | The API constrains it, then zod decides whether to act |

### One proposal, end to end

```
agent (Claude)
  ├─ facts assembled from the ledger by code  →  never "remember a balance"
  ├─ structured output, constrained by the API
  ├─ zod: is this an answer this application will act on at all?
  ├─ destination check: is this one we showed it?
  ▼
proposal written to the database  (kind, payload, hash)
  ├─ decide(proposal, policy, context)        →  pure, every rule evaluated
  │     allow   → execute now
  │     ask     → waits for you, in the dashboard or on Telegram
  │     refuse  → recorded with its findings, then thrown
  ▼
approval is logged against sha256(canonical(payload))
  ├─ execute() re-compares the hash         →  mismatch = approval.void
  ▼
executor: a pending release, keyed sha256(owner|amount|currency|destination|intentKey)
  ├─ the merchant signs withdraw(Payable → destination) in their own wallet
  └─ ledger transaction `withdraw:stellar:<hash>` can only land once
```

---

## Does the guard actually hold?

Not an argument — a suite. **888 tests across 108 files**, plus **28 contract tests**
in Rust, run with a local Postgres so the database-backed files are not skipped. Each guarantee below is held down by a
file named after it, and each agent's file is its eval set: a case is added there
rather than trusting the prompt.

| Guarantee | Checked by | Tests |
|---|---|---|
| A payment posts once, however many ways it arrives | `stellarPayment.test.ts` — real ledger, real invoice logic, only the Stellar RPC stubbed | 20 |
| A deposit lands whole, a send moves inside the contract, both post once | `stellarPayment.test.ts`, `settlementReport.test.ts`, and `cargo test` | 4 + 1 + 5 |
| A locked pot can only be locked tighter | `stellarVault.test.ts`, `stellarPayment.test.ts`, and `cargo test` | 3 + 1 + 6 |
| Grow signs only what it built, and earned is worth less net put in; per pot, a locked pot's Grow money is refused at both ends, loose "all" cannot empty a pot, the pool's cash caps a withdrawal | `stellarGrow.test.ts` — real Postgres, Blend stubbed; `blendGrow.test.ts` against a live reserve | 17 + 7 |
| Splitting one position by pot in its share unit, the commitment rule, the warnings | `growPots.test.ts` | 17 |
| Savings in a DeFindex vault and an Etherfuse bond: only the built shape is accepted, what moved is read back, a pot's lock and goal count every venue, the measured rate, daily prices, the faucet check, failures in words | `savingsVenues.test.ts` — real Postgres, rpc stubbed | 23 |
| Real round trips on testnet in all four venues (bond, two Blend pools, DeFindex), with a throwaway key | `savingsLive.test.ts` — opt-in, `LIVE_STELLAR=1` | 7 |
| The savings screen: venue cards, pots, lock, goal progress, warnings, history, the bond's eligibility check, the testnet faucet | `growPanel.test.tsx` | 10 |
| A release waits for, and is carried out only by, the withdrawal it names | `settlement.test.ts`, `stellarPayment.test.ts` | 6 |
| The contract and the TypeScript split agree to the cent | `stellarSplitVectors.test.ts`, and `cargo test` over the same vectors | 4 + 28 |
| The books balance, and a replay writes nothing | `ledger.test.ts` | 8 |
| A split loses no cent and invents none | `split.test.ts` | 13 |
| A refund comes out of the pots the payment went into | `refundReversal.test.ts`, `stellarPayment.test.ts` | 7 |
| Allow / ask / refuse, every rule, hash-bound consent | `guardian.test.ts`, `guardianFlow.test.ts` | 23 |
| The Payer's destination rule and its decision path | `payerAgent.test.ts` | 11 |
| The Allocator's bounds | `allocatorAgent.test.ts` | 10 |
| A figure the Reporter was not given throws the report away | `reporterAgent.test.ts` | 6 |
| The Collector stops before the model is reached | `collectorAgent.test.ts` | 6 |
| The Advisor picks a query and never writes one | `advisorAgent.test.ts` | 5 |
| The Builder's blocks, addresses, merges and refusals | `shopAgent.test.ts`, `storefront.test.ts` | 56 |
| Every block kind survives HTML **and** the sanitiser, twice | `storefrontBlocks.test.ts` | 14 |
| What the sanitiser refuses, and what it reports taking out | `sanitizeShopHtml.test.ts` | 17 |
| The sandbox tokens on the shop iframe | `storefrontRender.test.tsx` | 4 |
| Our migration runner agrees with drizzle's own | `migrations.test.ts` | 1 |
| The SDK's signature check agrees with the server's | `sdk.test.ts` | 9 |
| Every SDK method, and the Agent Skill's CLI, against the real routes and Postgres | `sdkEndToEnd.test.ts` | 10 |
| Every endpoint is in the reference, `/llms.txt` and the Agent Skill | `apiSurface.test.ts` | 51 |
| Key scopes and expiry, lockout after failed keys, the money-move limit, the body ceiling, the audit trail, API withdrawals only to known addresses | `apiSecurity.test.ts` | 14 |

**What is not measured, and should be said plainly.** There is no replay against
market data, because nothing here forecasts anything. The prose the thinking seats
write is not scored — it is *bounded*: the Reporter's figures are checked, the
Collector's draft is held to the same check, the Advisor's rows are shown. And the
wallet itself is stubbed in these tests: the click-through with a real Freighter on
testnet is a manual check, not a test.

---

## Features

**Being paid**

- **`@username`**, claimed with a signature only your browser can make — the server
  stores the claim and cannot forge it
- **Payment links** with a fixed or an open amount, and a QR code
- **Invoices**, one-off and recurring, with a public page at `/i/<token>`, overdue
  reminders, a PDF, and CSV
- **Payment requests** between usernames, sealed with X25519 + AES-GCM so the server
  only ever sees who asked whom
- **A shop page** at `/shop/<slug>`: items, quantities, sold-out states, bounds on
  what a payer may name
- **A checkout API** for your own site, `POST /api/v1/checkouts`, API-key authed
- **An embed widget**: `public/embed.js`, one script tag, no build step, no dependencies
- **Pay with USDC** from any Stellar wallet (Freighter, xBull, Albedo, Lobstr… through
  Stellar Wallets Kit), signed by the payer — the server never holds a key

**What happens to the money**

- **Double entry** in integer minor units with an ISO 4217 code. No floats, anywhere
- **Your own splits**: a share for tax, a pot of your own, a platform fee — percentages
  settled by largest remainder, the remainder yours
- **Splits enforced on chain**: the contract divides each payment into your pots in the
  same transaction, and the contract refuses a withdrawal from a pot while its lock
  holds. A lock can only be tightened until it opens (contract error 19)
- **Deposit from any wallet**: top up a pot, the tax reserve or what is yours from your
  own wallet or anyone else's (only the signer pays). Not a sale, so not split, and the
  books and the settlement report count it on its own line
- **Send to @username** from any open balance: it moves inside the contract, so it lands
  in their balance the moment you sign, with no token transfer and no trustline on their
  side. The address is looked up from their own activation, never typed
- **Receive** with a QR: your pay link (split and recorded) or your wallet address (lands
  in the wallet, outside the books, and the screen says so)
- **Grow your savings** in a Blend lending pool: you sign `submit` in your own wallet,
  Claus shows worth now, what you put in, what the pool paid and today's rate, all
  read from the chain. Outside the books and outside the locks, and the screen says so
- **Release what is left**, through the Guardian, signed by your own wallet, never twice
- **Refunds in proportion**, out of the pots the contract says the payment went into;
  the invoice is owed again and no second receipt goes out
- **A settlement report** by day — taken, fees, refunded, set aside, yours, released —
  with a reconciliation line, identical on screen, in the CSV and in the PDF
- **A transactions grid** over real ledger entries, footed on both columns

**The agents**

- **Proposals, not actions**, for all six thinking seats
- **The Advisor on every page**: an **Ask** button in the corner opens it over
  whatever you are looking at, and the conversation survives closing it. With no
  model configured it still answers, by rule, from the same six queries
  (`features/advisor/plain.ts`), and every figure is still checked against the rows
- **Approvals in a chat**: link a Telegram chat with a single-use code and decide there;
  the buttons call the same functions the dashboard's do
- **A shop you can argue with**: ask the Builder for a page, then ask for changes — the
  page on the right *becomes* its answer until you apply or discard it, follow-ups carry
  on from what you are looking at, and the thread is kept next to the page, refusals
  included
- **Fixes it is allowed to attempt** are computed by this app — a button that goes
  nowhere, a page that says nothing, an unpriced item — because a model asked what is
  wrong will always find something. Each finding says whether it is the Builder's to fix
  or yours
- **Files you bring**: a CSV or a statement is parsed by hand, and reconciliation against
  it is arithmetic with no model anywhere near it

**The editor**

- **`/canvas/[id]` is the whole window**: controls on the left, the shop's real page on
  the right at a phone's, a tablet's or the full width — the same component the public is
  served
- **Twenty block kinds**, reordered by dragging or by the move buttons beside each row,
  because a list you can only drag is a list a keyboard cannot reorder
- **Three ways to edit, one stored field**: blocks are a reading of the HTML, the HTML is
  what the blocks write, and you can click the words in the preview and type
- **A pasted design survives**, kept whole as a verbatim block rather than chopped into
  fields that would lose it
- **An address is chosen, never typed** — your own links, shops and profile, offered by name

**Keys and identity**

- **Privy** for login, then a **passkey (PRF)** or a 6-digit **PIN** that derives an
  account master *in the browser*; signing, messaging and vault keys are derived from it
  and nothing secret reaches the server

### What is deliberately not here

Pooled treasury, subscriptions, KYC, custody, and an embedded wallet. Yield exists
only as Grow, a position in the merchant's own name in Blend: Claus builds the
transaction and reads the result, and never holds the money. The pots
live in a contract the merchant controls with their own signature, and Claus holds
no key that could move them; holding someone's funds is a different promise and a
different licence.

Without a model configured the six thinking seats are simply **off and say so**. The
rail is unaffected.

---

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 15.5 App Router, React 19, Turbopack in development |
| API | tRPC 11, plus REST where someone else's server has to call it |
| Database | Postgres via Drizzle ORM 0.45; money as `numeric(20, 0)` minor units |
| Payments | USDC on Stellar: a Soroban contract (`soroban-sdk` 30), `@stellar/stellar-sdk`, Stellar Wallets Kit, Reflector FX, Trustless Work escrow |
| Models | Claude (`@anthropic-ai/sdk`) over the first-party API **or** Amazon Bedrock |
| Identity | Privy for login; Ed25519 / X25519 / Argon2id in the browser via `@noble/*` |
| UI | Tailwind v4, Base UI, lucide, Motion, AG Grid, CodeMirror, sonner |
| Validation | zod 4 everywhere, including as the second gate on every model answer |
| Email / chat | Resend; Telegram Bot API for approvals |
| Tests | Vitest 888 tests / 108 files, happy-dom for components, throwaway Postgres for services; 28 Rust contract tests |
| Tooling | Biome (lint + format of record), pnpm 10, Node 22 |
| Deploy | Vercel, or the `Dockerfile` + `render.yaml` blueprint anywhere else |

---

## Stellar integration

| Component | File | What it does |
|---|---|---|
| **The contract** | [`contracts/claus_router`](contracts/claus_router) | `set_rules`, `pay` (split in whole cents), `deposit`, `send`, `withdraw`, tighten-only vaults, `refund`, `upgrade` |
| **Start a payment** | [`stellar.service.ts`](web/src/server/modules/stellar/stellar.service.ts) | Creates the invoice where needed and an unsigned `pay` call with the payer's own address as source |
| **Relay it** | the same file | `submit` decodes the signed transaction and refuses anything but exactly that payment |
| **Read it back** | [`features/stellar/events.ts`](web/src/features/stellar/events.ts) | `whyNotOurs()` — same contract, payment id, merchant and amount, or nothing is recorded |
| **The watcher** | [`api/cron/stellar`](web/src/app/api/cron/stellar/route.ts) | `getEvents` from a cursor in `stellar_sync`; a gap is written to the audit log |
| **Settlement** | [`settlement.service.ts`](web/src/server/modules/ledger/settlement.service.ts) | Credits each pot with the contract's own allocations, inline, queued if that throws |
| **Release** | [`payouts.service.ts`](web/src/server/modules/payments/payouts.service.ts) | A pending release to a G-address, Guardian-decided; carried out by the merchant's signed `withdraw` |
| **Refund** | `stellar.service.ts` | A signed `refund`; the books follow the contract's `refunded` event |
| **Deposit / Send** | `stellar.service.ts` | A signed `deposit` from any wallet, or `send` to an `@username`; mirrored from `deposited` / `sent` as `deposit` and `transfer` postings |
| **Savings** | [`savings.service.ts`](web/src/server/modules/stellar/savings/savings.service.ts) | one service over three adapters (Blend, DeFindex, Etherfuse bond); position read from the venue; moves kept in `grow_moves`, outside the ledger |
| **FX** | [`reflector.ts`](web/src/server/modules/stellar/reflector.ts) | Prices an invoice in a local currency at Reflector's on-chain rate |
| **Escrow** | [`escrow.service.ts`](web/src/server/modules/stellar/escrow.service.ts) | Trustless Work single-release escrow for shop items |
| **Checkout API** | [`api/v1/checkouts`](web/src/app/api/v1/checkouts/route.ts) | API-key authed; reports `rails` and each payment's `tx_hash` |
| **The only network module** | [`rpc.ts`](web/src/server/modules/stellar/rpc.ts) | Everything that talks to Stellar, so the tests stub exactly this |

## Claude integration

| Component | File | What it does |
|---|---|---|
| **The one call site** | [`server/lib/claude.ts`](web/src/server/lib/claude.ts) | `askForJson()`: model, effort, `thinking: {type: "adaptive"}`, **structured outputs**, `maxTokens`, streaming above 8192, and a truncation reported with its token counts |
| **Allocator** | [`allocator.agent.ts`](web/src/server/modules/agents/allocator.agent.ts) | Proposes how arriving money is divided |
| **Payer** | [`payer.agent.ts`](web/src/server/modules/agents/payer.agent.ts) | `payerFacts()` from the ledger, then a payout proposal |
| **Reporter** | [`reporter.agent.ts`](web/src/server/modules/agents/reporter.agent.ts) | `unknownNumbers()` is the whole guarantee |
| **Builder** | [`builder.agent.ts`](web/src/server/modules/agents/builder.agent.ts) | Generate, edit and fix a shop; `agentPage.ts` is the whole of what it may write |
| **Collector** | [`collector.agent.ts`](web/src/server/modules/agents/collector.agent.ts) | `stopReason()` decides; the model only drafts |
| **Advisor** | [`advisor.agent.ts`](web/src/server/modules/agents/advisor.agent.ts) | Picks one of six queries by name; the rows become the only figures it may use |
| **The thread** | [`builderHistory.service.ts`](web/src/server/modules/agents/builderHistory.service.ts) | Twenty turns per shop, the page kept on the newest alone, scoped by owner **and** shop |
| **Guardian** | [`features/guardian/decide.ts`](web/src/features/guardian/decide.ts) | Pure. Knows nothing about agents, which is the point |

> **One thing worth knowing if you fork this.** Bedrock's structured outputs are a
> *subset* of JSON Schema: `enum`, `pattern` and `maxLength` are accepted, while array
> `minItems`/`maxItems` and numeric `minimum`/`maximum` are **rejected with a 400**.
> Those bounds live in the zod schema — which is what decides whether an answer is
> acted on anyway — and the range is stated in the property's description so the model
> still knows it.

---

## Architecture

### A payment, end to end

```mermaid
sequenceDiagram
    participant Payer
    participant App as Claus
    participant W as Payer's wallet
    participant SC as claus_router (Soroban)
    participant L as Ledger
    participant M as Your server

    Payer->>App: opens /i/:token or /shop/:slug
    App-->>Payer: unsigned pay() for what is still due
    Payer->>W: sign
    W-->>App: signed transaction
    App->>App: decode: exactly that payment, or refuse
    App->>SC: send
    SC->>SC: split into the merchant's pots
    par Browser
        Payer->>App: confirm
    and Watcher
        App->>SC: getEvents from the cursor
    end
    App->>SC: read the transaction and its paid event back
    App->>L: USDC in, gross to in_flight
    L-->>App: posted once, or posted:false on a replay
    App->>App: applyInvoicePayment with a sum, not a delta
    App->>M: signed invoice.paid, on the transition only
    App->>L: settle with the contract's own allocations
```

### Where the money can go

```mermaid
flowchart LR
    P["Payer"] -->|"USDC, signed"| C["stellar_usdc (claus_router)"]
    C -->|"gross"| INF["in_flight:owner"]
    INF -->|"split rules"| T["tax_reserve"]
    INF -->|"split rules"| PF["platform_fee"]
    INF -->|"split rules"| POS["pos: your own pots"]
    INF -->|"remainder"| MP["merchant_payable"]
    MP -->|"release: Guardian, then your signed withdraw"| W["A Stellar address"]
    MP -->|"refund, signed, in proportion"| P
    D["Any wallet"] -->|"deposit, signed, unsplit"| POS
    MP -->|"send to @username, inside the contract"| OMP["merchant_payable: theirs"]
    W -->|"Grow: lend, signed by you"| B["Blend pool (outside the books)"]

    style W fill:#16a34a,color:#fff
    style MP fill:#0f0f0f,color:#fff
```

Every arrow that leaves the contract is signed by the merchant's own wallet, and ends
at a Stellar address they released to or back at the payer. The Guardian sits on the
only one an agent can ever propose, and an agent may only name the merchant's own
wallet or an address they have actually paid before.

### The shape of the code

```
web/src/features/     framework-free domain logic — money, splits, refunds,
                      reports, blocks, findings, the Guardian's decide()
web/src/server/       tRPC modules (router → service → schema → errors),
                      one file per agent seat, Drizzle schema + migrations
web/src/app/          App Router: the dashboard group, the canvas group,
                      public pay/invoice/shop pages, embed pages, REST + cron
web/src/components/   screens, the canvas, the landing (components/landing/claus)
packages/js/          claus-sdk — dependency-free, fetch + Web Crypto
```

---

## Setup

### Requirements

- **Node 22+** and **pnpm 10** (`corepack pnpm …` works if pnpm is not on PATH)
- **Postgres** — local for development, Neon or Render in production
- A **Privy** app id
- A Stellar **testnet** wallet (Freighter or any Wallets Kit wallet) with XLM from
  Friendbot and test USDC from faucet.circle.com — see
  [Run it on testnet](#run-it-on-testnet)
- Optional: an **Anthropic API key** *or* AWS credentials for Bedrock (without
  either, the six thinking seats are off and say so); a **Resend** key for email;
  a **Telegram** bot token for approvals

### Run it

```sh
pnpm install
cp web/.env.example web/.env.local     # Privy app id + DATABASE_URL at minimum
pnpm --filter web db:migrate           # must run before the first boot
pnpm dev                               # Next.js on :3000
```

To look around without setting up an identity provider at all, add
`NEXT_PUBLIC_DEMO_USER=demo` to `web/.env.local` and `POST /api/dev/seed` —
development only, and [`docs/setup.md`](docs/setup.md) says exactly why that is safe
(`demoUser()` also checks `NODE_ENV`, which a production build hard-codes).

### Scripts

```sh
pnpm --filter web test                                   # vitest run (888 tests)
pnpm contracts:test                                      # the Soroban contract (28 tests)
pnpm --filter web exec vitest run test/money.test.ts     # one file
pnpm --filter web exec vitest run -t "name"              # one test by name
pnpm --filter web exec tsc --noEmit                      # typecheck
pnpm --filter web biome:check                            # lint + format check
pnpm --filter web build                                  # standalone output
pnpm --filter web db:generate                            # after editing schema.ts
pnpm build:sdk                                           # packages/js
node web/scripts/webhook-receiver.mjs                    # a local sink for webhooks
```

> **Two traps worth knowing.** Run the suite with a **Postgres up**, or the
> service files that need one skip themselves and you lose the ledger, payment and
> migration guarantees without being told. And `pnpm build` needs a **syntactically
> valid** `NEXT_PUBLIC_PRIVY_APP_ID` (25 characters): the provider calls Privy while
> prerendering `/`, so a bogus id fails the build — the fix is a real id, not making
> pages dynamic.

Full guides: [setting it up](docs/setup.md) · [accepting payments](docs/api.md).

---

## How it works

### Merchant flow

```
Sign in → claim @username → make a link, an invoice or a shop → get paid → split → release
```

1. **Sign in** with Privy, then unlock with a passkey or a PIN — the account master is
   derived in the browser
2. **Claim a `@username`**: your browser signs the claim, the server stores it
3. **Open a door**: a payment link, an invoice, a shop at `/shop/<slug>`, or an API key
   and a `POST /api/v1/checkouts` from your own server
4. **Turn on USDC**: sign your split rules onto the contract with your own wallet
5. **Be paid**: the payment is split on chain, read back, posted, and the invoice
   settles, once
6. **Release**: decide it through the Guardian, then sign the withdrawal
7. **Use the balance**: receive by QR, deposit from any wallet, send to an
   `@username`, lock a pot (tighter only), or grow savings in Blend

### Payer flow

```
Open the page → connect a wallet → sign one USDC payment → the page says paid
```

Nothing a payer's browser sends is trusted. A shop order re-reads the item: sold out
refuses, a quantity is held to that item's own limit, a payer-named amount must sit
inside the shop's bounds, and `MAX_ORDER_MINOR` caps any single order however it was
reached. The browser may send **which** item, never a price.

### Agent flow

```
Facts from the ledger → a proposal → decide() → allow, ask or refuse → execute → audit
```

1. **Ask**, or let a schedule ask: a split for money that just landed, a payout that is
   due, the day written up, a shop, a follow-up letter, a question about your books
2. **The shape is validated twice** — the API constrains it, then zod decides whether
   this application will act on it at all
3. **The Guardian decides**, evaluating every rule, and records the reason
4. **An `ask` waits for you** in the dashboard or on Telegram, and your approval is bound
   to the hash of what you approved
5. **Nothing a thinking seat produced is ever written by it.** Not the page, not the
   payout, not the letter

### Shop flow

```
Describe it → read the page → argue with it → apply → publish
```

1. **Five starters** or a sentence to the Builder; a starter is rendered through the real
   page component while you are still choosing
2. **The canvas**: blocks, HTML or the page itself — three views of one stored field
3. **Ask for changes.** The page on the right becomes the answer; follow-ups refine what
   you are looking at; your pasted markup is put back where it was
4. **Fix** is only ever a check this app computed, and each one says whose it is to fix
5. **Publish** when it reads right. Putting a price in front of the public is a
   commercial decision, so it is not the model's

---

## The money path

Four steps, and only the last two may change what anyone is owed.

| # | Step | Rule that holds it together |
|---|---|---|
| 1 | **Start** — `POST /api/payments/stellar/orders` (or `links`, `storefront`) | One `payments` row per attempt; the price comes from the invoice or the stored item, never the browser |
| 2 | **Sign and send** — the payer's wallet, then `submit` | The signed transaction must be exactly that payment; the server signs nothing |
| 3 | **Posting** — USDC in, gross to `in_flight` | Only after the read-back passes `whyNotOurs()`; `ledger_txns.id` is `capture:stellar:<hash>`, so a replay returns `{posted: false}` |
| 4 | **Settlement** — `in_flight` into the pots | The contract's own allocations, which `features/split/evaluate.ts` reproduces to the cent; Σ allocations === the amount in |
| 5 | **Release** — out to a Stellar address | Guardian first, then the merchant's signed `withdraw`; posted as `withdraw:stellar:<hash>` |
| 6 | **Refund** — the way back | A signed `refund`; out of the same pots, as the contract's event says |
| 7 | **Deposit** — a top-up, from any wallet | Not a sale, so not split and no invoice; posted as `deposit:stellar:<hash>` and its own line in the settlement report |
| 8 | **Send** — to another `@username` | No token moves; `transfer` posting across both owners (`send:stellar:<hash>`), each report sees its own side |

### The ledger, in eight accounts

Account ids are **derived, never typed** — the id tells the ledger an account's kind
and its normal side.

| Account | Kind | Holds |
|---|---|---|
| `stellar_usdc` | asset | USDC the `claus_router` contract holds |
| `stellar_escrow` | asset | USDC passing through a Trustless Work escrow |
| `platform_fee` | revenue | Our cut |
| `in_flight:<owner>` | liability | Captured for this merchant, not yet split |
| `tax_reserve:<owner>` | liability | Set aside for tax |
| `merchant_payable:<owner>` | liability | Owed to the merchant, awaiting payout |
| `pos:<owner>:<slug>` | liability | One of the owner's own pots |
| `external` | — | Anything outside this system |

`balance()` reports in each kind's normal direction, so assets and liabilities both
read positive; `rawBalance()` is debit − credit for when you want the truth unprettied.

---

## The API surface

| Endpoint | Auth | For |
|---|---|---|
| `POST /api/v1/checkouts`, `GET /api/v1/checkouts`, `GET /api/v1/checkouts/:id`, `POST …/:id/void` | API key | Checkouts from your own server: create, list, read, void |
| `/api/v1/invoices` (create, list, read, void) | API key | The same invoices the dashboard sends |
| `/api/v1/payment_links` (create, list, read, change) | API key | Links with a fixed price or a payer-chosen one |
| `GET /api/v1/balances`, `GET /api/v1/reports/settlement` | API key | Each balance from the books **and** the contract; the settlement report |
| `POST /api/v1/stellar/transactions`, `…/submit` | API key + the owner's wallet signature | Build a deposit, send or withdrawal unsigned; send it once a wallet signed it |
| `POST /api/payments/stellar/orders` | the invoice token | An unsigned USDC payment for what is due |
| `POST /api/payments/stellar/links` | public | The same, for a payment link |
| `POST /api/payments/stellar/storefront` | public | The same, for a shop item |
| `POST /api/payments/stellar/submit`, `/confirm` | the payment id | Relay the signed transaction; read it back |
| `POST /api/payments/stellar/escrow`, `/escrow/step`, `/escrow/send` | the invoice token | Trustless Work escrow checkout |
| `POST /api/webhooks/telegram` | `X-Telegram-Bot-Api-Secret-Token` | Approval buttons |
| `POST /api/cron/invoices`, `/api/cron/outbox`, `/api/cron/stellar` | `Bearer $CRON_SECRET` | Scheduled work and the chain watcher |
| `GET /api/health` | public | 200 only when the database answers too |
| `/api/trpc/*` | Privy access token | The dashboard's own API |

The full reference is [`docs/api.md`](docs/api.md), served to models as
`/llms-full.txt`, with a short index at `/llms.txt`. **An API key can never
move money on its own**: a deposit, send or withdrawal is returned unsigned and
only the wallet it moves from can sign it. Keys carry **scopes** (`read`,
`write`, `move`) and an optional **expiry**; an API withdrawal may only go to
the owner's own wallet or an address already paid from the dashboard; every
change is written to the audit log under the key that made it. The
[Security section](docs/api.md#security) has the rest.

**For AI agents** there is an [Agent Skill](skills/claus/SKILL.md): when to use
the account, the three rules an agent may not bend (never sign, amounts are
strings it read, confirm before anything that sends or closes), the workflows,
and a no-install CLI (`node skills/claus/scripts/claus.mjs help`). Copy
`skills/claus` into an agent's skills folder (for Claude Code,
`.claude/skills/claus`).

Webhooks we send are signed Stripe-style: `Claus-Signature: t=…,v1=…`, with retries
and a delivery log you can read. [`claus-sdk`](packages/js) verifies them —
dependency-free, `fetch` and Web Crypto only, amounts never floats, and
`constructEvent` **throws** rather than returning null, because acting on an
unverified event is the one mistake worth designing against. `web/test/sdk.test.ts`
imports both sides, since a client library that agrees only with itself is how this
goes wrong.

---

## Deployment checklist

- [x] Login, passkey/PIN unlock, account master derived in the browser
- [x] Signed `@username` claims, verified by the payer
- [x] Payment links, invoices (one-off, recurring, reminders), sealed requests
- [x] USDC on Stellar: a Soroban contract that splits on arrival; payer-signed payments read back from the chain by the browser **and** a watcher, converging on one writer
- [x] Double-entry ledger, integer minor units, `trialBalance() === 0n`
- [x] Idempotent everywhere: `capture:stellar:<hash>`, `withdraw:stellar:<hash>`, a release keyed by its intent
- [x] Splits with largest-remainder rounding, on chain and in TypeScript, held together by shared vectors; refunds out of the same pots
- [x] Settlement report + reconciliation line, identical on screen, in CSV and in PDF
- [x] Merchant API keys, checkout API, signed webhooks with retries and a delivery log
- [x] Embed widget, no build step, no dependencies
- [x] Guardian: allow / ask / refuse, every rule evaluated, consent bound to a hash
- [x] Twelve seats filled — six deterministic, six proposing
- [x] Telegram approvals through the same functions as the dashboard
- [x] Storefronts: five starters, the canvas, twenty block kinds, drag to reorder, sanitiser + sandboxed iframe
- [x] Builder generate / edit / fix, with the thread kept per shop
- [x] Files people bring: CSV and statement parsing, reconciliation with no model near it
- [x] 888 tests / 108 files and 28 contract tests, typecheck and Biome clean
- [x] Deployed: [payus-plum.vercel.app](https://payus-plum.vercel.app); `Dockerfile` + `render.yaml` for anywhere else

**One limitation worth naming.** Cashing out through **Gaian** is built end to
end against Gaian's sandbox, but its first live order is still to come: Gaian
quotes only for a user who has passed its identity check, and our sandbox user
has not yet. Everything up to that point has been called live (signing, rates,
the KYC link, reading the sandbox VietQR, and a quote that reached the identity
gate with the Stellar shape accepted); everything after it is tested against
stubs that follow Gaian's published API ([docs/GAIAN.md](docs/GAIAN.md) §2.6). A
deployment without Gaian keys shows the old simulation, labelled as such.
Nothing else is simulated: the payment, the split, the posting, the release and
the refund all run for real on testnet.

**Deployed demo.** The live URL above still runs the build from before the move to
Stellar until it is redeployed with the Stellar env set.

---

## Hackathon submission

See [Claus on Stellar](#build-your-bridge-claus-on-stellar) above for the testnet
contract, what was built during the event, and the tools used.

| | |
|---|---|
| **Event** | Build Your Bridge (Stellar × Soroban), Dec 8–20, 2026 |
| **Payments** | USDC on Stellar testnet through the `claus_router` Soroban contract |
| **Models** | Claude, over the first-party API or Amazon Bedrock |
| **Live demo** | [payus-plum.vercel.app](https://payus-plum.vercel.app) |
| **Demo video** | [youtu.be/H3ttM43kVwE](https://youtu.be/H3ttM43kVwE) |
| **Source** | [github.com/0x1e30c3/claus-stellar](https://github.com/0x1e30c3/claus-stellar) |
| **Licence** | MIT |

Claus was first built for the PayPal AI Hackathon 2026 (November); that write-up is
kept in [`docs/submission.md`](docs/submission.md) as a record.

### Why the agents can be trusted near money

- **The agents do real work.** They propose splits, payouts, reports, pages and letters
  out of real ledger rows — not a chat bolted onto a dashboard
- **The safety is structural, not promised.** The limits are in a pure function and in
  zod schemas, so a prompt injection's best case is a refused proposal with the refusal
  written down
- **Six seats are deliberately *not* models.** Everything on the money path is code you
  can read, because "right most of the time" is the one thing a ledger may not be
- **Every claim here is held by a test**, and the tests for the thinking seats are eval
  sets: a new case goes in the file rather than into the prompt

---

## Documentation

Every deployment serves **the docs site at `/docs`**: getting started, each
part of the app, the API, webhooks, the SDK, the Agent Skill and self-hosting,
with search. Its API, SDK, skill and setup pages are read from the files below,
so the site and the repository say the same thing.

| Doc | What's in it |
|---|---|
| [Documentation index](docs/README.md) | Overview of the project docs and which notes are archived |
| [`/docs`](web/content/docs) | The docs site: product guide pages in `web/content/docs`, the rest read from the files below |
| [Setting it up](docs/setup.md) | What to install, which keys to get, how to deploy |
| [Accepting payments](docs/api.md) | The widget, the checkout API, signed webhooks, `claus-sdk` |
| [`docs/HACKATHON.md`](docs/HACKATHON.md) | The Build Your Bridge plan, the facts checked against each Stellar tool, and the decisions |
| [Development notes](docs/development.md) | Open design questions (savings pots and their locks first), remaining work, and the checklist to the deadline |
| [The earlier plan](docs/plan.md) | Archived: the PayPal-era work plan, written as it happened |
| [The earlier submission](docs/submission.md) | Archived: the PayPal AI Hackathon write-up |
| [`CLAUDE.md`](CLAUDE.md) | The map for anyone, or anything, changing this code |

---

## License

MIT — see [LICENSE](LICENSE).

---

> Six seats keep the books. Six seats do the thinking. Not one of them can move a cent.
