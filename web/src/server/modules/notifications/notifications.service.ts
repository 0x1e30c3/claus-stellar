import "server-only";
import { eq } from "drizzle-orm";
import { getServerEnv } from "../../../env.server";
import { toDecimal } from "../../../features/invoices/money";
import type { InvoiceView } from "../../../features/invoices/types";
import { APP_NAME } from "../../../lib/brand";
import { getDb, profiles } from "../../db/client";
import { buildEmailHtml, buildEmailText, sendEmail } from "../../lib/email";
import {
  findSettings,
  type NotificationEvents,
  recordNotificationLog,
} from "./notifications.repository";

type Email = { subject: string; title: string; message: string; path: string };

async function dispatch(params: {
  userId: string;
  eventKey: string;
  eventType: keyof NotificationEvents;
  email: Email;
}): Promise<void> {
  const env = getServerEnv();
  if (!env.RESEND_API_KEY) return;
  const settings = await findSettings(params.userId);
  // An event added after someone saved their settings is on until they say
  // otherwise; the three original ones are always present.
  if (!settings?.enabled || settings.events[params.eventType] === false) return;
  if (
    !(await recordNotificationLog(
      params.eventKey,
      settings.email,
      params.eventType,
    ))
  )
    return; // already sent
  const appUrl = env.APP_URL || "http://localhost:3000";
  const content = {
    title: params.email.title,
    message: params.email.message,
    actionLabel: `Open ${APP_NAME}`,
    actionUrl: `${appUrl}${params.email.path}`,
    unsubscribeUrl: `${appUrl}/unsubscribe/${settings.unsubscribeToken}`,
  };
  await sendEmail({
    owner: await usernameOf(params.userId),
    to: settings.email,
    subject: params.email.subject,
    html: buildEmailHtml(content),
    text: buildEmailText(content),
  });
}

/** Invoice reached "paid". */
export function notifyInvoicePaid(userId: string, invoice: InvoiceView) {
  return dispatch({
    userId,
    eventKey: `invoice-paid:${invoice.id}`,
    eventType: "invoicePaid",
    email: {
      subject: `Invoice ${invoice.number} has been paid`,
      title: `Invoice ${invoice.number} paid`,
      message: `Your invoice ${invoice.number} for ${invoice.totalFormatted} was paid.`,
      path: "/invoices",
    },
  });
}

/**
 * Receipt email to the invoice's client, if they left an address. The client
 * is not a user, so there are no settings; the event log keeps it to one email.
 */

/**
 * The username behind a Privy id, for the one thing `sendEmail` needs to
 * know: whether this is a demo account, which may not send at all.
 */
async function usernameOf(userId: string): Promise<string> {
  const [row] = await getDb()
    .select({ username: profiles.username })
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .limit(1);
  return row?.username ?? userId;
}

export async function emailInvoiceClient(
  invoice: InvoiceView,
  clientEmail: string,
) {
  const env = getServerEnv();
  if (!env.RESEND_API_KEY) return;
  if (
    !(await recordNotificationLog(
      `invoice-client:${invoice.id}`,
      clientEmail,
      "invoicePaid",
    ))
  )
    return;
  const appUrl = env.APP_URL || "http://localhost:3000";
  const content = {
    title: `Invoice ${invoice.number} is paid`,
    message: `Thanks for your payment of ${invoice.totalFormatted} to @${invoice.username}. Your receipt is ready to download.`,
    actionLabel: "View receipt",
    actionUrl: `${appUrl}/i/${invoice.token}`,
  };
  await sendEmail({
    owner: invoice.username,
    to: clientEmail,
    subject: `Receipt for invoice ${invoice.number}`,
    html: buildEmailHtml(content),
    text: buildEmailText(content),
  });
}

