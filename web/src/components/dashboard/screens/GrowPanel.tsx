"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { OptionSelect } from "@/components/ui/select";
import { formatMinor, toDecimal } from "@/features/invoices/money";
import {
  assetUrl,
  contractUrl,
  type StellarNetwork,
} from "@/features/stellar/explorer";
import type { RouterOutputs } from "@/server/root";
import { trpc } from "@/trpc/react";
import { dashButtonPrimary, dashButtonSecondary } from "../styles";
import { ErrorNote, Money } from "./kit";
import { useRound } from "./stellarRound";

// One savings venue in full: a Blend pool, a DeFindex vault or a tokenized
// bond. Everything on this panel is read from the venue when it is shown;
// Claus remembers only what went in and came out (and for which pot), so it
// can say what it paid and whose share is whose. The position is the owner's
// own, in their wallet's name.

type View = Extract<RouterOutputs["stellar"]["grow"], { available: true }>;
type Pot = View["pots"][number];

const label =
  "text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase";

const percent = (bps: number) => `${(bps / 100).toFixed(2)}%`;
/** A rate below one basis point is real, just small: say so rather than 0.00%. */
const rate = (bps: number) => (bps === 0 ? "under 0.01%" : percent(bps));

function Rate({ view }: { view: View }) {
  if (view.aprBps === null) return <>Measuring</>;
  return <>{rate(view.aprBps)}</>;
}
const day = (iso: string) => iso.slice(0, 10);

function Figure({
  name,
  children,
}: {
  name: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1 border-r border-(--dash-line) px-5 py-4 last:border-r-0">
      <span className={label}>{name}</span>
      <span className="text-2xl font-light tracking-[-0.02em]">{children}</span>
    </div>
  );
}

function Signed({ minor }: { minor: string }) {
  return (
    <>
      {BigInt(minor) >= 0n ? "+" : ""}
      <Money minor={minor} />
    </>
  );
}

/** What it has been worth against what was put in, one reading a day. */
function History({ points }: { points: View["history"] }) {
  if (points.length < 2) return null;
  const values = points.flatMap((p) => [
    Number(p.valueMinor),
    Number(p.principalMinor),
  ]);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const W = 600;
  const H = 120;
  const x = (i: number) => (i / (points.length - 1)) * W;
  const y = (v: number) => H - ((v - lo) / span) * (H - 12) - 6;
  const line = (key: "valueMinor" | "principalMinor") =>
    points.map((p, i) => `${x(i)},${y(Number(p[key]))}`).join(" ");
  const first = points[0];
  const last = points[points.length - 1];
  return (
    <figure className="grid gap-2">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-28 w-full"
        role="img"
        aria-label={`Worth from ${first.day} to ${last.day}, against what was put in`}
        preserveAspectRatio="none"
      >
        <polyline
          points={line("principalMinor")}
          fill="none"
          stroke="var(--dash-ash)"
          strokeWidth="1"
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
        />
        <polyline
          points={line("valueMinor")}
          fill="none"
          stroke="var(--dash-fg)"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <figcaption className="text-xs text-(--dash-ash)">
        {first.day} to {last.day}: solid is what it was worth, dashed is what
        you had put in. Rate then {rate(first.aprBps)}, now {rate(last.aprBps)}.
      </figcaption>
    </figure>
  );
}

function Warnings({ view }: { view: View }) {
  if (view.warnings.length === 0 && !view.drifted) return null;
  return (
    <div className="grid gap-2 border border-(--dash-line-strong) p-4 text-sm">
      {view.warnings.map((w) =>
        w.kind === "liquidity" ? (
          <p key={w.kind}>
            <span className="font-medium">
              The pool can pay out <Money minor={w.withdrawableMinor} /> of your{" "}
              <Money minor={w.valueMinor} /> right now.
            </span>{" "}
            The rest is lent out. It keeps earning, and becomes withdrawable as
            borrowers repay. Nothing is lost; it is only not available today.
          </p>
        ) : (
          <p key={w.kind}>
            <span className="font-medium">
              The pool is {percent(w.utilizationBps)} lent out.
            </span>{" "}
            Its rate rises steeply from here to pull money back in, and at 100%
            withdrawals wait for repayments. If you may need this money soon,
            consider taking some back while you can.
          </p>
        ),
      )}
      {view.drifted ? (
        <p>
          Your position in Blend is smaller than what Claus set aside for your
          pots, so money was taken out of Blend directly, outside Claus. Each
          pot&rsquo;s share below is scaled down in proportion.
        </p>
      ) : null}
    </div>
  );
}

