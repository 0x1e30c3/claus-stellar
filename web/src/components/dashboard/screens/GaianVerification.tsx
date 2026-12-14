"use client";

import { Combobox } from "@base-ui/react/combobox";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { GaianMarketStatus } from "@/server/db/schema";
import type { VerificationMarket } from "@/server/modules/gaian/gaian.service";
import { trpc } from "@/trpc/react";
import { dashButtonPrimary, dashButtonSecondary } from "../styles";
import { EmptyState, ErrorNote, Panel } from "./kit";

// Verification with Gaian, which cashing out to a bank or e-wallet needs.
// Gaian collects the documents on its own page; Claus only ever learns the
// status per country. The link is a short-lived session, so it is made when
// the button is pressed and opened from a link the person clicks (a window
// opened after an await is one a browser may block).

const SHORT: Record<GaianMarketStatus, string> = {
  APPROVED: "Ready",
  PENDING: "Checking",
  REJECTED: "Refused",
  NOT_STARTED: "Not yet",
};

export function GaianVerification() {
  const status = trpc.gaian.verification.useQuery(undefined, {
    retry: false,
  });
  const utils = trpc.useUtils();
  const [link, setLink] = useState<string | null>(null);
  const verify = trpc.gaian.verify.useMutation({
    onSuccess: (r) => {
      setLink(r.url);
      void utils.gaian.verification.invalidate();
    },
  });

  const v = status.data;
  const hint =
    "Cashing out USDC to a bank or e-wallet goes through Gaian, which needs to know who you are. Gaian collects your documents on its own page; Claus never sees them, only whether each country is open to you.";

  if (status.error)
    return (
      <Panel title="Cash out through Gaian" hint={hint}>
        <div className="p-5">
          <ErrorNote>{status.error.message}</ErrorNote>
        </div>
      </Panel>
    );
  if (!v) return null;
  if (!v.available)
    return (
      <Panel title="Cash out through Gaian" hint={hint}>
        <EmptyState title="Not connected">{v.reason}</EmptyState>
      </Panel>
    );

  const allReady =
    v.linked && v.markets.length > 0 && v.markets.every((m) => m.ready);
  const button = allReady ? null : (
    <button
      type="button"
      className={v.linked ? dashButtonSecondary : dashButtonPrimary}
      disabled={verify.isPending}
      onClick={() => {
        setLink(null);
        verify.mutate();
      }}
    >
      {verify.isPending
        ? "Asking Gaian…"
        : v.linked
          ? "Continue verification"
          : "Verify with Gaian"}
    </button>
  );

  return (
    <Panel
      title="Cash out through Gaian"
      hint={
        <>
          {hint}
          {v.sandbox ? " This deployment uses Gaian's sandbox." : null}
        </>
      }
      action={button}
    >
      {verify.error ? (
        <div className="border-t border-(--dash-line-solid) p-5">
          <ErrorNote>{verify.error.message}</ErrorNote>
        </div>
      ) : null}
      {link ? (
        <p className="border-t border-(--dash-line-solid) px-5 py-4 text-sm leading-6">
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium underline underline-offset-4"
          >
            Open Gaian&rsquo;s verification page
          </a>{" "}
          <span className="text-(--dash-ash)">
            in a new tab. The link works for a short time; come back here when
            you are done and the status below will follow.
          </span>
        </p>
      ) : null}
      {!v.linked ? (
        <EmptyState title="Not verified">
          Verify once, and every country Gaian approves you for opens.
        </EmptyState>
      ) : (
        <>
          {v.stale ? (
            <p className="border-t border-(--dash-line-solid) px-5 py-3 text-sm text-(--dash-ash)">
              {v.stale} Showing what Gaian said
              {v.checkedAt
                ? ` at ${new Date(v.checkedAt).toLocaleString()}`
                : " last"}
              .
            </p>
          ) : null}
          <CountryStatus markets={v.markets} />
          <div className="flex justify-end border-t border-(--dash-line-solid) px-5 py-3">
            <button
              type="button"
              className="text-sm underline underline-offset-4"
              onClick={() => void status.refetch()}
              disabled={status.isFetching}
            >
              {status.isFetching ? "Checking…" : "Check again"}
            </button>
          </div>
        </>
      )}
    </Panel>
  );
}

