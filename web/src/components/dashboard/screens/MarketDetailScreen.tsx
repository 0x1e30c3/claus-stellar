"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { PriceChart, usdE7 } from "@/components/dashboard/markets/PriceChart";
import { SwapPanel } from "@/components/dashboard/markets/SwapPanel";
import { extent, parseMarketSlug } from "@/features/markets/book";
import { grouped, printE7 } from "@/features/markets/price";
import { assetUrl, contractUrl, marketUrl } from "@/features/stellar/explorer";
import { MARKETS_PATH } from "@/lib/auth-routes";
import type { MarketDetail } from "@/server/modules/stellar/markets.service";
import { trpc } from "@/trpc/react";
import { EmptyState, ErrorNote, Ledger, Panel, Stat } from "./kit";

// One market, read in full. Every figure is a source's own answer: an
// oracle's history from Reflector, a pair's book, trades and candles from
// Horizon. The order book is shown as it is, however thin. The one thing
// that writes is the swap on XLM/USDC (SwapPanel), which trades the owner's
// own wallet through the same prepare → sign → check road as the rail.

type Dex = Extract<MarketDetail, { kind: "dex" }>;
type Oracle = Extract<MarketDetail, { kind: "oracle" }>;

/** Basis points as a signed percent: 267n → "+2.67%". */
function percent(bps: string | null): string {
  if (bps === null) return "—";
  const v = BigInt(bps);
  const sign = v > 0n ? "+" : v < 0n ? "−" : "";
  const a = v < 0n ? -v : v;
  return `${sign}${a / 100n}.${(a % 100n).toString().padStart(2, "0")}%`;
}

/** Units of 7 decimals, with places that suit the size. */
function amount(u: string | bigint, code?: string): string {
  const v = BigInt(u);
  // Dust keeps all seven places: a trade of 0.0000042 is not a trade of 0.
  const places =
    v >= 1_000n * 10_000_000n ? 0 : v >= 10_000_000n ? 2 : v >= 1_000n ? 4 : 7;
  return `${grouped(printE7(v, places))}${code ? ` ${code}` : ""}`;
}

const ago = (iso: string | number) => {
  const t = typeof iso === "number" ? iso * 1000 : Date.parse(iso);
  const m = Math.max(Math.round((Date.now() - t) / 60_000), 0);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
};

const outLink = "underline underline-offset-2";

export function MarketDetailScreen({ slug }: { slug: string }) {
  const ref = parseMarketSlug(slug);
  const q = trpc.stellar.market.useQuery(ref ?? { source: "fx", code: "X" }, {
    enabled: ref !== null,
    retry: false,
    refetchInterval: 60_000,
  });

  const back = (
    <Link
      href={MARKETS_PATH}
      className="inline-flex items-center gap-1.5 text-sm text-(--dash-ash) hover:text-(--dash-fg)"
    >
      <ArrowLeft className="size-4" aria-hidden />
      All markets
    </Link>
  );

  if (!ref)
    return (
      <div className="grid gap-4">
        {back}
        <Panel title="Market">
          <EmptyState title="No such market">
            That address does not name a market this page reads.
          </EmptyState>
        </Panel>
      </div>
    );
  if (q.error) return <ErrorNote>{q.error.message}</ErrorNote>;
  const m = q.data;
  if (!m) return <div className="grid gap-4">{back}</div>;
  if (!m.available)
    return (
      <div className="grid gap-4">
        {back}
        <Panel title="Market">
          <EmptyState title="Nothing to read">{m.reason}</EmptyState>
        </Panel>
      </div>
    );

  return (
    <div className="grid gap-4">
      {back}
      {m.network === "testnet" ? (
        <p className="border border-(--dash-line-solid) bg-(--dash-surface) px-5 py-3 text-sm leading-6 text-(--dash-ash)">
          <strong className="text-(--dash-fg)">Testnet.</strong>{" "}
          {m.kind === "dex"
            ? "This order book is on the test network, where anyone can post an offer at any price. Trades and offers here are real records of test money, not a market price."
            : m.source === "crypto"
              ? "Reflector's testnet crypto feed is test data and can sit far from real prices."
              : "Reflector's testnet currency feed tracks the real rates."}
        </p>
      ) : null}
      {m.kind === "dex" ? <DexDetail m={m} /> : <OracleDetail m={m} />}
      <p className="px-1 text-xs text-(--dash-ash)">
        Read {ago(m.checkedAt)}, again every minute while this page is open.
      </p>
    </div>
  );
}

