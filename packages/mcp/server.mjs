#!/usr/bin/env node
// Read-only MCP server for Claus. No dependencies (Node 18+).
// Exposes public /api/v1 GET endpoints as MCP tools over stdio (JSON-RPC 2.0, newline-delimited).

const BASE = process.env.CLAUS_BASE_URL;
const KEY = process.env.CLAUS_API_KEY;

function ok(id, result) { return { jsonrpc: '2.0', id, result }; }
function err(id, code, message) { return { jsonrpc: '2.0', id, error: { code, message } }; }

const TOOLS = [
  { name: 'get_balances', description: 'Get Claus balances for the API key owner.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'get_ledger_summary', description: 'Get ledger accounts and balances.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'list_ledger_entries', description: 'List ledger entries (newest first).', inputSchema: { type: 'object', properties: { limit: { type: 'number' }, offset: { type: 'number' } }, additionalProperties: false } },
  { name: 'get_settlement_report', description: 'Get settlement report by day. Dates are YYYY-MM-DD.', inputSchema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from','to'], additionalProperties: false } },
  { name: 'list_checkouts', description: 'List checkouts.', inputSchema: { type: 'object', properties: { status: { type: 'string' }, reference: { type: 'string' }, limit: { type: 'number' } }, additionalProperties: false } },
  { name: 'get_checkout', description: 'Get one checkout by id.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false } },
  { name: 'list_invoices', description: 'List invoices.', inputSchema: { type: 'object', properties: { status: { type: 'string' }, limit: { type: 'number' } }, additionalProperties: false } },
  { name: 'get_invoice', description: 'Get one invoice by id.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false } },
  { name: 'list_payment_links', description: 'List payment links.', inputSchema: { type: 'object', properties: { active: { type: 'boolean' }, limit: { type: 'number' } }, additionalProperties: false } },
  { name: 'get_payment_link', description: 'Get one payment link by id.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false } },
  { name: 'get_webhook', description: 'Read the configured webhook endpoint URL (never returns the secret).', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
];

const seg = (v) => encodeURIComponent(String(v));
function q(args, keys) {
  const p = new URLSearchParams();
  for (const k of keys) if (args?.[k] !== undefined && args?.[k] !== null) p.set(k, String(args[k]));
  const s = p.toString();
  return s ? `?${s}` : '';
}

async function callApi(path) {
  if (!BASE || !KEY) throw new Error('Set CLAUS_BASE_URL and CLAUS_API_KEY in the environment.');
  const res = await fetch(`${BASE.replace(/\/$/, '')}${path}`, {
    headers: { authorization: `Bearer ${KEY}`, 'claus-version': '2026-12-18' },
  });
  const text = await res.text();
  let body; try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!res.ok) {
    const msg = body?.error?.message || `Claus API error ${res.status}`;
    throw new Error(msg);
  }
  return body;
}

async function runTool(name, args = {}) {
  switch (name) {
    case 'get_balances': return callApi('/api/v1/balances');
    case 'get_ledger_summary': return callApi('/api/v1/ledger/summary');
    case 'list_ledger_entries': return callApi(`/api/v1/ledger/entries${q(args, ['limit','offset'])}`);
    case 'get_settlement_report': return callApi(`/api/v1/reports/settlement${q(args, ['from','to'])}`);
    case 'list_checkouts': return callApi(`/api/v1/checkouts${q(args, ['status','reference','limit'])}`);
    case 'get_checkout': return callApi(`/api/v1/checkouts/${seg(args.id)}`);
    case 'list_invoices': return callApi(`/api/v1/invoices${q(args, ['status','limit'])}`);
    case 'get_invoice': return callApi(`/api/v1/invoices/${seg(args.id)}`);
    case 'list_payment_links': return callApi(`/api/v1/payment_links${q(args, ['active','limit'])}`);
    case 'get_payment_link': return callApi(`/api/v1/payment_links/${seg(args.id)}`);
    case 'get_webhook': return callApi('/api/v1/webhook');
    default: throw new Error(`Unknown tool: ${name}`);
  }
}

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    return ok(id, {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'claus-mcp', version: '0.1.0' },
    });
  }
  if (method === 'notifications/initialized' || method === 'ping') return id ? ok(id, {}) : null;
  if (method === 'tools/list') return ok(id, { tools: TOOLS });
  if (method === 'tools/call') {
    try {
      const data = await runTool(params?.name, params?.arguments || {});
      return ok(id, { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data });
    } catch (e) {
      return ok(id, { content: [{ type: 'text', text: e.message || String(e) }], isError: true });
    }
  }
  if (id !== undefined) return err(id, -32601, `Method not found: ${method}`);
  return null;
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', async (chunk) => {
  buf += chunk;
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    const res = await handle(msg);
    if (res) process.stdout.write(JSON.stringify(res) + '\n');
  }
});
