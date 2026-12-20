#!/usr/bin/env node
// A command-line client for the Claus API, for agents and people with a
// shell. Node 18+ and nothing else: no install, no dependencies. It reads
// CLAUS_BASE_URL and CLAUS_API_KEY from the environment, sends one request,
// and prints the API's JSON. It never signs anything: `prepare` returns XDR
// for a wallet to sign, and `submit` sends what that wallet signed.

const COMMANDS = {
  checkout: {
    help: "--amount 25.00 [--reference R] [--description D] [--currency USD] [--customer-name N] [--customer-email E] [--due YYYY-MM-DD]",
    run: (f) =>
      call("POST", "/api/v1/checkouts", {
        amount: need(f, "amount"),
        reference: f.reference,
        description: f.description,
        currency: f.currency,
        customer_name: f["customer-name"],
        customer_email: f["customer-email"],
        due_date: f.due,
      }),
  },
  checkouts: {
    help: "[--status open|partially_paid|paid|void] [--reference R] [--limit N]",
    run: (f) =>
      call(
        "GET",
        `/api/v1/checkouts${query(f, ["status", "reference", "limit"])}`,
      ),
  },
  "checkout-get": {
    help: "--id ID",
    run: (f) => call("GET", `/api/v1/checkouts/${seg(need(f, "id"))}`),
  },
  "checkout-void": {
    help: "--id ID",
    run: (f) => call("POST", `/api/v1/checkouts/${seg(need(f, "id"))}/void`),
  },
  webhook: {
    help: "[read endpoint]",
    run: () => call("GET", "/api/v1/webhook"),
  },
  "webhook-set": {
    help: "--url HTTPS_URL",
    run: (f) => call("PUT", "/api/v1/webhook", { url: need(f, "url") }),
  },
  "webhook-rotate": {
    help: "[rotate signing secret]",
    run: () => call("POST", "/api/v1/webhook/rotate"),
  },
  "webhook-delete": {
    help: "[remove endpoint]",
    run: () => call("DELETE", "/api/v1/webhook"),
  },
  invoice: {
    help: '--client NAME --due YYYY-MM-DD --item "Description:quantity:unit_price" [--item …] [--number N] [--email E] [--notes T] [--recurrence none|weekly|monthly]',
    run: (f) =>
      call("POST", "/api/v1/invoices", {
        number: f.number,
        client_name: need(f, "client"),
        client_email: f.email,
        due_date: need(f, "due"),
        notes: f.notes,
        recurrence: f.recurrence,
        items: [need(f, "item")].flat().map(item),
      }),
  },
  invoices: {
    help: "[--status open|partially_paid|paid|void] [--limit N]",
    run: (f) => call("GET", `/api/v1/invoices${query(f, ["status", "limit"])}`),
  },
  "invoice-get": {
    help: "--id ID",
    run: (f) => call("GET", `/api/v1/invoices/${seg(need(f, "id"))}`),
  },
  "invoice-void": {
    help: "--id ID",
    run: (f) => call("POST", `/api/v1/invoices/${seg(need(f, "id"))}/void`),
  },
  link: {
    help: "--slug SLUG --title T [--description D] [--amount 5.00]",
    run: (f) =>
      call("POST", "/api/v1/payment_links", {
        slug: need(f, "slug"),
        title: need(f, "title"),
        description: f.description,
        amount: f.amount,
      }),
  },
  links: {
    help: "[--active true|false] [--limit N]",
    run: (f) =>
      call("GET", `/api/v1/payment_links${query(f, ["active", "limit"])}`),
  },
  "link-get": {
    help: "--id ID",
    run: (f) => call("GET", `/api/v1/payment_links/${seg(need(f, "id"))}`),
  },
  "link-update": {
    help: "--id ID [--title T] [--description D] [--amount 5.00|none] [--active true|false]",
    run: (f) =>
      call("POST", `/api/v1/payment_links/${seg(need(f, "id"))}`, {
        title: f.title,
        description: f.description,
        amount: f.amount === "none" ? null : f.amount,
        active: f.active === undefined ? undefined : f.active === "true",
      }),
  },
  balances: {
    help: "",
    run: () => call("GET", "/api/v1/balances"),
  },
  report: {
    help: "--from YYYY-MM-DD --to YYYY-MM-DD",
    run: (f) => {
      need(f, "from");
      need(f, "to");
      return call(
        "GET",
        `/api/v1/reports/settlement${query(f, ["from", "to"])}`,
      );
    },
  },
  prepare: {
    help: "--action deposit|send|withdraw --target merchant_payable|tax_reserve|pos:NAME --amount 10.00 [--from G… (deposit)] [--to @user (send) | G… (withdraw)]",
    run: (f) =>
      call("POST", "/api/v1/stellar/transactions", {
        action: need(f, "action"),
        target: need(f, "target"),
        amount: need(f, "amount"),
        from: f.from,
        to: f.to,
      }),
  },
  submit: {
    help: "--action deposit|send|withdraw --signed-xdr XDR [--to @user (send)]",
    run: (f) =>
      call("POST", "/api/v1/stellar/transactions/submit", {
        action: need(f, "action"),
        signed_xdr: need(f, "signed-xdr"),
        to: f.to,
      }),
  },
};

