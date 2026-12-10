"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { formatMinor } from "@/features/invoices/money";
import { connectWallet, signXdr } from "@/features/payments/stellar/wallet";
import {
  accountUrl,
  contractUrl,
  type StellarNetwork,
  txUrl,
} from "@/features/stellar/explorer";
import { FX_CURRENCIES, type FxCurrency } from "@/features/stellar/fx";
import { trpc } from "@/trpc/react";
import { dashButtonPrimary, dashButtonSecondary } from "../styles";
import { Cell, EmptyState, ErrorNote, Ledger, Money, Panel } from "./kit";
import { useSignPayout } from "./ReleaseDialog";

// The merchant's side of the Stellar rail. Turning it on is signing your own
// split rules onto claus_router; from then on a USDC payment is divided by
// the contract the moment it arrives, and this panel shows each pot twice —
// what the chain holds and what the books say — because a balance you cannot
// check against its source is a claim.
//
// Every write is prepare → sign in your wallet → send. Claus holds no key.

const short = (address: string) =>
  `${address.slice(0, 4)}…${address.slice(-4)}`;

const label =
  "text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase";
const selectClass =
  "h-10 w-full rounded-(--dash-radius) border border-(--dash-line-strong) bg-(--dash-surface) px-3 text-sm";

type Done = { hash: string; url: string } | null;

/**
 * Connects the wallet, makes sure it is the address the rail is bound to,
 * and runs prepare → sign → complete.
 */
async function walletRound(
  network: StellarNetwork,
  expected: string | null,
  prepare: (address: string) => Promise<{ xdr: string }>,
  complete: (signedXdr: string) => Promise<unknown>,
) {
  const address = await connectWallet(network);
  if (expected && address !== expected)
    throw new Error(
      `Connect ${short(expected)}, the address your rail is bound to — this wallet is ${short(address)}.`,
    );
  const { xdr } = await prepare(address);
  const signed = await signXdr(network, xdr, address);
  return complete(signed);
}

export function StellarPanel() {
  const status = trpc.stellar.status.useQuery(undefined, { retry: false });
  const s = status.data;

  if (!s) return null;
  if (!s.configured)
    return (
      <Panel
        title="USDC on Stellar"
        hint="How you get paid: USDC, split on arrival by a Soroban contract."
      >
        <EmptyState title="Not set up on this deployment">
          Set <code>CLAUS_ROUTER_CONTRACT_ID</code> and{" "}
          <code>STELLAR_READ_ACCOUNT</code> to turn payments on. Until then
          invoices can be sent and marked paid by hand, but nobody can pay one.
        </EmptyState>
      </Panel>
    );

  const network = s.network ?? "testnet";
  return (
    <Panel
      title="USDC on Stellar"
      hint={
        <>
          claus_router on {network}
          {s.contractId ? (
            <>
              {" · "}
              <a
                className="underline underline-offset-2"
                href={contractUrl(network, s.contractId)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {short(s.contractId)}
              </a>
            </>
          ) : null}
          {" · the contract divides each payment the moment it lands."}
        </>
      }
    >
      {s.activated ? (
        <Active
          network={network}
          address={s.activated.address}
          inSync={s.activated.rulesInSync}
        />
      ) : (
        <Activate network={network} />
      )}
    </Panel>
  );
}

function Activate({
  network,
  again = false,
}: {
  network: StellarNetwork;
  again?: boolean;
}) {
  const utils = trpc.useUtils();
  const prepare = trpc.stellar.prepareActivation.useMutation();
  const complete = trpc.stellar.completeActivation.useMutation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await walletRound(
        network,
        null,
        (address) => prepare.mutateAsync({ address }),
        (signedXdr) => complete.mutateAsync({ signedXdr }),
      );
      await utils.stellar.invalidate();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-3 p-5">
      {again ? null : (
        <p className="text-sm text-(--dash-ash)">
          Sign your split rules onto the contract with your own Stellar wallet
          (Freighter, xBull, Lobstr…). Payers then get a{" "}
          <strong>Pay with USDC</strong> button on your invoices, links and
          shop, and tax and pots are set aside on chain before the money reaches
          you.
          {network === "testnet"
            ? " On testnet, fund the wallet with Friendbot and add a USDC trustline first."
            : ""}
        </p>
      )}
      <div>
        <button
          type="button"
          className={again ? dashButtonSecondary : dashButtonPrimary}
          disabled={busy}
          onClick={go}
        >
          {busy
            ? "Waiting for your wallet…"
            : again
              ? "Sign the current rules"
              : "Turn on USDC"}
        </button>
      </div>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  );
}

