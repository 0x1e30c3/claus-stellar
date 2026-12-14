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

Every chart can also be opened as a table.

### Cash out rates, via Gaian

**Cash out, via Gaian** shows what 1 USDC becomes in each country's own money
if you cash out through **Gaian**. Which countries appear comes from Gaian's
own answer, so a country it starts or stops serving appears or goes without
a change to Claus. Where Reflector prices the same currency, each row also
shows Reflector's dollar rate and how much less (or more) Gaian pays. That
difference is the cost of cashing out, and it is one you can check. Where
Reflector does not price the currency, the row says there is nothing to
compare with rather than guessing.

These rates are **indicative**. The quote you get when you cash out is the
only figure that binds. On a deployment without Gaian keys, the panel says it
is not connected.

### Swap USDC and XLM

The XLM/USDC page has a **Swap** box beside its chart. It trades the wallet
you connected when you turned on the Stellar rail, on the order book the page
shows:

1. Choose **Buy XLM** or **Sell XLM** and type what you pay. **Max** fills
   in what the wallet can actually spend: Stellar keeps 0.5 XLM in reserve
   for each thing an account holds, and a little more is kept for the fee.
2. The box quotes what you would get and refreshes every 15 seconds.
3. Choose how far the price may move while you sign: 0.5%, 1% or 3%. That
   floor is written into the transaction itself, so the trade fills at that
   or better, or does not happen at all.
4. Your wallet signs. Claus checks that what you signed is a trade from your
   wallet to itself, between USDC and XLM, with a floor, before it is sent.

A swap does not touch your Claus balances, which sit in the contract, and it
is not recorded in your books: it is your wallet trading with itself. Each
one is noted in the audit log. Selling XLM from a wallet that cannot hold
USDC yet adds the trustline in the same transaction.

Only USDC and XLM are offered. The Treasury bond is bought in
**Savings**, where its eligibility statement comes first.

> [!WARNING]
> On testnet, the order book is a playground anyone can move, and the
> crypto oracle is test data. Neither is what these trade for with real
> money. The currency oracle tracks the real rates.

