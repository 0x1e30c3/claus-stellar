"use client";

import { KeyRound, Plus, Send, Trash2 } from "lucide-react";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  normaliseScopes,
  SCOPE_LABEL,
  SCOPES,
  type Scope,
} from "@/features/developer/scopes";
import { trpc } from "@/trpc/react";
import {
  dashButtonPrimary,
  dashButtonSecondary,
  dashIconButton,
} from "../styles";
import { Field } from "./InvoicesScreen";
import {
  CopyButton,
  EmptyState,
  ErrorNote,
  Ledger,
  ListRow,
  Panel,
  StatusChip,
} from "./kit";

// Keys, the webhook endpoint, and what we actually sent it. The secret of a
// new key is shown exactly once, because only its hash is stored.

export function DevelopersScreen() {
  const overview = trpc.developer.overview.useQuery();
  const apiRequests = trpc.developer.apiRequests.useQuery();
  const [naming, setNaming] = useState(false);
  const [issued, setIssued] = useState<{ name: string; key: string } | null>(
    null,
  );

  if (overview.isLoading)
    return (
      <div className="px-5 py-12 text-center text-sm text-(--dash-ash)">
        Loading…
      </div>
    );

  const data = overview.data;
  const apiBase =
    data?.apiBase ||
    `${typeof window === "undefined" ? "" : window.location.origin}/api/v1`;

  return (
    <div className="grid gap-4">
      <Panel
        title="API keys"
        hint={`Send one as Authorization: Bearer … to ${apiBase}`}
        action={
          <button
            type="button"
            className={dashButtonPrimary}
            onClick={() => setNaming(true)}
          >
            <Plus aria-hidden="true" />
            New key
          </button>
        }
      >
        {(data?.keys.length ?? 0) === 0 ? (
          <EmptyState
            title="No keys yet"
            action={
              <button
                type="button"
                className={dashButtonSecondary}
                onClick={() => setNaming(true)}
              >
                Create a key
              </button>
            }
          >
            A key lets your server create checkouts and read their status.
          </EmptyState>
        ) : (
          <Ledger className="border-0 border-t border-(--dash-line-solid)">
            {data?.keys.map((key) => (
              <KeyRow key={key.id} apiKey={key} />
            ))}
          </Ledger>
        )}
      </Panel>

      <DeveloperQuickStartPanel apiBase={apiBase} />

      <WebhookPanel webhook={data?.webhook ?? null} />

      <Panel
        title="Recent deliveries"
        hint="The last 20 events we sent you, with what your server answered."
      >
        {(data?.deliveries.length ?? 0) === 0 ? (
          <EmptyState title="Nothing sent yet">
            Events appear here once an invoice is paid, or when you send a test.
          </EmptyState>
        ) : (
          <Ledger className="border-0 border-t border-(--dash-line-solid)">
            {data?.deliveries.map((delivery) => (
              <ListRow
                key={delivery.id}
                title={
                  <>
                    <span className="font-medium">{delivery.event}</span>
                    <StatusChip
                      status={
                        delivery.status === "delivered" ? "paid" : "overdue"
                      }
                    />
                  </>
                }
                meta={`${delivery.attempts} attempt${delivery.attempts === 1 ? "" : "s"}${
                  delivery.responseStatus
                    ? ` · HTTP ${delivery.responseStatus}`
                    : ""
                }${delivery.error ? ` · ${delivery.error}` : ""}`}
                trailing={
                  <span className="text-sm text-(--dash-ash)">
                    {new Date(delivery.createdAt).toLocaleString()}
                  </span>
                }
              />
            ))}
          </Ledger>
        )}
      </Panel>

      <Panel
        title="Recent API requests"
        hint="Last 50 changes made with your API keys. Bodies are never stored."
      >
        {(apiRequests.data?.length ?? 0) === 0 ? (
          <EmptyState title="No API calls yet">
            Calls from an API key will appear here with method, path and result.
          </EmptyState>
        ) : (
          <Ledger className="border-0 border-t border-(--dash-line-solid)">
            {apiRequests.data?.map((row) => {
              const detail = (row.detail ?? {}) as Record<string, unknown>;
              return (
                <ListRow
                  key={row.id}
                  title={
                    <span className="font-medium">
                      {String(detail.method ?? "POST")}{" "}
                      {String(detail.path ?? "")}
                    </span>
                  }
                  meta={`HTTP ${String(detail.status ?? "?")} · ${row.actor}${detail.id ? ` · ${String(detail.id)}` : ""}`}
                  trailing={
                    <span className="text-sm text-(--dash-ash)">
                      {new Date(row.createdAt).toLocaleString()}
                    </span>
                  }
                />
              );
            })}
          </Ledger>
        )}
      </Panel>

      <NameKeyDialog
        open={naming}
        onOpenChange={setNaming}
        onCreated={(created) => setIssued(created)}
      />
      <SecretDialog issued={issued} onClose={() => setIssued(null)} />
    </div>
  );
}

