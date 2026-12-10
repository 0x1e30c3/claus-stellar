"use client";

import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatMinor, toDecimal } from "@/features/invoices/money";
import { connectWallet, signXdr } from "@/features/payments/stellar/wallet";
import { newId } from "@/lib/ids";
import { trpc } from "@/trpc/react";
import { dashButtonPrimary, dashButtonSecondary } from "../styles";
import { Field } from "./InvoicesScreen";
import { ErrorNote } from "./kit";

// Releasing what is owed, to a Stellar address. Two acts, because the money
// sits in claus_router and only the owner's wallet can take it out: the
// release is decided here (through the Guardian, the road the agents take
// too), and then the owner signs the withdrawal it waits for. The attempt
// gets an id when the dialog opens, so a double press is one release.

/** Signs the withdrawal a pending release waits for. Shared with the Stellar panel. */
export function useSignPayout() {
  const utils = trpc.useUtils();
  const status = trpc.stellar.status.useQuery(undefined, { retry: false });
  const prepare = trpc.stellar.preparePayout.useMutation();
  const complete = trpc.stellar.completePayout.useMutation();
  return async (payoutId: string) => {
    const merchant = status.data?.activated?.address;
    const network = status.data?.network;
    if (!merchant || !network)
      throw new Error("Turn on USDC first: your releases are paid from it.");
    const address = await connectWallet(network);
    if (address !== merchant)
      throw new Error("Connect the wallet your USDC payments go to.");
    const { xdr } = await prepare.mutateAsync({ payoutId });
    const signedXdr = await signXdr(network, xdr, address);
    const result = await complete.mutateAsync({ payoutId, signedXdr });
    await Promise.all([
      utils.ledger.invalidate(),
      utils.stellar.invalidate(),
      utils.guardian.overview.invalidate(),
    ]);
    return result;
  };
}

export function ReleaseDialog({
  open,
  onOpenChange,
  payableMinor,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  payableMinor: string;
}) {
  const utils = trpc.useUtils();
  const payable = BigInt(payableMinor);
  const status = trpc.stellar.status.useQuery(undefined, { enabled: open });
  const own = status.data?.activated?.address ?? "";
  const [amount, setAmount] = useState(toDecimal(payable));
  const [destination, setDestination] = useState("");
  const [intentKey, setIntentKey] = useState(() => newId(16));
  const [done, setDone] = useState<{
    status: string;
    payoutId?: string;
    reason: string;
  } | null>(null);
  const [signed, setSigned] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sign = useSignPayout();

  // A fresh attempt each time the dialog is opened, the full balance
  // offered, and the owner's own wallet as the destination.
  useEffect(() => {
    if (!open) return;
    setIntentKey(newId(16));
    setAmount(toDecimal(payable));
    setDone(null);
    setSigned(null);
    setError(null);
  }, [open, payable]);
  useEffect(() => {
    if (open && own && !destination) setDestination(own);
  }, [open, own, destination]);

  const release = trpc.ledger.release.useMutation({
    onSuccess: (proposal) => {
      void utils.ledger.summary.invalidate();
      void utils.ledger.payouts.invalidate();
      void utils.guardian.overview.invalidate();
      setDone({
        status: proposal.status,
        payoutId: proposal.payoutId,
        reason: proposal.reason,
      });
    },
  });

  const signNow = async (payoutId: string) => {
    setSigning(true);
    setError(null);
    try {
      const result = await sign(payoutId);
      setSigned(result.url);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSigning(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Release {formatMinor(payable)}</DialogTitle>
          <DialogDescription>
            What the ledger says you are owed after every split, paid in USDC
            from the contract to a Stellar address.
          </DialogDescription>
        </DialogHeader>

        {!status.data?.activated ? (
          <div className="grid gap-4">
            <p className="text-[15px] leading-relaxed">
              Turn on USDC on the overview first. Releases are paid out of the
              contract by your own wallet.
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                className={dashButtonSecondary}
                onClick={() => onOpenChange(false)}
              >
                Close
              </button>
            </div>
          </div>
        ) : done ? (
          <div className="grid gap-4">
            <p className="text-[15px] leading-relaxed">
              {done.status === "awaiting"
                ? `The Guardian wants you to look at this one first: ${done.reason} It is waiting under “Waiting for you”, and nothing has moved.`
                : signed
                  ? "Sent. The withdrawal is on chain and the ledger has the posting."
                  : "Approved. Sign the withdrawal in your wallet to send it; until then nothing has moved and it waits on the overview."}
            </p>
            {signed ? (
              <a
                className="text-sm underline underline-offset-2"
                href={signed}
                target="_blank"
                rel="noopener noreferrer"
              >
                See it on Stellar
              </a>
            ) : null}
            {error ? <ErrorNote>{error}</ErrorNote> : null}
            <div className="flex justify-end gap-3">
              <button
                type="button"
                className={dashButtonSecondary}
                onClick={() => onOpenChange(false)}
              >
                {signed ? "Done" : "Later"}
              </button>
              {done.payoutId && !signed && done.status !== "awaiting" ? (
                <button
                  type="button"
                  className={dashButtonPrimary}
                  disabled={signing}
                  onClick={() => done.payoutId && signNow(done.payoutId)}
                >
                  {signing ? "Waiting for your wallet…" : "Sign and send"}
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              release.mutate({
                amount,
                destination: destination.trim(),
                intentKey,
              });
            }}
          >
            <Field label="Amount" hint={`Up to ${formatMinor(payable)}`}>
              <Input
                value={amount}
                inputMode="decimal"
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </Field>
            <Field
              label="Stellar address"
              hint={
                destination === own
                  ? "Your own wallet"
                  : "Needs a USDC trustline"
              }
            >
              <Input
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="G…"
                required
              />
            </Field>
            {release.error ? (
              <ErrorNote>{release.error.message}</ErrorNote>
            ) : null}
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
                disabled={release.isPending || payable <= 0n}
              >
                {release.isPending ? "Asking the Guardian…" : "Release"}
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
