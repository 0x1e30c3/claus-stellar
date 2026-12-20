# Balance and pots

**Balance** shows what the contract holds for you, target by target, beside
what your books say. When the two differ, the difference is shown: a posting
the books have no record of is exactly what you want to hear about.

## Receive

Two different promises, and the screen says which one the QR code is:

- **Your pay link**: the payment is split by your rules and recorded.
- **Your wallet address**: USDC lands in your wallet, outside your pots and
  outside the books.

## Deposit

Top up a pot, the tax reserve or what is yours, from your own wallet or
anyone else's. A deposit is not a sale, so it is not split, and only the
wallet that signs pays. The contract refuses a target your on-chain rules do
not name.

## Send to a @username

Move part of any open balance to another Claus account. It never leaves the
contract, so it lands in their balance the moment you sign, with no token
transfer and no trustline on their side. You type a @username; the address
is looked up from their own activation, never typed.

## Lock a pot

Lock a pot until a date, until it reaches a goal, or both. While the lock
holds, the contract refuses any withdrawal from that pot. A lock can only be
made stricter until it opens.

## Withdraw and release

Take any open balance out to your own wallet or to another Stellar address.
You sign `withdraw` in your wallet. The tax reserve stays set aside until you
move it.

A **release** is the same withdrawal decided first by the Guardian, which is
how the agents propose paying someone. It is two acts: the Guardian approves
a pending release, then you sign the withdrawal. A release can only ever be
paid once.

```flow
Propose :: An agent or your **Release** button names an amount and an address
Decide :: The Guardian checks it; a pending release is written, nothing moves
Sign :: You sign `withdraw` in your wallet for exactly that release
Settle :: The contract's event marks the release paid, with its hash
```

## Cash out to a bank or e-wallet, via Gaian

**To a bank or e-wallet**, beside **Withdraw**, pays a local bank or e-wallet
QR code in another country with USDC from your own wallet. **Gaian** pays the
recipient in their currency: dong, pesos, reais.

1. **Verify once** in **Settings → Cash out through Gaian**. Gaian collects
   your documents on its own page; Claus never sees them. Each country opens
   separately.
2. **Paste the QR's text** and press **Read the QR**. You see who it pays and
   at which bank before any money is mentioned.
3. **Get the price.** Gaian's binding figures: what they receive, what you
   pay in USDC, the rate and the fees. The price is held for two minutes.
4. **Sign and pay.** Your wallet signs one payment. Gaian builds it; Claus
   checks it is exactly the payment you were shown (amount, destination,
   memo, expiry) before your wallet sees it and again before it is sent.
5. **Follow it.** The order list under the form shows each payment's status
   until Gaian has paid, and you get an email when it ends.

If your wallet holds less USDC than the price, the form offers to move the
difference out of your balance first: a second signature, then a fresh price.
You can also pay with **XLM**: the payment then converts on the way, and
spends at most the amount Gaian states.

Things to know:

- The USDC leaves your wallet for Gaian. It is not posted to your books as a
  sale or a payout, because it already left them when it moved to your wallet.
- Once your USDC reaches Gaian it cannot be pulled back from Claus. If Gaian
  then fails to pay, its support refunds it.
- A Stellar payment's amount and addresses are public, like any Stellar
  payment. The recipient's name and your identity are never put on chain.
- On a deployment without Gaian keys, this button reads **To a bank
  (simulated)**: it shows an amount at Reflector's rate, records the request,
  and moves no money.

## Escrow

A shop item can be sold through **Trustless Work** escrow: the money is held
until the order is released, and the books show it funded and then released.

## Related

- See [Markets and swaps](/docs/markets) for FX rates, DEX charts and the
  USDC/XLM swap.
- See [Savings](/docs/savings) for putting money to work in Blend, DeFindex or
  a Treasury bond.
