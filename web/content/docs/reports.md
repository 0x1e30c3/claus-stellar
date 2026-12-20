# Reports and your books

## The settlement report

For any period, by day: what was **taken**, the **fees**, what was
**refunded**, what was **set aside**, what is **yours**, what was
**deposited** and **sent**, and what was **released**. The screen, the CSV and
the PDF all render the same report object, so they cannot disagree.

The line that earns the report is the **reconciliation**: the movement of cash
on chain is compared with what `taken - fees - refunds - payouts` says it
should have been. When they differ, the difference is shown.

## Transactions

A grid over the real ledger entries, footed on both columns. The two totals
must agree, and they do.

## Bringing a file

Attach a bank export or a statement (CSV, PDF, Word or Excel). The file is read
**in your browser**; only its text reaches the server. Then:

- **Ask**: the Advisor answers from the file's rows, held to the same rule
  that it may only use figures it was given.
- **Reconcile**: each line is matched against your postings with arithmetic
  and dates, no model involved. What appears only in the file, and only in the
  books, is listed.
- **Import**: rows become invoices, shown before they are created, each checked
  like an invoice you typed.

## For developers

The same settlement report is available over the API as
`GET /api/v1/reports/settlement?from=YYYY-MM-DD&to=YYYY-MM-DD`. See
[Balances and reports](/docs/balances-api).