/**
 * One country at a time, chosen from a list that can be typed into, rather
 * than every country stacked down the page. Opens on the first one that is
 * ready, else the first; the summary above it says how many are open.
 */
function CountryStatus({ markets }: { markets: VerificationMarket[] }) {
  const [picked, setPicked] = useState<VerificationMarket | null>(
    () => markets.find((m) => m.ready) ?? markets[0] ?? null,
  );
  // A fresh reading replaces the objects: follow the same country into it.
  const current = picked
    ? (markets.find((m) => m.country === picked.country) ?? null)
    : null;
  const ready = markets.filter((m) => m.ready).length;
  if (markets.length === 0)
    return (
      <p className="border-t border-(--dash-line-solid) px-5 py-4 text-sm text-(--dash-ash)">
        Gaian listed no countries for you.
      </p>
    );
  return (
    <div className="grid gap-4 border-t border-(--dash-line-solid) p-5">
      <p className="text-sm leading-6">
        <span className="font-medium">
          Ready in {ready} of {markets.length} countries.
        </span>{" "}
        <span className="text-(--dash-ash)">
          These are the countries Gaian pays out to, as Gaian lists them. One
          verification can open several; each asks for its own documents.
        </span>
      </p>
      <Combobox.Root
        items={markets}
        value={current}
        onValueChange={(m) => setPicked(m)}
        itemToStringLabel={(m: VerificationMarket) => m.name}
        isItemEqualToValue={(a: VerificationMarket, b: VerificationMarket) =>
          a.country === b.country
        }
      >
        <div className="grid gap-1.5">
          <Combobox.Label className="text-xs uppercase tracking-wide text-(--dash-ash)">
            Country
          </Combobox.Label>
          <div className="relative">
            <Combobox.Input
              placeholder="Type a country"
              className="h-11 w-full rounded-(--dash-radius) border border-(--dash-line-strong) bg-(--dash-surface) pr-10 pl-3 text-base text-(--dash-fg) outline-none placeholder:text-(--dash-ash) focus-visible:border-(--dash-fg) md:text-sm"
            />
            <Combobox.Trigger
              aria-label="Show countries"
              className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-(--dash-ash)"
            >
              <ChevronDownIcon className="size-4" />
            </Combobox.Trigger>
          </div>
        </div>
        <Combobox.Portal>
          <Combobox.Positioner className="isolate z-50" sideOffset={6}>
            <Combobox.Popup className="max-h-72 w-(--anchor-width) overflow-y-auto rounded-(--dash-radius) bg-(--dash-surface) p-1.5 text-(--dash-fg) shadow-lg ring-1 ring-(--dash-line-strong)">
              <Combobox.Empty className="px-3 py-2 text-sm text-(--dash-ash) empty:hidden">
                No country by that name. Gaian lists the ones it pays out to.
              </Combobox.Empty>
              <Combobox.List>
                {(m: VerificationMarket) => (
                  <Combobox.Item
                    key={m.country}
                    value={m}
                    className="flex cursor-default items-center justify-between gap-3 rounded-[calc(var(--dash-radius)-2px)] px-3 py-2 text-sm outline-none select-none data-highlighted:bg-(--dash-tint)"
                  >
                    <span className="flex items-center gap-2">
                      <Combobox.ItemIndicator className="size-4">
                        <CheckIcon className="size-4" />
                      </Combobox.ItemIndicator>
                      <span className={cn(m.ready && "font-medium")}>
                        {m.name}
                      </span>
                    </span>
                    <span
                      className={m.ready ? "font-medium" : "text-(--dash-ash)"}
                    >
                      {SHORT[m.status]}
                    </span>
                  </Combobox.Item>
                )}
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
      {current ? (
        <div className="flex flex-wrap items-baseline justify-between gap-3 rounded-(--dash-radius) border border-(--dash-line-solid) px-4 py-3">
          <div className="min-w-0">
            <p className={cn("text-[15px]", current.ready && "font-medium")}>
              {current.name}
            </p>
            <p className="mt-0.5 text-sm text-(--dash-ash)">{current.words}</p>
          </div>
          <span className={current.ready ? "font-medium" : "text-(--dash-ash)"}>
            {SHORT[current.status]}
          </span>
        </div>
      ) : null}
    </div>
  );
}
