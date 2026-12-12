"use client";

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { units } from "@/features/markets/book";
import { grouped, printE7 } from "@/features/markets/price";
import {
  DEFAULT_SLIPPAGE_BPS,
  minOut,
  type SwapSide,
} from "@/features/markets/swap";
import type { SwapWallet } from "@/server/modules/stellar/swap.service";
import { trpc } from "@/trpc/react";
import { Segmented } from "../Segmented";
import { Field } from "../screens/InvoicesScreen";
import { Panel } from "../screens/kit";
import { short, useRound } from "../screens/stellarRound";
import { dashButtonPrimary } from "../styles";
import { usdE7 } from "./PriceChart";

// USDC for lumens and back, in the owner's own wallet, on the order book
// this page reads. The server builds a path payment with a floor in it, the
// wallet signs, and the server refuses anything signed that is not that
// shape. Claus balances are not touched: they sit in the contract.

/** Units of 7 decimals, every place that matters and none that does not. */
function plain(u: bigint | string): string {
  return printE7(BigInt(u), 7).replace(/\.?0+$/, "");
}

/** Units of 7 decimals for reading, with places that suit the size. */
function shown(u: bigint | string, code: string): string {
  const v = BigInt(u);
  const places = v >= 10_000_000n ? 2 : 7;
  return `${grouped(printE7(v, places))} ${code}`;
}

function parsed(text: string): bigint | null {
  try {
    const v = units(text.trim());
    return v > 0n ? v : null;
  } catch {
    return null;
  }
}

/** The amount as typed, once it has stopped changing for a moment. */
function useSettled(value: string, ms = 450) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

const pct = (bps: number) => `${bps / 100}%`;

export function SwapPanel() {
  const wallet = trpc.stellar.swapWallet.useQuery(undefined, {
    retry: false,
  });
  const w = wallet.data;

  if (wallet.isLoading)
    return (
      <Panel title="Swap">
        <p className="p-5 text-sm text-(--dash-ash)">Reading your wallet…</p>
      </Panel>
    );
  if (wallet.error || !w)
    return (
      <Panel title="Swap">
        <p className="p-5 text-sm">
          {wallet.error?.message ?? "Your wallet could not be read."}
        </p>
      </Panel>
    );
  if (!w.available)
    return (
      <Panel title="Swap">
        <p className="p-5 text-sm">{w.reason}</p>
      </Panel>
    );
  return <SwapForm w={w} />;
}

type Wallet = Extract<SwapWallet, { available: true }>;

