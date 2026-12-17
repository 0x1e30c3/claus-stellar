import "server-only";

import { z } from "zod";

const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optionalString = z.preprocess(
  emptyToUndefined,
  z.string().trim().min(1).optional(),
);

/**
 * A fixed set of values, read from an environment variable.
 *
 * It has to forgive the same things `optionalString` forgives, because the
 * variable is typed into a hosting dashboard by a person: a value left
 * empty arrives as `""` rather than as absent, and one pasted with a space
 * or a capital arrives as written. Zod's enum refuses all three, and the
 * refusal is a thrown error inside `getServerEnv()` — which every request
 * that reads any setting calls. One empty box in a dashboard took the whole
 * API down with a 500 once; the variable was not even one in use.
 */
const enumVar = <const T extends readonly [string, ...string[]]>(values: T) =>
  // `.optional()` has to sit *inside* the preprocess: a `.default()` or an
  // `.optional()` wrapped around it only fires when the key is absent, not
  // when the cleaning step turned a present-but-empty value into undefined.
  z.preprocess((value) => {
    if (typeof value !== "string") return value;
    const one = value.trim().toLowerCase();
    return one === "" ? undefined : one;
  }, z.enum(values).optional());
export const serverEnvSchema = z.object({
  NODE_ENV: enumVar(["development", "test", "production"]).transform(
    (value) => value ?? "development",
  ),
  DATABASE_URL: optionalString,
  CRON_SECRET: optionalString,
  /** Signs the public demo's cookie; falls back to CRON_SECRET. */
  DEMO_SECRET: optionalString,
  PRIVY_APP_ID: optionalString,
  PRIVY_APP_SECRET: optionalString,
  RESEND_API_KEY: optionalString,
  /**
   * Upstash Redis for rate limits shared across serverless instances. The
   * Vercel integration sets the KV_* pair; Upstash's own names also work.
   * Without either, limits are counted in this process's memory.
   */
  KV_REST_API_URL: optionalString,
  KV_REST_API_TOKEN: optionalString,
  UPSTASH_REDIS_REST_URL: optionalString,
  UPSTASH_REDIS_REST_TOKEN: optionalString,
  /** The bot that carries approvals. Without it, Telegram is simply off. */
  TELEGRAM_BOT_TOKEN: optionalString,
  /** Sent back by Telegram as X-Telegram-Bot-Api-Secret-Token. */
  TELEGRAM_WEBHOOK_SECRET: optionalString,
  EMAIL_FROM: optionalString,
  APP_URL: optionalString,
  // Without it the agents are switched off; the rail works regardless.
  ANTHROPIC_API_KEY: optionalString,
  /**
   * Which way the agents reach Claude. Left unset it follows the key: an
   * `ANTHROPIC_API_KEY` means the first-party API. Set it to "bedrock" to go
   * through Amazon Bedrock instead, which needs a region below and leaves
   * credentials to the ordinary AWS chain (env vars, profile, or an IAM role
   * with no environment variable at all).
   */
  ANTHROPIC_BACKEND: enumVar(["api", "bedrock"]),
  BEDROCK_AWS_REGION: optionalString,
  /**
   * The exact id to ask Bedrock for. Leave unset in us-east-1; elsewhere set
   * the inference profile, e.g. "au.anthropic.claude-opus-5-5" in Sydney.
   */
  BEDROCK_MODEL_ID: optionalString,
  AWS_REGION: optionalString,
  // ── Stellar rail ─────────────────────────────────────────────────────────
  // Testnet unless deliberately pointed at mainnet. Every value here is
  // public (ids and addresses); the server holds no Stellar secret.
  STELLAR_NETWORK: enumVar(["testnet", "mainnet"]).transform(
    (value) => value ?? "testnet",
  ),
  /** Defaults to SDF's RPC for the network. */
  STELLAR_RPC_URL: optionalString,
  /** Defaults to SDF's Horizon for the network. */
  STELLAR_HORIZON_URL: optionalString,
  /** The deployed claus_router. Without it the Stellar rail is off and says so. */
  CLAUS_ROUTER_CONTRACT_ID: optionalString,
  /** Circle USDC's Stellar Asset Contract; defaults per network. */
  STELLAR_USDC_SAC: optionalString,
  /** Circle USDC's issuer; defaults per network. */
  STELLAR_USDC_ISSUER: optionalString,
  /** Any funded G-address, used only as the source of read-only simulations. */
  STELLAR_READ_ACCOUNT: optionalString,
  /** The platform's own address: escrow dispute resolver and fee receiver. */
  STELLAR_PLATFORM_ADDRESS: optionalString,
  /** Reflector's fiat (FX) feed; defaults per network. */
  REFLECTOR_FX_CONTRACT_ID: optionalString,
  /** Reflector's external CEX/DEX feed (crypto, for Markets); defaults per network. */
  REFLECTOR_CEX_CONTRACT_ID: optionalString,
  /** How old a Reflector price may be before it is refused, in seconds. */
  REFLECTOR_MAX_AGE_SECONDS: optionalString,
  // Blend lending pool where savings can grow, and the asset it lends.
  // Testnet defaults to Blend's own TestnetV2 pool and its test USDC.
  BLEND_POOL_ID: optionalString,
  BLEND_ASSET_ID: optionalString,
  SAVINGS_VENUES: optionalString,
  /** Trustless Work's API; defaults to the dev (testnet) host. */
  TRUSTLESS_WORK_API_URL: optionalString,
  /** Without it escrow checkout is off. Server-only: never NEXT_PUBLIC. */
  TRUSTLESS_WORK_API_KEY: optionalString,
  /** Gaian's API; defaults to the sandbox. */
  GAIAN_API_URL: optionalString,
  GAIAN_API_KEY: optionalString,
  GAIAN_API_SECRET: optionalString,
  /** The secret Gaian gave the webhook endpoint; without it deliveries are refused. */
  GAIAN_WEBHOOK_SECRET: optionalString,
  /**
   * The one address every Stellar order pays into, once it is known. When
   * set, an order naming any other deposit address is refused before signing.
   */
  GAIAN_STELLAR_DEPOSIT: optionalString,
  /**
   * Governs the fallback only: without Gaian keys, Withdraw shows the
   * simulated cash-out. With keys, the live QR flow is offered instead.
   */
  GAIAN_MODE: enumVar(["live", "simulated"]).transform(
    (value) => value ?? "simulated",
  ),
});

