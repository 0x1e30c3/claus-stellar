#!/usr/bin/env node
// Phase 0 of docs/GAIAN.md: what does Gaian's API actually answer for Stellar?
// No dependencies. Reads GAIAN_API_URL / GAIAN_API_KEY / GAIAN_API_SECRET
// from the environment or web/.env.local, and never prints the secret.
//
//   node scripts/gaian-probe.mjs rate           read-only: signature + exchange rate
//   node scripts/gaian-probe.mjs user           creates ONE sandbox user (id kept in .gaian-probe.json)
//   node scripts/gaian-probe.mjs quote <G...>   markets, parse the sandbox QR, ask a Stellar quote
//
// Writes are refused against anything but the sandbox host.

import { createHmac, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const envFile = join(here, "..", ".env.local");
const stateFile = join(here, "..", ".gaian-probe.json");

function env(name) {
  if (process.env[name]) return process.env[name];
  if (!existsSync(envFile)) return undefined;
  const line = readFileSync(envFile, "utf8")
    .split("\n")
    .find((l) => l.startsWith(`${name}=`));
  return line?.slice(name.length + 1).trim() || undefined;
}

const BASE = (env("GAIAN_API_URL") ?? "https://sandbox.gaian.network").replace(
  /\/$/,
  "",
);
const KEY = env("GAIAN_API_KEY");
const SECRET = env("GAIAN_API_SECRET");
if (!KEY || !SECRET) {
  console.error("Set GAIAN_API_KEY and GAIAN_API_SECRET in web/.env.local.");
  process.exit(1);
}
const SANDBOX = new URL(BASE).host === "sandbox.gaian.network";

// The sandbox test QR from developer.gaian.network/v2 ("Sandbox test data").
const SANDBOX_QR =
  "00020101021238600010A00000072701300006970407011697040000000000180208QRIBFTTA53037045802VN63047A5B";

/** Top-level keys sorted, no spaces: the bytes signed are the bytes sent. */
function canonical(body) {
  if (body === undefined) return "";
  const sorted = Object.fromEntries(
    Object.keys(body)
      .sort()
      .map((k) => [k, body[k]]),
  );
  return JSON.stringify(sorted);
}

/** base64url with the `=` padding kept, as Gaian's docs require. */
function sign(method, path, query, body, ts) {
  const message = `${KEY}${method}${path}${query}${body}${ts}`;
  return createHmac("sha256", SECRET)
    .update(message)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

async function call(method, path, { query = "", body, quiet = false } = {}) {
  if (method !== "GET" && !SANDBOX)
    throw new Error(`Refusing ${method} ${path}: not the sandbox host.`);
  const raw = canonical(body);
  const ts = Math.floor(Date.now() / 1000).toString();
  const res = await fetch(`${BASE}${path}${query ? `?${query}` : ""}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Gaian-Key": KEY,
      "X-Gaian-Timestamp": ts,
      "X-Gaian-Signature": sign(method, path, query, raw, ts),
      // The docs call it optional; the sandbox gateway answers 400 without it.
      "X-Request-ID": randomUUID(),
    },
    body: raw || undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text.slice(0, 400);
  }
  console.log(`\n${method} ${path}${query ? `?${query}` : ""} → ${res.status}`);
  // An answer that carries a secret is not printed: it goes to the state file.
  if (quiet) return { status: res.status, json };
  console.log(
    JSON.stringify(json, null, 2).slice(
      0,
      Number(process.env.PROBE_MAX ?? 3000),
    ),
  );
  return { status: res.status, json };
}

const state = existsSync(stateFile)
  ? JSON.parse(readFileSync(stateFile, "utf8"))
  : {};

const [cmd, arg] = process.argv.slice(2);
console.log(
  `Gaian ${BASE} (${SANDBOX ? "sandbox" : "NOT sandbox"}), key ${KEY.slice(0, 8)}…`,
);

if (cmd === "rate") {
  const country = process.argv[3];
  await call("GET", "/api/v2/exchange-rate", {
    query: country ? `country=${country}` : "",
  });
} else if (cmd === "user") {
  if (state.userId) {
    console.log(
      `Already have sandbox user ${state.userId}; not creating another.`,
    );
  } else {
    const r = await call("POST", "/api/v2/users");
    const id = r.json?.data?.userId ?? r.json?.data?.id ?? r.json?.userId;
    if (id) writeFileSync(stateFile, JSON.stringify({ userId: id }, null, 2));
  }
} else if (cmd === "status") {
  // Read-only: what Gaian knows about the probe's user.
  if (!state.userId) throw new Error("Run `user` first.");
  const u = state.userId;
  await call("GET", `/api/v2/users/${u}`);
  await call("GET", `/api/v2/users/${u}/markets`);
  await call("GET", `/api/v2/users/${u}/markets/requirements`);
  await call("GET", `/api/v2/users/${u}/payment-methods`);
  await call("GET", "/api/v2/limits/user", { query: `userId=${u}` });
} else if (cmd === "quote") {
  if (!state.userId) throw new Error("Run `user` first.");
  if (!arg?.startsWith("G")) throw new Error("Pass a testnet G… address.");
  const u = state.userId;
  await call("GET", `/api/v2/users/${u}`);
  await call("GET", `/api/v2/users/${u}/markets`);
  await call("GET", "/api/v2/limits/user", { query: `userId=${u}&country=VN` });
  await call("POST", "/api/v2/parseQr", { body: { qrString: SANDBOX_QR } });
  await call("POST", "/api/v2/quote", {
    body: {
      qrString: SANDBOX_QR,
      amount: 250000,
      chainId: 148,
      settlementCurrency: "USDC",
      userId: u,
      fromAddress: arg,
    },
  });
} else if (cmd === "webhook") {
  // Registers this deployment's /api/gaian/webhook with Gaian. The secret
  // Gaian answers with is written to the gitignored state file, never to the
  // terminal: copy it into GAIAN_WEBHOOK_SECRET on the server.
  if (!arg?.startsWith("https://"))
    throw new Error("Pass the deployment's https:// origin.");
  const url = `${arg.replace(/\/+$/, "")}/api/gaian/webhook`;
  const r = await call("POST", "/api/v2/webhook-endpoints", {
    body: { url, eventTypes: ["order.status.updated", "user.status.updated"] },
    quiet: true,
  });
  const d = r.json?.data ?? r.json;
  if (d?.secret) {
    writeFileSync(
      stateFile,
      JSON.stringify(
        { ...state, webhookId: d.id, webhookSecret: d.secret },
        null,
        2,
      ),
    );
    console.log(
      `Registered ${url} (id ${d.id}). The secret is in ${stateFile}.`,
    );
  } else {
    console.log(
      "Gaian did not return a secret:",
      JSON.stringify(r.json).slice(0, 300),
    );
  }
} else if (cmd === "webhook-test") {
  if (!state.webhookId) throw new Error("Run `webhook <origin>` first.");
  await call("POST", `/api/v2/webhook-endpoints/${state.webhookId}/test`, {
    body: { eventType: "order.status.updated" },
  });
} else {
  console.log(
    "Usage: gaian-probe.mjs rate [country] | user | status | quote <G…> | webhook <https://origin> | webhook-test",
  );
}
