"use client";

import { useState } from "react";
import type { GaianMarketStatus } from "@/server/db/schema";
import { trpc } from "@/trpc/react";
import { dashButtonPrimary, dashButtonSecondary } from "../styles";
import { EmptyState, ErrorNote, Ledger, ListRow, Panel } from "./kit";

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
          <p className="border-t border-(--dash-line-solid) px-5 py-3 text-sm leading-6 text-(--dash-ash)">
            These are the {v.markets.length} countries Gaian pays out to, as
            Gaian lists them. One verification can open several; each country
            asks for its own documents.
          </p>
          <Ledger
            className="border-0 border-t border-(--dash-line-solid)"
            style={{ "--row-actions": "0rem" } as React.CSSProperties}
          >
            {v.markets.map((m) => (
              <ListRow
                key={m.country}
                title={
                  <span className={m.ready ? "font-medium" : undefined}>
                    {m.name}
                  </span>
                }
                meta={m.words}
                trailing={
                  <span
                    className={m.ready ? "font-medium" : "text-(--dash-ash)"}
                  >
                    {SHORT[m.status]}
                  </span>
                }
              />
            ))}
          </Ledger>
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
