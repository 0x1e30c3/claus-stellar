// The docs, in order: one list decides the sidebar, the routes, the
// previous/next links and the search index. Pure, so a test can hold it.
//
// A page is read from a markdown file. Pages about the API, the SDK, the
// Agent Skill and setup are read straight from the files those already live
// in (docs/api.md, packages/js/README.md, skills/claus/SKILL.md,
// docs/setup.md), cut at their `## ` headings, so the docs site and the
// repository cannot say different things. Paths are from the repository root.

export type DocSource = {
  file: string;
  /** Text before the first `## `, without the file's own `# ` title. */
  preamble?: boolean;
  /** `## ` headings to include, exactly as written, in this order. */
  sections?: string[];
};

export type DocPage = {
  /** The URL after /docs; "" is /docs itself. */
  slug: string;
  title: string;
  /** One line, for the page's description and the search results. */
  summary: string;
  sources: DocSource[];
};

export type DocGroup = { title: string; pages: DocPage[] };

const own = (name: string): DocSource[] => [
  { file: `web/content/docs/${name}.md`, preamble: true, sections: ["*"] },
];
/** A diagram drawn ahead of a page that is read from elsewhere. */
const lead = (name: string): DocSource => ({
  file: `web/content/docs/lead/${name}.md`,
  preamble: true,
});
const API = "docs/api.md";
const SETUP = "docs/setup.md";

