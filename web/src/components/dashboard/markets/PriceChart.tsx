"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { grouped, placesFor, printE7 } from "@/features/markets/price";

// A price over time, drawn from the points it is given and nothing else.
// One series, so no legend: the panel's title names it. Ink, not hue, like
// the rest of the dashboard: a candle that closed higher is a hairline box,
// one that closed lower is filled. Geometry is done in floating point
// because it is pixels; every figure a person reads is printed from the
// integer it came as.

export type ChartPoint = {
  t: number;
  closeE7: string;
  openE7?: string;
  highE7?: string;
  lowE7?: string;
  /** Extra lines for the tooltip, already worded. */
  notes?: string[];
};

const HEIGHT = 260;
const PAD = { top: 16, right: 76, bottom: 28, left: 12 };

export const usdE7 = (e7: string | bigint) => {
  const v = BigInt(e7);
  return `$${grouped(printE7(v, placesFor(v)))}`;
};

const clock = (t: number) =>
  new Date(t * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(640);
  // Measured before the first paint, then followed: a ResizeObserver only
  // reports on the next rendering frame, and until then the chart would be
  // drawn at the guess and visibly jump.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const cs = getComputedStyle(el);
    setWidth(
      el.clientWidth -
        Number.parseFloat(cs.paddingLeft) -
        Number.parseFloat(cs.paddingRight),
    );
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Three to six round values across [lo, hi], for the grid. */
function ticks(lo: number, hi: number): number[] {
  const span = hi - lo || Math.abs(hi) || 1;
  const raw = span / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step)
    out.push(v);
  return out;
}

