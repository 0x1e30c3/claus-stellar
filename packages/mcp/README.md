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

## Client config examples

Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "claus": {
      "command": "node",
      "args": ["/absolute/path/to/packages/mcp/server.mjs"],
      "env": {
        "CLAUS_BASE_URL": "https://your-claus.example.com",
        "CLAUS_API_KEY": "claus_sk_..."
      }
    }
  }
}
```

Generic MCP client (stdio):

```json
{
  "command": "node",
  "args": ["/absolute/path/to/packages/mcp/server.mjs"],
  "env": {
    "CLAUS_BASE_URL": "https://your-claus.example.com",
    "CLAUS_API_KEY": "claus_sk_..."
  }
}
```

The server speaks JSON-RPC 2.0 over newline-delimited stdio and uses MCP protocol `2024-11-05`.

## Tools (read-only)
- `get_balances`
- `get_ledger_summary`
- `list_ledger_entries`
- `get_settlement_report`
- `list_checkouts` / `get_checkout`
- `list_invoices` / `get_invoice`
- `list_payment_links` / `get_payment_link`

This server intentionally does **not** expose money-moving or signing tools. Prepare/submit flows must stay behind explicit wallet signing and (for agent actions) Guardian policy.