export const DOCS: DocGroup[] = [
  {
    title: "Getting started",
    pages: [
      {
        slug: "",
        title: "Introduction",
        summary: "What Claus is, and the three promises the code keeps.",
        sources: own("introduction"),
      },
      {
        slug: "quickstart",
        title: "Quickstart",
        summary: "From nothing to your first payment on testnet.",
        sources: own("quickstart"),
      },
      {
        slug: "concepts",
        title: "Core concepts",
        summary:
          "USDC in whole cents, the contract, pots and locks, the ledger, the Guardian.",
        sources: own("concepts"),
      },
    ],
  },
  {
    title: "Using Claus",
    pages: [
      {
        slug: "getting-paid",
        title: "Getting paid",
        summary: "Profile, payment links, invoices, shops, refunds.",
        sources: own("getting-paid"),
      },
      {
        slug: "balance",
        title: "Balance and pots",
        summary: "Receive, deposit, send, lock, withdraw and cash out.",
        sources: own("balance"),
      },
      {
        slug: "savings",
        title: "Savings",
        summary: "Grow money in Blend, a DeFindex vault or a Treasury bond.",
        sources: own("savings"),
      },
      {
        slug: "markets",
        title: "Markets and swaps",
        summary: "FX and DEX prices, Gaian cash-out rates, and USDC/XLM swaps.",
        sources: own("markets"),
      },
      {
        slug: "agents",
        title: "Agents and the Guardian",
        summary: "Twelve seats, six that think, and the function that decides.",
        sources: own("agents"),
      },
      {
        slug: "reports",
        title: "Reports and your books",
        summary: "The settlement report, reconciliation, and files you bring.",
        sources: own("reports"),
      },
      {
        slug: "security",
        title: "Security model",
        summary: "Keys in your browser, a server that signs nothing.",
        sources: own("security"),
      },
    ],
  },
  {
    title: "Developers",
    pages: [
      {
        slug: "api",
        title: "API overview",
        summary: "Every endpoint, and how a payment becomes paid.",
        sources: [
          { file: API, preamble: true },
          lead("api"),
          { file: API, sections: ['How "paid" is known', "API versioning and idempotency"] },
        ],
      },
      {
        slug: "widget",
        title: "Website widget",
        summary: "One script tag, no server code.",
        sources: [{ file: API, sections: ["Website widget"] }],
      },
      {
        slug: "checkouts",
        title: "Checkouts",
        summary: "Create, read, list and void a checkout from your server.",
        sources: [{ file: API, sections: ["Checkout API"] }],
      },
      {
        slug: "invoices-api",
        title: "Invoices",
        summary: "Create and manage invoices over the API.",
        sources: [{ file: API, sections: ["Invoices"] }],
      },
      {
        slug: "payment-links-api",
        title: "Payment links",
        summary: "Create, change and switch off payment links.",
        sources: [{ file: API, sections: ["Payment links"] }],
      },
      {
        slug: "balances-api",
        title: "Balances and reports",
        summary: "Read balances and the settlement report.",
        sources: [{ file: API, sections: ["Balances and reports"] }],
      },
      {
        slug: "moving-money",
        title: "Moving money",
        summary: "Build a deposit, send or withdrawal for a wallet to sign.",
        sources: [
          lead("moving-money"),
          {
            file: API,
            sections: [
              "Moving money: built here, signed by a wallet",
              "Stellar rail",
            ],
          },
        ],
      },
      {
        slug: "webhooks",
        title: "Webhooks",
        summary: "Signed events, and how to verify them.",
        sources: [lead("webhooks"), { file: API, sections: ["Webhooks"] }],
      },
      {
        slug: "api-security",
        title: "API security",
        summary: "Scopes, expiry, limits and the audit log.",
        sources: [{ file: API, sections: ["Security"] }],
      },
      {
        slug: "sdk",
        title: "JavaScript SDK",
        summary: "@claus/js: the whole API, dependency-free.",
        sources: [
          { file: "packages/js/README.md", preamble: true, sections: ["*"] },
          { file: API, sections: ["The library"] },
        ],
      },
      {
        slug: "agent-tools",
        title: "For AI agents",
        summary: "The Agent Skill, llms.txt, and what an agent may do.",
        sources: own("agent-tools"),
      },
      {
        slug: "skill",
        title: "Agent Skill reference",
        summary: "skills/claus/SKILL.md, as an agent reads it.",
        sources: [
          { file: "skills/claus/SKILL.md", preamble: true, sections: ["*"] },
        ],
      },
    ],
  },
  {
    title: "Self-hosting",
    pages: [
      {
        slug: "setup",
        title: "Install",
        summary: "Requirements and installing the code.",
        sources: [
          {
            file: SETUP,
            preamble: true,
            sections: ["1. Requirements", "2. Install"],
          },
        ],
      },
      {
        slug: "configure",
        title: "Configure",
        summary: "Privy, Postgres, Stellar, the agents, deploying.",
        sources: [{ file: SETUP, sections: ["3. Configure `web/.env.local`"] }],
      },
      {
        slug: "run",
        title: "Run and check",
        summary: "Start it, and run the checks.",
        sources: [{ file: SETUP, sections: ["4. Run", "5. Checks"] }],
      },
    ],
  },
];

export const ALL_PAGES: DocPage[] = DOCS.flatMap((g) => g.pages);

export function pageFor(slug: string): DocPage | undefined {
  return ALL_PAGES.find((p) => p.slug === slug);
}

export const hrefOf = (slug: string) => (slug ? `/docs/${slug}` : "/docs");

/** The pages either side, for the links at the foot of a page. */
export function neighbours(slug: string) {
  const i = ALL_PAGES.findIndex((p) => p.slug === slug);
  return {
    previous: i > 0 ? ALL_PAGES[i - 1] : null,
    next: i >= 0 && i < ALL_PAGES.length - 1 ? ALL_PAGES[i + 1] : null,
  };
}

/** Where a relative link inside a source file goes on the docs site. */
export const LINKS: Record<string, string> = {
  "docs/api.md": "/docs/api",
  "docs/setup.md": "/docs/setup",
  "skills/claus/SKILL.md": "/docs/skill",
  "packages/js/README.md": "/docs/sdk",
};

/** Everything else in the repository opens on GitHub. */
export { REPO_URL as REPO } from "../../lib/brand";
