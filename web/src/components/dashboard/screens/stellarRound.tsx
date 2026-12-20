"use client";

import { createContext, type ReactNode, useContext, useState } from "react";
import { connectWallet, signXdr } from "@/features/payments/stellar/wallet";
import type { StellarNetwork } from "@/features/stellar/explorer";
import { trpc } from "@/trpc/react";
import { ClausLoader, ErrorNote } from "./kit";

type WalletContextValue = {
  connectedAddress: string | null;
  setConnectedAddress: (address: string | null) => void;
};

const WalletContext = createContext<WalletContextValue>({
  connectedAddress: null,
  setConnectedAddress: () => {},
});

export function WalletProvider({ children }: { children: ReactNode }) {
  const [connectedAddress, setConnectedAddress] = useState<string | null>(null);
  return (
    <WalletContext.Provider value={{ connectedAddress, setConnectedAddress }}>
      {children}
    </WalletContext.Provider>
  );
}

export function useConnectedWallet() {
  return useContext(WalletContext);
}

// The one road every Stellar write in the dashboard takes: connect the
// wallet, check it is the address the rail is bound to, prepare, sign,
// complete. Shared by the rail's panel and the Grow panel.

export const short = (address: string) =>
  `${address.slice(0, 4)}…${address.slice(-4)}`;

type Done = { hash: string; url: string } | null;

/**
 * Connects the wallet, makes sure it is the address the rail is bound to,
 * and runs prepare → sign → complete.
 */
export async function walletRound(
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

export function useRound(network: StellarNetwork, address: string) {
  const utils = trpc.useUtils();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done>(null);
  /**
   * `anyWallet` lets a wallet other than the rail's sign: a deposit takes
   * only from whoever signs it, so it need not be the owner's own.
   */
  const run = async (
    prepare: (signer: string) => Promise<{ xdr: string }>,
    complete: (signedXdr: string) => Promise<{ hash: string; url: string }>,
    options: { anyWallet?: boolean } = {},
  ): Promise<{ hash: string; url: string } | null> => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const result = (await walletRound(
        network,
        options.anyWallet ? null : address,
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
      return result;
    } catch (cause) {
      setError((cause as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  };
  const feedback = (
    <>
      {busy ? <ClausLoader /> : null}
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