class Usage extends Error {}

function need(flags, name) {
  const value = flags[name];
  if (value === undefined || value === true)
    throw new Usage(`--${name} is required.`);
  return value;
}

const seg = (id) => encodeURIComponent(id);

function query(flags, names) {
  const params = new URLSearchParams();
  for (const name of names)
    if (typeof flags[name] === "string") params.set(name, flags[name]);
  const out = params.toString();
  return out ? `?${out}` : "";
}

/** "Design:2:60.00" → an invoice line. The description may contain colons. */
function item(spec) {
  const parts = String(spec).split(":");
  if (parts.length < 3)
    throw new Usage(
      `--item "${spec}" should be "Description:quantity:unit_price".`,
    );
  const unit_price = parts.pop();
  const quantity = Number(parts.pop());
  return { description: parts.join(":"), quantity, unit_price };
}

function parse(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) throw new Usage(`Unexpected "${arg}".`);
    const name = arg.slice(2);
    const next = argv[i + 1];
    const value = next === undefined || next.startsWith("--") ? true : next;
    if (value !== true) i++;
    // A repeated flag (--item) collects into a list.
    flags[name] =
      flags[name] === undefined ? value : [flags[name]].flat().concat(value);
  }
  return flags;
}

async function call(method, path, body, options = {}) {
  const idempotencyKey = options.idempotencyKey ?? globalThis.__clausIdempotencyKey;
  const base = process.env.CLAUS_BASE_URL;
  const key = process.env.CLAUS_API_KEY;
  if (!base || !key)
    throw new Usage("Set CLAUS_BASE_URL and CLAUS_API_KEY in the environment.");
  // The key is never sent in the clear, except to this machine.
  let url;
  try {
    url = new URL(base);
  } catch {
    throw new Usage(`CLAUS_BASE_URL "${base}" is not a URL.`);
  }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local))
    throw new Usage(
      "CLAUS_BASE_URL must be https:// (plain http only for localhost).",
    );
  const clean =
    body === undefined
      ? undefined
      : JSON.stringify(
          Object.fromEntries(
            Object.entries(body).filter(([, v]) => v !== undefined),
          ),
        );
  const response = await fetch(`${base.replace(/\/$/, "")}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${key}`,
      ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
      ...(clean ? { "content-type": "application/json" } : {}),
    },
    body: clean,
  });
  const text = await response.text();
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { error: { code: "not_json", message: text.slice(0, 300) } };
  }
  return { status: response.status, ok: response.ok, body: parsed };
}

function help() {
  const lines = Object.entries(COMMANDS).map(([name, c]) =>
    `  ${name} ${c.help}`.trimEnd(),
  );
  return [
    "Usage: claus <command> [--flag value …]",
    "Needs CLAUS_BASE_URL and CLAUS_API_KEY in the environment.",
    "Write commands (POST/PUT/DELETE) accept --idempotency-key KEY for safe retries.",
    "",
    ...lines,
  ].join("\n");
}

async function main() {
  const [name, ...rest] = process.argv.slice(2);
  if (!name || name === "help" || name === "--help") {
    console.log(help());
    return 0;
  }
  const command = COMMANDS[name];
  if (!command) {
    console.error(`Unknown command "${name}".\n\n${help()}`);
    return 2;
  }
  try {
    const flags = parse(rest);
    if (typeof flags["idempotency-key"] === "string")
      globalThis.__clausIdempotencyKey = flags["idempotency-key"];
    const result = await command.run(flags);
    console.log(JSON.stringify(result.body, null, 2));
    return result.ok ? 0 : 1;
  } catch (error) {
    if (error instanceof Usage) {
      console.error(`${error.message}\n  ${name} ${command.help}`);
      return 2;
    }
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

process.exitCode = await main();
