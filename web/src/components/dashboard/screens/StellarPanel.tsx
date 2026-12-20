"use client";

import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { type ReactNode, useEffect, useState } from "react";
import { DatePicker, type DatePreset } from "@/components/ui/date-picker";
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
import { TestFundsButton } from "@/features/payments/stellar/TestFundsButton";
import { connectWallet, signXdr } from "@/features/payments/stellar/wallet";
import {
  accountUrl,
  contractUrl,
  type StellarNetwork,
  txUrl,
} from "@/features/stellar/explorer";
import { FX_CURRENCIES, type FxCurrency } from "@/features/stellar/fx";
import { SAVINGS_PATH } from "@/lib/auth-routes";
import { trpc } from "@/trpc/react";
import { useSession } from "../../SessionProvider";
import { dashButtonPrimary, dashButtonSecondary } from "../styles";
import { GaianCashOut } from "./GaianCashOut";
import {
  Cell,
  ClausLoader,
  CopyButton,
  EmptyState,
  ErrorNote,
  Ledger,
  Money,
  Panel,
} from "./kit";
import { useSignPayout } from "./ReleaseDialog";
import {
  short,
  useConnectedWallet,
  useRound,
  walletRound,
} from "./stellarRound";

// The merchant's side of the Stellar rail. Turning it on is signing your own
// split rules onto claus_router; from then on a USDC payment is divided by
// the contract the moment it arrives, and this panel shows each pot twice —
// what the chain holds and what the books say — because a balance you cannot
// check against its source is a claim.
//
// Every write is prepare → sign in your wallet → send. Claus holds no key.

const label =
  "text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase";

type ActionKind =
  | "receive"
  | "send"
  | "deposit"
  | "withdraw"
  | "vault"
  | "refund"
  | "bank";

function localIsoOffset(days: number): string {
  const now = new Date();
  const d = new Date(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + days),
  );
  return d.toISOString().slice(0, 10);
}

function actionMeta(
  kind: ActionKind,
  gaianLive: boolean,
): { title: string; description: string; size: "md" | "lg" } {
  switch (kind) {
    case "receive":
      return {
        title: "Receive USDC",
        description:
          "Share your pay link to split and record payments, or your wallet address for direct transfers.",
        size: "md",
      };
    case "send":
      return {
        title: "Send to a Claus account",
        description:
          "Moves USDC inside the contract by @username. A locked pot stays locked.",
        size: "md",
      };
    case "deposit":
      return {
        title: "Deposit into a balance",
        description:
          "Put USDC straight into a balance from your wallet or any other wallet. Not a sale, so it is not split.",
        size: "md",
      };
    case "withdraw":
      return {
        title: "Withdraw to a wallet",
        description:
          "You sign the withdrawal in your own wallet. USDC goes to your wallet or another address you enter.",
        size: "md",
      };
    case "vault":
      return {
        title: "Lock a pot",
        description:
          "The contract keeps a locked pot closed until the date passes or the goal is reached, whichever comes first.",
        size: "md",
      };
    case "refund":
      return {
        title: "Refund a payment",
        description:
          "Returns USDC to the address that paid, drawn back out of the same pots the payment went into.",
        size: "md",
      };
    case "bank":
      return {
        title: gaianLive ? "To a bank or e-wallet" : "To a bank (simulated)",
        description: gaianLive
          ? "Pay a local bank or e-wallet QR code with USDC through Gaian."
          : "Preview a payout quote at Reflector's rate. No money moves and books are not touched.",
        size: "lg",
      };
  }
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
        <Activate network={network} issuer={s.usdcIssuer} />
      )}
    </Panel>
  );
}