export function PriceChart({
  points,
  mode,
  label,
}: {
  points: ChartPoint[];
  mode: "line" | "candles";
  /** What the chart shows, for a screen reader. */
  label: string;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);

  const geo = useMemo(() => {
    if (points.length === 0) return null;
    const vals = points.flatMap((p) =>
      [p.highE7, p.lowE7, p.closeE7, p.openE7]
        .filter((v): v is string => v !== undefined)
        .map(Number),
    );
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (lo === hi) {
      lo *= 0.995;
      hi *= 1.005;
    }
    const pad = (hi - lo) * 0.08;
    // A price is never below nothing, so the padding stops at zero.
    lo = Math.max(lo - pad, 0);
    hi += pad;
    const t0 = points[0].t;
    const t1 = points[points.length - 1].t;
    const innerW = Math.max(width - PAD.left - PAD.right, 40);
    const innerH = HEIGHT - PAD.top - PAD.bottom;
    // Candles sit in slots so the first and last are not cut in half.
    const slot = mode === "candles" ? innerW / points.length : 0;
    const x = (t: number, i: number) =>
      mode === "candles"
        ? PAD.left + slot * (i + 0.5)
        : PAD.left + (t1 === t0 ? innerW / 2 : ((t - t0) / (t1 - t0)) * innerW);
    const y = (v: number) => PAD.top + ((hi - v) / (hi - lo)) * innerH;
    return { lo, hi, x, y, slot, innerW };
  }, [points, width, mode]);

  if (!geo) return null;
  const { x, y, slot } = geo;
  const xs = points.map((p, i) => x(p.t, i));
  const grid = ticks(geo.lo, geo.hi).filter((v) => v > 0);
  const line = points
    .map((p, i) => `${i ? "L" : "M"}${xs[i]},${y(Number(p.closeE7))}`)
    .join("");
  const area = `${line}L${xs[xs.length - 1]},${HEIGHT - PAD.bottom}L${xs[0]},${HEIGHT - PAD.bottom}Z`;
  // Ends always; the middle by time, not by count (the oracle's recent
  // five-minute points crowd the right edge), and only with room around it.
  const lastI = points.length - 1;
  const midT = (points[0].t + points[lastI].t) / 2;
  let midI = 0;
  for (let i = 1; i < points.length; i++)
    if (Math.abs(points[i].t - midT) < Math.abs(points[midI].t - midT))
      midI = i;
  const labelsAt = lastI === 0 ? [0] : [0, lastI];
  if (xs[midI] - xs[0] > 90 && xs[lastI] - xs[midI] > 90)
    labelsAt.splice(1, 0, midI);

  const nearest = (px: number) => {
    let best = 0;
    for (let i = 1; i < xs.length; i++)
      if (Math.abs(xs[i] - px) < Math.abs(xs[best] - px)) best = i;
    return best;
  };
  const hover = at === null ? null : points[at];
  const bodyW = Math.max(Math.min(slot * 0.6, 12), 2);

  return (
    <div
      ref={box}
      // A slider over the points: arrow keys step through them and a screen
      // reader hears each one's time and price. The drawing itself is
      // hidden from it, because the drawing says nothing the value does not.
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={points.length - 1}
      aria-valuenow={at ?? points.length - 1}
      aria-valuetext={(() => {
        const p = points[at ?? points.length - 1];
        return `${new Date(p.t * 1000).toLocaleString()}, ${usdE7(p.closeE7)}`;
      })()}
      className="relative px-2 pt-2 pb-1 outline-none select-none focus-visible:ring-1 focus-visible:ring-(--dash-fg) focus-visible:ring-inset"
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft")
          setAt((a) => Math.max((a ?? points.length) - 1, 0));
        else if (e.key === "ArrowRight")
          setAt((a) => Math.min((a ?? -1) + 1, points.length - 1));
        else if (e.key === "Home") setAt(0);
        else if (e.key === "End") setAt(points.length - 1);
        else if (e.key === "Escape") setAt(null);
        else return;
        e.preventDefault();
      }}
      onBlur={() => setAt(null)}
    >
      <svg
        aria-hidden="true"
        width={width}
        height={HEIGHT}
        className="block"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt(nearest(e.clientX - r.left));
        }}
        onPointerLeave={() => setAt(null)}
      >
        {grid.map((v) => (
          <g key={v}>
            <line
              x1={PAD.left}
              x2={width - PAD.right + 8}
              y1={y(v)}
              y2={y(v)}
              stroke="var(--dash-line)"
              strokeWidth={1}
            />
            <text
              x={width - PAD.right + 12}
              y={y(v)}
              dy="0.32em"
              fontSize={11}
              fill="var(--dash-ash)"
              className="tabular-nums"
            >
              {usdE7(BigInt(Math.round(v)))}
            </text>
          </g>
        ))}
        {labelsAt.map((i) => (
          <text
            key={i}
            x={xs[i]}
            y={HEIGHT - 8}
            fontSize={11}
            fill="var(--dash-ash)"
            textAnchor={
              i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"
            }
          >
            {clock(points[i].t)}
          </text>
        ))}

        {mode === "line" ? (
          <>
            <path d={area} fill="var(--dash-fg)" opacity={0.05} />
            <path
              d={line}
              fill="none"
              stroke="var(--dash-fg)"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </>
        ) : (
          points.map((p, i) => {
            const o = Number(p.openE7 ?? p.closeE7);
            const c = Number(p.closeE7);
            const h = Number(p.highE7 ?? p.closeE7);
            const l = Number(p.lowE7 ?? p.closeE7);
            const up = c >= o;
            const top = y(Math.max(o, c));
            const bodyH = Math.max(y(Math.min(o, c)) - top, 1.5);
            return (
              <g key={p.t} opacity={at === null || at === i ? 1 : 0.55}>
                <line
                  x1={xs[i]}
                  x2={xs[i]}
                  y1={y(h)}
                  y2={y(l)}
                  stroke="var(--dash-fg)"
                  strokeWidth={1}
                />
                <rect
                  x={xs[i] - bodyW / 2}
                  y={top}
                  width={bodyW}
                  height={bodyH}
                  rx={1}
                  fill={up ? "var(--dash-surface)" : "var(--dash-fg)"}
                  stroke="var(--dash-fg)"
                  strokeWidth={1.25}
                />
              </g>
            );
          })
        )}

        {hover && at !== null ? (
          <g pointerEvents="none">
            <line
              x1={xs[at]}
              x2={xs[at]}
              y1={PAD.top}
              y2={HEIGHT - PAD.bottom}
              stroke="var(--dash-fg)"
              strokeWidth={1}
              strokeDasharray="3 3"
              opacity={0.5}
            />
            {mode === "line" ? (
              <circle
                cx={xs[at]}
                cy={y(Number(hover.closeE7))}
                r={4.5}
                fill="var(--dash-fg)"
                stroke="var(--dash-surface)"
                strokeWidth={2}
              />
            ) : null}
          </g>
        ) : null}
      </svg>

      {hover && at !== null ? (
        <div
          aria-hidden
          className="pointer-events-none absolute top-3 z-10 min-w-40 border border-(--dash-line-solid) bg-(--dash-surface) px-3 py-2 text-xs leading-5 shadow-sm"
          style={
            xs[at] > width / 2
              ? { right: width - xs[at] + 16 }
              : { left: xs[at] + 24 }
          }
        >
          <p className="text-(--dash-ash)">
            {new Date(hover.t * 1000).toLocaleString([], {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
          {mode === "candles" && hover.openE7 ? (
            <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 tabular-nums">
              <dt className="text-(--dash-ash)">Open</dt>
              <dd className="text-right">{usdE7(hover.openE7)}</dd>
              <dt className="text-(--dash-ash)">High</dt>
              <dd className="text-right">
                {usdE7(hover.highE7 ?? hover.closeE7)}
              </dd>
              <dt className="text-(--dash-ash)">Low</dt>
              <dd className="text-right">
                {usdE7(hover.lowE7 ?? hover.closeE7)}
              </dd>
              <dt className="text-(--dash-ash)">Close</dt>
              <dd className="text-right font-medium">{usdE7(hover.closeE7)}</dd>
            </dl>
          ) : (
            <p className="mt-0.5 text-sm font-medium tabular-nums">
              {usdE7(hover.closeE7)}
            </p>
          )}
          {hover.notes?.map((n) => (
            <p key={n} className="text-(--dash-ash)">
              {n}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
