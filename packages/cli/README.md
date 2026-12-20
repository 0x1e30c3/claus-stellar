# @claus/cli

Small no-dependency CLI for the Claus public API.

```sh
export CLAUS_BASE_URL="https://your-claus.example.com"
export CLAUS_API_KEY="claus_sk_..."

node claus.mjs help
node claus.mjs balances
node claus.mjs checkout --amount 25.00 --reference order_1042 --idempotency-key order_1042
node claus.mjs webhook
node claus.mjs webhook-set --url https://yourapp.example/hooks/claus
node claus.mjs webhook-rotate
```

Package: `@claus/cli` (bin `claus`).

```sh
npx -y @claus/cli@latest help
```

The CLI still uses the same `CLAUS_BASE_URL` + `CLAUS_API_KEY` env vars.

Notes:
- Uses only Node 18+ built-ins (`fetch`).
- Never signs transactions; `prepare` returns unsigned XDR and `submit` sends signed XDR.
- For safe retries on write commands (POST/PUT/DELETE), pass `--idempotency-key`.