function Commitment({ pot }: { pot: Pot }) {
  const c = pot.commitment;
  if (!c) return <span>no lock</span>;
  return (
    <span>
      {c.open ? "unlocked" : "locked"}
      {c.until ? ` until ${day(c.until)}` : ""}
      {c.goalMinor ? (
        <>
          {c.until ? " or " : " until "}
          <Money minor={c.goalMinor} />
        </>
      ) : null}
    </span>
  );
}

function Progress({ bps }: { bps: number }) {
  return (
    <div
      className="h-1 w-full bg-(--dash-line)"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(bps / 100)}
      aria-label="Toward the goal, counting what is growing"
    >
      <div
        className="h-full bg-(--dash-fg)"
        style={{ width: `${bps / 100}%` }}
      />
    </div>
  );
}

type Form =
  | { kind: "supply"; pot: string | null }
  | { kind: "withdraw"; pot: string | null }
  | { kind: "withdrawAll" }
  | { kind: "move" }
  | { kind: "finishMove" }
  | null;

/** What each action is called in its dialog, in the same words as its button. */
const actionWords = (kind: NonNullable<Form>["kind"], isBond: boolean) => {
  if (kind === "supply")
    return {
      title: isBond ? "Buy savings" : "Deposit into savings",
      hint: isBond
        ? "You sign the purchase in your own wallet. The bond is held in your name."
        : "You sign the deposit in your own wallet. The position stays in your name.",
    };
  if (kind === "withdraw" || kind === "withdrawAll")
    return {
      title: isBond ? "Sell savings" : "Withdraw to wallet",
      hint: isBond
        ? "You sign the sale in your own wallet. USDC comes back to this wallet."
        : "You sign the withdrawal in your own wallet. USDC comes back to this wallet.",
    };
  if (kind === "finishMove")
    return {
      title: isBond ? "Finish buying savings" : "Finish moving to savings",
      hint: "One signature left: puts the USDC waiting in your wallet into this venue.",
    };
  return {
    title: "Move pot → Savings",
    hint: "Two signatures: one takes the money out to your wallet, the other puts it into this venue.",
  };
};