function Activate({
  network,
  issuer = null,
  again = false,
}: {
  network: StellarNetwork;
  issuer?: string | null;
  again?: boolean;
}) {
  const utils = trpc.useUtils();
  const summary = trpc.ledger.summary.useQuery(undefined, { retry: false });
  const prepare = trpc.stellar.prepareActivation.useMutation();
  const complete = trpc.stellar.completeActivation.useMutation();
  const { connectedAddress, setConnectedAddress } = useConnectedWallet();
  const [connecting, setConnecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeRules = (summary.data?.rules ?? []).filter(
    (r) => r.state === "active",
  );
  const hasRules = again || activeRules.length > 0;

  const connect = async () => {
    setConnecting(true);
    setError(null);
    try {
      const address = await connectWallet(network);
      setConnectedAddress(address);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setConnecting(false);
    }
  };

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      if (connectedAddress) {
        const { xdr } = await prepare.mutateAsync({
          address: connectedAddress,
        });
        const signed = await signXdr(network, xdr, connectedAddress);
        await complete.mutateAsync({ signedXdr: signed });
      } else {
        await walletRound(
          network,
          null,
          (address) => prepare.mutateAsync({ address }),
          (signedXdr) => complete.mutateAsync({ signedXdr }),
        );
      }
      await utils.stellar.invalidate();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const button = (
    <button
      type="button"
      className={again ? dashButtonSecondary : dashButtonPrimary}
      disabled={busy || !hasRules}
      onClick={go}
    >
      {busy
        ? "Waiting for your wallet…"
        : again
          ? "Sign the current rules"
          : "Turn on USDC"}
    </button>
  );

  if (again)
    return (
      <div className="grid gap-3 p-5">
        <div>{button}</div>
        {busy ? <ClausLoader label="Signing updated split rules…" /> : null}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </div>
    );

  // Four things have to be true before the one signature, and the first
  // three happen in the wallet, not here. Said as steps, in order, so a
  // refusal from the server ("fund it first", "add a trustline") reads as
  // a step skipped rather than as something broken.
  const testnet = network === "testnet";
  return (
    <div className="grid gap-5 p-5">
      <p className="max-w-2xl text-sm leading-6 text-(--dash-ash)">
        Once this is on, everyone who pays you gets a{" "}
        <strong className="text-(--dash-fg)">Pay with USDC</strong> button, and
        the contract sets tax and pots aside before the money reaches you. It
        takes about two minutes, in your own wallet.
      </p>
      <ol className="grid gap-px border border-(--dash-line-solid) bg-(--dash-line-solid)">
        <Step n={1} title="Connect a Stellar wallet">
          <p>
            Install{" "}
            <a
              href="https://www.freighter.app"
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4"
            >
              Freighter
            </a>
            , xBull or Lobstr.
            {testnet ? " Switch it to Testnet in its settings." : ""}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={connect}
              disabled={connecting || busy}
              className={dashButtonSecondary}
            >
              {connecting
                ? "Connecting…"
                : connectedAddress
                  ? "Switch wallet"
                  : "Connect wallet"}
            </button>
            {connectedAddress ? (
              <span className="font-mono text-xs text-(--dash-fg)">
                Connected: {short(connectedAddress)}
              </span>
            ) : null}
          </div>
        </Step>
        <Step
          n={2}
          title={testnet ? "Get test XLM & test USDC" : "Hold a little XLM"}
        >
          {testnet ? (
            <div className="grid gap-2">
              <p>
                A new account needs XLM for fees and a USDC trustline. Use the
                button below to do both in one go (or use{" "}
                <strong className="text-(--dash-fg)">
                  Fund with Friendbot
                </strong>{" "}
                in Freighter on Testnet):
              </p>
              <TestFundsButton network={network} />
            </div>
          ) : (
            "Every Stellar account keeps a small XLM reserve, and pays its fees in XLM."
          )}
        </Step>
        <Step n={3} title="Verify USDC trustline">
          {testnet
            ? "Already done if you clicked Get test USDC above. Otherwise add "
            : "Add "}
          USDC as an asset in your wallet: code <code>USDC</code>
          {issuer ? (
            <>
              , issuer <code title={issuer}>{short(issuer)}</code>{" "}
              <CopyButton value={issuer} label="Copy issuer" />
            </>
          ) : null}
          .
        </Step>
        <Step n={4} title="Set split rules & turn on USDC">
          <span className="block">
            {hasRules ? (
              <>
                <strong className="text-(--dash-fg)">
                  {activeRules.length} split rule
                  {activeRules.length === 1 ? "" : "s"} active
                </strong>{" "}
                — your wallet will sign these rules onto the contract (nothing
                is paid).
              </>
            ) : (
              <>
                Add at least one rule (for example Tax or a Pot) in{" "}
                <a
                  href="#split-rules"
                  className="font-medium text-(--dash-fg) underline underline-offset-4"
                >
                  How money is divided
                </a>{" "}
                below first.
              </>
            )}
          </span>
          <span className="mt-3 block">{button}</span>
        </Step>
      </ol>
      {busy ? <ClausLoader label="Activating USDC on Stellar…" /> : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  );
}

function Step({
  n,
  title,
  children,
}: {
  n: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="grid grid-cols-[2rem_1fr] gap-3 bg-(--dash-surface) p-4">
      <span
        className="flex size-7 items-center justify-center rounded-full border border-(--dash-line-strong) text-xs font-medium tabular-nums"
        aria-hidden="true"
      >
        {n}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <div className="mt-1 text-sm leading-6 text-(--dash-ash)">
          {children}
        </div>
      </div>
    </li>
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
          {b.wallet ? (
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-(--dash-line) bg-(--dash-bg) px-5 py-3.5 text-sm">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <div>
                  <span className="text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase">
                    Wallet USDC
                  </span>
                  <p className="mt-0.5 text-base font-medium tabular-nums">
                    <Money minor={b.wallet.usdcMinor} />
                  </p>
                </div>
                <div>
                  <span className="text-[11px] font-semibold tracking-[0.14em] text-(--dash-ash) uppercase">
                    Wallet XLM (fees)
                  </span>
                  <p className="mt-0.5 text-base font-medium tabular-nums">
                    {Number(b.wallet.xlm).toLocaleString("en-US", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{" "}
                    XLM
                  </p>
                </div>
              </div>
              <p className="max-w-md text-xs leading-5 text-(--dash-ash)">
                Held in your wallet — use{" "}
                <strong className="text-(--dash-fg)">Deposit</strong> below to
                move USDC into a pot, or pay an invoice/link directly.
              </p>
            </div>
          ) : null}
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
          <p className="border-t border-(--dash-line) px-5 py-3 text-sm">
            Put money to work in{" "}
            <Link href={SAVINGS_PATH} className="underline underline-offset-4">
              Savings
            </Link>
            : a lending pool, a vault or a Treasury bond, in your own name.
          </p>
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
  const [open, setOpen] = useState<ActionKind | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const openAction = (which: ActionKind) => {
    setActionBusy(false);
    setOpen(which);
  };
  const closeAction = () => {
    if (actionBusy) return;
    setOpen(null);
  };
  const hasPots = pots.some((p) => p.target.startsWith("pos:"));
  // Live through Gaian when this deployment holds Gaian's keys; otherwise the
  // simulated form stays, and says it is simulated.
  const gaian = trpc.gaian.verification.useQuery(undefined, {
    staleTime: 60_000,
  });
  const gaianLive = Boolean(gaian.data?.available);
  const meta = open ? actionMeta(open, gaianLive) : null;
  return (
    <div className="grid gap-4 border-t border-(--dash-line) p-5">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={dashButtonSecondary}
          onClick={() => openAction("receive")}
        >
          Receive
        </button>
        <button
          type="button"
          className={dashButtonSecondary}
          onClick={() => openAction("send")}
        >
          Send
        </button>
        <button
          type="button"
          className={dashButtonSecondary}
          onClick={() => openAction("deposit")}
        >
          Deposit
        </button>
        <button
          type="button"
          className={dashButtonSecondary}
          onClick={() => openAction("withdraw")}
        >
          Withdraw
        </button>
        {hasPots ? (
          <button
            type="button"
            className={dashButtonSecondary}
            onClick={() => openAction("vault")}
          >
            Lock a pot
          </button>
        ) : null}
        <button
          type="button"
          className={dashButtonSecondary}
          onClick={() => openAction("refund")}
        >
          Refund a payment
        </button>
        <button
          type="button"
          className={dashButtonSecondary}
          onClick={() => openAction("bank")}
        >
          {gaianLive ? "To a bank or e-wallet" : "To a bank (simulated)"}
        </button>
      </div>
      <Dialog
        open={open !== null}
        onOpenChange={(next) => {
          if (!next && !actionBusy) setOpen(null);
        }}
      >
        <DialogContent size={meta?.size ?? "md"} showCloseButton={!actionBusy}>
          {meta ? (
            <DialogHeader>
              <DialogTitle>{meta.title}</DialogTitle>
              <DialogDescription>{meta.description}</DialogDescription>
            </DialogHeader>
          ) : null}
          {open === "receive" ? <Receive address={address} /> : null}
          {open === "send" ? (
            <Send
              network={network}
              address={address}
              pots={pots}
              onBusyChange={setActionBusy}
              onClose={closeAction}
            />
          ) : null}
          {open === "deposit" ? (
            <Deposit
              network={network}
              address={address}
              pots={pots}
              onBusyChange={setActionBusy}
              onClose={closeAction}
            />
          ) : null}
          {open === "withdraw" ? (
            <Withdraw
              network={network}
              address={address}
              pots={pots}
              onBusyChange={setActionBusy}
              onClose={closeAction}
            />
          ) : null}
          {open === "vault" ? (
            <Vault
              network={network}
              address={address}
              pots={pots.filter((p) => p.target.startsWith("pos:"))}
              onBusyChange={setActionBusy}
              onClose={closeAction}
            />
          ) : null}
          {open === "refund" ? (
            <Refund
              network={network}
              address={address}
              onBusyChange={setActionBusy}
              onClose={closeAction}
            />
          ) : null}
          {open === "bank" ? (
            gaianLive ? (
              <GaianCashOut
                network={network}
                address={address}
                pots={pots}
                sandbox={gaian.data?.available ? gaian.data.sandbox : false}
                onBusyChange={setActionBusy}
              />
            ) : (
              <ToBank pots={pots} onClose={closeAction} />
            )
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Two ways to be paid, and they are not the same promise: the pay link is
 * split and recorded, while USDC sent straight to the wallet address lands
 * in the wallet, outside the pots and the books. The screen says which.
 */
function Receive({ address }: { address: string }) {
  const { username } = useSession();
  const [way, setWay] = useState<"link" | "address">("link");
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const link = username ? `${origin}/pay/${username}` : null;
  const value = way === "link" && link ? link : address;
  const tab = (which: typeof way, name: string) => (
    <button
      type="button"
      aria-pressed={way === which}
      className={way === which ? dashButtonPrimary : dashButtonSecondary}
      onClick={() => setWay(which)}
    >
      {name}
    </button>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)] sm:items-start">
      <div className="aspect-square w-full max-w-48 rounded-(--dash-radius-sm) bg-[#fff] p-3">
        <QRCodeSVG
          value={value}
          size={192}
          fgColor="#0D0C14"
          bgColor="#FFFFFF"
          className="size-full"
          title={way === "link" ? "Your pay link" : "Your Stellar address"}
        />
      </div>
      <div className="grid min-w-0 gap-3">
        <div className="flex flex-wrap gap-2">
          {link ? tab("link", "Pay link") : null}
          {tab("address", "Wallet address")}
        </div>
        <p className="break-all font-mono text-sm">{value}</p>
        <div>
          <CopyButton value={value} />
        </div>
        <p className="text-sm text-(--dash-ash)">
          {way === "link" && link
            ? "Anyone can pay you here from any Stellar wallet. The payment is split by your rules the moment it arrives and lands in your books with a receipt. Another Claus account can also send to you by your @username."
            : "Your own wallet's address. USDC sent here lands in your wallet, not in your pots, and the books do not see it. To put it to work, use Deposit. The sender needs a USDC trustline on their side too."}
        </p>
      </div>
    </div>
  );
}

/**
 * Part of a balance to another account by @username. The address comes from
 * the recipient's own activation on the server; nothing typed here becomes an
 * address. The money never leaves the contract.
 */
function Send({
  network,
  address,
  pots,
  onBusyChange,
  onClose,
}: {
  network: StellarNetwork;
  address: string;
  pots: { target: string; label: string; chainMinor: string }[];
  onBusyChange?: (busy: boolean) => void;
  onClose?: () => void;
}) {
  const choices = pots.filter((p) => p.target !== "platform_fee");
  const [target, setTarget] = useState(
    choices.find((p) => p.target === "merchant_payable")?.target ??
      choices[0]?.target ??
      "merchant_payable",
  );
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const prepare = trpc.stellar.prepareSend.useMutation();
  const complete = trpc.stellar.completeSend.useMutation();
  const { busy, run, feedback } = useRound(network, address);
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  const username = to.trim().replace(/^@/, "");
  const chosenPot = choices.find((p) => p.target === target);
  const maxMinor = chosenPot ? BigInt(chosenPot.chainMinor) : 0n;
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          () => prepare.mutateAsync({ username, target, amount }),
          (signedXdr) => complete.mutateAsync({ signedXdr, username }),
        ).then((ok) => {
          if (ok) setAmount("");
        });
      }}
    >
      <p className="text-sm text-(--dash-ash)">
        It arrives in their balance the moment you sign, with no withdrawal and
        no trustline on their side. A locked pot stays locked.
      </p>
      <label className="grid gap-1.5 text-sm">
        <span className={label}>To</span>
        <Input
          value={to}
          placeholder="@username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          disabled={busy}
          onChange={(e) => setTo(e.target.value)}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5 text-sm">
          <span id="stellar-send-from-label" className={label}>
            From
          </span>
          <OptionSelect
            aria-labelledby="stellar-send-from-label"
            value={target}
            onValueChange={setTarget}
            disabled={busy}
            options={choices.map((p) => ({
              value: p.target,
              label: p.label,
              hint: `${formatMinor(BigInt(p.chainMinor), "USD")} available`,
            }))}
          />
        </div>
        <div className="grid gap-1.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="stellar-send-amount" className={label}>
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
            id="stellar-send-amount"
            value={amount}
            inputMode="decimal"
            placeholder="10.00"
            className="tabular-nums"
            disabled={busy}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
      </div>
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-2">
          {onClose ? (
            <button
              type="button"
              className={dashButtonSecondary}
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
          ) : null}
          <button
            type="submit"
            className={dashButtonPrimary}
            disabled={busy || !username || !amount.trim()}
          >
            {busy
              ? "Waiting for your wallet…"
              : username
                ? `Sign and send to @${username}`
                : "Sign and send"}
          </button>
        </div>
        {feedback}
      </div>
    </form>
  );
}

function Deposit({
  network,
  address,
  pots,
  onBusyChange,
  onClose,
}: {
  network: StellarNetwork;
  address: string;
  pots: { target: string; label: string; chainMinor?: string }[];
  onBusyChange?: (busy: boolean) => void;
  onClose?: () => void;
}) {
  const choices = pots.filter((p) => p.target !== "platform_fee");
  const [target, setTarget] = useState(
    choices.find((p) => p.target.startsWith("pos:"))?.target ??
      "merchant_payable",
  );
  const [amount, setAmount] = useState("");
  const prepare = trpc.stellar.prepareDeposit.useMutation();
  const complete = trpc.stellar.completeDeposit.useMutation();
  const { busy, run, feedback } = useRound(network, address);
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          (from) => prepare.mutateAsync({ target, amount, from }),
          (signedXdr) => complete.mutateAsync({ signedXdr }),
          { anyWallet: true },
        ).then((ok) => {
          if (ok) setAmount("");
        });
      }}
    >
      <p className="text-sm text-(--dash-ash)">
        Sign with your own wallet, {short(address)}, or connect any other
        wallet, a second one of yours or a friend topping up your savings. Only
        the wallet that signs pays.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5 text-sm">
          <span id="stellar-deposit-into-label" className={label}>
            Into
          </span>
          <OptionSelect
            aria-labelledby="stellar-deposit-into-label"
            value={target}
            onValueChange={setTarget}
            disabled={busy}
            options={choices.map((p) => ({
              value: p.target,
              label: p.label,
              hint: p.chainMinor
                ? `${formatMinor(BigInt(p.chainMinor), "USD")} currently`
                : undefined,
            }))}
          />
        </div>
        <label className="grid gap-1.5 text-sm">
          <span className={label}>Amount (USDC)</span>
          <Input
            value={amount}
            inputMode="decimal"
            placeholder="50.00"
            className="tabular-nums"
            disabled={busy}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
      </div>
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-2">
          {onClose ? (
            <button
              type="button"
              className={dashButtonSecondary}
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
          ) : null}
          <button
            type="submit"
            className={dashButtonPrimary}
            disabled={busy || !amount.trim()}
          >
            {busy ? "Waiting for the wallet…" : "Connect a wallet and deposit"}
          </button>
        </div>
        {feedback}
      </div>
    </form>
  );
}

