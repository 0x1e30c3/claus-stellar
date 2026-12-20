# Agent notes for Claus development

Read this before changing the SDK or public API. Keep this file tracked; do not add it to `.gitignore`.

## Current work on `dev`

- SDK prep includes API version header support (`Claus-Version: 2026-12-18`), optional client `Idempotency-Key`, package metadata/license, and owner-scoped ledger summary/entries endpoints + SDK methods.
- Server idempotency has been added for create-only routes: `POST /api/v1/invoices`, `POST /api/v1/payment_links`, and `POST /api/v1/checkouts`.
- Idempotency keys are scoped to API key ID and stored as SHA-256 digests. Request fingerprints hash method, path, and canonical validated payload. Mutation and response persistence are designed to use the same DB transaction. Same request replays the original status/body; reuse with a different request returns 422.
- Invoice retries without a caller-supplied number must fingerprint consistently; regression test exists.
- Do not extend this behavior to Stellar transaction submission. External chain submission cannot be made atomic with PostgreSQL by this wrapper; a separate reconciliation design is required.
- Auth and scope checks must remain before idempotency lookup/replay. Never persist the raw client key or raw request body.

## Verification caveats / remaining decisions

- Last verification: full web suite reported 717 passed / 224 skipped; TypeScript check and Next.js build passed; SDK build passed; `git diff --check` passed.
- `web/test/idempotency.test.ts` (real PostgreSQL concurrency/migration test) was skipped because the local PostgreSQL test URL requires credentials and `CLAUS_TEST_DATABASE_URL` is not configured. Do not treat mocked route tests as proof of DB atomicity; run the integration test with an isolated test DB before production rollout.
- `api_idempotency_keys` currently has no TTL or cleanup policy. Do not delete keys automatically or assume reuse after expiry is safe: that can permit duplicate mutations. Decide and document a retention/replay contract first. Stored response bodies may include invoice/checkout URLs or customer data; review retention/access controls before production.
- Checkout replay intentionally returns the original creation-time response, which may be stale after later payment state changes.
- These changes are uncommitted and unpublished. Preserve the existing worktree; do not reset/rebase or change branches without explicit approval. Do not publish npm unless separately authorized.
