import { describe, expect, it } from "vitest";
import { hashIdempotencyKey } from "../src/server/modules/developer/idempotency";

describe("idempotency key storage", () => {
  it("stores a fixed-length one-way digest, not the client key", () => {
    const raw = "customer-order-secret-123";
    const digest = hashIdempotencyKey(raw);
    expect(digest).not.toBe(raw);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(hashIdempotencyKey(raw)).toBe(digest);
  });
});