function SwapForm({ w }: { w: Wallet }) {
  const [side, setSide] = useState<SwapSide>("buy");
  const [text, setText] = useState("");
  const [slippage, setSlippage] = useState<number>(DEFAULT_SLIPPAGE_BPS);
  const { busy, run, feedback } = useRound(w.network, w.address);
  const prepare = trpc.stellar.prepareSwap.useMutation();
  const complete = trpc.stellar.completeSwap.useMutation();

  const [pay, get] = side === "buy" ? ["USDC", "XLM"] : ["XLM", "USDC"];
  const max = BigInt(side === "buy" ? w.usdcUnits : w.spendableXlmUnits);
  const amount = parsed(text);
  const settled = useSettled(text);
  const settledAmount = parsed(settled);
  const tooMuch = amount !== null && amount > max;
  const noTrustline = side === "buy" && !w.usdcTrustline;

  const quote = trpc.stellar.swapQuote.useQuery(
    { side, amount: settled.trim() },
    {
      enabled: settledAmount !== null && !tooMuch && !noTrustline,
      retry: false,
      refetchInterval: 15_000,
    },
  );
  // A quote for an amount that has since been edited is not this amount's.
  const q =
    quote.data && settledAmount !== null && text.trim() === settled.trim()
      ? quote.data
      : null;
  const floor = q ? minOut(BigInt(q.receiveUnits), slippage) : null;

  const blocked = !w.exists
    ? "Your wallet's account does not exist on this network yet."
    : noTrustline
      ? "Your wallet cannot hold USDC yet. Selling XLM adds the trustline in the same trade."
      : tooMuch
        ? side === "sell"
          ? "That is more XLM than your wallet can spend. Stellar keeps a reserve for each thing the account holds, and a little is kept for the fee."
          : "That is more USDC than your wallet holds."
        : null;

  const swap = async () => {
    if (amount === null) return;
    const done = await run(
      async () =>
        prepare.mutateAsync({
          side,
          amount: text.trim(),
          slippageBps: slippage,
        }),
      (signedXdr) => complete.mutateAsync({ signedXdr }),
    );
    if (done) setText("");
  };

  return (
    <Panel
      title="Swap"
      hint={`From your wallet ${short(w.address)} to itself, on this order book. Your Claus balances are not touched.`}
    >
      <form
        className="grid gap-5 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void swap();
        }}
      >
        <Segmented
          aria-label="Direction"
          value={side}
          onChange={(v) => {
            setSide(v);
            setText("");
          }}
          options={[
            { value: "buy", label: "Buy XLM" },
            { value: "sell", label: "Sell XLM" },
          ]}
        />

        <div className="grid gap-2">
          <Field label="You pay" hint={pay}>
            <Input
              value={text}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              aria-invalid={tooMuch || (text.trim() !== "" && amount === null)}
              onChange={(e) => setText(e.target.value.replace(",", "."))}
            />
          </Field>
          <div className="flex items-center justify-between gap-3 text-xs text-(--dash-ash)">
            <p>
              {side === "buy"
                ? `In your wallet: ${shown(w.usdcUnits, "USDC")}.`
                : `In your wallet: ${shown(w.xlmUnits, "XLM")}, of which ${shown(w.spendableXlmUnits, "XLM")} can be spent.`}
            </p>
            <button
              type="button"
              className="h-8 shrink-0 rounded-full border border-(--dash-line-strong) px-4 text-xs font-semibold text-(--dash-fg) hover:bg-(--dash-tint) disabled:opacity-40"
              disabled={max <= 0n}
              onClick={() => setText(plain(max))}
            >
              Max
            </button>
          </div>
        </div>

        <div className="grid gap-1 rounded-(--dash-radius) border border-(--dash-line) p-4 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-(--dash-ash)">You get about</span>
            <span className="text-lg font-semibold tabular-nums">
              {q ? shown(q.receiveUnits, get) : "—"}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-3 text-xs text-(--dash-ash)">
            <span>At least, or nothing is traded</span>
            <span className="tabular-nums">
              {floor !== null ? shown(floor, get) : "—"}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-3 text-xs text-(--dash-ash)">
            <span>Price</span>
            <span className="tabular-nums">
              {q?.priceE7 ? `${usdE7(q.priceE7)} per XLM` : "—"}
            </span>
          </div>
          {quote.error && settledAmount !== null ? (
            <p className="pt-1 text-xs">{quote.error.message}</p>
          ) : null}
        </div>

        <Field label="Allowed to move" hint="while you sign">
          <Segmented
            aria-label="Price move allowed"
            value={String(slippage)}
            onChange={(v) => setSlippage(Number(v))}
            options={w.slippageChoices.map((b) => ({
              value: String(b),
              label: pct(b),
            }))}
          />
        </Field>

        {blocked ? <p className="text-sm">{blocked}</p> : null}

        <button
          type="submit"
          className={dashButtonPrimary}
          disabled={busy || amount === null || blocked !== null || !q}
        >
          {busy ? "Waiting for your wallet…" : `Swap ${pay} for ${get}`}
        </button>
        <p className="text-xs text-(--dash-ash)">
          The quote is the order book now and refreshes every 15 seconds. The
          floor is written into what you sign, so the trade fills at that or
          better, or not at all.
          {w.network === "testnet"
            ? " This is testnet: the order book is thin and its prices are not the real market's."
            : ""}
        </p>
        {feedback}
      </form>
    </Panel>
  );
}
