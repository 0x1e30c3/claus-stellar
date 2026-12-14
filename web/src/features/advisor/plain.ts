// The Advisor without a model.
//
// The seat already worked in two steps that a model was never needed for
// the *safety* of: pick one of six queries by name, then answer only from
// the rows that query returned. This file does both steps by rule, so the
// Advisor answers on a deployment with no model configured — narrower, and
// plainly so, but nothing it says can be wrong about the books, because it
// only reads the rows back.
//
// Pure: no I/O, no model, nothing it is given is interpolated anywhere but
// the sentence it writes.

export type Row = Record<string, string>;

export type PlainPick = { query: string; why: string };

/**
 * Words that point at each query, in English and Indonesian. Scored, not
 * first-match, so "who still owes me for unpaid invoices" lands on open
 * invoices rather than on whichever word happened to come first.
 */
const WORDS: Record<string, readonly string[]> = {
  open_invoices: [
    "owe",
    "owes",
    "owed",
    "unpaid",
    "outstanding",
    "overdue",
    "open",
    "pending",
    "due",
    "chase",
    "tagih",
    "tagihan",
    "belum",
    "utang",
    "hutang",
    "piutang",
    "terlambat",
  ],
  paid_invoices: ["paid", "settled", "lunas", "dibayar", "sudah"],
  recent_payments: [
    "came",
    "come",
    "received",
    "income",
    "payment",
    "payments",
    "sales",
    "sold",
    "earned",
    "week",
    "today",
    "month",
    "masuk",
    "pemasukan",
    "pembayaran",
    "terima",
    "diterima",
    "penjualan",
  ],
  balances: [
    "balance",
    "balances",
    "tax",
    "pot",
    "pots",
    "aside",
    "saved",
    "savings",
    "envelope",
    "have",
    "much",
    "saldo",
    "pajak",
    "tabungan",
    "sisa",
    "punya",
  ],
  refunds: [
    "refund",
    "refunds",
    "refunded",
    "back",
    "returned",
    "kembali",
    "dikembalikan",
    "pengembalian",
  ],
  payouts: [
    "payout",
    "payouts",
    "withdraw",
    "withdrawn",
    "withdrawal",
    "released",
    "release",
    "cash",
    "tarik",
    "penarikan",
    "dicairkan",
    "cair",
  ],
};

const WHY: Record<string, string> = {
  open_invoices: "Your question is about money still owed, so: open invoices.",
  paid_invoices: "Your question is about invoices already paid.",
  recent_payments: "Your question is about money that came in.",
  balances: "Your question is about what you hold, so: each balance.",
  refunds: "Your question is about money given back.",
  payouts: "Your question is about money released to you.",
};

/** Which of the six would answer this, by the words in it; null if none. */
export function pickPlain(question: string): PlainPick | null {
  const text = question.toLowerCase();
  const words = text.match(/[a-z]+/g) ?? [];
  // "not paid yet" and "belum lunas" are about money still owed: the words
  // that would point at paid invoices count for open ones instead.
  const negated =
    /\b(not|belum)\s+(yet\s+)?(been\s+)?(paid|lunas|dibayar|bayar)/.test(text);
  let best: string | null = null;
  let bestScore = 0;
  for (const [query, list] of Object.entries(WORDS)) {
    let score = 0;
    for (const word of words) if (list.includes(word)) score += 1;
    if (negated && query === "paid_invoices") score = 0;
    if (negated && query === "open_invoices") score += 2;
    if (score > bestScore) {
      best = query;
      bestScore = score;
    }
  }
  return best ? { query: best, why: WHY[best] } : null;
}

/** What the six can answer, for the sentence that says none of them fits. */
export const PLAIN_TOPICS =
  "money still owed, invoices paid, money that came in, your balances, refunds, and payouts";

const list = (items: string[]) =>
  items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/**
 * Up to three rows named, and the rest pointed at rather than counted:
 * "and 9 more" is a subtraction, and this seat does not do arithmetic.
 */
function some(rows: Row[], name: (row: Row) => string): string {
  const shown = rows.slice(0, 3).map(name);
  return rows.length > 3
    ? `${shown.join(", ")}, and the rest below`
    : list(shown);
}

/**
 * The answer, from the rows and nothing else. Every figure in it is a value
 * in a row or the row count, so it passes the same figures check a model's
 * answer is held to — and that check is still run on it.
 */
export function answerPlain(query: string, rows: Row[]): string {
  const n = rows.length;
  const rowsWord = (one: string, many: string) => (n === 1 ? one : many);
  switch (query) {
    case "open_invoices":
      if (n === 0)
        return "Nobody owes you anything: there are no open invoices.";
      return `You have ${n} open ${rowsWord("invoice", "invoices")}: ${some(
        rows,
        (r) =>
          `${r.invoice} from ${r.client} (${r.owed} owed, ${r.state.toLowerCase()})`,
      )}. They are listed below.`;
    case "paid_invoices":
      if (n === 0) return "No invoice has been paid yet.";
      return `${n} ${rowsWord("invoice has", "invoices have")} been paid: ${some(
        rows,
        (r) => `${r.invoice} from ${r.client} (${r.total})`,
      )}.`;
    case "recent_payments":
      if (n === 0) return "No payment has come in yet.";
      return `The newest ${rowsWord("payment", "payments")}: ${some(
        rows,
        (r) => `${r.taken} from ${r.client} on ${r.when}`,
      )}. Every one is listed below.`;
    case "balances":
      if (n === 0) return "Nothing holds a balance yet.";
      return `${n} ${rowsWord("account holds", "accounts hold")} a balance: ${some(
        rows,
        (r) => `${r.account} has ${r.balance}`,
      )}.`;
    case "refunds":
      if (n === 0) return "Nothing has been refunded.";
      return `${n} ${rowsWord("refund", "refunds")}: ${some(
        rows,
        (r) => `${r.amount} on ${r.when} (${r.state})`,
      )}.`;
    case "payouts":
      if (n === 0) return "Nothing has been paid out yet.";
      return `${n} ${rowsWord("payout", "payouts")}: ${some(
        rows,
        (r) => `${r.amount} on ${r.when} (${r.state})`,
      )}.`;
    default:
      return n === 0 ? "There is nothing to show." : "The rows are below.";
  }
}

/** A table the owner attached, read back without a model. */
export function answerPlainTable(name: string, rows: Row[]): string {
  if (rows.length === 0) return `${name} has no rows that could be read.`;
  const columns = Object.keys(rows[0] ?? {});
  return `${name} has ${rows.length} ${rows.length === 1 ? "row" : "rows"} with the columns ${list(columns)}. They are shown below; to compare it with your books, press Reconcile.`;
}
