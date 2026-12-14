import {
  Account,
  Asset,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  checkGaianPayment,
  type ExpectedOrder,
  settlementUnits,
} from "../src/features/gaian/checkOrder";
import { readPayment } from "../src/server/modules/stellar/rpc";

// The guard between Gaian's unsigned transaction and the owner's wallet.
// Every transaction here is real XDR built with the SDK and read back the
// way the service will read Gaian's, so a variant that slips past the reader
// slips past this test too.

const ROUTER = "CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2";
const owner = Keypair.random().publicKey();
const deposit = Keypair.random().publicKey();
const issuer = Keypair.random().publicKey();
const usdc = new Asset("USDC", issuer);
const now = 1_765_500_000;
const expiresAt = now + 600;

const want: ExpectedOrder = {
  owner,
  depositAddress: deposit,
  memo: "gaian-ord-123",
  usdc: `USDC:${issuer}`,
  units: 201_500_000n, // 20.15 USDC
  expiresAt,
  pay: { asset: "USDC" },
};

type Build = {
  source?: string;
  memo?: Memo | null;
  maxTime?: number | null;
  ops?: ReturnType<typeof Operation.payment>[];
};

function tx(b: Build = {}): string {
  const builder = new TransactionBuilder(new Account(b.source ?? owner, "1"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
    ...(b.maxTime === null
      ? {}
      : { timebounds: { minTime: 0, maxTime: b.maxTime ?? expiresAt } }),
  });
  if (b.memo !== null) builder.addMemo(b.memo ?? Memo.text(want.memo));
  for (const op of b.ops ?? [
    Operation.payment({ destination: deposit, asset: usdc, amount: "20.15" }),
  ])
    builder.addOperation(op);
  if (b.maxTime === null) builder.setTimeout(0);
  return builder.build().toXDR();
}

const check = (xdr: string, w: ExpectedOrder = want, at = now) =>
  checkGaianPayment(readPayment(xdr), w, at);

const refused = (
  xdr: string,
  pattern: RegExp,
  w?: ExpectedOrder,
  at?: number,
) => {
  const r = check(xdr, w, at);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.reason).toMatch(pattern);
};

beforeAll(() => {
  process.env.CLAUS_ROUTER_CONTRACT_ID = ROUTER;
});
afterAll(() => {
  delete process.env.CLAUS_ROUTER_CONTRACT_ID;
});

describe("checkGaianPayment, USDC", () => {
  it("passes exactly the order Gaian described", () => {
    expect(check(tx())).toEqual({ ok: true });
  });

  it("refuses a payment from another wallet", () => {
    refused(
      tx({ source: Keypair.random().publicKey() }),
      /not from your wallet/,
    );
  });

  it("refuses an operation acting for another account", () => {
    refused(
      tx({
        ops: [
          Operation.payment({
            destination: deposit,
            asset: usdc,
            amount: "20.15",
            source: Keypair.random().publicKey(),
          }),
        ],
      }),
      /another account/,
    );
  });

  it("refuses a second operation, even a harmless-looking one", () => {
    refused(
      tx({
        ops: [
          Operation.payment({
            destination: deposit,
            asset: usdc,
            amount: "20.15",
          }),
          Operation.payment({
            destination: Keypair.random().publicKey(),
            asset: usdc,
            amount: "1",
          }),
        ],
      }),
      /more than pay this order/,
    );
  });

  it("refuses a missing or different memo", () => {
    refused(tx({ memo: null }), /memo/);
    refused(tx({ memo: Memo.text("someone-else") }), /memo/);
    refused(tx({ memo: Memo.id("123") }), /memo/);
  });

  it("refuses a payment with no time bound", () => {
    refused(tx({ maxTime: null }), /no time limit/);
  });

  it("refuses one that could land after the order expires", () => {
    refused(tx({ maxTime: expiresAt + 1 }), /after the order expires/);
  });

  it("refuses an order that has already expired", () => {
    refused(tx(), /expired/, want, expiresAt);
  });

  it("refuses another destination", () => {
    refused(
      tx({
        ops: [
          Operation.payment({
            destination: Keypair.random().publicKey(),
            asset: usdc,
            amount: "20.15",
          }),
        ],
      }),
      /deposit address/,
    );
  });

  it("refuses another asset, including a USDC from another issuer", () => {
    refused(
      tx({
        ops: [
          Operation.payment({
            destination: deposit,
            asset: new Asset("USDC", Keypair.random().publicKey()),
            amount: "20.15",
          }),
        ],
      }),
      /not in USDC/,
    );
    refused(
      tx({
        ops: [
          Operation.payment({
            destination: deposit,
            asset: Asset.native(),
            amount: "20.15",
          }),
        ],
      }),
      /not in USDC/,
    );
  });

  it("refuses a different amount, more or less", () => {
    for (const amount of ["20.1500001", "20.1499999", "201.5"])
      refused(
        tx({
          ops: [
            Operation.payment({ destination: deposit, asset: usdc, amount }),
          ],
        }),
        /amount you were quoted/,
      );
  });

  it("refuses an operation of another kind", () => {
    refused(
      tx({ ops: [Operation.changeTrust({ asset: usdc })] as never }),
      /plain USDC payment/,
    );
  });
});

describe("checkGaianPayment, XLM", () => {
  const xlm: ExpectedOrder = {
    ...want,
    pay: { asset: "XLM", sendMaxUnits: 1_000_000_000n }, // 100 XLM
  };
  const path = (
    o: Partial<Parameters<typeof Operation.pathPaymentStrictReceive>[0]> = {},
  ) =>
    Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      sendMax: "100",
      destination: deposit,
      destAsset: usdc,
      destAmount: "20.15",
      path: [],
      ...o,
    }) as never;

  it("passes a path payment that delivers exactly the quoted USDC", () => {
    expect(check(tx({ ops: [path()] }), xlm)).toEqual({ ok: true });
  });

  it("refuses a ceiling above the one shown", () => {
    refused(tx({ ops: [path({ sendMax: "100.0000001" })] }), /more XLM/, xlm);
  });

  it("refuses less USDC delivered, another destination, or not spending XLM", () => {
    refused(
      tx({ ops: [path({ destAmount: "20.14" })] }),
      /deliver the USDC/,
      xlm,
    );
    refused(
      tx({ ops: [path({ destination: Keypair.random().publicKey() })] }),
      /deposit address/,
      xlm,
    );
    refused(
      tx({ ops: [path({ sendAsset: usdc })] }),
      /does not spend XLM/,
      xlm,
    );
  });

  it("refuses a plain payment when XLM was chosen", () => {
    refused(tx(), /payment in XLM/, xlm);
  });
});

describe("settlementUnits", () => {
  it("takes the amount only when both of Gaian's figures agree", () => {
    expect(settlementUnits("20.15", "201500000")).toBe(201_500_000n);
    expect(settlementUnits("20.150000", "201500000")).toBe(201_500_000n);
  });

  it("refuses figures that disagree, e.g. base units at six places", () => {
    expect(settlementUnits("20.15", "20150000")).toBeNull();
  });

  it("refuses what is not a number, or zero", () => {
    expect(settlementUnits("abc", "1")).toBeNull();
    expect(settlementUnits("0", "0")).toBeNull();
    expect(settlementUnits("1", "1e7")).toBeNull();
  });
});