function Header({
  code,
  name,
  price,
  change,
  changeFoot,
  source,
}: {
  code: string;
  name: string;
  price: string | null;
  change: string | null;
  changeFoot: string;
  source: React.ReactNode;
}) {
  return (
    <section className="border border-(--dash-line-solid) bg-(--dash-surface) px-5 py-5">
      <p className="text-sm text-(--dash-ash)">
        <span className="font-medium text-(--dash-fg)">{code}</span> · {name}
      </p>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <p className="text-[clamp(2rem,4vw,2.75rem)] leading-none font-normal tracking-tight tabular-nums">
          {price ? usdE7(price) : "—"}
        </p>
        {change !== null ? (
          <p className="text-sm tabular-nums">
            <span className="font-medium">
              {BigInt(change) > 0n ? "▲ " : BigInt(change) < 0n ? "▼ " : ""}
              {percent(change)}
            </span>{" "}
            <span className="text-(--dash-ash)">{changeFoot}</span>
          </p>
        ) : null}
      </div>
      <p className="mt-3 text-sm text-(--dash-ash)">{source}</p>
    </section>
  );
}

function OracleDetail({ m }: { m: Oracle }) {
  const last = m.points.at(-1) ?? null;
  const range = extent(m.points);
  return (
    <>
      <Header
        code={m.code}
        name={m.name}
        price={last?.priceE7 ?? null}
        change={m.changeBps}
        changeFoot={`over the ${m.hoursKept} hours the oracle still holds`}
        source={
          <>
            One {m.code} in US dollars, published by{" "}
            <a
              href={contractUrl(m.network, m.oracle)}
              target="_blank"
              rel="noopener noreferrer"
              className={outLink}
            >
              Reflector&rsquo;s {m.source === "fx" ? "currency" : "crypto"}{" "}
              oracle
            </a>
            {last ? `, last ${ago(last.t)}` : ""}.
          </>
        }
      />

      {m.reason ? (
        <Panel title="Price history">
          <EmptyState title="The oracle did not answer">{m.reason}</EmptyState>
        </Panel>
      ) : (
        <>
          <Ledger className="grid-cols-2 lg:grid-cols-4">
            <Stat label="High" value={range ? usdE7(range.highE7) : "—"} />
            <Stat label="Low" value={range ? usdE7(range.lowE7) : "—"} />
            <Stat
              label="Records"
              value={m.points.length}
              foot="Hourly, then every 5 min"
            />
            <Stat
              label="Held for"
              value={`${m.hoursKept} h`}
              foot="As far back as it answered"
            />
          </Ledger>
          <Panel
            title="Price history"
            hint="One reading an hour, then the last hour and a half at the oracle's own five minutes. Hover, or focus and use the arrow keys."
          >
            <PriceChart
              mode="line"
              label={`${m.code} in US dollars over ${m.hoursKept} hours`}
              points={m.points.map((p) => ({ t: p.t, closeE7: p.priceE7 }))}
            />
            <Table
              head={["Time", "Price"]}
              rows={[...m.points]
                .reverse()
                .map((p) => [
                  new Date(p.t * 1000).toLocaleString(),
                  usdE7(p.priceE7),
                ])}
            />
          </Panel>
        </>
      )}
    </>
  );
}