export function GrowPanel({
  network,
  address,
  venue,
}: {
  network: StellarNetwork;
  address: string;
  /** Which venue; the first on offer when left out. */
  venue?: string;
}) {
  const view = trpc.stellar.grow.useQuery(venue ? { venue } : undefined, {
    retry: false,
    refetchInterval: 60_000,
  });
  const prepare = trpc.stellar.prepareGrow.useMutation();
  const complete = trpc.stellar.completeGrow.useMutation();
  const faucet = trpc.stellar.prepareFaucet.useMutation();
  const faucetDone = trpc.stellar.completeFaucet.useMutation();
  const prepareWithdraw = trpc.stellar.prepareWithdraw.useMutation();
  const completeWithdraw = trpc.stellar.completeWithdraw.useMutation();
  const { busy, run, feedback } = useRound(network, address);
  const [form, setForm] = useState<Form>(null);
  const [amount, setAmount] = useState("");
  const [source, setSource] = useState("merchant_payable");
  /** Step 1 of a move is done: the USDC is in the wallet, waiting to grow. */
  const [moved, setMoved] = useState<{
    amount: string;
    pot: string | null;
  } | null>(null);
  const [eligible, setEligible] = useState(false);

  const v = view.data;
  if (view.isLoading) return null;
  if (view.error)
    return (
      <section className="border-t border-(--dash-line) p-5">
        <ErrorNote>{view.error.message}</ErrorNote>
      </section>
    );
  if (!v?.available) return null;

  const hasPosition = BigInt(v.valueUnits) > 0n;
  const looseGrowing = BigInt(v.loose.valueMinor) > 0n;
  const toggle = (next: Form) => {
    setAmount("");
    setForm((now) =>
      JSON.stringify(now) === JSON.stringify(next) ? null : next,
    );
  };

  const id = v.venue.id;
  const isBond = v.venue.kind === "bond";
  const words = isBond
    ? {
        put: "Buy",
        back: "Sell",
        putting: "Sign and buy",
        backing: "Sign and sell",
      }
    : {
        put: "Deposit",
        back: "Withdraw to wallet",
        putting: "Sign and deposit",
        backing: "Sign and withdraw",
      };
  const supply = (value: string, pot: string | null) =>
    run(
      () =>
        prepare.mutateAsync({
          venue: id,
          kind: "supply",
          amount: value,
          pot,
          eligible: v.venue.restriction ? eligible : undefined,
        }),
      (signedXdr) => complete.mutateAsync({ signedXdr, venue: id, pot }),
    );
  const withdraw = (value: string | null, pot: string | null) =>
    run(
      () =>
        prepare.mutateAsync({
          venue: id,
          kind: "withdraw",
          amount: value,
          pot,
        }),
      (signedXdr) => complete.mutateAsync({ signedXdr, venue: id, pot }),
    );
  const where = v.pool.startsWith("C")
    ? contractUrl(network, v.pool)
    : assetUrl(network, v.pool);

  /** Pot (or "Yours") → wallet → Blend, set aside for that pot. Two signatures. */
  const move = async (value: string, from: string) => {
    const pot = from.startsWith("pos:") ? from : null;
    const out = await run(
      () => prepareWithdraw.mutateAsync({ target: from, amount: value }),
      (signedXdr) => completeWithdraw.mutateAsync({ signedXdr }),
    );
    if (!out) return;
    setMoved({ amount: value, pot });
    // The money is in the wallet now: show that recovery step even if the
    // second signature fails, rather than leaving a stale form over it.
    setForm(null);
    setAmount("");
    if (await supply(value, pot)) {
      setMoved(null);
      return true;
    }
    return false;
  };

  return (
    <section
      aria-labelledby="grow-title"
      className="grid border-t border-(--dash-line)"
    >
      <div className="grid gap-1 px-5 pt-5">
        <h3 id="grow-title" className="text-base font-semibold">
          <a
            className="underline-offset-2 hover:underline"
            href={where}
            target="_blank"
            rel="noopener noreferrer"
          >
            {v.venue.name}
          </a>
        </h3>
        <p className="max-w-2xl text-sm text-(--dash-ash)">
          {v.venue.earns} Set it aside for a pot and it counts toward that
          pot&rsquo;s goal, and Claus keeps the pot&rsquo;s lock for it. You
          sign each move in your own wallet, and the position is in your name.
        </p>
        <p className="max-w-2xl text-xs text-(--dash-ash)">
          How it works: <strong className="text-(--dash-fg)">Deposit</strong>{" "}
          moves USDC from your Stellar wallet into {v.venue.name}.{" "}
          <strong className="text-(--dash-fg)">
            {isBond ? "Sell" : "Withdraw to wallet"}
          </strong>{" "}
          returns USDC directly to your Stellar wallet.
        </p>
      </div>

      <div className="mt-4 grid grid-cols-2 border-y border-(--dash-line) sm:grid-cols-4">
        <Figure name="Worth now">
          <Money minor={v.valueMinor} />
        </Figure>
        <Figure name="You put in">
          <Money minor={v.principalMinor} />
        </Figure>
        <Figure name="Earned">
          <Signed minor={v.earnedMinor} />
        </Figure>
        <Figure name="Rate now">
          <Rate view={v} />
        </Figure>
      </div>

      <div className="grid gap-5 p-5">
        <Warnings view={v} />

        <p className="text-sm text-(--dash-ash)">
          {v.aprSource === "pool" && v.aprBps !== null
            ? `${rate(v.aprBps)} a year at today's borrowing (${percent(v.utilizationBps ?? 0)} of the pool is lent out). The rate moves with every loan and repayment; it is a reading, not a promise.`
            : v.aprSource === "measured" && v.aprBps !== null
              ? `${rate(v.aprBps)} a year, measured from its price over the days Claus has read it. A measurement of the past, not a promise.`
              : "It publishes no rate, so Claus measures one from its price each day; there is not a week of readings yet."}
          {v.sameAsset
            ? null
            : " This takes a different token from the USDC your pots hold (on testnet, Blend's own test USDC), so it uses that token from your wallet."}
          {v.faucet
            ? " Blend's faucet hands it out on testnet: one signature adds 1000 to your wallet."
            : null}
        </p>
        {v.notes.map((n) => (
          <p key={n} className="border border-(--dash-line-strong) p-3 text-sm">
            {n}
          </p>
        ))}
        {v.issuerValueMinor !== null && hasPosition ? (
          <p className="text-sm">
            Worth <Money minor={v.valueMinor} /> if sold on the DEX now; the
            issuer values it at <Money minor={v.issuerValueMinor} />.
          </p>
        ) : null}
        <details className="text-sm">
          <summary className="cursor-pointer text-(--dash-ash)">
            What can go wrong
          </summary>
          <ul className="mt-2 grid list-disc gap-1 pl-5">
            {v.venue.risks.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </details>

        <History points={v.history} />

        {v.pots.length > 0 || hasPosition ? (
          <div className="grid border-t border-(--dash-line)">
            {v.pots.map((pot) => {
              const growing = BigInt(pot.valueMinor) > 0n;
              const locked = pot.commitment ? !pot.commitment.open : false;
              return (
                <div
                  key={pot.pot}
                  className="grid gap-2 border-b border-(--dash-line) py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                >
                  <div className="grid min-w-0 gap-1">
                    <span className="font-medium">{pot.label}</span>
                    <span className="text-sm text-(--dash-ash)">
                      <Money minor={pot.chainMinor} /> in the pot ·{" "}
                      <Money minor={pot.valueMinor} /> growing
                      {growing ? (
                        <>
                          {" "}
                          (<Signed minor={pot.earnedMinor} />)
                        </>
                      ) : null}{" "}
                      · <Commitment pot={pot} />
                    </span>
                    {pot.progressBps !== null ? (
                      <div className="grid max-w-sm gap-1">
                        <Progress bps={pot.progressBps} />
                        <span className="text-xs text-(--dash-ash)">
                          {(pot.progressBps / 100).toFixed(0)}% of the goal,
                          counting what is growing. The contract&rsquo;s own
                          lock counts only what is in the pot.
                        </span>
                      </div>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={dashButtonSecondary}
                      onClick={() => toggle({ kind: "supply", pot: pot.pot })}
                    >
                      {words.put} for this pot
                    </button>
                    {growing ? (
                      <button
                        type="button"
                        className={dashButtonSecondary}
                        disabled={locked}
                        title={
                          locked
                            ? "Locked: Claus keeps the pot's lock for its Grow money too."
                            : undefined
                        }
                        onClick={() =>
                          toggle({ kind: "withdraw", pot: pot.pot })
                        }
                      >
                        {words.back}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
            {looseGrowing || v.pots.length === 0 ? (
              <div className="grid gap-1 border-b border-(--dash-line) py-3">
                <span className="font-medium">
                  General savings (not tied to a pot)
                </span>
                <span className="text-sm text-(--dash-ash)">
                  <Money minor={v.loose.valueMinor} /> earning (
                  <Signed minor={v.loose.earnedMinor} />) · withdrawable to your
                  wallet any time the pool has liquidity
                </span>
              </div>
            ) : null}
          </div>
        ) : null}

        <p className="text-sm">
          In your wallet: <Money minor={v.walletMinor} /> of the USDC this takes
          {hasPosition && v.warnings.some((w) => w.kind === "liquidity") ? (
            <>
              {" "}
              · can take back now: <Money minor={v.withdrawableMinor} />
            </>
          ) : null}
          .
        </p>

        <div className="flex flex-wrap gap-2">
          {v.sameAsset ? (
            <button
              type="button"
              className={dashButtonSecondary}
              onClick={() => toggle({ kind: "move" })}
            >
              Move pot → Savings
            </button>
          ) : null}
          {v.faucet && v.walletMinor === "0" ? (
            <button
              type="button"
              className={dashButtonPrimary}
              disabled={busy}
              onClick={() =>
                run(
                  () => faucet.mutateAsync(),
                  (signedXdr) => faucetDone.mutateAsync({ signedXdr }),
                )
              }
            >
              Get 1000 test USDC
            </button>
          ) : null}
          <button
            type="button"
            className={dashButtonSecondary}
            disabled={!v.supplyOpen}
            title={v.supplyReason ?? undefined}
            onClick={() => toggle({ kind: "supply", pot: null })}
          >
            {words.put} from wallet
          </button>
          {looseGrowing ? (
            <>
              <button
                type="button"
                className={dashButtonSecondary}
                onClick={() => toggle({ kind: "withdraw", pot: null })}
              >
                {isBond ? "Sell some" : "Withdraw some"}
              </button>
              <button
                type="button"
                className={dashButtonSecondary}
                onClick={() => toggle({ kind: "withdrawAll" })}
              >
                {isBond
                  ? "Sell all general savings"
                  : "Withdraw all general savings"}
              </button>
            </>
          ) : null}
        </div>

        <Dialog
          open={form !== null}
          onOpenChange={(open) => {
            if (!open && !busy) setForm(null);
          }}
        >
          <DialogContent size="md" showCloseButton={!busy}>
            {form ? (
              <DialogHeader>
                <DialogTitle>
                  {actionWords(form.kind, isBond).title}
                </DialogTitle>
                <DialogDescription>
                  {actionWords(form.kind, isBond).hint}
                </DialogDescription>
              </DialogHeader>
            ) : null}
            {form?.kind === "move" ? (
              <form
                className="grid gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void move(amount, source).then((ok) => {
                    if (ok) {
                      setAmount("");
                      setForm(null);
                    }
                  });
                }}
              >
                <div className="grid gap-1.5 text-sm">
                  <span id="grow-move-from-label" className={label}>
                    From
                  </span>
                  <OptionSelect
                    aria-labelledby="grow-move-from-label"
                    value={source}
                    onValueChange={setSource}
                    disabled={busy}
                    options={[
                      {
                        value: "merchant_payable",
                        label: "Yours",
                        hint: "Available merchant balance",
                      },
                      ...v.pots.map((p) => ({
                        value: p.pot,
                        label: p.label,
                        hint: `${formatMinor(BigInt(p.chainMinor), "USD")} in pot${p.commitment && !p.commitment.open ? " · locked" : ""}`,
                      })),
                    ]}
                  />
                </div>
                {(() => {
                  const chosenPot = v.pots.find((p) => p.pot === source);
                  const maxMinor = chosenPot
                    ? BigInt(chosenPot.chainMinor)
                    : null;
                  return (
                    <div className="grid gap-1.5 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="grow-move-amount" className={label}>
                          Amount (USDC)
                        </label>
                        {maxMinor !== null && maxMinor > 0n ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setAmount(toDecimal(maxMinor))}
                            className="text-xs font-medium text-(--dash-ash) underline-offset-2 tabular-nums transition-colors hover:text-(--dash-fg) hover:underline disabled:opacity-40"
                          >
                            Max {formatMinor(maxMinor, "USD")}
                          </button>
                        ) : null}
                      </div>
                      <Input
                        id="grow-move-amount"
                        value={amount}
                        inputMode="decimal"
                        placeholder="100.00"
                        className="tabular-nums"
                        disabled={busy}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                    </div>
                  );
                })()}
                <p className="text-xs text-(--dash-ash)">
                  Two signatures: the first takes it out to your wallet, the
                  second puts it in {v.venue.name}
                  {source.startsWith("pos:")
                    ? ", set aside for this pot, so it counts toward its goal and keeps its lock in Claus"
                    : ""}
                  . A locked pot cannot give money out until its lock opens.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={dashButtonSecondary}
                    disabled={busy}
                    onClick={() => setForm(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className={dashButtonPrimary}
                    disabled={busy || !amount.trim()}
                  >
                    {busy
                      ? "Waiting for your wallet…"
                      : `Sign twice and ${words.put.toLowerCase()}`}
                  </button>
                </div>
              </form>
            ) : null}

            {form?.kind === "withdrawAll" ? (
              <div className="grid gap-4">
                <p className="text-sm">
                  Take back all <Money minor={v.loose.valueMinor} /> of your
                  general savings in {v.venue.name}, if the pool can pay it out
                  today. It goes straight to your Stellar wallet.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={dashButtonSecondary}
                    disabled={busy}
                    onClick={() => setForm(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className={dashButtonPrimary}
                    disabled={busy}
                    onClick={() =>
                      void withdraw(null, null).then((ok) => {
                        if (ok) setForm(null);
                      })
                    }
                  >
                    {busy ? "Waiting for your wallet…" : `${words.backing} all`}
                  </button>
                </div>
              </div>
            ) : null}

            {form?.kind === "finishMove" ? (
              <div className="grid gap-4">
                <p className="text-sm">
                  {moved ? (
                    <>
                      The first signature already put {moved.amount} USDC in
                      your wallet. This second one puts it into {v.venue.name}
                      {moved.pot
                        ? ", set aside for that pot, so it counts toward its goal and keeps its lock"
                        : ""}
                      .
                    </>
                  ) : (
                    "Nothing is waiting to be finished."
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={dashButtonSecondary}
                    disabled={busy}
                    onClick={() => setForm(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className={dashButtonPrimary}
                    disabled={busy || !moved}
                    onClick={() => {
                      if (!moved) return;
                      void supply(moved.amount, moved.pot).then((ok) => {
                        if (ok) {
                          setMoved(null);
                          setForm(null);
                        }
                      });
                    }}
                  >
                    {busy ? "Waiting for your wallet…" : words.putting}
                  </button>
                </div>
              </div>
            ) : null}

            {form?.kind === "supply" || form?.kind === "withdraw" ? (
              <form
                className="grid gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const done =
                    form.kind === "supply"
                      ? supply(amount, form.pot)
                      : withdraw(amount, form.pot);
                  void done.then((ok) => {
                    if (ok) {
                      setAmount("");
                      setForm(null);
                    }
                  });
                }}
              >
                <div className="grid gap-1.5 text-sm">
                  <span id="grow-pot-label" className={label}>
                    {form.kind === "supply" ? "Set aside for" : "Take from"}
                  </span>
                  <OptionSelect
                    aria-labelledby="grow-pot-label"
                    value={form.pot ?? ""}
                    disabled={busy}
                    onValueChange={(next) =>
                      setForm({ kind: form.kind, pot: next || null })
                    }
                    options={[
                      {
                        value: "",
                        label:
                          form.kind === "supply" ? "No pot" : "Not set aside",
                        hint:
                          form.kind === "supply"
                            ? "General savings"
                            : `${formatMinor(BigInt(v.loose.valueMinor), "USD")} available`,
                      },
                      ...v.pots
                        .filter(
                          (p) =>
                            form.kind === "supply" || BigInt(p.valueMinor) > 0n,
                        )
                        .map((p) => ({
                          value: p.pot,
                          label: p.label,
                          hint: `${formatMinor(BigInt(p.valueMinor), "USD")} growing${p.commitment && !p.commitment.open ? " · locked" : ""}`,
                        })),
                    ]}
                  />
                </div>
                {(() => {
                  const chosenPot = form.pot
                    ? v.pots.find((p) => p.pot === form.pot)
                    : null;
                  const maxMinor =
                    form.kind === "supply"
                      ? BigInt(v.walletMinor)
                      : chosenPot
                        ? BigInt(chosenPot.valueMinor)
                        : BigInt(v.loose.valueMinor);
                  return (
                    <div className="grid gap-1.5 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="grow-amount" className={label}>
                          Amount (USDC)
                        </label>
                        {maxMinor > 0n ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setAmount(toDecimal(maxMinor))}
                            className="text-xs font-medium text-(--dash-ash) underline-offset-2 tabular-nums transition-colors hover:text-(--dash-fg) hover:underline disabled:opacity-40"
                          >
                            Max {formatMinor(maxMinor, "USD")}
                          </button>
                        ) : null}
                      </div>
                      <Input
                        id="grow-amount"
                        value={amount}
                        inputMode="decimal"
                        placeholder="100.00"
                        className="tabular-nums"
                        disabled={busy}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                    </div>
                  );
                })()}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={dashButtonSecondary}
                    disabled={busy}
                    onClick={() => setForm(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className={dashButtonPrimary}
                    disabled={
                      busy ||
                      !amount.trim() ||
                      (form.kind === "supply" &&
                        v.venue.restriction !== null &&
                        !eligible)
                    }
                  >
                    {busy
                      ? "Waiting for your wallet…"
                      : form.kind === "supply"
                        ? words.putting
                        : words.backing}
                  </button>
                  {form.kind === "withdraw" && form.pot ? (
                    <button
                      type="button"
                      className={dashButtonSecondary}
                      disabled={busy}
                      onClick={() =>
                        void withdraw(null, form.pot).then((ok) => {
                          if (ok) setForm(null);
                        })
                      }
                    >
                      All of it
                    </button>
                  ) : null}
                </div>
                {form.kind === "supply" && v.venue.restriction ? (
                  <label className="flex items-start gap-2 text-sm sm:col-span-3">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={eligible}
                      onChange={(e) => setEligible(e.target.checked)}
                    />
                    <span>{v.venue.restriction}</span>
                  </label>
                ) : null}
              </form>
            ) : null}
            {form ? feedback : null}
          </DialogContent>
        </Dialog>

        {moved ? (
          <div className="grid gap-2 border border-(--dash-line-strong) p-4 text-sm">
            <p>
              {moved.amount} USDC is out and in your wallet. It has not been
              lent yet.
            </p>
            <div>
              <button
                type="button"
                className={dashButtonPrimary}
                onClick={() => toggle({ kind: "finishMove" })}
              >
                {words.putting} it now
              </button>
            </div>
          </div>
        ) : null}

        {form ? null : feedback}

        <p className="text-xs text-(--dash-ash)">
          Money here is outside your pots and outside Claus&rsquo;s books. A
          pot&rsquo;s lock reaches in only as far as Claus refusing to build the
          withdrawal: the venue itself would pay it to you, because the position
          is yours.
        </p>

        {v.moves.length > 0 ? (
          <ul className="grid gap-1 text-sm">
            {v.moves.map((m) => (
              <li key={m.id} className="flex flex-wrap justify-between gap-2">
                <span>
                  {m.kind === "supply"
                    ? isBond
                      ? "Bought with"
                      : "Grew"
                    : isBond
                      ? "Sold for"
                      : "Took back"}{" "}
                  {m.amount} USDC
                  {m.pot ? ` · ${m.pot.slice(4)}` : ""} ·{" "}
                  {new Date(m.at).toLocaleDateString()}
                </span>
                <a
                  className="underline underline-offset-2"
                  href={m.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  On Stellar
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
