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

## Escrow

A shop item can be sold through **Trustless Work** escrow: the money is held
until the order is released, and the books show it funded and then released.

## Markets

**Markets** lists what your money is worth elsewhere, from sources you can
follow: currency rates and gold from **Reflector**'s currency oracle (the same
feed invoices in those currencies are priced with), coins from Reflector's
crypto oracle, and what 100 USDC buys on the **Stellar DEX** right now, for
XLM and the Treasury bond. Each list is whatever the oracle itself says it
prices, so a symbol it adds appears and one it drops is gone. A row whose
source does not answer says why instead of showing a number.

Open any row to read that market in full:

- **A currency or a coin** shows its price over as many hours as the oracle
  still holds (about a day on testnet), hourly and then every five minutes,
  with the high, the low and the change across that window.
- **A DEX pair** shows the order book (what is offered at each price, and how
  much sits at that price or better), the latest trades and which side took
  them, and a day of hourly candles with their volume.

It is a reading, not a trading desk: nothing on these pages builds a
transaction. Every chart can also be opened as a table.

> [!WARNING]
> On testnet, the order book is a playground anyone can move, and the
> crypto oracle is test data. Neither is what these trade for with real
> money. The currency oracle tracks the real rates.

