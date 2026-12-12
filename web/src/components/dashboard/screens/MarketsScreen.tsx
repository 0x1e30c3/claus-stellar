"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { marketSlug } from "@/features/markets/book";
import { grouped, invert, placesFor, printE7 } from "@/features/markets/price";
import { contractUrl } from "@/features/stellar/explorer";
import { MARKETS_PATH, SAVINGS_PATH } from "@/lib/auth-routes";
import type { FeedSection } from "@/server/modules/stellar/markets.service";
import { trpc } from "@/trpc/react";
import { EmptyState, ErrorNote, Ledger, ListRow, Panel } from "./kit";

// Market watch. Every figure here is one a person can follow to its source:
// currencies to Reflector's oracle contract, assets to Stellar's order book,
// rates to the savings venues. A row whose source would not answer says why
// rather than showing an old or borrowed number.

const usd = (e7: string) => {
  const v = BigInt(e7);
  return `$${grouped(printE7(v, placesFor(v)))}`;
};

/** What a dollar buys: four places under ten units, two above. */
const perDollar = (e7: string) => {
  const v = invert(BigInt(e7));
  return grouped(printE7(v, v < 100_000_000n ? 4 : 2));
};

function ago(seconds: number) {
  const mins = Math.max(0, Math.round((Date.now() / 1000 - seconds) / 60));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  return `${Math.round(mins / 60)} h ago`;
}

const rate = (bps: number) =>
  bps === 0 ? "under 0.01%" : `${(bps / 100).toFixed(2)}%`;

export function MarketsScreen() {
  const markets = trpc.stellar.markets.useQuery(undefined, {
    retry: false,
    refetchInterval: 60_000,
  });
  const savings = trpc.stellar.savings.useQuery(undefined, { retry: false });

  if (markets.error) return <ErrorNote>{markets.error.message}</ErrorNote>;
  const m = markets.data;
  if (!m) return null;
  if (!m.available)
    return (
      <Panel title="Markets">
        <EmptyState title="Not set up on this deployment">
          {m.reason}
        </EmptyState>
      </Panel>
    );

  const testnet = m.network === "testnet";
  const sample = printE7(BigInt(m.sampleUnits), 0);

  return (
    <div className="grid gap-4">
      {testnet ? (
        <p className="border border-(--dash-line-solid) bg-(--dash-surface) px-5 py-3 text-sm leading-6 text-(--dash-ash)">
          <strong className="text-(--dash-fg)">Testnet.</strong> Currency rates
          follow Reflector&rsquo;s testnet feed, which tracks the real ones. Its
          crypto feed is test data and can be far from real prices, and asset
          prices come from the testnet order book, which anyone can move. None
          of it is what these trade for with real money.
        </p>
      ) : null}

      <FeedPanel
        title="Currencies"
        network={m.network}
        section={m.currencies}
        source="fx"
        hint="One unit in US dollars, the feed invoices in these currencies are priced with."
        perDollarLine
      />

      <FeedPanel
        title="Crypto"
        network={m.network}
        section={m.crypto}
        source="crypto"
        hint="One coin in US dollars, from prices Reflector gathers across exchanges."
      />

      <Panel
        title="On the Stellar DEX"
        hint={`What ${sample} USDC buys on the order book right now, so the price is one you could actually get.`}
      >
        <Ledger
          className="border-0 border-t border-(--dash-line-solid)"
          style={{ "--row-actions": "0rem" } as React.CSSProperties}
        >
          {m.assets.map((a) => (
            <Opens key={a.asset} href={marketPath("dex", a.symbol)}>
              <ListRow
                title={
                  <span>
                    <span className="font-medium">{a.symbol}</span>{" "}
                    <span className="text-(--dash-ash)">{a.name}</span>
                  </span>
                }
                meta={
                  a.boughtUnits
                    ? `${sample} USDC buys ${printE7(BigInt(a.boughtUnits), 4)} ${a.symbol}`
                    : a.reason
                }
                trailing={
                  <span className="tabular-nums">
                    {a.usdE7 ? usd(a.usdE7) : "—"}
                  </span>
                }
              />
            </Opens>
          ))}
        </Ledger>
      </Panel>

      {savings.data?.available ? (
        <Panel
          title="Savings rates"
          hint="What each place pays a year, as its own numbers say."
          action={
            <Link
              href={SAVINGS_PATH}
              className="text-sm underline underline-offset-4"
            >
              Open Savings
            </Link>
          }
        >
          <Ledger
            className="border-0 border-t border-(--dash-line-solid)"
            style={{ "--row-actions": "0rem" } as React.CSSProperties}
          >
            {savings.data.venues.map((v) => (
              <ListRow
                key={v.id}
                title={<span className="font-medium">{v.name}</span>}
                meta={
                  v.error
                    ? v.error
                    : v.aprSource === "measuring"
                      ? "Measuring: a rate needs a week of daily prices first"
                      : v.aprSource === "pool"
                        ? "From the pool's own interest curve"
                        : "Measured from its daily price"
                }
                trailing={
                  <span className="tabular-nums">
                    {v.aprBps === null ? "—" : rate(v.aprBps)}
                  </span>
                }
              />
            ))}
          </Ledger>
        </Panel>
      ) : null}

      <p className="text-xs text-(--dash-ash)">
        Checked {new Date(m.checkedAt).toLocaleTimeString()}, and again every
        minute while this page is open.
      </p>
    </div>
  );
}

