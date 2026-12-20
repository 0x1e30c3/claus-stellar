# @claus/cli

Small no-dependency CLI for the Claus public API.

```sh
export CLAUS_BASE_URL="https://your-claus.example.com"
export CLAUS_API_KEY="claus_sk_..."

node claus.mjs help
node claus.mjs balances
node claus.mjs checkout --amount 25.00 --reference order_1042 --idempotency-key order_1042
```

If installed/published as a package, the same script is exposed as the `claus` bin.

Notes:
- Uses only Node 18+ built-ins (`fetch`).
- Never signs transactions; `prepare` returns unsigned XDR and `submit` sends signed XDR.
- For safe retries on POST commands, pass `--idempotency-key`.
