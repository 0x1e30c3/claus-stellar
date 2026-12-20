"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { OptionSelect } from "@/components/ui/select";
import { SANDBOX_VIETQR, shortfallCents } from "@/features/gaian/sandbox";
import { formatMinor } from "@/features/invoices/money";
import type { StellarNetwork } from "@/features/stellar/explorer";
import { SETTINGS_PATH } from "@/lib/auth-routes";
import type {
  CashOutQuote,
  QrReading,
} from "@/server/modules/gaian/gaian.orders";
import { trpc } from "@/trpc/react";
import { dashButtonPrimary, dashButtonSecondary } from "../styles";
import { ErrorNote } from "./kit";
import { useRound } from "./stellarRound";

// Pay a local QR code with USDC, through Gaian (docs/GAIAN.md §4.5).
//
// Read the QR first, so the person sees *who* they are paying before any
// money is mentioned; then Gaian's binding price with its two-minute clock;
// then one signature in their own wallet. Gaian builds that transaction and
// the server holds it to this quote before the wallet is asked, and again
// after. If the wallet is short, the gap is moved out of the balance first —
// a second signature, said as one — and the price is asked for again, since
// the first will have run out by then.

const label =
  "text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase";

function useCountdown(until: string | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [until]);
  if (!until) return null;
  return Math.max(0, Math.floor((new Date(until).getTime() - now) / 1000));
}

const usdcText = (units: string) => {
  const u = BigInt(units);
  const whole = u / 10_000_000n;
  const frac = (u % 10_000_000n).toString().padStart(7, "0").slice(0, 2);
  return `${whole}.${frac}`;
};

