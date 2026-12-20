# Markets and swaps

**Markets** shows what your money is worth elsewhere, from sources you can follow.
Prices come from public on-chain or oracle data, so a row whose source does not
answer says why instead of showing a number.

> [!NOTE]
> On testnet, the order book is a playground anyone can move, and the crypto
> oracle is test data. Neither is what these trade for with real money. The
> currency oracle tracks real rates.

## What you see

Markets lists:

- **Currency rates and gold** from Reflector's currency oracle (the same feed
  used to price invoices in supported currencies).
- **Coins** from Reflector's crypto oracle.
- **What 100 USDC buys on the Stellar DEX** right now, for XLM and the Treasury
  bond.

Each list is whatever the oracle itself says it prices, so a symbol it adds
appears and one it drops is gone.

Open any row to read that market in full:

- **A currency or a coin** shows its price over as many hours as the oracle
  still holds (about a day on testnet), hourly and then every five minutes,
  with the high, the low and the change across that window.
- **A DEX pair** shows the order book (what is offered at each price, and how
  much sits at that price or better), the latest trades and which side took
  them, and a day of hourly candles with their volume.

Every chart can also be opened as a table.

## Cash out rates, via Gaian

**Cash out, via Gaian** shows what 1 USDC becomes in each country's own money
if you cash out through Gaian. Which countries appear comes from Gaian's own
answer, so a country it starts or stops serving appears or goes without a
change to Claus.

Where Reflector prices the same currency, each row also shows Reflector's
dollar rate and how much less (or more) Gaian pays. That difference is the
cost of cashing out, and it is one you can check. Where Reflector does not
price the currency, the row says there is nothing to compare with rather than
guessing.

These rates are **indicative**. The quote you get when you cash out is the
only figure that binds. On a deployment without Gaian keys, the panel says it
is not connected.

## Swap USDC and XLM

The XLM/USDC page has a **Swap** box beside its chart. It trades the wallet
you connected when you turned on the Stellar rail, on the order book the page
shows:

1. Choose **Buy XLM** or **Sell XLM** and type what you pay. **Max** fills in
   what the wallet can actually spend: Stellar keeps 0.5 XLM in reserve for
   each thing an account holds, and a little more is kept for the fee.
2. The box quotes what you would get and refreshes every 15 seconds.
3. Choose how far the price may move while you sign: 0.5%, 1% or 3%. That
   floor is written into the transaction itself, so the trade fills at that or
   better, or does not happen at all.
4. Your wallet signs. Claus checks that what you signed is a trade from your
   wallet to itself, between USDC and XLM, with a floor, before it is sent.

A swap does not touch your Claus balances, which sit in the contract, and it
is not recorded in your books: it is your wallet trading with itself. Each one
is noted in the audit log. Selling XLM from a wallet that cannot hold USDC yet
adds the trustline in the same transaction.

Only USDC and XLM are offered. The Treasury bond is bought in
[Savings](/docs/savings), where its eligibility statement comes first.
