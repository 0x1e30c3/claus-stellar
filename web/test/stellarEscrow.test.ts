import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { escrowRoles, whyEscrowNotOurs } from "../src/features/stellar/escrow";
import { MERCHANT, PAYER, ROUTER } from "./fixtures/stellarPaidEvent";
import {
  createTestDb,
  type IsolatedDb,
  postgresAvailable,
} from "./helpers/pgTestDb";

// A shop order through a Trustless Work escrow, against a real Postgres.
// Stubbed: their REST API (`trustless.ts`) and the network (`rpc.ts`). What
// runs for real: the order and its invoice, the role mapping, the rule that
// only the exact transaction built for a step is relayed, the read-back
// check, the ledger and its idempotency.
const available = await postgresAvailable();
const PLATFORM = "GCS3J6OYLOY4DIG7HRFLTA6E2EBB6TCEWC62V6IDT5PM7OZUHNLFOPZU";
const OTHER = "GBS43BF24ENNS3KPACUZVKK2VYPOZVBQO2CISGZ777RYGOPYC2FT6S3K";
const CONTRACT = "CESCROWAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

const tw = vi.hoisted(() => ({
  deployBody: null as unknown,
  sent: [] as string[],
  read: null as unknown,
}));

vi.mock("../src/server/modules/stellar/trustless", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../src/server/modules/stellar/trustless")
    >();
  const x = (step: string, signer: string) => `XDR:${step}:${signer}`;
  return {
    ...actual,
    trustlessConfigured: () => true,
    tw: {
      deploy: async (input: { signer: string }) => {
        tw.deployBody = input;
        return x("deploy", input.signer);
      },
      fund: async (_c: string, signer: string) => x("fund", signer),
      deliver: async (_c: string, signer: string) => x("deliver", signer),
      approve: async (_c: string, signer: string) => x("approve", signer),
      release: async (_c: string, signer: string) => x("release", signer),
      send: async (signed: string) => {
        tw.sent.push(signed);
        return {
          contractId:
            "CESCROWAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        };
      },
      read: async () => tw.read,
    },
  };
});

vi.mock("../src/server/modules/stellar/rpc", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/server/modules/stellar/rpc")>();
  return {
    ...actual,
    config: () => ({
      network: "testnet",
      passphrase: "Test SDF Network ; September 2015",
      contractId: "CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2",
      usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      readAccount: "GCS3J6OYLOY4DIG7HRFLTA6E2EBB6TCEWC62V6IDT5PM7OZUHNLFOPZU",
      platformAddress: null,
    }),
    usdcStanding: async () => ({
      exists: true,
      trustline: true,
      units: 10n ** 12n,
    }),
    // "XDR:<step>:<source>", signed or not: a signature changes neither.
    hashAndSource: (xdr: string) => {
      const [, step, source] = xdr.split(":");
      return { hash: `hash-${step}-${source}`, source };
    },
  };
});

describe("escrow roles and read-back (pure)", () => {
  const expect_ = {
    invoiceId: "inv1",
    amountMinor: 1000n,
    buyer: PAYER,
    merchant: MERCHANT,
    platform: PLATFORM,
  };
  const read = {
    engagementId: "inv1",
    amount: 10,
    roles: escrowRoles(expect_),
  };

  it("lets the buyer approve and release, pays the merchant, and gives the platform only disputes", () => {
    expect(escrowRoles(expect_)).toEqual({
      approver: PAYER,
      serviceProvider: MERCHANT,
      platformAddress: PLATFORM,
      releaseSigner: PAYER,
      disputeResolver: PLATFORM,
      receiver: MERCHANT,
    });
  });

  it("accepts the escrow that was asked for and names what differs otherwise", () => {
    expect(whyEscrowNotOurs(read, expect_)).toBeNull();
    expect(whyEscrowNotOurs({ ...read, amount: 10.01 }, expect_)).toMatch(
      /different amount/,
    );
    expect(whyEscrowNotOurs({ ...read, engagementId: "x" }, expect_)).toMatch(
      /different order/,
    );
    expect(
      whyEscrowNotOurs(
        { ...read, roles: { ...read.roles, receiver: OTHER } },
        expect_,
      ),
    ).toMatch(/different receiver/);
  });
});

