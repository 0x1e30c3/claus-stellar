# @claus/mcp

Read-only MCP server for the Claus public API (Node 18+, no dependencies).

## Configure

```sh
export CLAUS_BASE_URL="https://your-claus.example.com"
export CLAUS_API_KEY="claus_sk_..." # read scope is enough
```

## Run

```sh
node packages/mcp/server.mjs
```

## Tools (read-only)
- `get_balances`
- `get_ledger_summary`
- `list_ledger_entries`
- `get_settlement_report`
- `list_checkouts` / `get_checkout`
- `list_invoices` / `get_invoice`
- `list_payment_links` / `get_payment_link`

This server intentionally does **not** expose money-moving or signing tools. Prepare/submit flows must stay behind explicit wallet signing and (for agent actions) Guardian policy.
