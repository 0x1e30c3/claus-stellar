import { z } from "zod";
import { CURRENCIES, DEFAULT_CURRENCY, toMinor } from "../invoices/money";

// What a storefront is allowed to be. Everything that renders a storefront
// reads this schema, so a configuration written by hand and one written by
// an agent are held to exactly the same shape — and neither can carry markup.

export const MAX_PRODUCTS = 12;

/**
 * The look a shop can wear. These are the whole vocabulary — a storefront
 * chooses from them, it does not describe a page of its own — and they are
 * named after what they feel like rather than what they are made of.
 */
/** The layouts a shop can be arranged in. */
export const TEMPLATES = ["shelf", "menu", "single", "tip"] as const;
export type Template = (typeof TEMPLATES)[number];

/** The most of one item a single order may carry, whatever the page says. */
export const MAX_QUANTITY = 50;

/**
 * The most HTML a shop may carry, before sanitising.
 *
 * The HTML block is the page now, not a note above it, so this has to hold
 * a whole hand-written design: a stylesheet, a few inline SVGs, and the
 * markup between them. 150,000 characters is roughly six times the largest
 * real page anyone has brought here, which is the point — a bound nobody
 * meets is a bound nobody fights.
 *
 * It cannot be removed. Every keystroke in the canvas sends this document
 * to the server to be sanitised, and the public shop page ships it to every
 * visitor; unbounded means unbounded work and unbounded page weight, for
 * anyone who asks. What it must never do is cut silently, and it no longer
 * does: too much is refused with a sentence, not trimmed to fit.
 */
export const MAX_HTML = 150_000;

export const THEMES = ["paper", "ink", "sun"] as const;
export type Theme = (typeof THEMES)[number];

export const ACCENTS = [
  "clay",
  "olive",
  "indigo",
  "plum",
  "ochre",
  "sea",
] as const;
export type Accent = (typeof ACCENTS)[number];

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Use at least 3 characters.")
  .max(40, "Use 40 characters or fewer.")
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Use lowercase letters, numbers and single hyphens.",
  );

/** Addresses the app needs for itself. */
const RESERVED = new Set([
  "api",
  "app",
  "shop",
  "admin",
  "dashboard",
  "settings",
  "claus",
  "about",
  "help",
  "support",
  "new",
  "edit",
]);

export const isReservedSlug = (slug: string) => RESERVED.has(slug);

/** A price as typed: a decimal string, or empty for "payer chooses". */
export const priceInput = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((value, ctx) => {
    if (value == null || value.trim() === "") return null;
    try {
      const minor = toMinor(value.trim());
      if (minor <= 0n) throw new Error("zero");
      if (minor > 100_000_000n) throw new Error("too large");
      return minor.toString();
    } catch {
      ctx.addIssue({ code: "custom", message: "Enter a price like 25.00." });
      return z.NEVER;
    }
  });

export const productInput = z
  .object({
    name: z.string().trim().min(1, "Give it a name.").max(80),
    description: z.string().trim().max(200).default(""),
    price: priceInput,
    /** Bounds for an item whose price the payer names. Ignored otherwise. */
    min: priceInput.optional().transform((v) => v ?? null),
    max: priceInput.optional().transform((v) => v ?? null),
    /** Let the payer choose how many. */
    quantity: z.boolean().default(false),
    /** The most of this item one order may carry. */
    limit: z.number().int().min(1).max(MAX_QUANTITY).default(10),
    soldOut: z.boolean().default(false),
    /**
     * Sell through a Trustless Work escrow on Stellar: the buyer's USDC is
     * held until they confirm the order arrived. No split applies.
     */
    escrow: z.boolean().default(false),
  })
  .strict()
  .refine(
    (product) =>
      product.price === null || (product.min === null && product.max === null),
    { message: "Bounds belong to an item whose price the payer names." },
  )
  .refine(
    (product) =>
      product.min === null ||
      product.max === null ||
      BigInt(product.min) <= BigInt(product.max),
    { message: "The lowest amount has to be below the highest." },
  );

export const storefrontInput = z
  .object({
    slug: slugSchema.refine(
      (s) => !isReservedSlug(s),
      "That address is taken.",
    ),
    title: z.string().trim().min(1, "Give the shop a name.").max(80),
    blurb: z.string().trim().max(300).default(""),
    template: z.enum(TEMPLATES),
    theme: z.enum(THEMES).default("paper"),
    /**
     * A block of the merchant's own HTML, shown under the title. It is
     * sanitised on the way in and rendered in a sandbox that cannot run
     * scripts — see `server/modules/storefront/sanitize.ts`.
     */
    html: z
      .string()
      .max(
        MAX_HTML,
        `That page is longer than ${MAX_HTML.toLocaleString()} characters. Trim it and save again — nothing here has been cut.`,
      )
      .default(""),
    accent: z.enum(ACCENTS).default("clay"),
    currency: z.enum(CURRENCIES).default(DEFAULT_CURRENCY),
    products: z.array(productInput).min(1).max(MAX_PRODUCTS),
  })
  .strict()
  .refine(
    (config) =>
      config.template !== "tip" ||
      config.products.every((product) => product.price === null),
    { message: "A tip jar lets the payer choose, so leave its prices empty." },
  );

export type StorefrontInput = z.input<typeof storefrontInput>;
export type StorefrontConfig = z.output<typeof storefrontInput>;

export type StorefrontView = {
  id: string;
  owner: string;
  slug: string;
  title: string;
  blurb: string;
  template: Template;
  theme: Theme;
  accent: Accent;
  /** What the author wrote. */
  html: string;
  /** What is rendered. Never `html`. */
  htmlClean: string;
  currency: string;
  state: "draft" | "published";
  writtenBy: string;
  products: {
    id: string;
    name: string;
    description: string;
    priceMinor: string | null;
    minMinor: string | null;
    maxMinor: string | null;
    quantity: boolean;
    limit: number;
    soldOut: boolean;
    escrow?: boolean;
  }[];
  updatedAt: string;
};

/**
 * What a visitor is served. The author's own markup never leaves the server,
 * so no client bug can put unsanitised HTML on a page.
 */
export type PublicStorefrontView = Omit<StorefrontView, "html">;
