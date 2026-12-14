import "server-only";
import { z } from "zod";
import {
  answerPlain,
  answerPlainTable,
  PLAIN_TOPICS,
  pickPlain,
} from "../../../features/advisor/plain";
import { invoiceStatus } from "../../../features/invoices/input";
import { formatMinor } from "../../../features/invoices/money";
import {
  askForJson,
  ClaudeNotConfiguredError,
  ClaudeShapeError,
  type Completion,
  claudeConfigured,
} from "../../lib/claude";
import { listInvoices } from "../invoices/invoices.service";
import { balances } from "../ledger/ledger.service";
import { recentPayments } from "../payments/payments.service";
import { listPayouts } from "../payments/payouts.service";
import { listRefunds } from "../payments/refunds.service";
import { unknownNumbers } from "./reporter.agent";

// The Advisor: the seat that answers questions. It has no write access of
// any kind, and — the part that matters — it does not write the query
// either. It picks one from a fixed list below and names its arguments; we
// run it, scoped to the owner, and hand back the rows.
//
// So the worst a bad answer can be is the wrong question asked of the right
// data. The answer is then held to the same rule as the Reporter's: every
// figure in it has to be one of the figures in those rows.

export type Row = Record<string, string>;

export type Question = {
  /** What the model chooses between. */
  name: string;
  /** Said in the model's terms, not ours. */
  about: string;
  run: (owner: string) => Promise<{ rows: Row[]; caption: string }>;
};

export const QUESTIONS: Question[] = [
  {
    name: "balances",
    about: "What is in each pot right now: tax set aside, yours, envelopes.",
    run: async (owner) => {
      const rows = await balances(owner);
      return {
        caption: "Every account with a balance",
        rows: rows.map((row) => ({
          account: row.account,
          kind: row.kind,
          balance: formatMinor(BigInt(row.balanceMinor)),
        })),
      };
    },
  },
  {
    name: "open_invoices",
    about:
      "Invoices not yet paid, with what is still owed and when it was due.",
    run: async (owner) => {
      const rows = (await listInvoices(owner)).filter(
        (invoice) => invoice.status === "pending",
      );
      return {
        caption: "Invoices still open",
        rows: rows.map((invoice) => ({
          invoice: invoice.number,
          client: invoice.clientName,
          due: invoice.dueDate,
          state: invoiceStatus(invoice.status, invoice.dueDate),
          owed: formatMinor(
            BigInt(invoice.totalMinor) - BigInt(invoice.paidMinor),
            invoice.currency,
          ),
          total: formatMinor(BigInt(invoice.totalMinor), invoice.currency),
        })),
      };
    },
  },
  {
    name: "paid_invoices",
    about: "Invoices already paid, with their totals.",
    run: async (owner) => {
      const rows = (await listInvoices(owner)).filter(
        (invoice) => invoice.status === "paid",
      );
      return {
        caption: "Invoices paid",
        rows: rows.map((invoice) => ({
          invoice: invoice.number,
          client: invoice.clientName,
          due: invoice.dueDate,
          total: formatMinor(BigInt(invoice.totalMinor), invoice.currency),
        })),
      };
    },
  },
  {
    name: "recent_payments",
    about: "Money that has come in: what was taken, in USDC on Stellar.",
    run: async (owner) => {
      const rows = await recentPayments(owner);
      return {
        caption: "Payments taken, newest first",
        rows: rows.map((payment) => ({
          when: payment.capturedAt.slice(0, 10),
          invoice: payment.invoiceNumber,
          client: payment.clientName,
          taken: formatMinor(BigInt(payment.capturedMinor), payment.currency),
          fee: formatMinor(BigInt(payment.feeMinor), payment.currency),
        })),
      };
    },
  },
  {
    name: "refunds",
    about: "Money given back, with the reason where there is one.",
    run: async (owner) => {
      const rows = await listRefunds(owner);
      return {
        caption: "Refunds",
        rows: rows.map((refund) => ({
          when: refund.createdAt.slice(0, 10),
          amount: formatMinor(BigInt(refund.amountMinor), refund.currency),
          state: refund.status,
          asked_by: refund.source,
          reason: refund.reason ?? "—",
        })),
      };
    },
  },
  {
    name: "payouts",
    about: "Money released to the merchant, and whether it really left.",
    run: async (owner) => {
      const rows = await listPayouts(owner);
      return {
        caption: "Payouts",
        rows: rows.map((payout) => ({
          when: payout.createdAt.slice(0, 10),
          amount: formatMinor(BigInt(payout.amountMinor), payout.currency),
          state: payout.status,
          to: payout.destination,
        })),
      };
    },
  },
];

const byName = new Map(QUESTIONS.map((question) => [question.name, question]));

const PICK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["query", "why"],
  properties: {
    query: {
      type: "string",
      enum: QUESTIONS.map((question) => question.name),
      description: "The one query whose rows would answer the question.",
    },
    why: {
      type: "string",
      maxLength: 160,
      description: "One line: what you expect to find there.",
    },
  },
} as const;

