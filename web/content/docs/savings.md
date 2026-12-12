# Savings

Money set aside can earn while it waits, in one or more places. Each place
pays in its own way and carries its own risks, and the screen lists them
before you sign anything. Every position is **in your own name**: Claus
builds each transaction for your wallet, you sign it, and Claus reads what
it is worth back from the chain every time it is shown.

> [!TIP]
> Open **Savings** in the sidebar. It needs your Stellar wallet activated
> first (on **Overview**, under USDC on Stellar), because every position is
> held in that wallet's name.

## Where it can grow

| | How it pays | What to mind |
|---|---|---|
| **Blend** (lending pool) | Borrowers pay interest, at the pool's own rate | When the pool is fully lent, withdrawals wait until borrowers repay |
| **DeFindex** (vault) | Its strategies lend your USDC on, compounded into the share price | The rate is measured from the share price, not promised |
| **Etherfuse USTRY** (Treasury bond) | US Treasury yield, as the token's price rises | The issuer can freeze or claw back the token; not offered to US persons |

On testnet you can try all of them. Two take Blend's own test USDC rather
than Circle's; the screen offers **Get 1000 test USDC** from Blend's faucet
for those.

## For a pot

Put money in **for a pot**, and it counts toward that pot's goal wherever it
is growing. Claus keeps the pot's lock for that money too: it will not build
a withdrawal from a locked pot's savings.

Be clear about what that means: the position is yours, so the venue itself
would pay it out if you asked it directly. The lock is Claus refusing to
build the transaction, not the venue refusing to pay.

**Move from a pot** takes money out of an open pot and puts it to work in
one flow, with two signatures. It is offered where the venue takes the same
USDC your pots hold.

## How a deposit goes

```sequence
actors: You, Claus, Wallet, Venue
You -> Claus: put 50.00 to work for a pot
Claus --> You: a supply, in your own name
You -> Wallet: review and sign
Wallet -> Venue: the signed transaction
Venue --> Claus: what moved, from its own event
note Claus: worth is read from the chain each time
```

## What you see

- **Worth now**, **what you put in**, and **earned**, which is the first less
  the second, to the cent.
- **The rate**: a lending pool's comes from its own curve; a vault's or a
  bond's is measured from its daily price, and shown only once there is a
  week of readings.
- **What you can take back now**, when a pool has lent most of its cash.
- **History**, one reading a day.

An hourly check emails you when a pool cannot pay out all of your position,
or is nearly fully lent.

## Buying a bond

A Treasury bond is bought on the Stellar DEX with USDC, and sold back the
same way. Every trade carries a floor of 1% below the quote it was built
from, so a moving market fails the trade rather than filling it badly. Before
buying, you confirm you may hold it (not a US person), and that statement is
recorded.

## Outside the books

Money in savings has left your pots and your books: it was withdrawn to your
wallet first. Nothing here is a ledger posting.
