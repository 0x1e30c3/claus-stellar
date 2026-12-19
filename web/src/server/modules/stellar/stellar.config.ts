import "server-only";
import { getServerEnv } from "../../../env.server";
import { DEFAULT_VENUES, type Venue } from "../../../features/savings/venues";
import {
  PASSPHRASE,
  type StellarNetwork,
} from "../../../features/stellar/explorer";
import { StellarOffError } from "./stellar.errors";

// Every Stellar value the server needs, resolved once from env with the
// network's defaults. All of it is public: ids and addresses, never a key.

const DEFAULTS: Record<
  StellarNetwork,
  {
    rpc: string;
    horizon: string;
    usdcSac: string;
    usdcIssuer: string;
    reflectorFx: string;
    /** Reflector's external CEX/DEX feed: crypto prices, for Markets. */
    reflectorCex: string;
    /** Blend's pool and the asset it lends; empty means Grow is off. */
    blendPool: string;
    blendAsset: string;
  }
> = {
  testnet: {
    rpc: "https://soroban-testnet.stellar.org",
    horizon: "https://horizon-testnet.stellar.org",
    usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    reflectorFx: "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
    reflectorCex: "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
    // Blend's TestnetV2 pool and the USDC it lends, which is Blend's own
    // test token (USDC:GATALTGT…), not Circle's: the pool has no reserve for
    // Circle's testnet USDC (get_reserve answers MissingValue). Read from
    // blend-utils testnet.contracts.json and probed on 2026-12-11.
    blendPool: "CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF",
    blendAsset: "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU",
  },
  mainnet: {
    // SDF runs no public mainnet RPC: a provider's URL must be set.
    rpc: "",
    horizon: "https://horizon.stellar.org",
    usdcSac: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
    usdcIssuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
    reflectorFx: "CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC",
    reflectorCex: "CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN",
    // Legacy single-pool setting (BLEND_POOL_ID). Savings venues come from
    // features/savings/venues.ts DEFAULT_VENUES.mainnet, read and simulated
    // live on 2026-12-11 (test/savingsLive.test.ts, LIVE_STELLAR=mainnet).
    blendPool: "",
    blendAsset: "",
  },
};

export type StellarConfig = {
  network: StellarNetwork;
  passphrase: string;
  rpcUrl: string;
  horizonUrl: string;
  contractId: string;
  usdcSac: string;
  usdcIssuer: string;
  readAccount: string | null;
  platformAddress: string | null;
  reflectorFx: string;
  reflectorCex: string;
  reflectorMaxAgeSeconds: number;
  /** Legacy single Blend pool (BLEND_POOL_ID); empty when unset. */
  blendPool: string;
  blendAsset: string;
  /** Where savings can grow (features/savings/venues.ts). */
  venues?: Venue[];
};

/**
 * The venues on offer: SAVINGS_VENUES (a JSON array of Venue) when set,
 * else the one pool named by BLEND_POOL_ID/BLEND_ASSET_ID for deployments
 * configured before there were several, else the network's defaults.
 */
function venuesFrom(
  env: ReturnType<typeof getServerEnv>,
  network: StellarNetwork,
): Venue[] {
  if (env.SAVINGS_VENUES) {
    try {
      const parsed = JSON.parse(env.SAVINGS_VENUES) as Venue[];
      if (Array.isArray(parsed)) return parsed;
    } catch {
      throw new StellarOffError("SAVINGS_VENUES is not a JSON array.");
    }
  }
  if (env.BLEND_POOL_ID && env.BLEND_ASSET_ID)
    return [
      {
        id: "blend",
        kind: "blend",
        name: "Blend",
        contract: env.BLEND_POOL_ID,
        asset: env.BLEND_ASSET_ID,
        earns: "Interest borrowers pay, at the pool's current rate.",
        risks: DEFAULT_VENUES.testnet[0].risks,
        restriction: null,
      },
    ];
  return DEFAULT_VENUES[network];
}

/** Null when the rail is not configured — callers say so instead of failing. */
export function stellarConfig(): StellarConfig | null {
  const env = getServerEnv();
  if (!env.CLAUS_ROUTER_CONTRACT_ID) return null;
  const network = env.STELLAR_NETWORK;
  const d = DEFAULTS[network];
  const rpcUrl = env.STELLAR_RPC_URL ?? d.rpc;
  if (!rpcUrl)
    throw new StellarOffError(
      "Set STELLAR_RPC_URL: there is no default Soroban RPC for mainnet.",
    );
  return {
    network,
    passphrase: PASSPHRASE[network],
    rpcUrl,
    horizonUrl: env.STELLAR_HORIZON_URL ?? d.horizon,
    contractId: env.CLAUS_ROUTER_CONTRACT_ID,
    usdcSac: env.STELLAR_USDC_SAC ?? d.usdcSac,
    usdcIssuer: env.STELLAR_USDC_ISSUER ?? d.usdcIssuer,
    readAccount:
      env.STELLAR_READ_ACCOUNT ?? env.STELLAR_PLATFORM_ADDRESS ?? null,
    platformAddress: env.STELLAR_PLATFORM_ADDRESS ?? null,
    reflectorFx: env.REFLECTOR_FX_CONTRACT_ID ?? d.reflectorFx,
    reflectorCex: env.REFLECTOR_CEX_CONTRACT_ID ?? d.reflectorCex,
    // Fiat feeds do not move while the markets are shut, so the default
    // allows a weekend (three days); see the probe notes in docs/HACKATHON.md.
    reflectorMaxAgeSeconds: Number(env.REFLECTOR_MAX_AGE_SECONDS ?? 86_400 * 3),
    blendPool: env.BLEND_POOL_ID ?? d.blendPool,
    blendAsset: env.BLEND_ASSET_ID ?? d.blendAsset,
    venues: venuesFrom(env, network),
  };
}