const pick = z
  .object({
    query: z.enum(QUESTIONS.map((q) => q.name) as [string, ...string[]]),
    why: z.string().trim().max(160),
  })
  .strict();

const ANSWER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["answer"],
  properties: {
    answer: {
      type: "string",
      maxLength: 600,
      description:
        "Two to four sentences answering the question from the rows given.",
    },
  },
} as const;

const answered = z
  .object({ answer: z.string().trim().min(1).max(600) })
  .strict();

const PICK_SYSTEM = `You are the Advisor at Claus. Someone has asked a
question about their own money. You cannot query anything yourself; you
choose one of the listed queries, and its rows are what you will be given.

Choose the one whose rows would actually settle the question. If none would,
choose the closest and say so in one line.`;

const ANSWER_SYSTEM = `You are the Advisor at Claus. Answer the question
from the rows you are given, in two to four plain sentences, in the second
person.

Every figure you may use is in those rows. Using any other number — even one
that seems to follow — is treated as an error and your answer is thrown
away; if you need a total that is not there, say what you can see instead
and leave the arithmetic to them.

Answer the question that was asked, including when the answer is bad news or
is "the rows do not say". No headings, no bullets, no greeting.`;

/**
 * Where the rows came from, and so how much the answer can be trusted.
 *
 * `ledger` and `table` both end at the figures check — a number that is not
 * in the rows throws the answer away. `document` cannot: prose has no rows,
 * so nothing checks it, and the screen has to say so rather than let the
 * two look alike.
 */
export type AdvisorSource = "ledger" | "table" | "document";

export type AdvisorAnswer = {
  question: string;
  source: AdvisorSource;
  query: string;
  /** The Advisor's own line on why that query would settle the question. */
  why: string;
  caption: string;
  rows: Row[];
  answer: string;
  model: string;
  /** The model that chose the query; the answer is a second, separate call. */
  pickedBy: string;
};

export async function runAdvisor(
  owner: string,
  question: string,
  options: { ask?: typeof askForJson } = {},
): Promise<AdvisorAnswer> {
  const ask = options.ask ?? askForJson;
  if (!options.ask && !claudeConfigured()) return runPlain(owner, question);

  const chosen: Completion = await ask({
    system: PICK_SYSTEM,
    prompt: [
      `The question: ${question}`,
      "",
      "The queries you may choose from:",
      ...QUESTIONS.map((q) => `  ${q.name}: ${q.about}`),
    ].join("\n"),
    schema: PICK_SCHEMA as unknown as Record<string, unknown>,
    effort: "low",
  });
  const parsedPick = pick.safeParse(chosen.json);
  if (!parsedPick.success)
    throw new ClaudeShapeError("The Advisor did not choose a query we have.");

  // The name came back inside an enum we wrote, so this cannot be anything
  // but one of ours — and nothing the model said is interpolated anywhere.
  const query = byName.get(parsedPick.data.query);
  if (!query)
    throw new ClaudeShapeError("The Advisor did not choose a query we have.");

  const { rows, caption } = await query.run(owner);
  const { answer, completion } = await answerFrom(ask, question, caption, rows);

  return {
    question,
    source: "ledger",
    query: query.name,
    why: parsedPick.data.why,
    caption,
    rows,
    answer,
    model: `${completion.model}@${completion.promptVersion}`,
    pickedBy: `${chosen.model}@${chosen.promptVersion}`,
  };
}

/** Why a question reached none of the six, as the sentence the screen shows. */
export class PlainNoMatchError extends Error {
  constructor() {
    super(
      `No model is configured here, so the Advisor answers by rule and only about ${PLAIN_TOPICS}. Try asking about one of those.`,
    );
    this.name = "PlainNoMatchError";
  }
}

/** The plain Advisor's model id, on the answer and in the transcript. */
export const PLAIN_MODEL = "rules@plain-1";

/**
 * No model: the same six queries, picked by the words in the question, and
 * answered by a sentence built from the rows. The figures check still runs,
 * so a template that ever wrote a number it was not given fails the same
 * way a model would.
 */
async function runPlain(
  owner: string,
  question: string,
): Promise<AdvisorAnswer> {
  const picked = pickPlain(question);
  const query = picked ? byName.get(picked.query) : undefined;
  if (!picked || !query) throw new PlainNoMatchError();
  const { rows, caption } = await query.run(owner);
  const answer = answerPlain(query.name, rows);
  const invented = unknownNumbers(answer, figuresIn(rows));
  if (invented.length > 0)
    throw new ClaudeShapeError(
      `The plain answer used figures that are not in the rows (${invented.join(", ")}).`,
    );
  return {
    question,
    source: "ledger",
    query: query.name,
    why: picked.why,
    caption,
    rows,
    answer,
    model: PLAIN_MODEL,
    pickedBy: PLAIN_MODEL,
  };
}

/**
 * Every value in the rows, as the allowed figures. The row count is allowed
 * too: "you have four open invoices" is a reading, not a calculation.
 */