describe.skipIf(!available)("escrow orders (Postgres)", () => {
  let db: typeof import("../src/server/db/client");
  let store: typeof import("../src/server/modules/storefront/storefront.service");
  let ledger: typeof import("../src/server/modules/ledger/ledger.service");
  let escrow: typeof import("../src/server/modules/stellar/escrow.service");
  let temp: IsolatedDb;
  let productId = "";
  const owner = "maker";

  beforeAll(async () => {
    temp = await createTestDb();
    process.env.DATABASE_URL = temp.url;
    process.env.CLAUS_ROUTER_CONTRACT_ID = ROUTER;
    process.env.STELLAR_READ_ACCOUNT = PLATFORM;
    db = await import("../src/server/db/client");
    store = await import("../src/server/modules/storefront/storefront.service");
    ledger = await import("../src/server/modules/ledger/ledger.service");
    escrow = await import("../src/server/modules/stellar/escrow.service");
    const shop = await store.createStorefront(owner, {
      slug: "makers",
      title: "Makers",
      blurb: "",
      template: "shelf",
      currency: "USD",
      products: [
        { name: "Chair", description: "", price: "1000", escrow: true },
        { name: "Mug", description: "", price: "500" },
      ],
    });
    await store.setPublished(owner, shop.id, true);
    const live = await store.publishedStorefront("makers");
    productId = live?.products[0].id ?? "";
    await db.getDb().insert(db.stellarAccounts).values({
      owner,
      address: MERCHANT,
      rulesHash: "x",
      activationTx: "y",
    });
  });

  afterAll(async () => {
    delete process.env.CLAUS_ROUTER_CONTRACT_ID;
    delete process.env.STELLAR_READ_ACCOUNT;
    await db?.closeDb();
    await temp?.dispose();
  });

  const goodRead = (invoiceId: string) => ({
    contractId: CONTRACT,
    engagementId: invoiceId,
    amount: 10,
    roles: escrowRoles({
      buyer: PAYER,
      merchant: MERCHANT,
      platform: PLATFORM,
    }),
    milestones: [{ description: "Chair" }],
    flags: { released: false },
  });

  it("refuses an item that is not sold through escrow", async () => {
    const live = await store.publishedStorefront("makers");
    await expect(
      escrow.startEscrowOrder({
        slug: "makers",
        productId: live?.products[1].id ?? "",
        payer: PAYER,
      }),
    ).rejects.toThrow(/not sold through escrow/);
  });

  it("runs an order from deploy to release, and the books end where they started", async () => {
    const started = await escrow.startEscrowOrder({
      slug: "makers",
      productId,
      payer: PAYER,
    });
    expect(started.next).toEqual({
      step: "deploy",
      xdr: `XDR:deploy:${PAYER}`,
    });
    expect(tw.deployBody).toMatchObject({
      signer: PAYER,
      amountCents: 1000n,
      roles: { receiver: MERCHANT, approver: PAYER, disputeResolver: PLATFORM },
    });
    const [row] = await db
      .getDb()
      .select()
      .from(db.escrows)
      .where(eq(db.escrows.id, started.escrowId));
    tw.read = goodRead(row.invoiceId);

    // The buyer signs exactly what was built; deploy hands straight on to fund.
    const deployed = await escrow.sendEscrowStep(
      started.escrowId,
      `XDR:deploy:${PAYER}`,
      { signer: "buyer" },
    );
    expect(deployed).toMatchObject({
      status: "funding",
      contractId: CONTRACT,
      next: { step: "fund" },
    });

    const funded = await escrow.sendEscrowStep(
      started.escrowId,
      `XDR:fund:${PAYER}`,
      { signer: "buyer" },
    );
    expect(funded).toMatchObject({ status: "funded", next: null });
    // Paid: the money is held in escrow, owed to the merchant, and no split.
    expect(await ledger.balance(ledger.account.stellarEscrow())).toBe(1000n);
    expect(await ledger.balance(ledger.account.merchantPayable(owner))).toBe(
      1000n,
    );
    expect(await ledger.balance(ledger.account.taxReserve(owner))).toBe(0n);
    const [inv] = await db
      .getDb()
      .select()
      .from(db.invoices)
      .where(eq(db.invoices.id, row.invoiceId));
    expect(inv.status).toBe("paid");

    // Only the merchant may mark it delivered.
    await expect(
      escrow.prepareDelivered("someone-else", started.escrowId),
    ).rejects.toThrow(/of yours/);
    const deliver = await escrow.prepareDelivered(owner, started.escrowId);
    expect(deliver.xdr).toBe(`XDR:deliver:${MERCHANT}`);
    await expect(
      escrow.sendEscrowStep(started.escrowId, deliver.xdr, { signer: "buyer" }),
    ).rejects.toThrow(/not yours to sign/);
    await escrow.sendEscrowStep(started.escrowId, deliver.xdr, {
      signer: "merchant",
      owner,
    });

    const approve = await escrow.prepareBuyerStep(started.escrowId, "approve");
    const approved = await escrow.sendEscrowStep(
      started.escrowId,
      approve.xdr,
      { signer: "buyer" },
    );
    expect(approved.next).toEqual({
      step: "release",
      xdr: `XDR:release:${PAYER}`,
    });
    tw.read = { ...goodRead(row.invoiceId), flags: { released: true } };
    const released = await escrow.sendEscrowStep(
      started.escrowId,
      `XDR:release:${PAYER}`,
      {
        signer: "buyer",
      },
    );
    expect(released.status).toBe("released");

    expect(await ledger.balance(ledger.account.stellarEscrow())).toBe(0n);
    expect(await ledger.balance(ledger.account.merchantPayable(owner))).toBe(
      0n,
    );
    const [payout] = await db
      .getDb()
      .select()
      .from(db.payouts)
      .where(eq(db.payouts.senderBatchId, `escrow:${CONTRACT}`));
    expect(payout).toMatchObject({
      rail: "stellar",
      status: "paid",
      amountMinor: "1000",
      destination: MERCHANT,
    });
    expect(await ledger.trialBalance()).toBe(0n);
  });

  it("relays nothing but the transaction the order is waiting for", async () => {
    const started = await escrow.startEscrowOrder({
      slug: "makers",
      productId,
      payer: PAYER,
    });
    const before = tw.sent.length;
    for (const bad of [
      `XDR:fund:${PAYER}`,
      `XDR:deploy:${OTHER}`,
      "XDR:release:anything",
    ])
      await expect(
        escrow.sendEscrowStep(started.escrowId, bad, { signer: "buyer" }),
      ).rejects.toThrow();
    expect(tw.sent.length).toBe(before);
    // And a step out of order is refused before Trustless Work is asked.
    await expect(
      escrow.prepareBuyerStep(started.escrowId, "release"),
    ).rejects.toThrow(/cannot release now/);
  });

  it("stops an escrow that reads back differently, and records nothing", async () => {
    const started = await escrow.startEscrowOrder({
      slug: "makers",
      productId,
      payer: PAYER,
    });
    const [row] = await db
      .getDb()
      .select()
      .from(db.escrows)
      .where(eq(db.escrows.id, started.escrowId));
    tw.read = {
      ...goodRead(row.invoiceId),
      contractId: "COTHER",
      roles: { ...goodRead(row.invoiceId).roles, receiver: OTHER },
    };
    const cash = await ledger.balance(ledger.account.stellarEscrow());
    await expect(
      escrow.sendEscrowStep(started.escrowId, `XDR:deploy:${PAYER}`, {
        signer: "buyer",
      }),
    ).rejects.toThrow(/different receiver/);
    const [after] = await db
      .getDb()
      .select()
      .from(db.escrows)
      .where(eq(db.escrows.id, started.escrowId));
    expect(after.status).toBe("failed");
    expect(await ledger.balance(ledger.account.stellarEscrow())).toBe(cash);
  });
});
