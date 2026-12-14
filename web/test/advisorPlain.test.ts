import { describe, expect, it } from "vitest";
import {
  answerPlain,
  answerPlainTable,
  pickPlain,
} from "../src/features/advisor/plain";
import { unknownNumbers } from "../src/server/modules/agents/reporter.agent";

// The Advisor without a model. The two promises that matter: it picks one of
// the six by the words asked, and every answer passes the same figures check
// a model's answer is held to.

const figuresIn = (rows: Record<string, string>[]) => {
  const figures: Record<string, string> = { rows: String(rows.length) };
  rows.forEach((row, i) => {
    for (const [k, v] of Object.entries(row)) figures[`${i}.${k}`] = v;
  });
  return figures;
};

describe("pickPlain", () => {
  it.each([
    ["Who still owes me money?", "open_invoices"],
    ["What came in this week?", "recent_payments"],
    ["How much have I set aside for tax?", "balances"],
    ["Has anything been refunded?", "refunds"],
    ["Which invoices are paid?", "paid_invoices"],
    ["Which invoices are not paid yet?", "open_invoices"],
    ["Siapa yang belum bayar tagihan?", "open_invoices"],
    ["Berapa saldo saya?", "balances"],
    ["Berapa pemasukan bulan ini?", "recent_payments"],
    ["Kapan terakhir penarikan?", "payouts"],
  ])("%s → %s", (question, query) => {
    expect(pickPlain(question)?.query).toBe(query);
  });

  it("answers null, not a guess, when none of the six fits", () => {
    expect(pickPlain("What is the weather like?")).toBeNull();
  });
});

describe("answerPlain", () => {
  const open = Array.from({ length: 12 }, (_, i) => ({
    invoice: `INV-${String(i + 1).padStart(3, "0")}`,
    client: `Client ${i + 1}`,
    due: "2026-12-01",
    state: "Overdue",
    owed: `${(i + 1) * 10}.00`,
    total: `${(i + 1) * 10}.00`,
  }));

  it("names at most three and points at the rest instead of counting it", () => {
    const answer = answerPlain("open_invoices", open);
    expect(answer).toContain("You have 12 open invoices");
    expect(answer).toContain("INV-001 from Client 1");
    expect(answer).not.toContain("INV-004");
    expect(answer).toContain("the rest below");
    expect(answer).not.toMatch(/\b9 more\b/);
  });

  it("says plainly when there is nothing", () => {
    expect(answerPlain("open_invoices", [])).toMatch(/no open invoices/);
    expect(answerPlain("refunds", [])).toMatch(/Nothing has been refunded/);
  });

  it.each([
    ["open_invoices", open],
    [
      "paid_invoices",
      open.map(({ invoice, client, due, total }) => ({
        invoice,
        client,
        due,
        total,
      })),
    ],
    [
      "recent_payments",
      [
        {
          when: "2026-12-10",
          invoice: "INV-007",
          client: "Ada",
          taken: "42.50",
          fee: "0.10",
        },
      ],
    ],
    [
      "balances",
      [
        {
          account: "merchant_payable:demo",
          kind: "liability",
          balance: "120.00",
        },
      ],
    ],
    [
      "refunds",
      [
        {
          when: "2026-12-11",
          amount: "15.00",
          state: "done",
          asked_by: "owner",
          reason: "—",
        },
      ],
    ],
    [
      "payouts",
      [{ when: "2026-12-12", amount: "80.00", state: "paid", to: "GABC" }],
    ],
  ])("%s uses no figure outside its rows", (query, rows) => {
    const answer = answerPlain(query, rows as Record<string, string>[]);
    expect(
      unknownNumbers(answer, figuresIn(rows as Record<string, string>[])),
    ).toEqual([]);
  });

  it("reads an attached table back by its shape", () => {
    const rows = [{ date: "2026-12-01", amount: "10.00" }];
    const answer = answerPlainTable("bank.csv", rows);
    expect(answer).toContain("1 row with the columns date and amount");
    expect(unknownNumbers(answer, figuresIn(rows))).toEqual([]);
  });
});
