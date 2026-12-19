// The places savings can grow, and what each one is. Pure: no network.
//
// Three kinds, because there are three different promises:
//
// - `blend`: lend USDC in a Blend pool. Borrowers pay interest; the rate is
//   read from the pool's own curve. You can take it back whenever the pool
//   has the cash.
// - `defindex`: deposit USDC in a DeFindex vault, which lends it on through
//   its strategies (Blend, today). You hold the vault's shares; what they are
//   worth is the vault's own total divided by its supply. The rate is not
//   published on chain, so it is *measured* from the share price over time.
// - `bond`: buy an Etherfuse Stablebond (a tokenized government bond) on the
//   Stellar DEX with USDC, and sell it back the same way. It earns the bond's
//   yield as its price rises; what it is worth is what the market would pay
//   for it now, and the issuer's own price is shown beside that. Its issuer
//   can freeze or claw back, and it is not offered to US persons.
//
// Every id, address and asset below was read from the issuer's or protocol's
// own source and probed on chain on 2026-12-11 (docs/HACKATHON.md §11b).

import type { StellarNetwork } from "../stellar/explorer";

export type VenueKind = "blend" | "defindex" | "bond";

export type Venue = {
  /** Stable id used in URLs and the database: never reuse one. */
  id: string;
  kind: VenueKind;
  name: string;
  /**
   * The contract money goes into (pool or vault), or for a bond the asset
   * as `CODE:ISSUER`. `grow_moves.pool` and the snapshots are keyed by it.
   */
  contract: string;
  /** The token deposited: a SAC for blend/defindex, `USDC:ISSUER` for a bond. */
  asset: string;
  /** How it pays, in one plain sentence. */
  earns: string;
  /** What can go wrong, each in one sentence. Shown before anyone signs. */
  risks: string[];
  /** Who may not use it, or null. A bond asks the owner to confirm. */
  restriction: string | null;
};

const BLEND_RISKS = [
  "Blend is a third-party lending protocol; a bad loan the backstop cannot cover is a loss to lenders.",
  "When the pool is fully lent, withdrawals wait until borrowers repay.",
];

const DEFINDEX_RISKS = [
  "DeFindex is a third-party vault that lends your USDC on through its strategies, so it carries their risks as well as its own.",
  "A withdrawal is paid from the vault's idle cash first and then from its strategies; if they cannot pay, it waits.",
  "The rate is measured from the vault's share price over time, not promised.",
];

const BOND_RISKS = [
  "The issuer, Etherfuse, can freeze or claw back these tokens: it is a regulated asset, not cash.",
  "You buy and sell on the Stellar DEX, so the price you get is the market's and can sit below the issuer's.",
  "Not offered to US persons, or in the countries Etherfuse restricts.",
];

const BOND_RESTRICTION =
  "Etherfuse Stablebonds are not offered to US persons or in the countries Etherfuse restricts. Confirm that you may hold them.";

/** The venues each network offers when nothing is configured. */
export const DEFAULT_VENUES: Record<StellarNetwork, Venue[]> = {
  testnet: [
    {
      id: "blend-regional",
      kind: "blend",
      name: "Blend · Regional Starter Pack",
      // A testnet pool whose USDC reserve is Circle's testnet USDC: the same
      // token the pots hold, so a pot can be moved straight in.
      contract: "CAPBMXIQTICKWFPWFDJWMAKBXBPJZUKLNONQH3MLPLLBKQ643CYN5PRW",
      asset: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      earns: "Interest borrowers pay, at the pool's current rate.",
      risks: BLEND_RISKS,
      restriction: null,
    },
    {
      id: "blend-testnet",
      kind: "blend",
      name: "Blend · TestnetV2",
      contract: "CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF",
      // Blend's own test USDC, not Circle's.
      asset: "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU",
      earns: "Interest borrowers pay, at the pool's current rate.",
      risks: BLEND_RISKS,
      restriction: null,
    },
    {
      id: "defindex-usdc",
      kind: "defindex",
      name: "DeFindex · USDC vault",
      // public/testnet.contracts.json `usdc_paltalabs_vault`; its one asset is
      // Blend's test USDC and its strategy lends it in Blend.
      contract: "CBMVK2JK6NTOT2O4HNQAIQFJY232BHKGLIMXDVQVHIIZKDACXDFZDWHN",
      asset: "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU",
      earns:
        "What its strategies earn (lending in Blend), compounded into the share price.",
      risks: DEFINDEX_RISKS,
      restriction: null,
    },
    {
      id: "ustry",
      kind: "bond",
      name: "Etherfuse USTRY · US Treasuries",
      // Etherfuse's sandbox issuer (sand.etherfuse.com stellar.toml).
      contract:
        "USTRY:GC3CW7EDYRTWQ635VDIGY6S4ZUF5L6TQ7AA4MWS7LEQDBLUSZXV7UPS4",
      asset: "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      earns: "US Treasury yield, as the token's price rises.",
      risks: BOND_RISKS,
      restriction: BOND_RESTRICTION,
    },
  ],
  mainnet: [
    {
      id: "blend-fixed",
      kind: "blend",
      name: "Blend · Fixed v2.1",
      // The one pool in Blend's v2.1 reward zone (backstop CCS4AZ5O…OQMJ),
      // with a Circle USDC reserve. The v2 pools are on ice.
      contract: "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO",
      asset: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
      earns: "Interest borrowers pay, at the pool's current rate.",
      risks: BLEND_RISKS,
      restriction: null,
    },
    {
      id: "ustry",
      kind: "bond",
      name: "Etherfuse USTRY · US Treasuries",
      contract:
        "USTRY:GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC",
      asset: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
      earns: "US Treasury yield, as the token's price rises.",
      risks: BOND_RISKS,
      restriction: BOND_RESTRICTION,
    },
    // No DeFindex vault by default on mainnet: the only USDC vaults are
    // third parties' (found through DeFindex's discover API), and choosing
    // one is a decision to make on purpose, in SAVINGS_VENUES.
  ],
};

/** `CODE:ISSUER` → its parts. */
export function classicAsset(id: string): { code: string; issuer: string } {
  const [code, issuer] = id.split(":");
  if (!code || !issuer) throw new Error(`"${id}" is not CODE:ISSUER.`);
  return { code, issuer };
}

/**
 * A rate measured from a price that only rises with earnings (a vault share,
 * a bond token): the simple annualised change between the oldest and newest
 * readings, in basis points. Null until there is a week of readings, because
 * a day's move annualised is noise dressed as a rate.
 */
export function measuredAprBps(
  prices: readonly { day: string; price: bigint }[],
): number | null {
  if (prices.length < 2) return null;
  const sorted = [...prices].sort((a, b) => a.day.localeCompare(b.day));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const days =
    (Date.parse(`${last.day}T00:00:00Z`) -
      Date.parse(`${first.day}T00:00:00Z`)) /
    86_400_000;
  if (days < 7 || first.price <= 0n) return null;
  const changeBps = Number(
    ((last.price - first.price) * 10_000n) / first.price,
  );
  return Math.round((changeBps * 365) / days);
}
