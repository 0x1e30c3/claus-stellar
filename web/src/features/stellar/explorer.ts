// Links a person can follow to see a claim for themselves.

export type StellarNetwork = "testnet" | "mainnet";

const base_ = (network: StellarNetwork) =>
  `https://stellar.expert/explorer/${network === "mainnet" ? "public" : "testnet"}`;

export const txUrl = (network: StellarNetwork, hash: string) =>
  `${base_(network)}/tx/${hash}`;

export const contractUrl = (network: StellarNetwork, id: string) =>
  `${base_(network)}/contract/${id}`;

/** A classic asset (`CODE:ISSUER`) on stellar.expert. */
export const assetUrl = (network: StellarNetwork, asset: string) =>
  `${base_(network)}/asset/${asset.replace(":", "-")}`;

export const accountUrl = (network: StellarNetwork, address: string) =>
  `${base_(network)}/account/${address}`;

export const PASSPHRASE: Record<StellarNetwork, string> = {
  testnet: "Test SDF Network ; September 2015",
  mainnet: "Public Global Stellar Network ; September 2015",
};

/** A DEX pair on stellar.expert: each side "XLM" or `CODE-ISSUER`. */
export const marketUrl = (
  network: StellarNetwork,
  base: string,
  counter: string,
) => {
  const side = (a: string) => (a === "native" ? "XLM" : a.replace(":", "-"));
  return `${base_(network)}/market/${side(base)}/${side(counter)}`;
};
