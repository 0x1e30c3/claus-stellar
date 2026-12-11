# Core concepts

A handful of ideas explain almost everything Claus does.

## USDC, in whole cents

Payments are in **USDC on Stellar**, and **1 USDC is treated as 1 USD**.
Amounts are stored as integer minor units (cents) with an ISO 4217 currency
code. There are no floating-point numbers anywhere on the money path.

The contract splits in **whole cents** (100 000 of USDC's base units each),
so what the chain says and what the books say can agree to the cent.

## The contract: `claus_router`

A Soroban contract on Stellar takes each payment and divides it by **your
own signed rules** in the same transaction. It holds a balance per target:

| Target | What it is |
|---|---|
| **Payable** | What is yours to withdraw |
| **Tax** | A reserve set aside for tax |
| **Pot** | A named pot of your own, such as `emergency` |
| **Platform** | A fee, if the deployment takes one |

For example, with a tax reserve of 12.5%, an emergency pot of 15% and a fixed
platform fee of 0.30, a payment of 48.99 divides like this:

```split
amount: 48.99
Tax | tax_reserve | 12.5%
Emergency | pos:emergency | 15%
Platform fee | platform_fee | 0.30
```

Percentages are of the whole amount, settled by largest remainder, and the
remainder is yours. A rule that asks for more than is left gets what is left.
The invariant every test checks first: the allocations always add up to the
amount that came in.

## Pots and locks

A pot can be **locked** until a date, until it reaches a goal, or both. While
the lock holds, the contract refuses to let money out of that pot.

> [!WARNING]
> A lock can only be made **stricter** until it opens (a later date, a higher
> goal): the contract refuses anything looser with error 19, `Loosened`. Not
> even you can talk your way out of it early.

## The ledger

Alongside the chain, Claus keeps **double-entry books**. Every movement is a
transaction whose debits equal its credits, with a deterministic id, so the
same event recorded twice writes nothing the second time. A trial balance of
all accounts is always zero.

The books never invent an amount: a capture, a refund, a deposit or a
withdrawal is posted only after it is read back from the chain.

## Proposals and the Guardian

Anything that moves money, when an agent suggests it, is a **proposal**. The
**Guardian** is a pure function: given the proposal, your limits and the
facts, it answers:

- **allow**: within every limit, it can go ahead;
- **ask**: it needs your approval (on the dashboard or in Telegram);
- **refuse**: it breaks a rule, and the reason is recorded.

```flow
Proposal :: An agent, or your own **Release** button, says what it wants to move
Guardian :: Every rule is checked; the answer is `allow`, `ask` or `refuse`
Your approval :: When asked, given for the proposal's hash, not its id
Execute :: Only if the hash still matches what you approved
```

Your approval is bound to a hash of exactly what was proposed. If the
proposal changes, the approval no longer counts. Your own **Release** button
goes through the same Guardian, so the road the agents take is the one in
daily use.

## What Claus never does

- **Hold your keys.** The key that protects your account is derived in your
  browser. Every money transaction is signed in your wallet.
- **Hold your money.** Your pots live in a contract that only your signature
  can move.
- **Let a model decide.** Models propose; code decides.
