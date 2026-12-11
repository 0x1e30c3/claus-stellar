# Introduction

Claus is a payments app on Stellar. You get a **@username**, payment links,
invoices, a shop and a checkout API. Customers pay in **USDC**, and a Soroban
contract splits every payment into your own pots the moment it arrives: a
share for tax, a savings pot, a platform fee, and the rest yours.

Around the money sits a team of agents. They draft, propose and explain. They
never move money. Every movement is a **proposal**, and a deterministic
function called the **Guardian** decides it against the limits you set.

> Everything runs on the **Stellar testnet** today. Every contract call and
> every screen is live, and none of it touches real money.

## What you can do

| | |
|---|---|
| **Get paid** | A profile at `/pay/@you`, payment links, one-off and recurring invoices, a shop page, a website widget and a checkout API |
| **Split on arrival** | Your own rules, enforced by the contract in the same transaction as the payment |
| **Hold and move** | Lock a pot until a date or a goal, deposit from any wallet, send to another @username, withdraw to any Stellar address |
| **Grow savings** | Lend in Blend, deposit in a DeFindex vault, or hold a tokenized US Treasury bond, each signed in your own wallet |
| **Ask and delegate** | Six agents that draft splits, payouts, reports, shop pages, follow-ups and answers, all decided by the Guardian |
| **Build on it** | A REST API, a JavaScript SDK, an Agent Skill for AI agents and `llms.txt` |

## How these docs are organised

- **Getting started**: what Claus is, your first payment, and the few ideas
  everything else rests on.
- **Using Claus**: each part of the app, from the payer's side and yours.
- **Developers**: the widget, the REST API, webhooks, the SDK and the tools
  for AI agents.
- **Self-hosting**: run your own deployment.

## Three promises the code keeps

1. **The server signs nothing.** Every transaction that moves money is built
   for your wallet, signed there, and only then sent. Claus holds no key that
   could move your funds.
2. **The chain is the truth for amounts.** Nothing is recorded until the
   transaction is read back from Stellar and its event matches what was
   expected.
3. **No model moves money.** Agents write proposals; the Guardian, a pure
   function, answers `allow`, `ask` or `refuse` with its reasons.
