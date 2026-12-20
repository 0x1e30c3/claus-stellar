# For AI agents

Claus is built to be operated by agents as well as people, with the same rules:
an agent can prepare money movements, but only a wallet signs them.

## The Agent Skill

The repository ships an Agent Skill in `skills/claus`:

- `skills/claus/SKILL.md` — tells an agent when to use Claus and which safety
  rules are non-negotiable.
- `skills/claus/scripts/claus.mjs` — a no-dependency Node 18+ CLI that wraps
  every public API endpoint.

Copy the folder into your agent's skills directory (for Claude Code,
`.claude/skills/claus`).

## CLI quick start

```sh
export CLAUS_BASE_URL="https://pay.example.com"
export CLAUS_API_KEY="claus_sk_..."   # keep in env, never in files/logs

node skills/claus/scripts/claus.mjs help
node skills/claus/scripts/claus.mjs balances
node skills/claus/scripts/claus.mjs checkout --amount 25.00 --reference order_1042 --idempotency-key order_1042
```

The CLI prints the API's JSON. It never signs anything: `prepare` returns
unsigned XDR for a wallet to sign, and `submit` sends what that wallet signed.

There is also a package scaffold at `packages/cli` (`claus` bin) and a
read-only MCP server at `packages/mcp` (`claus-mcp`) for agent integrations.
The MCP server exposes read tools only (balances, checkouts, invoices, links,
reports); it does not sign or submit money moves.

## Key scopes

Give the agent the narrowest key that does the job.

| Scope | What it allows |
|---|---|
| `read` | Read checkouts, invoices, links, balances and reports |
| `write` | Create, change and void checkouts, invoices and links |
| `move` | Prepare deposits, sends and withdrawals for a wallet to sign |

A `move` key still cannot sign or move money by itself. `403 insufficient_scope`
means the key was made without that permission.

## llms.txt

Every deployment serves two files for language models:

- **`/llms.txt`** — a short map of what Claus is and where to read more.
- **`/llms-full.txt`** — the whole API reference as one file.

Point a model at `https://<your deployment>/llms-full.txt` and it has the same
API reference as the [API pages](/docs/api).

## What an agent can and cannot do

| | |
|---|---|
| Read balances, invoices, links, reports | Yes, with a `read` key |
| Create invoices, links, checkouts | Yes, with a `write` key |
| Build a deposit, send or withdrawal | Yes, with a `move` key, unsigned |
| Sign or send money on its own | **No**: a wallet must sign |
| Withdraw to a new address | **No**: only to addresses you were already paid out to |

See the [Agent Skill reference](/docs/skill) for the full workflow and safety rules.
