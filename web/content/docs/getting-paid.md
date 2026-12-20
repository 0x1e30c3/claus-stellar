# Getting paid

Every way of getting paid ends in the same place: an invoice row, a payment
the payer signed in their own wallet, a split done by the contract, and a
posting in your books once the payment is read back from the chain.

## Your profile

`/pay/@you` is a page anyone can pay you from, for any amount they choose.
Share it, or put its QR code on a counter.

## Payment links

A payment link is a page for one thing: a fixed price, or an amount the payer
names inside bounds you set. Create them under **Links**. Each one has its
own address, and you can switch it off and on without changing the address.

## Invoices

Under **Invoices** you can send:

- **One-off invoices**, with line items, tax and a due date. The client gets
  an email with a private link (`/i/<token>`), served `noindex` and with no
  referrer, and can pay it there.
- **Recurring invoices**, issued on a schedule. A run is claimed in the
  database before it is issued, so two runs at once cannot issue the same
  invoice twice.
- **Reminders** for a client who is late.
- **Invoices in a local currency**, priced at Reflector's on-chain rate and
  stored in USD with the quote kept beside it. Only the currencies the feed
  actually serves are offered.

You can also **import invoices** from a CSV or a document. The file is read
in your browser and shown before anything is created, and every row goes
through the same checks as an invoice you typed.

An invoice can be **marked as paid** by hand, for money that arrived some
other way.

## Shops

A shop is a page of items at `/shop/<slug>`: fixed prices, quantities,
sold-out states, and items where the payer names the amount within bounds.
Edit it on the **canvas**: the controls on the left, your real page on the
right at a phone's, a tablet's or a full width.

- Start from one of five starters, or paste a design of your own as HTML.
- Edit as blocks, as HTML, or by clicking the words on the page.
- Ask the **Builder** agent for a page or for changes. Its answer is shown on
  the page itself before you apply it, and nothing is published until you
  press **Save**.

Pasted HTML is sanitised and shown in a sandboxed frame that cannot run
scripts. Every price a payer sends is checked against the stored item, so a
browser cannot name its own price.

## What the payer sees

The payer opens your link, connects any Stellar wallet through Stellar
Wallets Kit, and signs one `pay` call for exactly what is due. Claus checks
the signed transaction is exactly that payment before sending it. Once it is
read back from the chain, the invoice turns **paid**, you are notified,
the client gets a receipt, and your server gets a webhook, each once.

```sequence
actors: Payer, Wallet, Claus, Contract
Payer -> Claus: open the pay page
Claus --> Payer: an unsigned pay call
Payer -> Wallet: review and sign
Wallet -> Claus: the signed transaction
note Claus: is it exactly that payment?
Claus -> Contract: send it
note Contract: split into your pots
Contract --> Claus: the event, read back
note Claus: invoice paid, books, webhook
```

## Refunds

Refund a payment from its row. You sign `refund` in your wallet, and the
contract pays the original payer back **out of the pots the payment went
into**, in proportion. The invoice becomes owed again, and no second receipt
is sent.

## From your site or server

For a fixed link you can paste into a website, use the [website widget](/docs/widget).
For one order created by your backend, use the [Checkout API](/docs/checkouts).
Both end in the same hosted payment flow and the same signed webhook.