export function figuresIn(rows: Row[]): Record<string, string> {
  const figures: Record<string, string> = { rows: String(rows.length) };
  rows.forEach((row, index) => {
    for (const [key, value] of Object.entries(row))
      figures[`${index}.${key}`] = value;
  });
  return figures;
}

/**
 * The answer step, shared by the two sources a question can have: the six
 * queries we wrote, and a table the owner uploaded. Both end at the same
 * check — a figure that is not in the rows throws the answer away — so the
 * promise holds either way. What changes is only where the rows came from,
 * and the screen says which.
 */
async function answerFrom(
  ask: typeof askForJson,
  question: string,
  caption: string,
  rows: Row[],
): Promise<{ answer: string; completion: Completion }> {
  const completion: Completion = await ask({
    system: ANSWER_SYSTEM,
    prompt: [
      `The question: ${question}`,
      "",
      `What you looked at: ${caption} (${rows.length} row${rows.length === 1 ? "" : "s"})`,
      rows.length === 0
        ? "  (there are none)"
        : rows
            .map(
              (row, index) =>
                `  ${index + 1}. ${Object.entries(row)
                  .map(([key, value]) => `${key}=${value}`)
                  .join(", ")}`,
            )
            .join("\n"),
      "",
      "Answer the question.",
    ].join("\n"),
    schema: ANSWER_SCHEMA as unknown as Record<string, unknown>,
    effort: "low",
  });

  const parsed = answered.safeParse(completion.json);
  if (!parsed.success)
    throw new ClaudeShapeError("The Advisor answered in an unusable shape.");

  const invented = unknownNumbers(parsed.data.answer, figuresIn(rows));
  if (invented.length > 0)
    throw new ClaudeShapeError(
      `The Advisor used figures that are not in the rows (${invented.join(", ")}), so the answer was thrown away.`,
    );
  return { answer: parsed.data.answer, completion };
}

/**
 * The same seat, reading a table the owner brought instead of one of ours.
 *
 * There is no query to pick, so there is no pick step: the rows are the
 * file's rows, and `why` says so plainly rather than inventing a reason.
 * The figures check still runs, against the file — so the guarantee is not
 * weaker, it is about a different source, and the answer is labelled with
 * which one it was.
 */
export async function runAdvisorOnTable(
  question: string,
  file: { name: string; rows: Row[] },
  options: { ask?: typeof askForJson } = {},
): Promise<AdvisorAnswer> {
  const ask = options.ask ?? askForJson;
  const caption = `${file.name}`;
  if (!options.ask && !claudeConfigured())
    return {
      question,
      source: "table",
      query: "uploaded file",
      why: `Read ${file.name}, which you attached. Nothing from your ledger was used.`,
      caption,
      rows: file.rows,
      answer: answerPlainTable(file.name, file.rows),
      model: PLAIN_MODEL,
      pickedBy: "—",
    };

  const { answer, completion } = await answerFrom(
    ask,
    question,
    caption,
    file.rows,
  );
  return {
    question,
    source: "table",
    query: "uploaded file",
    why: `Read ${file.name}, which you attached. Nothing from your ledger was used.`,
    caption,
    rows: file.rows,
    answer,
    model: `${completion.model}@${completion.promptVersion}`,
    pickedBy: "—",
  };
}

const DOCUMENT_SYSTEM = `You are the Advisor at Claus. Someone has attached a
document — a contract, a quote, a statement of work — and asked about it.

Answer only from what the document says. Quote the wording where the answer
turns on it. If the document does not settle the question, say so plainly
rather than filling the gap: "it does not say" is a useful answer and a
guess is not. You have no access to their ledger here, so do not describe
what is or is not in their books.`;

/**
 * The same seat, reading a document instead of rows.
 *
 * The guarantee here is weaker, and the screen has to say so. Every other
 * answer this seat gives is checked against rows — a figure it was not
 * given throws the answer away. Prose has no rows, so there is nothing to
 * check it against: what comes back is the model's reading of the words.
 * Saying that plainly is the only honest way to offer it.
 */
export async function runAdvisorOnDocument(
  question: string,
  file: { name: string; text: string },
  options: { ask?: typeof askForJson } = {},
): Promise<AdvisorAnswer> {
  const ask = options.ask ?? askForJson;
  if (!options.ask && !claudeConfigured()) throw new ClaudeNotConfiguredError();

  const completion: Completion = await ask({
    system: DOCUMENT_SYSTEM,
    prompt: [
      `The question: ${question}`,
      "",
      `The document (${file.name}):`,
      file.text,
    ].join("\n"),
    schema: ANSWER_SCHEMA as unknown as Record<string, unknown>,
    effort: "medium",
  });
  const parsed = answered.safeParse(completion.json);
  if (!parsed.success)
    throw new ClaudeShapeError("The Advisor answered in an unusable shape.");

  return {
    question,
    source: "document",
    query: "a document you attached",
    why: `Read ${file.name}. There are no rows behind this answer, so it is not checked the way a ledger answer is.`,
    caption: file.name,
    rows: [],
    answer: parsed.data.answer,
    model: `${completion.model}@${completion.promptVersion}`,
    pickedBy: "—",
  };
}
