What your endpoint does with every delivery, in this order:

```flow
Read the raw body :: Before any JSON parsing, byte for byte
Check the signature :: `v1` is HMAC-SHA256 of `t.body` with your secret
Check the time :: Refuse a `t` more than 5 minutes away
Handle it once :: Deliveries can repeat: key on `data.id` or `data.reference`
```
