# Setup

How to run the app locally.

> **Status:** the previous payment rail (an in-browser wallet) and every
> screen that depended on it have been removed. What runs today is the shell:
> login and account unlock, usernames,
> payment links, invoices, encrypted requests, the merchant API with signed
> webhooks, and the embed widget — with no payment rail behind them.

## 1. Requirements

- Node 22+ and pnpm 10
- Postgres 14+: local, or a managed instance (Render, Neon, Supabase)
- A [Privy](https://dashboard.privy.io) app (login only)
- Optional: a [Resend](https://resend.com) API key for email notifications

## 2. Install

```sh
pnpm install
cp web/.env.example web/.env.local
```

## 3. Configure `web/.env.local`

### Privy

1. Create an app in the Privy dashboard and enable **Email** and **Google**
   (passkey login is optional).
2. Turn off embedded wallets. The app derives its own keys in the browser.
3. Under **Configuration → App settings → Allowed origins**, add
   `http://localhost:3000`. Without it the console shows `Origin not allowed`
   and sign-in does nothing.
4. Copy the app ID into `NEXT_PUBLIC_PRIVY_APP_ID` and `PRIVY_APP_ID`, and the
   secret into `PRIVY_APP_SECRET`.

A valid app ID is also needed to run `pnpm build`: the Privy provider refuses
to initialize without one, and prerendering then fails.

### Postgres

Set `DATABASE_URL`, for example `postgres://localhost:5432/claus` or the
connection string of a managed instance. Create the database first, then
apply the schema:

```sh
createdb claus                      # or whatever the URL names
pnpm --filter web db:migrate        # applies web/drizzle/*.sql
```

On macOS with Homebrew, `brew install postgresql@17 && brew services start
postgresql@17` gets you a server. The formula is keg-only, so put its
binaries on your PATH (`export PATH="/opt/homebrew/opt/postgresql@17/bin:$PATH"`)
before `createdb` and `psql`.

After editing `src/server/db/schema.ts`, run `pnpm --filter web db:generate`
to write a new SQL migration, then `db:migrate` again.

### Email notifications (optional)

`RESEND_API_KEY`, `EMAIL_FROM` and `APP_URL`. Leave them empty to run without
email.

### Stellar (needed to take a payment)

Claus is paid in USDC on Stellar and nothing else. Every value in this block
of `.env.example` is public — the server never holds a Stellar secret; payers
and merchants sign in their own wallets (Freighter, xBull, Albedo, … through
Stellar Wallets Kit).

1. Leave `STELLAR_NETWORK=testnet` and `NEXT_PUBLIC_STELLAR_NETWORK=testnet`.
   Mainnet is a deliberate change, not a default.
2. `CLAUS_ROUTER_CONTRACT_ID` is the deployed `claus_router`. `.env.example`
   carries the testnet deployment; to deploy your own, `pnpm contracts:test`,
   `pnpm contracts:build`, then `pnpm contracts:deploy` (needs the
   `stellar` CLI and a funded testnet identity). Empty turns payments off:
   the pay pages say the merchant does not take payments yet.
3. `STELLAR_READ_ACCOUNT` is any funded G-address, used only as the source of
   read-only simulations. No key is needed for it.
4. Leave `STELLAR_RPC_URL`, `STELLAR_HORIZON_URL`, `STELLAR_USDC_SAC` and
   `REFLECTOR_FX_CONTRACT_ID` empty for the network's defaults.

To try a payment you need a testnet wallet with XLM (Friendbot) and test USDC
(Circle's testnet faucet), and a USDC trustline on it. A merchant turns the
rail on from the dashboard (**Turn on USDC**), which signs their split rules
onto the contract with their own wallet.

**Releasing money.** A release is decided on the dashboard (through the
Guardian, like an agent's proposal) and then signed by the merchant's wallet:
`withdraw` out of the contract to the chosen Stellar address. Until it is
signed it is `pending` and nothing has moved. Refunds work the same way — the
merchant signs, and the contract pays the original payer back.

**The watcher.** `/api/cron/stellar` (`Authorization: Bearer $CRON_SECRET`)
reads the contract's events and records any payment whose payer closed the
tab before it was confirmed. It keeps its cursor in `stellar_sync` and
writes a gap to the audit log rather than skipping silently. Amounts are
always read back from the chain, never taken from a browser.

**Optional partners.** `TRUSTLESS_WORK_API_KEY` turns on escrow checkout for
shop items marked *escrow*. **Gaian** (cash-out to a local bank or e-wallet):
with `GAIAN_API_KEY` and `GAIAN_API_SECRET` set, Withdraw offers **To a bank or
e-wallet**, which pays a QR through Gaian from the owner's wallet (sandbox unless
`GAIAN_API_URL` says otherwise). For order updates by push, register the webhook
with `node web/scripts/gaian-probe.mjs webhook https://<your deployment>` and copy
the secret it writes to `web/.gaian-probe.json` into `GAIAN_WEBHOOK_SECRET`;
without it, `/api/cron/outbox` polls instead. Without the keys the button is
**To a bank (simulated)**: a Reflector-rate quote, recorded, labelled simulated,
nothing posted to the books.

### The agents (optional)

Either route works. Without one, five seats are off and say so, and the
Advisor answers in plain mode: by rule, from the same six queries, with no
model.

```sh
# Route 1 — the first-party Claude API
ANTHROPIC_API_KEY=sk-ant-...

# Route 2 — Amazon Bedrock
ANTHROPIC_BACKEND=bedrock
BEDROCK_AWS_REGION=ap-southeast-2
BEDROCK_MODEL_ID=au.anthropic.claude-sonnet-4-6
```

Credentials for Bedrock come from the ordinary AWS chain: environment
variables, `AWS_PROFILE`, an IAM role, or a Bedrock API key in
`AWS_BEARER_TOKEN_BEDROCK`.

Two things catch people out:

- **Model ids differ by region.** The Messages endpoint serves bare ids
  (`anthropic.claude-opus-5-5`) from **us-east-1 only**; everywhere else you
  need an inference profile (`au.…` in Sydney, `us.…`, `global.…`), which
  goes through a different endpoint. The app picks the right client from the
  shape of the id.
- **An ACTIVE profile is not access.** A profile can be listed as ACTIVE in
  your region while the account still has no entitlement to the model behind
  it; the call then fails with `permission_error`. Grant it in the Bedrock
  console under **Model access**, in that region.

### Vercel instead of Render

It works, and two things that need care on Render come free here: there is no
Docker stage, and `NEXT_PUBLIC_*` is already present at build time, so the
Privy and Stellar network values need no build arguments. `next.config.mjs` turns the
standalone output off when `VERCEL=1`, which Vercel sets itself.

What does not come free is the outbox. `render.yaml` runs it **every minute**,
and that worker is what posts a capture whose payer closed the tab before the
browser could confirm, and what expires stale proposals. On Vercel:

- **Pro** — add it to `web/vercel.json` beside the daily invoice run:
  `{ "path": "/api/cron/outbox", "schedule": "* * * * *" }`. Vercel sends
  `Authorization: Bearer $CRON_SECRET` on its own once `CRON_SECRET` is set,
  which is exactly what the route checks.
- **Hobby** — a cron more frequent than daily is refused at deploy time, so
  point something external at it instead (a free scheduler, or a GitHub
  Actions workflow) with the same Bearer header. Leaving it unrun is the one
  choice to avoid: money stays in `in_flight` until something calls it.

Postgres is not included either way; Neon or Supabase both work, and
`DATABASE_URL` is all the app wants. Through the Vercel Marketplace:

- **Neon** sets `DATABASE_URL` (pooled, which is what serverless functions
  should use) and `DATABASE_URL_UNPOOLED`. Run migrations against the
  unpooled one: `DATABASE_URL=$DATABASE_URL_UNPOOLED pnpm --filter web db:migrate`.
- **Upstash Redis** sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Rate limits
  are then counted in Redis; without it each serverless instance counts in its
  own memory, which on Vercel means the limits barely hold.
- **Resend** sets `RESEND_API_KEY`. `EMAIL_FROM` is still yours to set, on a
  domain Resend has verified.

### The public demo (two modes)

The development shortcut above hands *you* a fixed account on your own
machine. The public demo is a different thing and runs in production: one
sandbox per visitor, so a judge can try the flow without an account and
without standing in anyone else's.

```sh
NEXT_PUBLIC_PUBLIC_DEMO=true
DEMO_SECRET=<a long random string>   # falls back to CRON_SECRET
```

A visitor's sandbox is named `demo-xxxxxxxx` and lives in a signed,
http-only cookie for two weeks. The hyphen is the isolation: `usernameSchema`
forbids one, so a demo sandbox can never collide with an account someone
claimed, and no guessing lands a visitor on a real person's rows.

What a demo account may not do is fenced in code, not by `NODE_ENV`:

- **Never sends a payout.** Payouts can be approved on a sandbox app, and the
  demo puts a Release button with a free-text destination in front of
  strangers. `isDemoOwner` forces `payout.simulated` in `payouts.service.ts`.
- **Never sends email.** `sendEmail` takes a required `owner` — required so
  the compiler names every call site — and refuses for a demo account.
  Without it the demo is a way to send mail to any address from a domain you
  verified.
- **Never links Telegram**, which would bind a stranger's chat to a sandbox.

**Test funds.** On testnet, every pay button (invoice, pay link, shop) and
the dashboard's "Turn on USDC" steps offer **Get test USDC for your wallet**
(`TestFundsButton` → `POST /api/payments/stellar/faucet`). Circle's testnet
USDC has no faucet a program can call, so it is Friendbot for a new account,
then one trade the visitor's own wallet signs: a USDC trustline if missing,
and 1 000 test XLM sold into USDC on the testnet order book with a 3% floor.
The server signs nothing; the signed copy is held to exactly that trade
(`readFaucetTrade`) before it is sent, so the public route cannot relay
anything else. Limited per caller and per wallet; refused on mainnet.

Every screen carries a band saying what this is. Demo accounts accumulate,
one per visitor: there is no cleanup job yet, so delete them between rounds
if you run this for long.

### Approvals on Telegram (optional)

Create a bot with [@BotFather](https://t.me/BotFather), put its token in
`TELEGRAM_BOT_TOKEN`, choose any long string for `TELEGRAM_WEBHOOK_SECRET`,
and point Telegram at the route:

```sh
curl -X POST "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -d url="https://<your-host>/api/webhooks/telegram" \
  -d secret_token="$TELEGRAM_WEBHOOK_SECRET"
```

Give the bot its command menu too, so the ⌘ button in Telegram lists them:

```sh
curl -X POST "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setMyCommands" \
  -H 'content-type: application/json' \
  -d '{"commands":[
        {"command":"status","description":"What is waiting for you right now"},
        {"command":"ask","description":"Ask the Advisor, from your own rows"},
        {"command":"today","description":"The Reporter on the day"},
        {"command":"help","description":"What this bot can do"},
        {"command":"unlink","description":"Stop sending approvals to this chat"}
      ]}'
```

Then open **Settings → Approvals on Telegram**, press *Link a chat*, and send
the bot the `/start <code>` it gives you. The code works once and only for
that account. After that, anything the Guardian holds arrives in the chat
with Approve and Refuse on it.

A chat can do no more than you can: the buttons call the same
`approveProposal` / `refuseProposal` the dashboard calls, so the hash check,
the expiry and the audit trail are identical — the trail just records
`via: "telegram"`. Without a token the feature is off and the settings row
says so.

### Looking around without any keys

The dashboard needs an identity provider, which is a lot to set up just to
see the screens. So there is a demo account:

```sh
echo 'NEXT_PUBLIC_DEMO_USER=demo' >> web/.env.local
pnpm dev
curl -X POST http://localhost:3000/api/dev/seed
```

You are now signed in as `@demo`, with split rules, three invoices (one paid
through the rail and partly refunded), a payment link, a published shop at
`/shop/kopi-senja`, and a proposal the Guardian is holding. The seed is
idempotent — run it again and it adds only what is missing.

The money all comes from one number, `DEMO_PAID` at the top of
`web/src/app/api/dev/seed/route.ts`. Everything beside it is derived by the
real code rather than written down: 10% set aside for tax, 5% into a pot,
the rest yours. Change it
to `"100"` or `"1000"` and the whole picture moves with it, because the
seeded capture goes down the same path a real one does.

It only writes to an empty account, so re-running it with a different amount
means clearing the demo rows first. That is a delete against your own
database and nothing here will do it for you:

```sh
psql "$DATABASE_URL" -c "delete from ledger_entries; delete from ledger_txns;
  delete from payments; delete from refunds; delete from advisor_turns;
  delete from proposals; delete from invoices;"
curl -X POST http://localhost:3000/api/dev/seed
```

Two guards keep this where it belongs: the username has to be set
deliberately, and `NODE_ENV` has to be `development`, which a production
build hard-codes to `production`. `/api/dev/seed` answers 404 anywhere else,
and the real authentication checks are not loosened — the demo session
carries a genuine username claim and genuine keys.

### Deploying

`render.yaml` is a blueprint for [Render](https://render.com): the web
service, a Postgres 17 database, and the two schedules. Point Render at the
repository and it creates all four; the secrets are the entries marked
`sync: false`, which you paste once.

Anywhere else, the `Dockerfile` is self-contained:

```sh
docker build -t claus \
  --build-arg NEXT_PUBLIC_PRIVY_APP_ID=... \
  --build-arg NEXT_PUBLIC_STELLAR_NETWORK=testnet .

docker run -p 3000:3000 \
  -e DATABASE_URL=postgres://... \
  -e APP_URL=https://pay.example.com \
  -e CRON_SECRET=... claus
```

Three things worth knowing:

- **The two `NEXT_PUBLIC_*` values are needed at build time**, not at run
  time: Next inlines them into the browser bundle. They are public ids, not
  secrets. Render passes a service's environment variables to the Docker
  build as build arguments, which is why the Dockerfile declares them as
  `ARG`; if your host does not, pass them with `--build-arg`.
- **Migrations run before the server accepts a request.** The entrypoint
  applies them and only then starts Next, so a deploy cannot serve a build
  against a schema it does not have. Set `RUN_MIGRATIONS=false` to take that
  into your own hands.
- **`/api/health`** answers 200 only when the database answers too; it is the
  health check path in the blueprint.

Afterwards, point the Telegram webhook at the new host
(`/api/webhooks/telegram`), if you use it.

### Background work (recurring invoices, reminders, the money path)

`CRON_SECRET` protects three routes:

| Route | What it does | How often |
|---|---|---|
| `GET /api/cron/invoices` | issues due recurring invoices, sends overdue reminders | daily |
| `GET /api/cron/outbox` | runs queued money-path work (a settlement that failed inline), expires stale proposals | every minute |
| `GET /api/cron/stellar` | the event watcher: records payments, withdrawals and refunds the browser did not report | every minute |
| `GET /api/cron/grow` | reads every savings position and venue price, emails a warning when a position cannot be paid out in full | hourly |

`render.yaml` schedules all four — as containers that share the app's image and
call the routes with `web/scripts/cron.mjs`, so a missed run shows up as a
failed job rather than a quiet success. (`web/vercel.json` schedules only
the first, for a Vercel deploy; `.github/workflows/outbox.yml` calls outbox and stellar,
`.github/workflows/grow.yml` calls grow.) Locally you can call any of them by hand:

```sh
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/invoices
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/outbox
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/stellar
```

## 4. Run

```sh
pnpm dev                 # http://localhost:3000
```

Sign in, unlock with a passkey or a 6-digit PIN, and claim a username. From
there the dashboard shows what you are owed and what the ledger says; the server
modules behind them are live and reachable over tRPC.

## 5. Checks

```sh
pnpm --filter web test                  # vitest
pnpm --filter web exec tsc --noEmit     # types
pnpm --filter web biome:check           # lint + format
```

Service tests that need a database create a disposable one on a local
Postgres, migrate it, and drop it afterwards; they skip themselves when no
server is reachable (`CLAUS_TEST_DATABASE_URL`, default
`postgres://localhost:5432/postgres`).