/** Emails a client an invoice: a new one of a series, or a due reminder. */
async function emailInvoiceLink(
  invoice: InvoiceView,
  clientEmail: string,
  kind: "invoiceIssued" | "invoiceReminder",
) {
  const env = getServerEnv();
  if (!env.RESEND_API_KEY) return;
  const key = `${kind === "invoiceIssued" ? "invoice-issued" : "invoice-reminder"}:${invoice.id}`;
  if (!(await recordNotificationLog(key, clientEmail, kind))) return;
  const appUrl = env.APP_URL || "http://localhost:3000";
  const content =
    kind === "invoiceIssued"
      ? {
          title: `Invoice ${invoice.number} from @${invoice.username}`,
          message: `A new invoice for ${invoice.totalFormatted} is due on ${invoice.dueDate}.`,
          actionLabel: "View invoice",
          actionUrl: `${appUrl}/i/${invoice.token}`,
        }
      : {
          title: `Invoice ${invoice.number} is overdue`,
          message: `A friendly reminder: invoice ${invoice.number} from @${invoice.username} was due on ${invoice.dueDate}.`,
          actionLabel: "Pay invoice",
          actionUrl: `${appUrl}/i/${invoice.token}`,
        };
  await sendEmail({
    owner: invoice.username,
    to: clientEmail,
    subject: content.title,
    html: buildEmailHtml(content),
    text: buildEmailText(content),
  });
}

export const emailNewInvoice = (invoice: InvoiceView, clientEmail: string) =>
  emailInvoiceLink(invoice, clientEmail, "invoiceIssued");

export const emailInvoiceReminder = (
  invoice: InvoiceView,
  clientEmail: string,
) => emailInvoiceLink(invoice, clientEmail, "invoiceReminder");

/** The Privy user behind a @username, or null when it doesn't exist. */
async function ownerOf(username: string) {
  const [row] = await getDb()
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(eq(profiles.username, username))
    .limit(1);
  return row ?? null;
}

/**
 * A payer pressed "I've paid" on a payment page. No amount, address or txid:
 * the server never learns those, and the email must not leak them either.
 */
export async function notifyPaymentPing(username: string, nonce: string) {
  const profile = await ownerOf(username);
  if (!profile) return;
  await dispatch({
    userId: profile.userId,
    eventKey: `payment-ping:${username}:${nonce}`,
    eventType: "paymentPing",
    email: {
      subject: "Someone says they paid you",
      title: "A payment is on its way",
      message: `A payer marked a payment to @${username} as sent. Open ${APP_NAME} to check it.`,
      path: "/dashboard",
    },
  });
}

/** Someone requested a payment from @to. The amount stays sealed. */
export async function notifyRequestReceived(
  to: string,
  from: string,
  id: string,
) {
  const profile = await ownerOf(to);
  if (!profile) return;
  await dispatch({
    userId: profile.userId,
    eventKey: `request-received:${id}`,
    eventType: "requestReceived",
    email: {
      subject: `@${from} requested a payment`,
      title: "New payment request",
      message: `@${from} sent you a payment request. Open ${APP_NAME} to see the details and pay.`,
      path: "/requests",
    },
  });
}

/**
 * The owner's Blend position cannot be paid out in full, or the pool is so
 * nearly fully lent that it soon may not be. At most one a day per kind. The
 * email names amounts the pool reported; it does not predict anything.
 */
export async function notifyGrowWarning(
  username: string,
  warning:
    | { kind: "liquidity"; withdrawableMinor: string; valueMinor: string }
    | { kind: "crowded"; utilizationBps: number },
) {
  const profile = await ownerOf(username);
  if (!profile) return;
  const day = new Date().toISOString().slice(0, 10);
  const message =
    warning.kind === "liquidity"
      ? `Your savings in Blend are worth ${toDecimal(BigInt(warning.valueMinor))} USDC, and the pool can pay out ${toDecimal(BigInt(warning.withdrawableMinor))} USDC of it right now, because the rest is lent out. It keeps earning, and it becomes withdrawable as borrowers repay. Nothing is lost; it is only not available today.`
      : `The Blend pool your savings are in is ${(warning.utilizationBps / 100).toFixed(1)}% lent out. Its rate rises steeply from here to pull money back in, and if it reaches 100% withdrawals wait until borrowers repay. If you may need this money soon, consider taking some back while you can.`;
  await dispatch({
    userId: profile.userId,
    eventKey: `grow-${warning.kind}:${username}:${day}`,
    eventType: "growWatch",
    email: {
      subject:
        warning.kind === "liquidity"
          ? "Part of your savings cannot be withdrawn today"
          : "Your savings pool is nearly fully lent",
      title:
        warning.kind === "liquidity"
          ? "Blend is short of cash today"
          : "Blend is nearly fully lent",
      message,
      path: "/dashboard",
    },
  });
}

