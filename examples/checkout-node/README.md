# Claus checkout + webhook (Node example)

Minimal example using `@claus/js`.

## Setup

```sh
pnpm install
# or build SDK from repo: pnpm --dir ../.. build:sdk
export CLAUS_BASE_URL="https://your-claus.example.com"
export CLAUS_API_KEY="claus_sk_..."
export CLAUS_WEBHOOK_SECRET="whsec_..."
node server.mjs
```

## Flow
- `POST /create-checkout` creates a checkout (with idempotency key).
- `POST /webhook` verifies the Claus signature using the raw request body.
- On `checkout.paid`, fetch the checkout by id before fulfilling.