function DexDetail({ m }: { m: Dex }) {
  const pair = `${m.code}/${m.counterCode}`;
  const last = m.trades[0] ?? null;
  const bid = m.bids[0] ?? null;
  const ask = m.asks[0] ?? null;
  const explorer = marketUrl(m.network, m.base, m.counter);
  return (
    <>
      <Header
        code={pair}
        name={m.name}
        price={last?.priceE7 ?? null}
        change={m.day.changeBps}
        changeFoot="over the last 24 hours of trades"
        source={
          <>
            The last trade on the Stellar DEX
            {last ? `, ${ago(last.at)}` : ""}, in {m.counterCode} per {m.code}.{" "}
            <a
              href={explorer}
              target="_blank"
              rel="noopener noreferrer"
              className={outLink}
            >
              The pair on stellar.expert
            </a>
            {m.base !== "native" ? (
              <>
                {" · "}
                <a
                  href={assetUrl(m.network, m.base)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={outLink}
                >
                  The asset
                </a>
              </>
            ) : null}
          </>
        }
      />

      {m.reason ? (
        <Panel title="Market">
          <EmptyState title="Horizon did not answer">{m.reason}</EmptyState>
        </Panel>
      ) : (
        <>
          <Ledger className="grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Best bid"
              value={bid ? usdE7(bid.priceE7) : "—"}
              foot={bid ? amount(bid.baseUnits, m.code) : "Nobody buying"}
            />
            <Stat
              label="Best ask"
              value={ask ? usdE7(ask.priceE7) : "—"}
              foot={ask ? amount(ask.baseUnits, m.code) : "Nobody selling"}
            />
            <Stat
              label="Spread"
              value={percent(m.spreadBps).replace("+", "")}
              foot="Between the best bid and ask"
            />
            <Stat
              label="24 h volume"
              value={amount(m.day.baseUnits)}
              foot={`${m.code}, in ${m.day.trades} trades`}
            />
          </Ledger>

          <div
            className={
              m.base === "native"
                ? "grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]"
                : "grid"
            }
          >
            <Panel
              title="Last 24 hours"
              hint={
                m.candles.length
                  ? `One candle per hour with trades: hollow closed higher than it opened, filled closed lower. ${m.candles.length} of 24 hours had any.`
                  : "No trades in the last 24 hours."
              }
            >
              {m.candles.length ? (
                <>
                  <PriceChart
                    mode="candles"
                    label={`${pair} hourly candles over the last 24 hours`}
                    points={m.candles.map((c) => ({
                      t: c.t,
                      openE7: c.openE7,
                      highE7: c.highE7,
                      lowE7: c.lowE7,
                      closeE7: c.closeE7,
                      notes: [
                        `${amount(c.baseUnits, m.code)} in ${c.trades} trade${c.trades === 1 ? "" : "s"}`,
                      ],
                    }))}
                  />
                  <Table
                    head={["Hour", "Open", "High", "Low", "Close", "Volume"]}
                    rows={[...m.candles]
                      .reverse()
                      .map((c) => [
                        new Date(c.t * 1000).toLocaleString(),
                        usdE7(c.openE7),
                        usdE7(c.highE7),
                        usdE7(c.lowE7),
                        usdE7(c.closeE7),
                        amount(c.baseUnits, m.code),
                      ])}
                  />
                </>
              ) : null}
            </Panel>
            {m.base === "native" ? <SwapPanel /> : null}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <OrderBook m={m} />
            <Trades m={m} />
          </div>
        </>
      )}
    </>
  );
}

function OrderBook({ m }: { m: Dex }) {
  const deepest = [m.bids.at(-1), m.asks.at(-1)].reduce(
    (a, l) => (l && BigInt(l.depthUnits) > a ? BigInt(l.depthUnits) : a),
    1n,
  );
  // The bar is the depth up to that price, as a share of the deeper side:
  // the shape of the book, not a figure to read, so a float is fine here.
  const bar = (u: string) => `${(Number(BigInt(u)) / Number(deepest)) * 100}%`;
  const row = (l: Dex["bids"][number], side: "bid" | "ask") => (
    <li
      key={`${side}${l.priceE7}`}
      className="relative grid grid-cols-3 gap-2 px-5 py-1.5 text-sm tabular-nums"
    >
      {/* Bids filled, asks hatched: told apart by texture and by which
          side of the spread they sit on, never by a colour. */}
      <span
        aria-hidden
        className="absolute inset-y-0.5 right-0"
        style={{
          width: bar(l.depthUnits),
          opacity: side === "bid" ? 0.1 : 0.22,
          background:
            side === "bid"
              ? "var(--dash-fg)"
              : "repeating-linear-gradient(135deg, var(--dash-fg) 0 1px, transparent 1px 5px)",
        }}
      />
      <span className="relative font-medium">{usdE7(l.priceE7)}</span>
      <span className="relative text-right">{amount(l.baseUnits)}</span>
      <span className="relative text-right text-(--dash-ash)">
        {amount(l.depthUnits)}
      </span>
    </li>
  );
  return (
    <Panel
      title="Order book"
      hint={`Offers waiting on the DEX, in ${m.code}. The bar is how much sits at that price or better: filled for bids, hatched for asks.`}
    >
      <div className="grid grid-cols-3 gap-2 border-t border-(--dash-line-solid) px-5 pt-3 pb-1 text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase">
        <span>Price</span>
        <span className="text-right">Amount</span>
        <span className="text-right">Depth</span>
      </div>
      <p className="px-5 pt-2 text-xs font-medium text-(--dash-ash)">
        Selling {m.code} (asks)
      </p>
      {m.asks.length ? (
        <ul className="flex flex-col-reverse">
          {m.asks.map((l) => row(l, "ask"))}
        </ul>
      ) : (
        <p className="px-5 py-2 text-sm text-(--dash-ash)">
          Nobody is selling.
        </p>
      )}
      <p className="my-1 border-y border-(--dash-line-solid) px-5 py-2 text-sm tabular-nums">
        Spread{" "}
        <span className="font-medium">
          {percent(m.spreadBps).replace("+", "")}
        </span>
      </p>
      {m.bids.length ? (
        <ul>{m.bids.map((l) => row(l, "bid"))}</ul>
      ) : (
        <p className="px-5 py-2 text-sm text-(--dash-ash)">Nobody is buying.</p>
      )}
      <p className="px-5 pt-1 pb-4 text-xs font-medium text-(--dash-ash)">
        Buying {m.code} (bids)
      </p>
    </Panel>
  );
}

function Trades({ m }: { m: Dex }) {
  return (
    <Panel
      title="Recent trades"
      hint={`The latest ${m.trades.length} fills, newest first. Bought means the taker bought ${m.code}.`}
    >
      {m.trades.length ? (
        <table className="w-full border-t border-(--dash-line-solid) text-sm tabular-nums">
          <thead>
            <tr className="text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase">
              <th className="px-5 pt-3 pb-1 text-left font-semibold">Side</th>
              <th className="px-2 pt-3 pb-1 text-right font-semibold">Price</th>
              <th className="px-2 pt-3 pb-1 text-right font-semibold">
                Amount
              </th>
              <th className="px-5 pt-3 pb-1 text-right font-semibold">When</th>
            </tr>
          </thead>
          <tbody>
            {m.trades.map((t) => (
              <tr key={t.id}>
                <td className="px-5 py-1.5">
                  <span
                    className={
                      t.side === "buy"
                        ? "inline-block rounded-full bg-(--dash-fg) px-2 text-[11px] font-semibold text-(--dash-surface)"
                        : "inline-block rounded-full border border-(--dash-line-strong) px-2 text-[11px] font-semibold"
                    }
                  >
                    {t.side === "buy" ? "Bought" : "Sold"}
                  </span>
                </td>
                <td className="px-2 py-1.5 text-right font-medium">
                  {usdE7(t.priceE7)}
                </td>
                <td className="px-2 py-1.5 text-right">
                  {amount(t.baseUnits)}
                </td>
                <td className="px-5 py-1.5 text-right text-(--dash-ash)">
                  {ago(t.at)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <EmptyState title="No trades yet">
          Nobody has traded this pair on the DEX.
        </EmptyState>
      )}
    </Panel>
  );
}

/** The chart's figures as a table, for anyone who cannot use the chart. */
function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <details className="border-t border-(--dash-line-solid) px-5 py-3 text-sm">
      <summary className="cursor-pointer text-(--dash-ash) hover:text-(--dash-fg)">
        Show as a table
      </summary>
      <div className="mt-3 max-h-72 overflow-auto">
        <table className="w-full tabular-nums">
          <thead>
            <tr className="text-left text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase">
              {head.map((h, i) => (
                <th key={h} className={i ? "py-1 text-right" : "py-1"}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.join("|")}>
                {r
                  .map((c, i) => ({ c, h: head[i] }))
                  .map(({ c, h }) => (
                    <td
                      key={h}
                      className={
                        h === head[0] ? "py-1" : "py-1 pl-3 text-right"
                      }
                    >
                      {c}
                    </td>
                  ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