export function GaianCashOut({
  network,
  address,
  pots,
  sandbox,
  onBusyChange,
}: {
  network: StellarNetwork;
  address: string;
  pots: { target: string; label: string; chainMinor: string }[];
  sandbox: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const utils = trpc.useUtils();
  const [qr, setQr] = useState("");
  const [reading, setReading] = useState<QrReading | null>(null);
  const [amount, setAmount] = useState("");
  const [quote, setQuote] = useState<CashOutQuote | null>(null);
  const [payWith, setPayWith] = useState<"USDC" | "XLM">("USDC");
  const choices = pots.filter((p) => p.target !== "platform_fee");
  const [from, setFrom] = useState(choices[0]?.target ?? "merchant_payable");

  const read = trpc.gaian.readQr.useMutation({
    onSuccess: (r) => {
      setReading(r);
      setQuote(null);
      if (r.amount) setAmount(r.amount);
    },
  });
  const ask = trpc.gaian.quote.useMutation({ onSuccess: setQuote });
  const prepare = trpc.gaian.prepare.useMutation();
  const complete = trpc.gaian.complete.useMutation();
  const prepareMove = trpc.stellar.prepareWithdraw.useMutation();
  const completeMove = trpc.stellar.completeWithdraw.useMutation();
  const pay = useRound(network, address);
  const move = useRound(network, address);
  const isBusy = pay.busy || move.busy;
  useEffect(() => {
    onBusyChange?.(isBusy);
  }, [isBusy, onBusyChange]);
  const left = useCountdown(quote?.expiresAt ?? null);
  const expired = left === 0;

  const short =
    quote && payWith === "USDC"
      ? shortfallCents(BigInt(quote.walletUnits), BigInt(quote.units))
      : null;

  const reset = () => {
    setReading(null);
    setQuote(null);
    setAmount("");
    read.reset();
    ask.reset();
  };

  const requote = () => ask.mutate({ qr: qr.trim(), amount: amount.trim() });

  return (
    <div className="grid gap-4">
      <p className="text-sm leading-6 text-(--dash-ash)">
        Pay a bank or e-wallet QR code in another country with USDC from your
        wallet. Gaian pays the recipient in their currency. Claus signs nothing:
        your wallet signs one payment, checked against the price you see here.
      </p>

      {/* 1. The QR */}
      {!reading ? (
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            read.mutate({ qr: qr.trim() });
          }}
        >
          <label className="grid gap-1.5 text-sm">
            <span className={label}>The QR code&rsquo;s text</span>
            <textarea
              value={qr}
              onChange={(e) => setQr(e.target.value)}
              rows={3}
              spellCheck={false}
              placeholder="000201010212…"
              className="w-full resize-none rounded-(--dash-radius) border border-(--dash-line-strong) bg-(--dash-surface) px-3 py-2 font-mono text-xs leading-5 outline-none focus-visible:border-(--dash-fg)"
            />
          </label>
          <p className="text-xs text-(--dash-ash)">
            A phone&rsquo;s camera or any QR reader shows the text behind a
            code. VietQR is what Gaian&rsquo;s test network takes.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              className={dashButtonPrimary}
              disabled={read.isPending || qr.trim().length < 10}
            >
              {read.isPending ? "Reading…" : "Read the QR"}
            </button>
            {sandbox ? (
              <button
                type="button"
                className={dashButtonSecondary}
                onClick={() => setQr(SANDBOX_VIETQR)}
              >
                Use Gaian&rsquo;s test QR
              </button>
            ) : null}
          </div>
          {read.error ? <ErrorNote>{read.error.message}</ErrorNote> : null}
        </form>
      ) : (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-(--dash-radius) border border-(--dash-line-solid) px-4 py-3">
            <div className="min-w-0">
              <p className={label}>Pays</p>
              <p className="mt-1 text-[15px] font-medium">
                {reading.beneficiaryName ?? "A recipient the QR does not name"}
              </p>
              <p className="text-sm text-(--dash-ash)">
                {[reading.bankName, reading.countryName]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <button
              type="button"
              className="text-sm text-(--dash-ash) underline underline-offset-2 hover:text-(--dash-fg)"
              onClick={reset}
            >
              Another QR
            </button>
          </div>

          {!reading.ready ? (
            <ErrorNote>
              {reading.words}{" "}
              <Link
                className="underline underline-offset-2"
                href={SETTINGS_PATH}
              >
                Open Settings
              </Link>
            </ErrorNote>
          ) : (
            <>
              {/* 2. The price */}
              <form
                className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end"
                onSubmit={(e) => {
                  e.preventDefault();
                  requote();
                }}
              >
                <label className="grid gap-1.5 text-sm">
                  <span className={label}>
                    They receive ({reading.currency ?? "local currency"})
                  </span>
                  <Input
                    value={amount}
                    inputMode="decimal"
                    placeholder="50000"
                    disabled={Boolean(reading.amount)}
                    onChange={(e) => {
                      setAmount(e.target.value);
                      setQuote(null);
                    }}
                  />
                </label>
                <div className="grid gap-1.5 text-sm">
                  <span id="gaian-pay-with-label" className={label}>
                    Pay with
                  </span>
                  <OptionSelect
                    aria-labelledby="gaian-pay-with-label"
                    value={payWith}
                    onValueChange={setPayWith}
                    className="sm:w-36"
                    options={[
                      { value: "USDC", label: "USDC", hint: "Direct transfer" },
                      {
                        value: "XLM",
                        label: "XLM",
                        hint: "Converted at quote",
                      },
                    ]}
                  />
                </div>
                <button
                  type="submit"
                  className={dashButtonSecondary}
                  disabled={ask.isPending || !amount.trim()}
                >
                  {ask.isPending
                    ? "Asking Gaian…"
                    : quote
                      ? "New price"
                      : "Get the price"}
                </button>
              </form>
              {ask.error ? <ErrorNote>{ask.error.message}</ErrorNote> : null}

              {quote ? (
                <div className="grid gap-3 rounded-(--dash-radius) border border-(--dash-line-solid) p-4">
                  <dl className="grid gap-2 text-sm">
                    <div className="flex justify-between gap-3">
                      <dt className="text-(--dash-ash)">They receive</dt>
                      <dd className="font-medium tabular-nums">
                        {quote.fiatAmount} {quote.fiatCurrency}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-(--dash-ash)">You pay</dt>
                      <dd className="font-medium tabular-nums">
                        {quote.usdc} USDC
                        {payWith === "XLM" ? " worth of XLM" : ""}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-(--dash-ash)">Gaian&rsquo;s rate</dt>
                      <dd className="tabular-nums">
                        {quote.exchangeRate} {quote.fiatCurrency} per USDC
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-(--dash-ash)">Fees, in that price</dt>
                      <dd className="tabular-nums">
                        {quote.fees.protocolFeeUsd} + {quote.fees.tenantFeeUsd}{" "}
                        USD
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-(--dash-ash)">Price held for</dt>
                      <dd className="tabular-nums">
                        {expired ? "Ran out" : `${left}s`}
                      </dd>
                    </div>
                  </dl>
                  <p className="text-xs leading-5 text-(--dash-ash)">
                    These are Gaian&rsquo;s figures. Once your USDC reaches
                    Gaian it cannot be pulled back from here; if Gaian then
                    fails to pay, its support refunds it.
                  </p>

                  {short ? (
                    <div className="grid gap-2 border-t border-(--dash-line) pt-3">
                      <p className="text-sm">
                        Your wallet holds {usdcText(quote.walletUnits)} USDC.
                        Move {short} USDC from your balance first: one
                        signature, then a fresh price.
                      </p>
                      <div className="flex flex-wrap items-end gap-2">
                        <OptionSelect
                          className="sm:w-56"
                          value={from}
                          onValueChange={setFrom}
                          disabled={move.busy}
                          aria-label="Move it from"
                          options={choices.map((p) => ({
                            value: p.target,
                            label: p.label,
                            hint: `${formatMinor(BigInt(p.chainMinor), "USD")} available`,
                          }))}
                        />
                        <button
                          type="button"
                          className={dashButtonSecondary}
                          disabled={move.busy}
                          onClick={async () => {
                            const done = await move.run(
                              () =>
                                prepareMove.mutateAsync({
                                  target: from,
                                  amount: short,
                                }),
                              (signedXdr) =>
                                completeMove.mutateAsync({ signedXdr }),
                            );
                            if (done) requote();
                          }}
                        >
                          {move.busy
                            ? "Waiting for your wallet…"
                            : `Move ${short} USDC to my wallet`}
                        </button>
                      </div>
                      {move.feedback}
                    </div>
                  ) : (
                    <div className="grid gap-2 border-t border-(--dash-line) pt-3">
                      <div>
                        <button
                          type="button"
                          className={dashButtonPrimary}
                          disabled={pay.busy || expired}
                          onClick={async () => {
                            let orderId = "";
                            const done = await pay.run(
                              async () => {
                                const p = await prepare.mutateAsync({
                                  quoteId: quote.quoteId,
                                  payWith,
                                });
                                orderId = p.orderId;
                                return { xdr: p.xdr };
                              },
                              (signedXdr) =>
                                complete.mutateAsync({ orderId, signedXdr }),
                            );
                            void utils.gaian.orders.invalidate();
                            if (done) {
                              setQuote(null);
                              setReading(null);
                              setAmount("");
                            }
                          }}
                        >
                          {pay.busy
                            ? "Waiting for your wallet…"
                            : expired
                              ? "Get a new price first"
                              : `Sign and pay ${quote.usdc} USDC`}
                        </button>
                      </div>
                      {pay.feedback}
                    </div>
                  )}
                </div>
              ) : null}
            </>
          )}
        </div>
      )}

      <Orders />
    </div>
  );
}

