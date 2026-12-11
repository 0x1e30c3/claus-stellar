# For AI agents

Claus is built to be operated by agents as well as people, with the same
rules: an agent can prepare money movements, and only a wallet signs them.

## The Agent Skill

The repository ships an [Agent Skill](/docs/skill) in `skills/claus`: a
`SKILL.md` that tells an agent how to use the API safely, and a CLI with no
dependencies, `skills/claus/scripts/claus.mjs`, that wraps every endpoint.

Give the agent the narrowest key that does the job. A `read` key can look;
only a `move` key can build a transaction, and even then it cannot sign it.

## llms.txt

Every deployment serves two files for language models:

- **`/llms.txt`**: a short map of what Claus is and where to read more.
- **`/llms-full.txt`**: the whole API reference as one file.

Point a model at `https://<your deployment>/llms-full.txt` and it has
everything on the [API pages](/docs/api) of these docs.

## What an agent can and cannot do

| | |
|---|---|
| Read balances, invoices, links, reports | Yes, with a `read` key |
| Create invoices, links, checkouts | Yes, with a `write` key |
| Build a deposit, send or withdrawal | Yes, with a `move` key, unsigned |
| Sign or send money on its own | **No**: a wallet must sign |
| Withdraw to a new address | **No**: only to addresses you were already paid out to |
