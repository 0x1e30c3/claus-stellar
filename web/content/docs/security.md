# Security model

## Your keys stay in your browser

You sign in with Privy, then protect your account with a **passkey** (PRF)
or a six-digit **PIN** (Argon2id). Either produces an account key in your
browser. The keys for your @username claim, your messages and your local
vault are derived from it there. None of them is ever sent to the server or
stored unencrypted.

## Claus signs nothing

```flow
Build :: Claus writes the transaction, with your address as its source
Sign :: Your wallet shows it, and only you can sign it
Check :: Claus refuses anything but exactly what it built
Read back :: The books follow the chain's own event, never the request
```

Every transaction that moves money is built unsigned, with **your** address
as its source, signed in your wallet, and checked on the way back:

- a payment must be exactly the payment it was started for;
- a withdrawal must be exactly the release that was approved;
- a savings move must be exactly the shape Claus built.

Anything else is refused before it is sent.

## The chain decides amounts

Nothing is recorded until the transaction is read back from Stellar and its
event matches. Payments, refunds, deposits, sends and withdrawals all follow
the contract's own events.

## The API

API keys carry **scopes** (`read`, `write`, `move`) and an **expiry**. The
scope a request needs is computed from its method and path, so a new
endpoint cannot forget to ask. Requests are rate limited, bodies are capped,
and every call that changes something is written to an audit log, never with
its body. An API key can build a withdrawal but never sign one, and only to
an address you have already been paid out to. See [API security](/docs/api-security).

## Webhooks

Every webhook is signed with HMAC (`Claus-Signature: t=…,v1=…`). Verify it
before you trust it; the SDK does it for you. See [Webhooks](/docs/webhooks).

## Shop pages

Pasted HTML is sanitised on the server and shown in a sandboxed frame with
scripts switched off. Links may only be `https` or `mailto`.
