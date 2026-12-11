Two calls, and a signature between them that only the wallet can make:

```sequence
actors: Your code, Claus API, Wallet, Stellar
Your code -> Claus API: POST /api/v1/stellar/transactions
Claus API --> Your code: unsigned xdr and a summary
Your code -> Wallet: show the summary, ask to sign
Wallet --> Your code: signed_xdr
Your code -> Claus API: POST …/transactions/submit
note Claus API: exactly that move, for this account?
Claus API -> Stellar: send it
Stellar --> Claus API: the contract's event
Claus API --> Your code: confirmed, with its hash
```
