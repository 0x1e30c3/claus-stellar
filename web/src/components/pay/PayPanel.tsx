"use client";

import { useState } from "react";
import {
  type StellarOrder,
  StellarPayButton,
} from "@/features/payments/stellar/StellarPayButton";
import { postToParent } from "../../features/embed/bridge";
import { toDecimal } from "../../features/invoices/money";
import { PayPalButton, post } from "../../features/payments/PayPalButton";
import { trpc } from "../../trpc/react";
import { Card } from "../ui/card";
import { Input } from "../ui/input";

/**
 * Public payment page for @username, or one of their payment links. A link
 * with no price asks the payer for one; either way paying it writes an
 * invoice and settles down the ordinary path.
 */
export function PayPanel({
  username,
  slug,
  embed = false,
}: {
  username: string;
  slug?: string;
  /** Framed by a merchant's site through public/embed.js. */
  embed?: boolean;
}) {
  const [amount, setAmount] = useState("");
  const [paid, setPaid] = useState(false);
  const profile = trpc.profiles.byUsername.useQuery({ username });
  const link = trpc.paymentLinks.resolve.useQuery(
    { owner: username, slug: slug ?? "" },
    { enabled: Boolean(slug) },
  );

  if (profile.isLoading || (slug && link.isLoading))
    return <Card className="p-6 text-sm text-(--dash-ash)">Loading…</Card>;

  if (!profile.data)
    return (
      <Card className="grid gap-2 p-6">
        <h1 className="text-lg">No such username</h1>
        <p className="text-sm text-(--dash-ash)">
          Nobody has claimed @{username}.
        </p>
      </Card>
    );

  if (slug && !link.data)
    return (
      <Card className="grid gap-2 p-6">
        <h1 className="text-lg">Link not found</h1>
        <p className="text-sm text-(--dash-ash)">
          @{username} has no active link called “{slug}”.
        </p>
      </Card>
    );

  const fixed = link.data?.amountMinor
    ? `${toDecimal(BigInt(link.data.amountMinor))} ${link.data.currency}`
    : null;
  const openAmount = Boolean(link.data) && !link.data?.amountMinor;
  const payable =
    Boolean(link.data) &&
    (!openAmount || /^\d{1,12}(\.\d{1,2})?$/.test(amount.trim()));

  return (
    <Card className="grid gap-4 p-6">
      <div className="grid gap-1">
        <p className="text-xs uppercase tracking-wide text-(--dash-ash)">Pay</p>
        <h1 className="text-2xl">@{profile.data.username}</h1>
        {link.data ? (
          <p className="text-[15px] text-(--dash-ash)">{link.data.title}</p>
        ) : null}
      </div>
      {fixed ? <p className="text-3xl tabular-nums">{fixed}</p> : null}
      {link.data?.description ? (
        <p className="text-sm text-(--dash-ash)">{link.data.description}</p>
      ) : null}
      {paid ? (
        <p className="rounded-lg bg-(--dash-tint) p-4 text-sm text-(--dash-ash)">
          Paid. Thank you — @{username} has been told.
        </p>
      ) : link.data ? (
        <div className="grid gap-3">
          {openAmount ? (
            <label className="grid gap-1.5 text-sm">
              <span className="text-(--dash-ash)">Amount to pay</span>
              <Input
                value={amount}
                inputMode="decimal"
                placeholder="25.00"
                onChange={(event) => setAmount(event.target.value)}
              />
            </label>
          ) : null}
          <PayPalButton
            currency={link.data.currency}
            disabled={!payable}
            // A fixed-price link can name its amount; an open one cannot
            // until the payer has typed one, and a button that promises a
            // figure it does not have is worse than a plain one.
            // A greyed button with no reason beside it, next to a field
            // showing a placeholder that looks filled, is a dead end. Say
            // what is missing.
            label={
              !payable && openAmount
                ? "Enter an amount"
                : fixed
                  ? `Pay ${fixed}`
                  : "Pay"
            }
            createOrder={async () =>
              (
                await post("/api/payments/paypal/links", {
                  owner: username,
                  slug: link.data?.slug,
                  amount: openAmount ? amount.trim() : undefined,
                })
              ).orderId as string
            }
            onPaid={() => {
              setPaid(true);
              if (embed) postToParent({ type: "claus:paid", invoice: "" });
            }}
          />
          <StellarPayButton
            username={username}
            disabled={!payable}
            label={
              !payable && openAmount
                ? "Enter an amount"
                : fixed
                  ? `Pay ${fixed} in USDC`
                  : "Pay with USDC"
            }
            start={async (payer) =>
              (await post("/api/payments/stellar/links", {
                owner: username,
                slug: link.data?.slug,
                amount: openAmount ? amount.trim() : undefined,
                payer,
              })) as StellarOrder
            }
            onPaid={() => {
              setPaid(true);
              if (embed) postToParent({ type: "claus:paid", invoice: "" });
            }}
          />
        </div>
      ) : (
        <p className="rounded-lg bg-(--dash-tint) p-4 text-sm text-(--dash-ash)">
          Open one of @{username}&rsquo;s payment links to pay them.
        </p>
      )}
    </Card>
  );
}