function KeyRow({
  apiKey,
}: {
  apiKey: {
    id: string;
    name: string;
    preview: string;
    scopes: Scope[];
    createdAt: string;
    lastUsedAt: string | null;
    expiresAt: string | null;
    expired: boolean;
  };
}) {
  const utils = trpc.useUtils();
  const revoke = trpc.developer.revokeKey.useMutation({
    onSuccess: () => void utils.developer.overview.invalidate(),
  });
  return (
    <div>
      <ListRow
        lead={
          <KeyRound className="size-4 text-(--dash-ash)" aria-hidden="true" />
        }
        title={<span className="font-medium">{apiKey.name}</span>}
        meta={`${apiKey.preview} · ${apiKey.scopes.join(", ")}${
          apiKey.expired
            ? " · expired"
            : apiKey.expiresAt
              ? ` · expires ${new Date(apiKey.expiresAt).toLocaleDateString()}`
              : ""
        }${
          apiKey.lastUsedAt
            ? ` · last used ${new Date(apiKey.lastUsedAt).toLocaleDateString()}`
            : " · never used"
        }`}
        actions={
          <button
            type="button"
            className={dashIconButton}
            aria-label={`Revoke ${apiKey.name}`}
            disabled={revoke.isPending}
            onClick={() => revoke.mutate({ id: apiKey.id })}
          >
            <Trash2 aria-hidden="true" />
          </button>
        }
      />
      {revoke.error ? <ErrorNote>{revoke.error.message}</ErrorNote> : null}
    </div>
  );
}

function WebhookPanel({
  webhook,
}: {
  webhook: { url: string; secret: string } | null;
}) {
  const utils = trpc.useUtils();
  const refresh = () => void utils.developer.overview.invalidate();
  const [url, setUrl] = useState(webhook?.url ?? "");
  const save = trpc.developer.setWebhook.useMutation({ onSuccess: refresh });
  const rotate = trpc.developer.rotateWebhookSecret.useMutation({
    onSuccess: refresh,
  });
  const remove = trpc.developer.deleteWebhook.useMutation({
    onSuccess: () => {
      setUrl("");
      refresh();
    },
  });
  const test = trpc.developer.testWebhook.useMutation({ onSuccess: refresh });
  const error =
    save.error?.message ??
    rotate.error?.message ??
    remove.error?.message ??
    test.error?.message;

  return (
    <Panel
      title="Webhook"
      hint="We POST signed events here and retry when your server is busy."
    >
      <div className="grid gap-4 p-5">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({ url });
          }}
        >
          <div className="min-w-60 flex-1">
            <Field label="Endpoint">
              <Input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://api.yourshop.com/claus"
                required
              />
            </Field>
          </div>
          <button
            type="submit"
            className={dashButtonPrimary}
            disabled={save.isPending}
          >
            {webhook ? "Update" : "Save"}
          </button>
        </form>

        {webhook ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-(--dash-line) pt-4">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase">
                  Signing secret
                </p>
                <p className="mt-1 truncate font-(family-name:--font-landing-mono) text-sm">
                  {webhook.secret}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <CopyButton value={webhook.secret} label="Copy secret" />
                <button
                  type="button"
                  className={dashButtonSecondary}
                  disabled={rotate.isPending}
                  onClick={() => rotate.mutate()}
                >
                  Rotate
                </button>
              </div>
            </div>
            <p className="text-sm text-(--dash-ash)">
              Verify the <code>Claus-Signature</code> header against the raw
              body with this secret before trusting an event.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className={dashButtonSecondary}
                disabled={test.isPending}
                onClick={() => test.mutate()}
              >
                <Send aria-hidden="true" />
                {test.isPending ? "Sending…" : "Send a test event"}
              </button>
              <button
                type="button"
                className={dashButtonSecondary}
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
              >
                Remove
              </button>
            </div>
          </>
        ) : null}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </div>
    </Panel>
  );
}

