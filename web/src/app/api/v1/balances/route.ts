import { api, type BalancesApi } from "@/server/modules/developer/api";
import { balances } from "@/server/modules/ledger/ledger.service";
import {
  stellarBalances,
  stellarStatus,
} from "@/server/modules/stellar/stellar.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/balances: each of the owner's balances, as the books hold it
 * and, once USDC is on, as the contract holds it. Two columns rather than
 * one, because a balance you cannot check against its source is a claim.
 */
export async function GET(request: Request) {
  return api(request, async ({ owner }): Promise<BalancesApi> => {
    const status = await stellarStatus(owner);
    if (status.activated && status.configured) {
      const chain = await stellarBalances(owner);
      return {
        object: "balances",
        currency: "USD",
        stellar: {
          network: status.network ?? "testnet",
          address: chain.address,
        },
        balances: chain.pots
          .filter((p) => p.target !== "platform_fee")
          .map((p) => ({
            target: p.target,
            label: p.label,
            books_minor: p.ledgerMinor,
            chain_minor: p.chainMinor,
            lock: p.vault
              ? {
                  until: p.vault.lockUntil,
                  goal_minor: p.vault.goalMinor,
                  open: p.vault.open,
                }
              : null,
          })),
      };
    }
    const books = await balances(owner);
    return {
      object: "balances",
      currency: "USD",
      stellar: null,
      balances: books
        .filter((b) => b.owner === owner && b.kind !== "in_flight")
        .map((b) => ({
          target: b.account.replace(`:${owner}`, ""),
          label: b.label,
          books_minor: b.balanceMinor,
          chain_minor: null,
          lock: null,
        })),
    };
  });
}