function Orders() {
  const list = trpc.gaian.orders.useQuery(undefined, {
    // Ask again while something is still on its way, and stop when nothing is.
    refetchInterval: (q) =>
      q.state.data?.some((o) => !o.terminal && o.txUrl) ? 15_000 : false,
  });
  const utils = trpc.useUtils();
  const refresh = trpc.gaian.refresh.useMutation({
    onSettled: () => void utils.gaian.orders.invalidate(),
  });
  if (!list.data?.length) return null;
  return (
    <div className="grid gap-2 border-t border-(--dash-line) pt-4">
      <p className={label}>Paid through Gaian</p>
      <ul className="grid gap-2">
        {list.data.map((o) => (
          <li
            key={o.id}
            className="flex flex-wrap items-start justify-between gap-3 rounded-(--dash-radius) border border-(--dash-line) px-4 py-3 text-sm"
          >
            <div className="min-w-0">
              <p>
                <span className="font-medium tabular-nums">
                  {o.fiatAmount} {o.fiatCurrency}
                </span>{" "}
                to {o.beneficiaryName ?? o.countryName}
                <span className="text-(--dash-ash)">
                  {" "}
                  · {o.usdc} USDC · {o.createdAt.slice(0, 10)}
                </span>
              </p>
              <p className="mt-0.5 text-(--dash-ash)">{o.sentence}</p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              {o.txUrl ? (
                <a
                  href={o.txUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2"
                >
                  On Stellar
                </a>
              ) : null}
              {!o.terminal && o.txUrl ? (
                <button
                  type="button"
                  className="text-(--dash-ash) underline underline-offset-2 hover:text-(--dash-fg)"
                  disabled={refresh.isPending}
                  onClick={() => refresh.mutate({ orderId: o.id })}
                >
                  Check now
                </button>
              ) : (
                <span className={o.ok ? "font-medium" : "text-(--dash-ash)"}>
                  {o.ok ? "Paid" : o.terminal ? o.statusLabel : "Not paid"}
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
      {refresh.error ? <ErrorNote>{refresh.error.message}</ErrorNote> : null}
    </div>
  );
}