function FeedPanel({
  title,
  hint,
  network,
  section,
  source,
  perDollarLine = false,
}: {
  source: "fx" | "crypto";
  title: string;
  hint: string;
  network: "testnet" | "mainnet";
  section: FeedSection;
  /** Say what a dollar buys too: right for a currency, odd for a coin. */
  perDollarLine?: boolean;
}) {
  return (
    <Panel
      title={title}
      hint={
        <>
          {hint}{" "}
          <a
            href={contractUrl(network, section.oracle)}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
          >
            The oracle
          </a>
        </>
      }
    >
      {section.reason ? (
        <EmptyState title="The oracle did not answer">
          {section.reason}
        </EmptyState>
      ) : (
        <Ledger
          className="border-0 border-t border-(--dash-line-solid)"
          style={{ "--row-actions": "0rem" } as React.CSSProperties}
        >
          {section.rows.map((r) => (
            <Opens
              key={r.code}
              href={r.usdE7 ? marketPath(source, r.code) : null}
            >
              <ListRow
                title={
                  <span>
                    <span className="font-medium">{r.code}</span>{" "}
                    {r.name !== r.code ? (
                      <span className="text-(--dash-ash)">{r.name}</span>
                    ) : null}
                  </span>
                }
                meta={
                  r.usdE7 && r.timestamp
                    ? perDollarLine
                      ? `$1 buys ${perDollar(r.usdE7)} ${r.code} · published ${ago(r.timestamp)}`
                      : `Published ${ago(r.timestamp)}`
                    : r.reason
                }
                trailing={
                  <span className="tabular-nums">
                    {r.usdE7 ? usd(r.usdE7) : "—"}
                  </span>
                }
              />
            </Opens>
          ))}
        </Ledger>
      )}
    </Panel>
  );
}

const marketPath = (source: "fx" | "crypto" | "dex", code: string) =>
  `${MARKETS_PATH}/${marketSlug(source, code)}`;

/**
 * A row that opens its market, or the bare row when there is nothing to
 * open: a symbol the feed lists without a price has no history to show.
 */
function Opens({
  href,
  children,
}: {
  href: string | null;
  children: React.ReactNode;
}) {
  if (!href) return <>{children}</>;
  return (
    <Link
      href={href}
      className="group relative block outline-none hover:bg-(--dash-tint) focus-visible:ring-1 focus-visible:ring-(--dash-fg) focus-visible:ring-inset"
    >
      {children}
      <ChevronRight
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-1.5 size-4 -translate-y-1/2 text-(--dash-ash) opacity-0 transition-opacity group-hover:opacity-100"
      />
    </Link>
  );
}