function Active({
  network,
  address,
  inSync,
}: {
  network: StellarNetwork;
  address: string;
  inSync: boolean;
}) {
  const balances = trpc.stellar.balances.useQuery(undefined, { retry: false });
  const b = balances.data;
  const diff = b ? BigInt(b.reconciliation.differenceMinor) : 0n;

  return (
    <div className="grid">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-(--dash-line) px-5 py-3 text-sm">
        <span>
          Receiving at{" "}
          <a
            className="font-mono underline underline-offset-2"
            href={accountUrl(network, address)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {short(address)}
          </a>
        </span>
        {inSync ? (
          <span className="text-(--dash-ash)">
            Rules on chain match your split rules
          </span>
        ) : null}
      </div>
      {inSync ? null : (
        <div className="grid gap-2 border-b border-(--dash-line) px-5 py-4">
          <p className="text-sm font-medium">
            Your split rules have changed since you signed them. New USDC
            payments still divide by the rules on chain until you sign again.
          </p>
          <Activate network={network} again />
        </div>
      )}

      {balances.error ? (
        <div className="p-5">
          <ErrorNote>{balances.error.message}</ErrorNote>
        </div>
      ) : null}
      {b ? (
        <>
          <Ledger className="border-0 sm:grid-cols-2 lg:grid-cols-3">
            {b.pots.length === 0 ? (
              <Cell className="text-sm text-(--dash-ash)">
                Nothing has been paid in USDC yet.
              </Cell>
            ) : (
              b.pots.map((pot) => (
                <Cell key={pot.target}>
                  <p className={label}>{pot.label}</p>
                  <p className="mt-3 text-2xl tabular-nums">
                    <Money minor={pot.chainMinor} />
                  </p>
                  <p className="mt-2 text-sm text-(--dash-ash)">
                    {pot.chainMinor === pot.ledgerMinor ? (
                      "On chain and on the books"
                    ) : (
                      <>
                        Books say <Money minor={pot.ledgerMinor} />
                      </>
                    )}
                  </p>
                  {pot.vault ? (
                    <p className="mt-1 text-sm text-(--dash-ash)">
                      {pot.vault.open ? "Unlocked" : "Locked"}
                      {pot.vault.lockUntil
                        ? ` until ${pot.vault.lockUntil.slice(0, 10)}`
                        : ""}
                      {pot.vault.goalMinor ? (
                        <>
                          {pot.vault.lockUntil ? " or " : " until "}
                          <Money minor={pot.vault.goalMinor} />
                        </>
                      ) : null}
                    </p>
                  ) : null}
                </Cell>
              ))
            )}
          </Ledger>
          <p className="border-t border-(--dash-line) px-5 py-3 text-sm">
            {diff === 0n ? (
              <>
                The contract holds <Money minor={b.reconciliation.chainMinor} />
                , exactly what the books say.
              </>
            ) : (
              <strong>
                The contract holds <Money minor={b.reconciliation.chainMinor} />{" "}
                and the books say <Money minor={b.reconciliation.ledgerMinor} />{" "}
                — a difference of{" "}
                <Money minor={b.reconciliation.differenceMinor} />. Something
                reached the contract that the books have no record for.
              </strong>
            )}
          </p>
          <Actions network={network} address={address} pots={b.pots} />
          <PendingReleases />
          <Escrows network={network} address={address} />
        </>
      ) : null}
    </div>
  );
}

function Actions({
  network,
  address,
  pots,
}: {
  network: StellarNetwork;
  address: string;
  pots: { target: string; label: string; chainMinor: string }[];
}) {
  const [open, setOpen] = useState<
    "withdraw" | "vault" | "refund" | "bank" | null
  >(null);
  const toggle = (which: typeof open) =>
    setOpen((now) => (now === which ? null : which));
  const hasPots = pots.some((p) => p.target.startsWith("pos:"));
  return (
    <div className="grid gap-4 border-t border-(--dash-line) p-5">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={dashButtonSecondary}
          onClick={() => toggle("withdraw")}
        >
          Withdraw
        </button>
        {hasPots ? (
          <button
            type="button"
            className={dashButtonSecondary}
            onClick={() => toggle("vault")}
          >
            Lock a pot
          </button>
        ) : null}
        <button
          type="button"
          className={dashButtonSecondary}
          onClick={() => toggle("refund")}
        >
          Refund a payment
        </button>
        <button
          type="button"
          className={dashButtonSecondary}
          onClick={() => toggle("bank")}
        >
          To a bank (simulated)
        </button>
      </div>
      {open === "withdraw" ? (
        <Withdraw network={network} address={address} pots={pots} />
      ) : null}
      {open === "vault" ? (
        <Vault
          network={network}
          address={address}
          pots={pots.filter((p) => p.target.startsWith("pos:"))}
        />
      ) : null}
      {open === "refund" ? (
        <Refund network={network} address={address} />
      ) : null}
      {open === "bank" ? <ToBank pots={pots} /> : null}
    </div>
  );
}

function useRound(network: StellarNetwork, address: string) {
  const utils = trpc.useUtils();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done>(null);
  const run = async (
    prepare: () => Promise<{ xdr: string }>,
    complete: (signedXdr: string) => Promise<{ hash: string; url: string }>,
  ) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const result = (await walletRound(
        network,
        address,
        prepare,
        complete,
      )) as {
        hash: string;
        url: string;
      };
      setDone(result);
      await Promise.all([
        utils.stellar.invalidate(),
        utils.ledger.summary.invalidate(),
      ]);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const feedback = (
    <>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {done ? (
        <p className="text-sm">
          Done.{" "}
          <a
            className="underline underline-offset-2"
            href={done.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            See it on Stellar
          </a>
        </p>
      ) : null}
    </>
  );
  return { busy, run, feedback };
}

function Withdraw({
  network,
  address,
  pots,
}: {
  network: StellarNetwork;
  address: string;
  pots: { target: string; label: string; chainMinor: string }[];
}) {
  const choices = pots.filter((p) => p.target !== "platform_fee");
  const [target, setTarget] = useState(
    choices[0]?.target ?? "merchant_payable",
  );
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const prepare = trpc.stellar.prepareWithdraw.useMutation();
  const complete = trpc.stellar.completeWithdraw.useMutation();
  const { busy, run, feedback } = useRound(network, address);
  return (
    <form
      className="grid gap-3 sm:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          () =>
            prepare.mutateAsync({ target, amount, to: to.trim() || undefined }),
          (signedXdr) => complete.mutateAsync({ signedXdr }),
        );
      }}
    >
      <label className="grid gap-1.5 text-sm">
        <span className={label}>From</span>
        <select
          className={selectClass}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          {choices.map((p) => (
            <option key={p.target} value={p.target}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className={label}>Amount (USDC)</span>
        <Input
          value={amount}
          inputMode="decimal"
          placeholder="25.00"
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className={label}>To (optional)</span>
        <Input
          value={to}
          placeholder={`Your wallet, ${short(address)}`}
          onChange={(e) => setTo(e.target.value)}
        />
      </label>
      <div className="sm:col-span-3 grid gap-2">
        <div>
          <button
            type="submit"
            className={dashButtonPrimary}
            disabled={busy || !amount.trim()}
          >
            {busy ? "Waiting for your wallet…" : "Sign and withdraw"}
          </button>
        </div>
        {feedback}
      </div>
    </form>
  );
}

function Vault({
  network,
  address,
  pots,
}: {
  network: StellarNetwork;
  address: string;
  pots: { target: string; label: string }[];
}) {
  const [pot, setPot] = useState(pots[0]?.target ?? "");
  const [until, setUntil] = useState("");
  const [goal, setGoal] = useState("");
  const prepare = trpc.stellar.prepareVault.useMutation();
  const complete = trpc.stellar.completeVault.useMutation();
  const { busy, run, feedback } = useRound(network, address);
  return (
    <form
      className="grid gap-3 sm:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          () =>
            prepare.mutateAsync({
              pot,
              lockUntil: until || null,
              goal: goal.trim() || null,
            }),
          (signedXdr) => complete.mutateAsync({ signedXdr }),
        );
      }}
    >
      <p className="text-sm text-(--dash-ash) sm:col-span-3">
        The contract refuses to release a locked pot until the date passes or
        the pot reaches its goal — whichever comes first. Not even Claus can
        open it early.
      </p>
      <label className="grid gap-1.5 text-sm">
        <span className={label}>Pot</span>
        <select
          className={selectClass}
          value={pot}
          onChange={(e) => setPot(e.target.value)}
        >
          {pots.map((p) => (
            <option key={p.target} value={p.target}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className={label}>Locked until</span>
        <Input
          type="date"
          value={until}
          onChange={(e) => setUntil(e.target.value)}
        />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className={label}>Or until it holds (USDC)</span>
        <Input
          value={goal}
          inputMode="decimal"
          placeholder="500.00"
          onChange={(e) => setGoal(e.target.value)}
        />
      </label>
      <div className="sm:col-span-3 grid gap-2">
        <div>
          <button
            type="submit"
            className={dashButtonPrimary}
            disabled={busy || !pot || (!until && !goal.trim())}
          >
            {busy ? "Waiting for your wallet…" : "Sign and lock"}
          </button>
        </div>
        {feedback}
      </div>
    </form>
  );
}

function Refund({
  network,
  address,
}: {
  network: StellarNetwork;
  address: string;
}) {
  const list = trpc.stellar.refundable.useQuery();
  const [paymentId, setPaymentId] = useState("");
  const [amount, setAmount] = useState("");
  const prepare = trpc.stellar.prepareRefund.useMutation();
  const complete = trpc.stellar.completeRefund.useMutation();
  const { busy, run, feedback } = useRound(network, address);
  const rows = list.data ?? [];
  const chosen = paymentId || rows[0]?.paymentId || "";
  if (list.data && rows.length === 0)
    return (
      <p className="text-sm text-(--dash-ash)">
        No USDC payment to refund yet.
      </p>
    );
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          () => prepare.mutateAsync({ paymentId: chosen, amount }),
          (signedXdr) => complete.mutateAsync({ signedXdr }),
        );
      }}
    >
      <p className="text-sm text-(--dash-ash) sm:col-span-2">
        The contract pays it back to the address that paid, out of the same pots
        the payment went into — so tax set aside on a sale that was undone comes
        back too.
      </p>
      <label className="grid gap-1.5 text-sm">
        <span className={label}>Payment</span>
        <select
          className={selectClass}
          value={chosen}
          onChange={(e) => setPaymentId(e.target.value)}
        >
          {rows.map((r) => (
            <option key={r.paymentId} value={r.paymentId}>
              {r.paymentId} · {formatMinor(BigInt(r.capturedMinor), "USD")}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className={label}>Amount (USDC)</span>
        <Input
          value={amount}
          inputMode="decimal"
          placeholder="10.00"
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>
      <div className="sm:col-span-2 grid gap-2">
        <div>
          <button
            type="submit"
            className={dashButtonPrimary}
            disabled={busy || !chosen || !amount.trim()}
          >
            {busy ? "Waiting for your wallet…" : "Sign and refund"}
          </button>
        </div>
        {rows.find((r) => r.paymentId === chosen)?.hash ? (
          <a
            className="text-sm underline underline-offset-2"
            href={txUrl(
              network,
              rows.find((r) => r.paymentId === chosen)?.hash ?? "",
            )}
            target="_blank"
            rel="noopener noreferrer"
          >
            The original payment on Stellar
          </a>
        ) : null}
        {feedback}
      </div>
    </form>
  );
}

/**
 * Shop orders held in Trustless Work escrows. The merchant's one step is
 * saying the order went out; the buyer then approves and releases it.
 */
function Escrows({
  network,
  address,
}: {
  network: StellarNetwork;
  address: string;
}) {
  const list = trpc.stellar.escrows.useQuery(undefined, { retry: false });
  const utils = trpc.useUtils();
  const prepare = trpc.stellar.prepareDelivered.useMutation();
  const complete = trpc.stellar.completeDelivered.useMutation();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rows = list.data ?? [];
  if (rows.length === 0) return null;

  const deliver = async (escrowId: string) => {
    setBusy(escrowId);
    setError(null);
    try {
      await walletRound(
        network,
        address,
        () => prepare.mutateAsync({ escrowId }),
        (signedXdr) => complete.mutateAsync({ escrowId, signedXdr }),
      );
      await utils.stellar.escrows.invalidate();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-3 border-t border-(--dash-line) p-5">
      <p className={label}>Escrow orders</p>
      <ul className="grid gap-2">
        {rows.map((e) => (
          <li
            key={e.escrowId}
            className="flex flex-wrap items-center justify-between gap-3 text-sm"
          >
            <span className="min-w-0">
              <Money minor={e.amountMinor} /> · {e.status} · from{" "}
              {short(e.buyer)}
              {e.lastTxUrl ? (
                <>
                  {" · "}
                  <a
                    className="underline underline-offset-2"
                    href={e.lastTxUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    latest tx
                  </a>
                </>
              ) : null}
            </span>
            {e.status === "funded" ? (
              <button
                type="button"
                className={dashButtonSecondary}
                disabled={busy !== null}
                onClick={() => deliver(e.escrowId)}
              >
                {busy === e.escrowId
                  ? "Waiting for your wallet…"
                  : "Mark delivered"}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  );
}

/**
 * Withdraw to a bank through Gaian — simulated. Gaian lists no Stellar
 * route yet, so this quotes at Reflector's rate and records the request,
 * and says plainly that no money moved.
 */
function ToBank({
  pots,
}: {
  pots: { target: string; label: string; chainMinor: string }[];
}) {
  const choices = pots.filter((p) => p.target !== "platform_fee");
  const [target, setTarget] = useState(
    choices[0]?.target ?? "merchant_payable",
  );
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<"USD" | FxCurrency>("USD");
  const [bank, setBank] = useState("");
  const utils = trpc.useUtils();
  const quote = trpc.stellar.offRampQuote.useMutation();
  const send = trpc.stellar.offRamp.useMutation({
    onSuccess: () => void utils.stellar.offRamps.invalidate(),
  });
  const history = trpc.stellar.offRamps.useQuery();
  return (
    <form
      className="grid gap-3 sm:grid-cols-4"
      onSubmit={(e) => {
        e.preventDefault();
        send.mutate({ target, amount, currency, bank });
      }}
    >
      <p className="text-sm sm:col-span-4">
        <strong>Simulated.</strong> Gaian&rsquo;s off-ramp has no Stellar USDC
        route yet, so this shows the quote at Reflector&rsquo;s rate and records
        the request. No money moves and the books are not touched.
      </p>
      <label className="grid gap-1.5 text-sm">
        <span className={label}>From</span>
        <select
          className={selectClass}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          {choices.map((p) => (
            <option key={p.target} value={p.target}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className={label}>Amount (USDC)</span>
        <Input
          value={amount}
          inputMode="decimal"
          placeholder="100.00"
          onChange={(e) => setAmount(e.target.value)}
          onBlur={() =>
            amount.trim() && quote.mutate({ amount: amount.trim(), currency })
          }
        />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className={label}>Paid out in</span>
        <select
          className={selectClass}
          value={currency}
          onChange={(e) => {
            const next = e.target.value as typeof currency;
            setCurrency(next);
            if (amount.trim())
              quote.mutate({ amount: amount.trim(), currency: next });
          }}
        >
          <option value="USD">USD</option>
          {FX_CURRENCIES.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className={label}>Bank account</span>
        <Input
          value={bank}
          placeholder="BBVA ···· 4821"
          onChange={(e) => setBank(e.target.value)}
        />
      </label>
      <div className="grid gap-2 sm:col-span-4">
        {quote.data ? (
          <p className="text-sm text-(--dash-ash)">
            The bank would receive{" "}
            <span className="font-medium text-(--dash-fg)">
              {formatMinor(
                BigInt(quote.data.receiveMinor),
                quote.data.currency,
              )}
            </span>
            {quote.data.rate
              ? ` at Reflector's rate from ${new Date(quote.data.rate.timestamp * 1000).toISOString().slice(11, 16)} UTC`
              : ""}
            .
          </p>
        ) : null}
        <div>
          <button
            type="submit"
            className={dashButtonPrimary}
            disabled={send.isPending || !amount.trim() || !bank.trim()}
          >
            {send.isPending ? "Recording…" : "Record simulated withdrawal"}
          </button>
        </div>
        {quote.error ? <ErrorNote>{quote.error.message}</ErrorNote> : null}
        {send.error ? <ErrorNote>{send.error.message}</ErrorNote> : null}
        {send.data ? <p className="text-sm">{send.data.memo}</p> : null}
        {history.data && history.data.length > 0 ? (
          <ul className="grid gap-1 text-sm text-(--dash-ash)">
            {history.data.map((h) => (
              <li key={h.id}>
                {h.at.slice(0, 10)} · {h.note}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </form>
  );
}

/**
 * Releases the Guardian has approved — the owner's own, or an agent's — that
 * wait for the one thing the server cannot do: the owner's signature on the
 * withdrawal. Until then nothing has moved.
 */
function PendingReleases() {
  const list = trpc.ledger.payouts.useQuery(undefined, { retry: false });
  const sign = useSignPayout();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rows = (list.data ?? []).filter((p) => p.status === "pending");
  if (rows.length === 0) return null;
  const go = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      await sign(id);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="grid gap-3 border-t border-(--dash-line) p-5">
      <p className={label}>Releases waiting for your signature</p>
      <ul className="grid gap-2">
        {rows.map((p) => (
          <li
            key={p.id}
            className="flex flex-wrap items-center justify-between gap-3 text-sm"
          >
            <span>
              <Money minor={p.amountMinor} /> to{" "}
              <span className="font-mono">{short(p.destination)}</span>
            </span>
            <button
              type="button"
              className={dashButtonPrimary}
              disabled={busy !== null}
              onClick={() => go(p.id)}
            >
              {busy === p.id ? "Waiting for your wallet…" : "Sign and send"}
            </button>
          </li>
        ))}
      </ul>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  );
}
