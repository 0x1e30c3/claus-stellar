// The `paid` event of the first real payment through claus_router on testnet
// (tx c7aeb0bc…8d8e, ledger 6158524), as `scValToNative` decoded it from
// getEvents on 2026-12-09. The parser is held to the chain's real shape,
// not to what we believe the shape to be.
import type { ChainEvent } from "../../src/features/stellar/events";

export const ROUTER =
  "CC4NA3IYXMQIEFCZI3UBEHQORMA5LGRIQ2BULMQVHQGPC7NVW5LXLSR2";
export const MERCHANT =
  "GCUJDWOEFLWZT2NFZV6JJX6N4NDRH7D65SCSHEUR2I3NDITSF3Y6YO3X";
export const PAYER = "GB4N5O3C2RJ6YFQOZUWWMDHE6S7XMXI3CCFR46FJV5ZGHSIMMBDEUVBX";

export const realPaidEvent: ChainEvent = {
  contractId: ROUTER,
  txHash: "c7aeb0bc1873422caf90bcc18a109497f90f90d7bb64c790819a072049378d8e",
  ledger: 6158524,
  id: "0026450659171659776-0000000001",
  topics: ["paid", "smoke_1", MERCHANT],
  data: {
    allocations: [
      { amount: 50000000n, target: ["Tax"] },
      { amount: 25000000n, target: ["Pot", "emergency"] },
      { amount: 175000000n, target: ["Payable"] },
    ],
    amount: 250000000n,
    payer: PAYER,
  },
};
