import type { MetadataRoute } from "next";
import {
  INVOICES_PATH,
  LINKS_PATH,
  MARKETS_PATH,
  TRANSACTIONS_PATH,
} from "../lib/auth-routes";
import { PAPER } from "../lib/brand";

// What a phone or a desktop needs to install Claus as an app. The colours are
// the dashboard's paper, because `start_url` opens the dashboard: the splash
// screen and the first frame are then one colour, instead of a flash of a
// cream the app stopped using.

export default function manifest(): MetadataRoute.Manifest {
  // Long-press on the installed icon. Each is a page every account type can
  // open, so no shortcut leads anyone to a screen their account refuses.
  const shortcut = (name: string, url: string, description: string) => ({
    name,
    short_name: name,
    url,
    description,
    icons: [{ src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png" }],
  });
  return {
    id: "/",
    name: "Claus",
    short_name: "Claus",
    description:
      "Get paid in USDC on Stellar: payment links, invoices and checkout, split on arrival.",
    lang: "en",
    dir: "ltr",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: PAPER.light,
    theme_color: PAPER.light,
    categories: ["finance", "business", "productivity"],
    // A second tap on the icon returns to the open window rather than
    // starting another one beside it.
    launch_handler: { client_mode: ["navigate-existing", "auto"] },
    shortcuts: [
      shortcut("Invoices", INVOICES_PATH, "Send or chase an invoice."),
      shortcut("Links", LINKS_PATH, "Share a payment link."),
      shortcut("Transactions", TRANSACTIONS_PATH, "Every entry in your books."),
      shortcut("Markets", MARKETS_PATH, "Rates, coins and the Stellar DEX."),
    ],
    icons: [
      {
        src: "/pwa/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/pwa/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/pwa/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