function DeveloperQuickStartPanel({ apiBase }: { apiBase: string }) {
  const env = `export CLAUS_BASE_URL="${apiBase.replace(/\/api\/v1\/?$/, "")}"
export CLAUS_API_KEY="claus_sk_..."`;
  const cli = `node skills/claus/scripts/claus.mjs help
node skills/claus/scripts/claus.mjs balances
node skills/claus/scripts/claus.mjs checkout --amount 25.00 --reference order_1042 --idempotency-key order_1042`;
  const mcp = `{
  "mcpServers": {
    "claus": {
      "command": "node",
      "args": ["/absolute/path/to/packages/mcp/server.mjs"],
      "env": {
        "CLAUS_BASE_URL": "${apiBase.replace(/\/api\/v1\/?$/, "")}",
        "CLAUS_API_KEY": "claus_sk_..."
      }
    }
  }
}`;

  return (
    <Panel
      title="CLI & agent setup"
      hint="Use a secret key in env vars only. Never put it in browser code or logs."
    >
      <div className="grid gap-4 p-5">
        <div className="grid gap-2">
          <p className="text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase">
            Environment
          </p>
          <pre className="overflow-x-auto rounded-lg border border-(--dash-line) bg-(--dash-bg) p-3 font-(family-name:--font-landing-mono) text-xs leading-6">
            <code>{env}</code>
          </pre>
        </div>

        <div className="grid gap-2">
          <p className="text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase">
            JavaScript SDK (claus-sdk)
          </p>
          <pre className="overflow-x-auto rounded-lg border border-(--dash-line) bg-(--dash-bg) p-3 font-(family-name:--font-landing-mono) text-xs leading-6">
            <code>{`import { Claus } from "claus-sdk";

const claus = new Claus({
  apiKey: process.env.CLAUS_API_KEY!,
  baseUrl: "${apiBase.replace(/\/api\/v1\/?$/, "")}",
});

const checkout = await claus.createCheckout(
  { amount: "25.00", reference: "order_1042" },
  { idempotencyKey: "order_1042" },
);`}</code>
          </pre>
          <p className="text-sm text-(--dash-ash)">
            Use the SDK on your server only. Verify webhooks with the raw body
            via <code>constructEvent()</code>.
          </p>
        </div>

        <div className="grid gap-2">
          <p className="text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase">
            CLI (no dependencies)
          </p>
          <pre className="overflow-x-auto rounded-lg border border-(--dash-line) bg-(--dash-bg) p-3 font-(family-name:--font-landing-mono) text-xs leading-6">
            <code>{cli}</code>
          </pre>
          <p className="text-sm text-(--dash-ash)">
            CLI lives at <code>skills/claus/scripts/claus.mjs</code> (or{" "}
            <code>packages/cli</code>). For POST retries, pass{" "}
            <code>--idempotency-key</code>.
          </p>
        </div>

        <div className="grid gap-2">
          <p className="text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase">
            MCP server (read-only)
          </p>
          <pre className="overflow-x-auto rounded-lg border border-(--dash-line) bg-(--dash-bg) p-3 font-(family-name:--font-landing-mono) text-xs leading-6">
            <code>{mcp}</code>
          </pre>
          <p className="text-sm text-(--dash-ash)">
            Read-only MCP server: <code>packages/mcp/server.mjs</code>. Use a{" "}
            <code>read</code> scope key. It does not sign or submit money moves.
          </p>
        </div>

        <div className="border-t border-(--dash-line) pt-4 text-sm text-(--dash-ash)">
          <p>
            <span className="font-medium text-(--dash-ink)">API version:</span>{" "}
            kirim <code>Claus-Version: 2026-12-18</code>.
          </p>
          <p className="mt-2">
            <span className="font-medium text-(--dash-ink)">Idempotency:</span>{" "}
            untuk request <code>POST</code> yang bisa di-retry, kirim{" "}
            <code>Idempotency-Key</code> unik per operasi. Retry dengan key +
            payload sama akan di-replay; payload beda dengan key sama akan
            ditolak (<code>idempotency_key_reused</code>).
          </p>
        </div>
      </div>
    </Panel>
  );
}

function NameKeyDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (created: { name: string; key: string }) => void;
}) {
  const utils = trpc.useUtils();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<Scope[]>(["read"]);
  const [lifetime, setLifetime] = useState<30 | 90 | 365 | null>(90);
  const create = trpc.developer.createKey.useMutation({
    onSuccess: (created) => {
      void utils.developer.overview.invalidate();
      onOpenChange(false);
      setName("");
      setScopes(["read"]);
      setLifetime(90);
      onCreated({ name: created.name, key: created.key });
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New API key</DialogTitle>
          <DialogDescription>
            Name it after the thing that will use it, so revoking the right one
            later is obvious.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate({ name, scopes, lifetimeDays: lifetime });
          }}
        >
          <Field label="Name">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Production server"
              required
            />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">What it may do</legend>
            {SCOPES.map((scope) => (
              <label key={scope} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={scopes.includes(scope)}
                  onChange={(e) =>
                    setScopes((now) =>
                      normaliseScopes(
                        e.target.checked
                          ? [...now, scope]
                          : now.filter((s) => s !== scope),
                      ),
                    )
                  }
                />
                <span>
                  <span className="font-medium">{scope}</span>
                  <span className="block text-(--dash-ash)">
                    {SCOPE_LABEL[scope]}
                  </span>
                </span>
              </label>
            ))}
            <p className="text-xs text-(--dash-ash)">
              Give it only what it needs. No key can sign: a{" "}
              <span className="font-medium">move</span> key builds a
              transaction, and your wallet still has to sign it.
            </p>
          </fieldset>
          <Field label="Expires">
            <select
              className="h-10 rounded-(--dash-radius-sm) border border-(--dash-line-strong) bg-transparent px-3 text-sm"
              value={lifetime ?? "never"}
              onChange={(e) =>
                setLifetime(
                  e.target.value === "never"
                    ? null
                    : (Number(e.target.value) as 30 | 90 | 365),
                )
              }
            >
              <option value={30}>In 30 days</option>
              <option value={90}>In 90 days</option>
              <option value={365}>In a year</option>
              <option value="never">When I revoke it</option>
            </select>
          </Field>
          {create.error ? <ErrorNote>{create.error.message}</ErrorNote> : null}
          <div className="flex justify-end gap-3">
            <button
              type="button"
              className={dashButtonSecondary}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={dashButtonPrimary}
              disabled={create.isPending || scopes.length === 0}
            >
              {create.isPending ? "Creating…" : "Create key"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SecretDialog({
  issued,
  onClose,
}: {
  issued: { name: string; key: string } | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={Boolean(issued)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Copy {issued?.name} now</DialogTitle>
          <DialogDescription>
            Only a hash of this key is stored, so this is the one time it can be
            shown. Lose it and you make a new one.
          </DialogDescription>
        </DialogHeader>
        <p className="rounded-(--dash-radius-sm) border border-(--dash-line-strong) bg-(--dash-tint) p-4 font-(family-name:--font-landing-mono) text-sm break-all">
          {issued?.key}
        </p>
        <div className="flex justify-end gap-3">
          <CopyButton value={issued?.key ?? ""} label="Copy key" />
          <button type="button" className={dashButtonPrimary} onClick={onClose}>
            Done
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
