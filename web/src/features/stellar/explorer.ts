// Links a person can follow to see a claim for themselves.

export type StellarNetwork = "testnet" | "mainnet";

const base = (network: StellarNetwork) =>
  `https://stellar.expert/explorer/${network === "mainnet" ? "public" : "testnet"}`;

export const txUrl = (network: StellarNetwork, hash: string) =>
  `${base(network)}/tx/${hash}`;

export const contractUrl = (network: StellarNetwork, id: string) =>
  `${base(network)}/contract/${id}`;

export const accountUrl = (network: StellarNetwork, address: string) =>
  `${base(network)}/account/${address}`;

export const PASSPHRASE: Record<StellarNetwork, string> = {
  testnet: "Test SDF Network ; September 2015",
  mainnet: "Public Global Stellar Network ; September 2015",
};
