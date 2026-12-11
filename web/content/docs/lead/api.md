A checkout from your server, end to end:

```sequence
actors: Your server, Claus, Payer
Your server -> Claus: POST /api/v1/checkouts
Claus --> Your server: a checkout, with its url
Your server -> Payer: send them to the url
Payer -> Claus: pays in their own wallet
note Claus: read back from Stellar, recorded once
Claus -> Your server: checkout.paid, signed
```
