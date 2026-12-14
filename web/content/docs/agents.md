# Agents and the Guardian

Claus has twelve seats. Six are plain code, and they are the ones on the
money path. Six are a model, and every one of them writes something down and
stops.

## The six on the money path (code)

| Seat | What it does |
|---|---|
| **Teller** | Prepares the payment for exactly what is due and checks the signed transaction is that payment |
| **Courier** | Reads every transaction back from the chain and catches payments whose payer closed the tab |
| **Ledger** | Posts every movement as balanced double entry, once |
| **Herald** | Sends a signed webhook to your server, with retries and a delivery log |
| **Scribe** | Issues recurring invoices and reminders |
| **Guardian** | Decides every proposal against your limits |

## The six that think (Claude)

| Seat | What it writes |
|---|---|
| **Allocator** | A proposed split for money that just landed |
| **Payer** | A proposed payment of what falls due, from the right pot |
| **Reporter** | The day in a few sentences, using only figures it was given |
| **Builder** | A shop page, as blocks you can edit, never published without you |
| **Collector** | A follow-up for an overdue invoice, which you send |
| **Advisor** | An answer from your own books, with the rows it read shown underneath |

Without a model configured these six are **off and say so**. The money path
is unaffected.

## Why they can be trusted near money

```flow
Facts :: Read from the ledger and handed over, never remembered
Answer :: The model replies inside a fixed schema
Checks :: Shape, figures and destinations, all decided by code
Guardian :: The proposal is allowed, asked about or refused
```

- **They hold no limits.** Your limits live in one place, the Guardian.
- **Facts come from the ledger.** A model is never asked to remember a
  balance.
- **A destination must be one they were shown.** An address a model invents
  is refused before it reaches the Guardian.
- **Every answer is checked twice**: the API constrains its shape, then the
  app decides whether to act on it.
- **The Reporter may not state a figure it was not given.** A number outside
  the permitted set throws the report away.
- **The Collector does not decide whether to write.** Code decides when to
  stop; the model only drafts.
- **The Advisor does not write queries.** It picks one of six by name, and
  it runs scoped to you.

## Asking the Advisor

Press **Ask** in the bottom-right corner of any dashboard page. The Advisor
opens over the page you are on, so the invoice or balance you were looking at
stays in view, and the conversation is still there when you close it and come
back from another page. **History** reopens earlier conversations; **New**
starts one.

Every answer arrives in one card with the rows it was read from, and **How that
answer was reached** shows which of the six queries it chose and why.

**Without a model** (no Claude key on the deployment) the Advisor still
answers, in **plain mode**: it picks the query by the words in your question,
in English or Indonesian, and reads the rows back in a fixed sentence. It
covers money still owed, invoices paid, payments in, balances, refunds and
payouts. A question outside those gets a sentence saying what it can answer,
not a guess. Attached spreadsheets are described and can still be reconciled;
PDFs and Word files need a model.

## The Guardian

Given a proposal, your limits and the facts, the Guardian answers **allow**,
**ask** or **refuse**, with a reason for every rule it checked. It checks a
per-payment limit, a daily total, who may be paid at all, and whether a price
is strange for its category.

- An approval is bound to the **hash** of the proposal. Change a digit and
  the approval is void.
- A refusal is a record, with its reasons, not an error that disappears.
- Proposals left unanswered expire.

## Approvals in Telegram

Link a Telegram chat with a single-use code, and decide proposals there. The
buttons call the same functions as the dashboard, so the hash check, the
expiry and the audit trail are identical.
