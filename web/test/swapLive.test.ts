import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  legs,
  minOut,
  readSignedTrade,
  spendableXlm,
} from "../src/features/markets/swap";

// The Markets swap against the live testnet DEX. Opt-in (LIVE_STELLAR=1):
// a throwaway key from friendbot, real order books, real fills. It drives
// the same pieces swap.service.ts strings together, in the same order:
// quote, build with a floor, sign, read the signed trade back, send, and
// take what was delivered from the transaction's own result.

const LIVE = process.env.LIVE_STELLAR === "1";
const ROUTER = "CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2";
const USDC = "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

describe.skipIf(!LIVE)("swap USDC and XLM, live on testnet", () => {
  const me = Keypair.random();
  const at = me.publicKey();
  const sign = (x: string) => {
    const tx = TransactionBuilder.fromXDR(x, Networks.TESTNET);
    tx.sign(me);
    return tx.toXDR();
  };

  async function rpc() {
    process.env.CLAUS_ROUTER_CONTRACT_ID = ROUTER;
    process.env.STELLAR_NETWORK = "testnet";
    process.env.STELLAR_READ_ACCOUNT = at;
    return import("../src/server/modules/stellar/rpc");
  }

  async function trade(side: "buy" | "sell", sendUnits: bigint) {
    const r = await rpc();
    const h = await r.walletHoldings(at, USDC);
    const { send, receive } = legs(side, USDC);
    const q = await r.dexQuote(send, sendUnits, receive);
    expect(q?.units ?? 0n).toBeGreaterThan(0n);
    const floor = minOut(q?.units ?? 0n, 100);
    const signed = sign(
      await r.preparePathPayment({
        source: at,
        send,
        sendUnits,
        receive,
        minUnits: floor,
        path: q?.path ?? [],
        addTrustline: side === "sell" && !h.trustline,
      }),
    );
    const read = readSignedTrade(r.decodePathPayment(signed), {
      address: at,
      usdc: USDC,
    });
    expect(read).toEqual({ ok: true, side });
    const hash = await r.submit(signed);
    const got = await r.pathPaymentDelivered(hash);
    console.log(side, { sendUnits, quoted: q?.units, floor, got, hash });
    // The floor is signed into the trade: it can never deliver less.
    expect(got).toBeGreaterThanOrEqual(floor);
    return got;
  }

  it("sells 50 XLM for USDC, adding the trustline in the same trade", async () => {
    const fb = await fetch(`https://friendbot.stellar.org/?addr=${at}`);
    expect(fb.ok).toBe(true);
    const r = await rpc();
    const before = await r.walletHoldings(at, USDC);
    expect(before.trustline).toBe(false);
    expect(
      spendableXlm({ balance: before.xlmUnits, subentries: before.subentries }),
    ).toBeGreaterThan(9_000n * 10_000_000n);

    const usdc = await trade("sell", 50n * 10_000_000n);
    const after = await r.walletHoldings(at, USDC);
    expect(after.trustline).toBe(true);
    expect(after.assetUnits).toBe(usdc);
  }, 120_000);

  it("buys XLM back with half of that USDC", async () => {
    const r = await rpc();
    const h = await r.walletHoldings(at, USDC);
    const half = h.assetUnits / 2n;
    const xlmBefore = h.xlmUnits;
    const got = await trade("buy", half);
    const after = await r.walletHoldings(at, USDC);
    expect(after.assetUnits).toBe(h.assetUnits - half);
    // Lumens up by what was delivered, less the 100-stroop fee.
    expect(after.xlmUnits).toBe(xlmBefore + got - 100n);
  }, 120_000);
});