function Withdraw({
  network,
  address,
  pots,
  onBusyChange,
  onClose,
}: {
  network: StellarNetwork;
  address: string;
  pots: { target: string; label: string; chainMinor: string }[];
  onBusyChange?: (busy: boolean) => void;
  onClose?: () => void;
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
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  const chosenPot = choices.find((p) => p.target === target);
  const maxMinor = chosenPot ? BigInt(chosenPot.chainMinor) : 0n;
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          () =>
            prepare.mutateAsync({ target, amount, to: to.trim() || undefined }),
          (signedXdr) => complete.mutateAsync({ signedXdr }),
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5 text-sm">
          <span id="stellar-withdraw-from-label" className={label}>
            From
          </span>
          <OptionSelect
            aria-labelledby="stellar-withdraw-from-label"
            value={target}
            onValueChange={setTarget}
            disabled={busy}
            options={choices.map((p) => ({
              value: p.target,
              label: p.label,
              hint: `${formatMinor(BigInt(p.chainMinor), "USD")} available`,
            }))}
          />
        </div>
        <div className="grid gap-1.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="stellar-withdraw-amount" className={label}>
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
            id="stellar-withdraw-amount"
            value={amount}
            inputMode="decimal"
            placeholder="25.00"
            className="tabular-nums"
            disabled={busy}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
      </div>
      <label className="grid gap-1.5 text-sm">
        <span className={label}>To (optional)</span>
        <Input
          value={to}
          placeholder={`Your wallet, ${short(address)}`}
          disabled={busy}
          onChange={(e) => setTo(e.target.value)}
        />
      </label>
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-2">
          {onClose ? (
            <button
              type="button"
              className={dashButtonSecondary}
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
          ) : null}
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
  onBusyChange,
  onClose,
}: {
  network: StellarNetwork;
  address: string;
  pots: { target: string; label: string; chainMinor?: string }[];
  onBusyChange?: (busy: boolean) => void;
  onClose?: () => void;
}) {
  const [pot, setPot] = useState(pots[0]?.target ?? "");
  const [until, setUntil] = useState("");
  const [goal, setGoal] = useState("");
  const prepare = trpc.stellar.prepareVault.useMutation();
  const complete = trpc.stellar.completeVault.useMutation();
  const { busy, run, feedback } = useRound(network, address);
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  const today = localIsoOffset(0);
  const lockPresets: DatePreset[] = [
    { label: "30 days", value: localIsoOffset(30) },
    { label: "90 days", value: localIsoOffset(90) },
    { label: "1 year", value: localIsoOffset(365) },
  ];
  return (
    <form
      className="grid gap-4"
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
      <p className="text-sm text-(--dash-ash)">
        While it is locked you can only make it stricter: a later date, a higher
        goal. Nobody can open it early, you included.
      </p>
      <div className="grid gap-1.5 text-sm">
        <span id="stellar-vault-pot-label" className={label}>
          Pot
        </span>
        <OptionSelect
          aria-labelledby="stellar-vault-pot-label"
          value={pot}
          onValueChange={setPot}
          disabled={busy}
          options={pots.map((p) => ({
            value: p.target,
            label: p.label,
            hint: p.chainMinor
              ? `${formatMinor(BigInt(p.chainMinor), "USD")} currently`
              : undefined,
          }))}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5 text-sm">
          <span id="stellar-vault-until-label" className={label}>
            Locked until
          </span>
          <DatePicker
            aria-labelledby="stellar-vault-until-label"
            value={until}
            min={today}
            clearable
            presets={lockPresets}
            disabled={busy}
            placeholder="Pick a date"
            onChange={setUntil}
          />
        </div>
        <label className="grid gap-1.5 text-sm">
          <span className={label}>Or until it holds (USDC)</span>
          <Input
            value={goal}
            inputMode="decimal"
            placeholder="500.00"
            className="tabular-nums"
            disabled={busy}
            onChange={(e) => setGoal(e.target.value)}
          />
        </label>
      </div>
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-2">
          {onClose ? (
            <button
              type="button"
              className={dashButtonSecondary}
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
          ) : null}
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
  onBusyChange,
  onClose,
}: {
  network: StellarNetwork;
  address: string;
  onBusyChange?: (busy: boolean) => void;
  onClose?: () => void;
}) {
  const list = trpc.stellar.refundable.useQuery();
  const [paymentId, setPaymentId] = useState("");
  const [amount, setAmount] = useState("");
  const prepare = trpc.stellar.prepareRefund.useMutation();
  const complete = trpc.stellar.completeRefund.useMutation();
  const { busy, run, feedback } = useRound(network, address);
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  const rows = list.data ?? [];
  const chosen = paymentId || rows[0]?.paymentId || "";
  const chosenRow = rows.find((r) => r.paymentId === chosen);
  if (list.data && rows.length === 0)
    return (
      <div className="grid gap-4">
        <p className="text-sm text-(--dash-ash)">
          No USDC payment to refund yet.
        </p>
        {onClose ? (
          <div>
            <button
              type="button"
              className={dashButtonSecondary}
              onClick={onClose}
            >
              Close
            </button>
          </div>
        ) : null}
      </div>
    );
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          () => prepare.mutateAsync({ paymentId: chosen, amount }),
          (signedXdr) => complete.mutateAsync({ signedXdr }),
        );
      }}
    >
      <p className="text-sm text-(--dash-ash)">
        Tax set aside on a sale that was undone comes back out of the same pots
        too.
      </p>
      <div className="grid gap-1.5 text-sm">
        <span id="stellar-refund-payment-label" className={label}>
          Payment
        </span>
        <OptionSelect
          aria-labelledby="stellar-refund-payment-label"
          value={chosen}
          onValueChange={setPaymentId}
          disabled={busy || rows.length === 0}
          placeholder="Loading payments…"
          options={rows.map((r) => ({
            value: r.paymentId,
            label: r.paymentId,
            hint: `${formatMinor(BigInt(r.capturedMinor), "USD")} captured`,
          }))}
        />
      </div>
      <div className="grid gap-1.5 text-sm">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="stellar-refund-amount" className={label}>
            Amount (USDC)
          </label>
          {chosenRow ? (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setAmount(toDecimal(BigInt(chosenRow.capturedMinor)))
              }
              className="text-xs font-medium text-(--dash-ash) underline-offset-2 tabular-nums transition-colors hover:text-(--dash-fg) hover:underline disabled:opacity-40"
            >
              Max {formatMinor(BigInt(chosenRow.capturedMinor), "USD")}
            </button>
          ) : null}
        </div>
        <Input
          id="stellar-refund-amount"
          value={amount}
          inputMode="decimal"
          placeholder="10.00"
          className="tabular-nums"
          disabled={busy}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-2">
          {onClose ? (
            <button
              type="button"
              className={dashButtonSecondary}
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
          ) : null}
          <button
            type="submit"
            className={dashButtonPrimary}
            disabled={busy || !chosen || !amount.trim()}
          >
            {busy ? "Waiting for your wallet…" : "Sign and refund"}
          </button>
        </div>
        {chosenRow?.hash ? (
          <a
            className="text-sm underline underline-offset-2"
            href={txUrl(network, chosenRow.hash)}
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
 * Withdraw to a bank through Gaian — simulated. The live Gaian path is not
 * built yet (docs/GAIAN.md), so this quotes at Reflector's rate and records the
 * request, and says plainly that no money moved.
 */
function ToBank({
  pots,
  onClose,
}: {
  pots: { target: string; label: string; chainMinor: string }[];
  onClose?: () => void;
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
  const chosenPot = choices.find((p) => p.target === target);
  const maxMinor = chosenPot ? BigInt(chosenPot.chainMinor) : 0n;
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        send.mutate({ target, amount, currency, bank });
      }}
    >
      <p className="text-sm">
        <strong>Simulated.</strong> Claus is not connected to Gaian&rsquo;s live
        API yet, so this shows the quote at Reflector&rsquo;s rate and records
        the request. No money moves and the books are not touched.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5 text-sm">
          <span id="stellar-bank-from-label" className={label}>
            From
          </span>
          <OptionSelect
            aria-labelledby="stellar-bank-from-label"
            value={target}
            onValueChange={setTarget}
            options={choices.map((p) => ({
              value: p.target,
              label: p.label,
              hint: `${formatMinor(BigInt(p.chainMinor), "USD")} available`,
            }))}
          />
        </div>
        <div className="grid gap-1.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="stellar-bank-amount" className={label}>
              Amount (USDC)
            </label>
            {maxMinor > 0n ? (
              <button
                type="button"
                onClick={() => {
                  const maxStr = toDecimal(maxMinor);
                  setAmount(maxStr);
                  quote.mutate({ amount: maxStr, currency });
                }}
                className="text-xs font-medium text-(--dash-ash) underline-offset-2 tabular-nums transition-colors hover:text-(--dash-fg) hover:underline"
              >
                Max {formatMinor(maxMinor, "USD")}
              </button>
            ) : null}
          </div>
          <Input
            id="stellar-bank-amount"
            value={amount}
            inputMode="decimal"
            placeholder="100.00"
            className="tabular-nums"
            onChange={(e) => setAmount(e.target.value)}
            onBlur={() =>
              amount.trim() && quote.mutate({ amount: amount.trim(), currency })
            }
          />
        </div>
        <div className="grid gap-1.5 text-sm">
          <span id="stellar-bank-currency-label" className={label}>
            Paid out in
          </span>
          <OptionSelect
            aria-labelledby="stellar-bank-currency-label"
            value={currency}
            onValueChange={(next) => {
              setCurrency(next);
              if (amount.trim())
                quote.mutate({ amount: amount.trim(), currency: next });
            }}
            options={[
              { value: "USD", label: "USD" },
              ...FX_CURRENCIES.map((code) => ({ value: code, label: code })),
            ]}
          />
        </div>
        <label className="grid gap-1.5 text-sm">
          <span className={label}>Bank account</span>
          <Input
            value={bank}
            placeholder="BBVA ···· 4821"
            onChange={(e) => setBank(e.target.value)}
          />
        </label>
      </div>
      <div className="grid gap-2">
        {quote.data ? (
          <p className="text-sm text-(--dash-ash)">
            The bank would receive{" "}
            <span className="font-medium text-(--dash-fg) tabular-nums">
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
        <div className="flex flex-wrap gap-2">
          {onClose ? (
            <button
              type="button"
              className={dashButtonSecondary}
              onClick={onClose}
            >
              Close
            </button>
          ) : null}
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
