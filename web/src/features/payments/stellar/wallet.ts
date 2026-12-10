"use client";

import { PASSPHRASE, type StellarNetwork } from "@/features/stellar/explorer";

// The payer's or the merchant's own wallet, through Stellar Wallets Kit
// (Freighter, xBull, Albedo, Lobstr, Hana…). Claus never holds a Stellar
// key: every transaction is built by the server with the person's address as
// its source and signed here, in their wallet.
//
// The kit and the SDK are imported inside these functions, so a page pays
// for them only once someone presses a USDC button.

let initialised: StellarNetwork | null = null;

async function kit(network: StellarNetwork) {
  const [{ StellarWalletsKit }, { defaultModules }] = await Promise.all([
    import("@creit.tech/stellar-wallets-kit/sdk"),
    import("@creit.tech/stellar-wallets-kit/modules/utils"),
  ]);
  if (initialised !== network) {
    StellarWalletsKit.init({
      modules: defaultModules(),
      network: PASSPHRASE[network] as never,
    });
    initialised = network;
  }
  return StellarWalletsKit;
}

/** Opens the wallet chooser and returns the address the person picked. */
export async function connectWallet(network: StellarNetwork): Promise<string> {
  const k = await kit(network);
  const { address } = await k.authModal();
  if (!/^G[A-Z2-7]{55}$/.test(address))
    throw new Error("That wallet did not give a Stellar address.");
  return address;
}

/** Asks the wallet to sign exactly the transaction the server built. */
export async function signXdr(
  network: StellarNetwork,
  xdr: string,
  address: string,
): Promise<string> {
  const k = await kit(network);
  const { signedTxXdr } = await k.signTransaction(xdr, {
    networkPassphrase: PASSPHRASE[network],
    address,
  });
  if (!signedTxXdr) throw new Error("The wallet did not sign.");
  return signedTxXdr;
}

/**
 * The hash of a signed transaction, worked out here so that a payer whose
 * submit response was lost can still ask the server to confirm it.
 */
export async function txHash(network: StellarNetwork, signedXdr: string) {
  const { TransactionBuilder } = await import("@stellar/stellar-sdk");
  const bytes = TransactionBuilder.fromXDR(
    signedXdr,
    PASSPHRASE[network],
  ).hash();
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