/**
 * A cash-out through Gaian reached its end. Once per order (the event key is
 * the order id). Names the amounts and the recipient the QR itself carries,
 * nothing more.
 */
export async function notifyCashOut(
  username: string,
  order: {
    orderId: string;
    status: number;
    fiat: string;
    usdc: string;
    to: string | null;
  },
) {
  const profile = await ownerOf(username);
  if (!profile) return;
  const who = order.to ? ` to ${order.to}` : "";
  const done = order.status === 10;
  const expired = order.status === 22;
  await dispatch({
    userId: profile.userId,
    eventKey: `cash-out:${order.orderId}`,
    eventType: "cashOut",
    email: {
      subject: done
        ? `Paid: ${order.fiat}${who}`
        : expired
          ? "A cash-out expired"
          : "A cash-out did not go through",
      title: done
        ? "The recipient has the money"
        : "Gaian did not pay this one",
      message: done
        ? `Gaian paid ${order.fiat}${who}, for ${order.usdc} USDC from your wallet.`
        : expired
          ? `The payment of ${order.fiat}${who} expired before it was completed. If USDC left your wallet for it, contact Gaian support with the order id ${order.orderId}.`
          : `Gaian could not complete the payment of ${order.fiat}${who}. If USDC left your wallet for it, contact Gaian support with the order id ${order.orderId}.`,
      path: "/dashboard",
    },
  });
}

export async function sendTestEmail(userId: string): Promise<boolean> {
  const env = getServerEnv();
  if (!env.RESEND_API_KEY) return false;
  const settings = await findSettings(userId);
  if (!settings?.email) return false;
  const appUrl = env.APP_URL || "http://localhost:3000";
  const content = {
    title: `${APP_NAME} notification test`,
    message: "Your email notifications are set up.",
    actionLabel: "Open Settings",
    actionUrl: `${appUrl}/settings`,
    unsubscribeUrl: `${appUrl}/unsubscribe/${settings.unsubscribeToken}`,
  };
  const res = await sendEmail({
    owner: await usernameOf(userId),
    to: settings.email,
    subject: `${APP_NAME}: test email`,
    html: buildEmailHtml(content),
    text: buildEmailText(content),
  });
  return res.ok;
}

/**
 * A letter the Collector drafted and the owner chose to send. Unlike the
 * automatic reminder this one is not deduplicated by invoice: the owner may
 * deliberately write a second and a third time, and the Collector's own
 * limit is what stops it going further.
 */
export async function emailCollectorLetter(input: {
  invoice: InvoiceView;
  clientEmail: string;
  subject: string;
  body: string;
}): Promise<boolean> {
  const env = getServerEnv();
  if (!env.RESEND_API_KEY) return false;
  const appUrl = env.APP_URL || "http://localhost:3000";
  const content = {
    title: input.subject,
    message: input.body,
    actionLabel: `Pay invoice ${input.invoice.number}`,
    actionUrl: `${appUrl}/i/${input.invoice.token}`,
  };
  await sendEmail({
    owner: input.invoice.username,
    to: input.clientEmail,
    subject: input.subject,
    html: buildEmailHtml(content),
    text: buildEmailText(content),
  });
  return true;
}