export function getServerEnv() {
  return serverEnvSchema.parse({
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    CRON_SECRET: process.env.CRON_SECRET,
    DEMO_SECRET: process.env.DEMO_SECRET,
    PRIVY_APP_ID: process.env.PRIVY_APP_ID,
    PRIVY_APP_SECRET: process.env.PRIVY_APP_SECRET,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    KV_REST_API_URL: process.env.KV_REST_API_URL,
    KV_REST_API_TOKEN: process.env.KV_REST_API_TOKEN,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
    TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
    TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET,
    EMAIL_FROM: process.env.EMAIL_FROM,
    APP_URL: process.env.APP_URL,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    ANTHROPIC_BACKEND: process.env.ANTHROPIC_BACKEND,
    BEDROCK_AWS_REGION: process.env.BEDROCK_AWS_REGION,
    BEDROCK_MODEL_ID: process.env.BEDROCK_MODEL_ID,
    AWS_REGION: process.env.AWS_REGION,
    STELLAR_NETWORK: process.env.STELLAR_NETWORK,
    STELLAR_RPC_URL: process.env.STELLAR_RPC_URL,
    STELLAR_HORIZON_URL: process.env.STELLAR_HORIZON_URL,
    CLAUS_ROUTER_CONTRACT_ID: process.env.CLAUS_ROUTER_CONTRACT_ID,
    STELLAR_USDC_SAC: process.env.STELLAR_USDC_SAC,
    STELLAR_USDC_ISSUER: process.env.STELLAR_USDC_ISSUER,
    STELLAR_READ_ACCOUNT: process.env.STELLAR_READ_ACCOUNT,
    STELLAR_PLATFORM_ADDRESS: process.env.STELLAR_PLATFORM_ADDRESS,
    REFLECTOR_FX_CONTRACT_ID: process.env.REFLECTOR_FX_CONTRACT_ID,
    REFLECTOR_CEX_CONTRACT_ID: process.env.REFLECTOR_CEX_CONTRACT_ID,
    REFLECTOR_MAX_AGE_SECONDS: process.env.REFLECTOR_MAX_AGE_SECONDS,
    BLEND_POOL_ID: process.env.BLEND_POOL_ID,
    BLEND_ASSET_ID: process.env.BLEND_ASSET_ID,
    SAVINGS_VENUES: process.env.SAVINGS_VENUES,
    TRUSTLESS_WORK_API_URL: process.env.TRUSTLESS_WORK_API_URL,
    TRUSTLESS_WORK_API_KEY: process.env.TRUSTLESS_WORK_API_KEY,
    GAIAN_API_URL: process.env.GAIAN_API_URL,
    GAIAN_API_KEY: process.env.GAIAN_API_KEY,
    GAIAN_API_SECRET: process.env.GAIAN_API_SECRET,
    GAIAN_WEBHOOK_SECRET: process.env.GAIAN_WEBHOOK_SECRET,
    GAIAN_STELLAR_DEPOSIT: process.env.GAIAN_STELLAR_DEPOSIT,
    GAIAN_MODE: process.env.GAIAN_MODE,
  });
}

export type ServerEnv = z.infer<typeof serverEnvSchema>;
