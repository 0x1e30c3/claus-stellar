# Claus + Next.js App Router (example)

Minimal App Router example:
- `POST /api/create-checkout` creates a checkout with an idempotency key.
- `POST /api/webhooks/claus` verifies the webhook signature from the **raw** body.

## Env

```sh
CLAUS_BASE_URL=https://your-claus.example.com
CLAUS_API_KEY=claus_sk_...
CLAUS_WEBHOOK_SECRET=whsec_...
```

## Notes
- Use `claus-sdk` on the server only.
- Do not parse JSON before signature verification; pass `await request.text()`.
- Webhooks are at-least-once; dedupe by `event.data.id` / your `reference`.
- Before fulfilling, fetch the checkout by id (`source of truth`).
