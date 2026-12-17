import "server-only";
import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  FeeBumpTransaction,
  Operation,
  rpc,
  StrKey,
  scValToNative,
  TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";
import type { ReadPayment } from "../../../features/gaian/checkOrder";
import type { ChainEvent } from "../../../features/stellar/events";
import { FRIENDBOT_URL } from "../../../features/stellar/faucet";
import { type StellarConfig, stellarConfig } from "./stellar.config";
import {
  PayerNotReadyError,
  StellarOffError,
  TxFailedError,
  TxPendingError,
} from "./stellar.errors";

// Everything that talks to the network, in one file, so the tests can stub
// exactly this and run the rest of the rail — verification, the ledger,
// idempotency, the invoice — for real.

let cached: { url: string; server: rpc.Server } | null = null;

export function config(): StellarConfig {
  const c = stellarConfig();
  if (!c) throw new StellarOffError();
  return c;
}

export function server(): rpc.Server {
  const { rpcUrl } = config();
  if (cached?.url !== rpcUrl)
    cached = {
      url: rpcUrl,
      server: new rpc.Server(rpcUrl, {
        allowHttp: rpcUrl.startsWith("http://"),
      }),
    };
  return cached.server;
}

/** Calls a read-only contract function by simulating it. Nothing is signed or sent. */
export async function simulateView(
  contractId: string,
  fn: string,
  args: xdr.ScVal[],
): Promise<unknown> {
  const c = config();
  if (!c.readAccount)
    throw new StellarOffError(
      "Set STELLAR_READ_ACCOUNT to any funded address so the contract can be read.",
    );
  // A simulation needs a source account but never its sequence or a key.
  const tx = new TransactionBuilder(new Account(c.readAccount, "0"), {
    fee: BASE_FEE,
    networkPassphrase: c.passphrase,
  })
    .addOperation(new Contract(contractId).call(fn, ...args))
    .setTimeout(30)
    .build();
  const sim = await server().simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim))
    throw new TxFailedError(`Reading ${fn} failed: ${sim.error}`);
  const retval = (sim as rpc.Api.SimulateTransactionSuccessResponse).result
    ?.retval;
  return retval === undefined ? null : scValToNative(retval);
}

/**
 * Builds a contract call with `source` as the transaction's source, has the
 * network simulate it (fees, footprint, auth), and returns the XDR for that
 * person's wallet to sign. The server never signs anything.
 */
export async function prepareInvoke(
  source: string,
  contractId: string,
  fn: string,
  args: xdr.ScVal[],
): Promise<string> {
  const c = config();
  let account: Account;
  try {
    account = await server().getAccount(source);
  } catch {
    throw new PayerNotReadyError(
      c.network === "testnet"
        ? "That Stellar account does not exist yet. Fund it with Friendbot first."
        : "That Stellar account does not exist yet. It needs XLM before it can sign anything.",
    );
  }
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: c.passphrase,
  })
    .addOperation(new Contract(contractId).call(fn, ...args))
    .setTimeout(300)
    .build();
  try {
    const prepared = await server().prepareTransaction(tx);
    return prepared.toXDR();
  } catch (cause) {
    throw new TxFailedError(simulationSentence(cause, contractId));
  }
}

/** The contract's error codes, as sentences (types.rs `Error`). */
const CONTRACT_ERRORS: Record<number, string> = {
  1: "That account has not turned on USDC payments.",
  2: "This payment has already been made.",
  3: "That amount is not above zero.",
  4: "The amount is not a whole number of cents.",
  5: "Too many split rules for the Stellar rail.",
  6: "One of the split rules is not valid.",
  7: "The split percentages add up to more than 100%.",
  8: "A pot name is not one the contract accepts.",
  9: "The split rules are out of priority order.",
  10: "There is not that much in that balance.",
  11: "That pot is locked until its date or its goal.",
  12: "A rule cannot send money to what is already the remainder.",
  13: "That payment id is not valid.",
  14: "The platform's share is not yours to withdraw.",
  16: "No such payment was made on the Stellar rail.",
  17: "That would refund more than the payment brought in.",
  18: "That payment was made to a different merchant.",
  19: "That lock can only be made stricter until it opens.",
  20: "That is not one of this account's pots.",
  21: "You cannot send to yourself. Withdraw instead.",
};

/**
 * Error codes from a contract that is not ours, by who raised them. A Blend
 * pool's own errors start at 1200 (pool/src/errors.rs) and the token's
 * (the Stellar Asset Contract) stop at 13, so one map serves a pool call
 * without a code meaning two things.
 */
const FOREIGN_ERRORS: Record<number, string> = {
  10: "Your wallet does not hold that much of this token.",
  13: "Your wallet has no trustline for this token. Add it in the wallet first.",
  1204: "The pool is not accepting that right now.",
  1206: "The pool is not accepting that right now.",
  1207: "The pool has too little cash to pay that out now. Try a smaller amount.",
  1217: "There is nothing of yours in the pool to take back.",
  1220: "The pool is full: its supply cap has been reached.",
  1223: "The pool is not taking this token right now.",
};

/**
 * Turns a simulation failure into the sentence a person should read. A
 * contract's error number means something only to that contract, so
 * claus_router's sentences are used only for a call to claus_router: read
 * against a Blend pool, its #13 would have said "That payment id is not
 * valid." about a missing trustline.
 */
export function simulationSentence(
  cause: unknown,
  calledContract?: string,
): string {
  const text = cause instanceof Error ? cause.message : String(cause);
  const contract = /Error\(Contract, #(\d+)\)/.exec(text);
  if (contract) {
    const ours =
      calledContract === undefined ||
      calledContract === stellarConfig()?.contractId;
    const known = (ours ? CONTRACT_ERRORS : FOREIGN_ERRORS)[
      Number(contract[1])
    ];
    if (known) return known;
  }
  if (/trustline entry is missing|trustline/i.test(text))
    return "That account has no USDC trustline. Add USDC in the wallet first.";
  if (/balance is not sufficient|resulting balance is not within/i.test(text))
    return "That account does not hold enough USDC for this payment.";
  return `The network would refuse this transaction: ${text.slice(0, 200)}`;
}

/** The function and arguments of a signed contract call, decoded. */
export type DecodedCall = {
  source: string;
  contractId: string;
  fn: string;
  args: unknown[];
};

/** Reads back what a signed transaction would do, without sending it. */
export function decodeCall(signedXdr: string): DecodedCall {
  const c = config();
  let tx: ReturnType<typeof TransactionBuilder.fromXDR>;
  try {
    tx = TransactionBuilder.fromXDR(signedXdr, c.passphrase);
  } catch {
    throw new TxFailedError("That is not a Stellar transaction.");
  }
  if (tx instanceof FeeBumpTransaction)
    throw new TxFailedError(
      "Sign the transaction as it was given, not wrapped.",
    );
  if (tx.operations.length !== 1)
    throw new TxFailedError("Expected exactly one operation.");
  const op = tx.operations[0];
  if (op.type !== "invokeHostFunction")
    throw new TxFailedError("That transaction does not call a contract.");
  const func = op.func as unknown as {
    invokeContract?: {
      contractAddress: xdr.ScAddress;
      functionName: unknown;
      args: xdr.ScVal[];
    };
  };
  const call = func.invokeContract;
  if (!call)
    throw new TxFailedError("That transaction does not call a contract.");
  return {
    source: tx.source,
    contractId: Address.fromScAddress(call.contractAddress).toString(),
    fn: String(call.functionName),
    args: call.args.map((a) => scValToNative(a)),
  };
}

/** Sends a signed transaction and waits for the network's answer. */
/** The contract a transaction calls, if it calls one. */
function contractOf(
  tx: ReturnType<typeof TransactionBuilder.fromXDR>,
): string | undefined {
  try {
    const op = (
      tx as { operations?: { type: string; func?: xdr.HostFunction }[] }
    ).operations?.[0];
    if (op?.type !== "invokeHostFunction" || !op.func) return undefined;
    const fn = op.func as unknown as {
      invokeContract(): { contractAddress(): xdr.ScAddress };
    };
    return Address.fromScAddress(
      fn.invokeContract().contractAddress(),
    ).toString();
  } catch {
    return undefined;
  }
}

export async function submit(signedXdr: string): Promise<string> {
  const c = config();
  const tx = TransactionBuilder.fromXDR(signedXdr, c.passphrase);
  const sent = await server().sendTransaction(tx);
  if (sent.status === "ERROR")
    throw new TxFailedError(
      "The network refused that transaction. Try again from the start.",
    );
  const hash = sent.hash;
  const done = await server().pollTransaction(hash, {
    attempts: 30,
    sleepStrategy: () => 1000,
  });
  if (done.status === rpc.Api.GetTransactionStatus.FAILED) {
    const failed = done as rpc.Api.GetFailedTransactionResponse & {
      diagnosticEventsXdr?: unknown[];
    };
    const reason = failureSentence(
      failed.resultXdr,
      failed.diagnosticEventsXdr ?? [],
      contractOf(tx),
    );
    console.error("[stellar] failed", hash, reason);
    throw new TxFailedError(reason);
  }
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS)
    throw new TxPendingError();
  return hash;
}

/** Where a transaction landed, or why it has not. */
export async function readTx(hash: string): Promise<{
  status: "SUCCESS" | "FAILED" | "NOT_FOUND";
  ledger: number | null;
}> {
  const tx = await server().getTransaction(hash);
  if (tx.status === rpc.Api.GetTransactionStatus.SUCCESS)
    return { status: "SUCCESS", ledger: tx.ledger };
  if (tx.status === rpc.Api.GetTransactionStatus.FAILED)
    return { status: "FAILED", ledger: tx.ledger };
  return { status: "NOT_FOUND", ledger: null };
}

function toChainEvent(e: rpc.Api.EventResponse): ChainEvent {
  return {
    contractId: e.contractId?.toString() ?? "",
    txHash: e.txHash,
    ledger: e.ledger,
    id: e.id,
    topics: e.topic.map((t) => scValToNative(t)),
    data: scValToNative(e.value),
  };
}

/** The contract's events in one transaction, read with getEvents over its ledger. */
export async function eventsOfTx(
  contractId: string,
  hash: string,
  ledger: number,
): Promise<ChainEvent[]> {
  const out: ChainEvent[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const res = await server().getEvents(
      cursor
        ? {
            cursor,
            filters: [{ type: "contract", contractIds: [contractId] }],
            limit: 200,
          }
        : {
            startLedger: ledger,
            endLedger: ledger + 1,
            filters: [{ type: "contract", contractIds: [contractId] }],
            limit: 200,
          },
    );
    for (const e of res.events)
      if (e.ledger === ledger && e.txHash === hash) out.push(toChainEvent(e));
    if (res.events.length < 200 || res.events.some((e) => e.ledger > ledger))
      break;
    cursor = res.cursor;
  }
  return out;
}

/** One page of the contract's events from a cursor (or a ledger, the first time). */
export async function eventsSince(
  contractId: string,
  from: { cursor: string } | { startLedger: number },
  limit = 200,
): Promise<{
  events: ChainEvent[];
  cursor: string;
  latestLedger: number;
  oldestLedger: number;
}> {
  const filters: rpc.Api.EventFilter[] = [
    { type: "contract", contractIds: [contractId] },
  ];
  const res = await server().getEvents(
    "cursor" in from
      ? { cursor: from.cursor, filters, limit }
      : { startLedger: from.startLedger, filters, limit },
  );
  return {
    events: res.events.map(toChainEvent),
    cursor: res.cursor,
    latestLedger: res.latestLedger,
    oldestLedger: res.oldestLedger,
  };
}

/** The oldest and newest ledgers the RPC still holds. */
export async function ledgerWindow(): Promise<{
  oldest: number;
  latest: number;
}> {
  const h = await server().getHealth();
  return { oldest: h.oldestLedger, latest: h.latestLedger };
}

/**
 * What a G-address holds, read from Horizon: whether it exists, whether it
 * has a USDC trustline, and how much USDC (in base units). Used to turn a
 * payment that would fail into a sentence before anyone signs.
 */
export async function usdcStanding(address: string): Promise<{
  exists: boolean;
  trustline: boolean;
  units: bigint;
}> {
  const c = config();
  if (!StrKey.isValidEd25519PublicKey(address))
    throw new PayerNotReadyError("That is not a Stellar account address.");
  const res = await fetch(`${c.horizonUrl}/accounts/${address}`);
  if (res.status === 404) return { exists: false, trustline: false, units: 0n };
  if (!res.ok) throw new TxFailedError("Horizon could not be reached.");
  const body = (await res.json()) as {
    balances: {
      asset_code?: string;
      asset_issuer?: string;
      balance: string;
    }[];
  };
  const line = body.balances.find(
    (b) => b.asset_code === "USDC" && b.asset_issuer === c.usdcIssuer,
  );
  if (!line) return { exists: true, trustline: false, units: 0n };
  // Horizon writes 7-decimal strings ("12.3456789"); read them as integers.
  const [whole, frac = ""] = line.balance.split(".");
  return {
    exists: true,
    trustline: true,
    units:
      BigInt(whole) * 10_000_000n + BigInt(frac.padEnd(7, "0").slice(0, 7)),
  };
}

export { StrKey };

/** A transaction's hash and source, as signed or not: signing changes neither. */
export function hashAndSource(txXdr: string): { hash: string; source: string } {
  let tx: ReturnType<typeof TransactionBuilder.fromXDR>;
  try {
    tx = TransactionBuilder.fromXDR(txXdr, config().passphrase);
  } catch {
    throw new TxFailedError("That is not a Stellar transaction.");
  }
  if (tx instanceof FeeBumpTransaction)
    throw new TxFailedError(
      "Sign the transaction as it was given, not wrapped.",
    );
  const hash = Array.from(tx.hash(), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return { hash, source: tx.source };
}

// ── classic assets: balances, DEX quotes, path payments ──────────────────

/** `CODE:ISSUER` (or "native") as the SDK's Asset. */
export function assetOf(id: string): Asset {
  if (id === "native") return Asset.native();
  const [code, issuer] = id.split(":");
  return new Asset(code, issuer);
}

/** Horizon's 7-decimal strings ("12.3456789") as integer base units. */
export function unitsOf(amount: string): bigint {
  const [whole, frac = ""] = amount.split(".");
  return BigInt(whole) * 10_000_000n + BigInt(frac.padEnd(7, "0").slice(0, 7));
}

/** Base units as Horizon's 7-decimal string. */
export function amountOf(units: bigint): string {
  const whole = units / 10_000_000n;
  const frac = (units % 10_000_000n).toString().padStart(7, "0");
  return `${whole}.${frac}`;
}

/**
 * One classic asset's standing in an account: whether the account exists,
 * whether it has a trustline, the balance in base units, and whether the
 * issuer has frozen it (`is_authorized: false`).
 */
export async function assetStanding(
  address: string,
  asset: string,
): Promise<{
  exists: boolean;
  trustline: boolean;
  units: bigint;
  authorized: boolean;
}> {
  const c = config();
  const res = await fetch(`${c.horizonUrl}/accounts/${address}`);
  if (res.status === 404)
    return { exists: false, trustline: false, units: 0n, authorized: false };
  if (!res.ok) throw new TxFailedError("Horizon could not be reached.");
  const body = (await res.json()) as {
    balances: {
      asset_code?: string;
      asset_issuer?: string;
      balance: string;
      is_authorized?: boolean;
    }[];
  };
  const [code, issuer] = asset.split(":");
  const line = body.balances.find(
    (b) => b.asset_code === code && b.asset_issuer === issuer,
  );
  if (!line)
    return { exists: true, trustline: false, units: 0n, authorized: true };
  return {
    exists: true,
    trustline: true,
    units: unitsOf(line.balance),
    authorized: line.is_authorized !== false,
  };
}

/**
 * The best the Stellar DEX would give for selling `units` of `from` into
 * `to` right now (Horizon strict-send paths), or null when there is no
 * market at all. A quote, not a promise: the order book moves.
 */
export async function dexQuote(
  from: string,
  units: bigint,
  to: string,
): Promise<{ units: bigint; path: string[] } | null> {
  if (units <= 0n) return { units: 0n, path: [] };
  const c = config();
  // Lumens are the network's own asset and have no code or issuer.
  const q = new URLSearchParams({
    ...assetParams("source", from),
    source_amount: amountOf(units),
    destination_assets: to,
  });
  const res = await fetch(`${c.horizonUrl}/paths/strict-send?${q}`);
  if (!res.ok) throw new TxFailedError("Horizon could not quote that trade.");
  const body = (await res.json()) as {
    _embedded: {
      records: {
        destination_amount: string;
        path: {
          asset_type: string;
          asset_code?: string;
          asset_issuer?: string;
        }[];
      }[];
    };
  };
  let best: { units: bigint; path: string[] } | null = null;
  for (const r of body._embedded.records) {
    const got = unitsOf(r.destination_amount);
    if (!best || got > best.units)
      best = {
        units: got,
        path: r.path.map((p) =>
          p.asset_type === "native"
            ? "native"
            : `${p.asset_code}:${p.asset_issuer}`,
        ),
      };
  }
  return best;
}

/**
 * An unsigned path payment from `source` to itself, selling exactly
 * `sendUnits` of `send` for at least `minUnits` of `receive`, preceded by a
 * trustline for `receive` when the account has none. Classic operations:
 * nothing to simulate, and the source is the only signer.
 */
export async function preparePathPayment(input: {
  source: string;
  send: string;
  sendUnits: bigint;
  receive: string;
  minUnits: bigint;
  path: string[];
  addTrustline: boolean;
}): Promise<string> {
  const c = config();
  let account: Account;
  try {
    account = await server().getAccount(input.source);
  } catch {
    throw new PayerNotReadyError("That Stellar account does not exist yet.");
  }
  const builder = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: c.passphrase,
  });
  if (input.addTrustline)
    builder.addOperation(
      Operation.changeTrust({ asset: assetOf(input.receive) }),
    );
  builder.addOperation(
    Operation.pathPaymentStrictSend({
      sendAsset: assetOf(input.send),
      sendAmount: amountOf(input.sendUnits),
      destination: input.source,
      destAsset: assetOf(input.receive),
      destMin: amountOf(input.minUnits),
      path: input.path.map(assetOf),
    }),
  );
  return builder.setTimeout(300).build().toXDR();
}

export type DecodedPathPayment = {
  source: string;
  /** Assets with a trustline added first, as CODE:ISSUER. */
  trustlines: string[];
  send: string;
  sendUnits: bigint;
  receive: string;
  minUnits: bigint;
  destination: string;
};

const assetId = (a: Asset) =>
  a.isNative() ? "native" : `${a.getCode()}:${a.getIssuer()}`;

/** Reads back a signed path payment: optional trustlines, then exactly one strict send. */
export function decodePathPayment(signedXdr: string): DecodedPathPayment {
  const c = config();
  let tx: ReturnType<typeof TransactionBuilder.fromXDR>;
  try {
    tx = TransactionBuilder.fromXDR(signedXdr, c.passphrase);
  } catch {
    throw new TxFailedError("That is not a Stellar transaction.");
  }
  if (tx instanceof FeeBumpTransaction)
    throw new TxFailedError(
      "Sign the transaction as it was given, not wrapped.",
    );
  const trustlines: string[] = [];
  let pay: DecodedPathPayment | null = null;
  for (const op of tx.operations) {
    if (op.source && op.source !== tx.source)
      throw new TxFailedError("An operation acts for another account.");
    if (op.type === "changeTrust" && !pay && "code" in op.line)
      trustlines.push(assetId(op.line as Asset));
    else if (op.type === "pathPaymentStrictSend" && !pay)
      pay = {
        source: tx.source,
        trustlines,
        send: assetId(op.sendAsset),
        sendUnits: unitsOf(op.sendAmount),
        receive: assetId(op.destAsset),
        minUnits: unitsOf(op.destMin),
        destination: op.destination,
      };
    else throw new TxFailedError("That transaction does more than a trade.");
  }
  if (!pay) throw new TxFailedError("That transaction is not a trade.");
  return pay;
}

/**
 * A transaction someone else built for the owner to sign (Gaian's order
 * payment), read back into plain data for `checkGaianPayment`. Reading it
 * decides nothing; the check does.
 */
export function readPayment(xdrText: string): ReadPayment {
  const c = config();
  let tx: ReturnType<typeof TransactionBuilder.fromXDR>;
  try {
    tx = TransactionBuilder.fromXDR(xdrText, c.passphrase);
  } catch {
    throw new TxFailedError("That is not a Stellar transaction.");
  }
  if (tx instanceof FeeBumpTransaction)
    throw new TxFailedError(
      "Sign the transaction as it was given, not wrapped.",
    );
  const memo: ReadPayment["memo"] =
    tx.memo.type === "text"
      ? {
          type: "text",
          // SDK 17 hands a text memo back as a Uint8Array, not a string.
          value:
            tx.memo.value instanceof Uint8Array
              ? Buffer.from(tx.memo.value).toString("utf8")
              : String(tx.memo.value ?? ""),
        }
      : tx.memo.type === "none"
        ? { type: "none" }
        : { type: "other" };
  const maxTime = tx.timeBounds ? Number(tx.timeBounds.maxTime) : null;
  return {
    source: tx.source,
    memo,
    maxTime,
    foreignOpSource: tx.operations.some(
      (op) => op.source !== undefined && op.source !== tx.source,
    ),
    ops: tx.operations.map((op): ReadPayment["ops"][number] => {
      if (op.type === "payment")
        return {
          type: "payment",
          destination: op.destination,
          asset: assetId(op.asset),
          units: unitsOf(op.amount),
        };
      if (op.type === "pathPaymentStrictReceive")
        return {
          type: "pathPaymentStrictReceive",
          destination: op.destination,
          sendAsset: assetId(op.sendAsset),
          sendMaxUnits: unitsOf(op.sendMax),
          destAsset: assetId(op.destAsset),
          destUnits: unitsOf(op.destAmount),
        };
      return { type: "other", name: op.type };
    }),
  };
}

/**
 * What a path payment actually delivered, read from the transaction's own
 * result on chain (not from a quote): the strict send's `last.amount`.
 */
/**
 * A transaction result as plain data. SDK 17 hands back its own XDR class,
 * whose fields are read through `toXdrObject()`, not the accessor methods
 * the older classes had.
 */
type ResultObject = {
  result: {
    code: number;
    results?: {
      code: number;
      tr?: Record<string, unknown> & { type: number };
    }[];
  };
};

function resultObject(r: unknown): ResultObject | null {
  const o = r as { toXdrObject?: () => ResultObject } | null;
  return o?.toXdrObject ? o.toXdrObject() : null;
}

export async function pathPaymentDelivered(hash: string): Promise<bigint> {
  const tx = await server().getTransaction(hash);
  if (tx.status !== rpc.Api.GetTransactionStatus.SUCCESS)
    throw new TxPendingError();
  for (const r of resultObject(tx.resultXdr)?.result.results ?? []) {
    const res = r.tr?.pathPaymentStrictSendResult as
      | { success?: { last?: { amount?: bigint | string } } }
      | undefined;
    const amount = res?.success?.last?.amount;
    if (amount !== undefined) return BigInt(amount);
  }
  throw new TxFailedError("That transaction did not trade.");
}

/** Operation failures worth a sentence of their own (Stellar's result codes). */
const OP_FAILURES: Record<string, Record<number, string>> = {
  pathPaymentStrictSendResult: {
    [-2]: "Your wallet does not hold that much.",
    [-10]:
      "There is not enough on the DEX's order book to fill that trade. Try less.",
    [-12]:
      "The price moved past the limit allowed while you were signing. Nothing was traded; try again, or allow a little more.",
    [-4]: "The issuer has frozen this token in your wallet.",
    [-7]: "The issuer has not authorised your wallet to hold this token.",
  },
  changeTrustResult: {
    [-4]: "Your wallet needs 0.5 XLM more to hold a new token (Stellar's reserve for a trustline).",
  },
  invokeHostFunctionResult: {
    [-3]: "The transaction ran out of the resources it was given. Start again; the network fee is re-estimated each time.",
    [-5]: "The transaction's fee did not cover what it did. Start again.",
  },
};

/** Why a transaction failed, in a sentence, from its result and diagnostics. */
export function failureSentence(
  resultXdr: unknown,
  diagnostics: unknown[] = [],
  contractId?: string,
): string {
  const o = resultObject(resultXdr);
  if (o?.result.code === -3)
    return "The transaction expired before it reached the network. Start again.";
  for (const r of o?.result.results ?? []) {
    for (const [key, sentences] of Object.entries(OP_FAILURES)) {
      const code = (r.tr?.[key] as { code?: number } | undefined)?.code;
      if (code !== undefined && code < 0 && sentences[code])
        return sentences[code];
    }
  }
  // A contract that refused says so in its diagnostic events: Error(Contract, #n).
  const text = diagnostics
    .map((d) => {
      try {
        return JSON.stringify(
          (d as { toXdrObject?: () => unknown }).toXdrObject?.() ?? d,
          (_k, v) => (typeof v === "bigint" ? v.toString() : v),
        );
      } catch {
        return "";
      }
    })
    .join(" ");
  // The state the transaction was simulated against moved before it landed
  // (a pool updates its emissions once a ledger passes): simulating again
  // includes what it needs.
  if (text.includes("outside of the footprint"))
    return "Something it touches changed between building and sending it (the pool updates itself as ledgers pass). Nothing moved; start again and it will be built against the new state.";
  const m = /"contractCode":(\d+)|Error\(Contract, #(\d+)\)/.exec(text);
  if (m)
    return simulationSentence(`Error(Contract, #${m[1] ?? m[2]})`, contractId);
  return "The transaction failed on chain.";
}

/**
 * The issuer's own price for an Etherfuse Stablebond, in the bond's
 * currency, from its public API (`tokenPriceDecimal`). Mainnet only: the
 * sandbox's tokens have no published price. Null when it cannot be read;
 * the market quote still stands.
 */
export async function issuerBondPrice(
  code: string,
): Promise<{ priceE7: bigint; currency: string } | null> {
  if (config().network !== "mainnet") return null;
  try {
    const res = await fetch("https://api.etherfuse.com/lookup/stablebonds");
    if (!res.ok) return null;
    const body = (await res.json()) as {
      stablebonds: {
        symbol: string;
        tokenPriceDecimal: string;
        bondCurrency: string;
      }[];
    };
    const bond = body.stablebonds.find((b) => b.symbol === code);
    if (!bond) return null;
    return {
      priceE7: unitsOf(bond.tokenPriceDecimal),
      currency: bond.bondCurrency,
    };
  } catch {
    return null;
  }
}

/** Blend's testnet faucet (blend-ui `NEXT_PUBLIC_FAUCET_URL`). */
const BLEND_FAUCET =
  "https://ewqw4hx7oa.execute-api.us-east-1.amazonaws.com/getAssets";
/** The classic asset behind Blend's test USDC (SAC CAQCFVLO…RCJU). */
export const BLEND_TEST_USDC =
  "USDC:GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56";

/**
 * Testnet only: Blend's faucet, which answers with a transaction its issuer
 * has already signed: a trustline and a payment for each of its test tokens
 * (1000 USDC among them) to `address`. The wallet adds its own signature.
 * Claus signs nothing; `completeFaucet` checks it is only that before sending.
 */
export async function blendFaucet(address: string): Promise<string> {
  if (config().network !== "testnet")
    throw new TxFailedError("Test tokens exist only on testnet.");
  const res = await fetch(
    `${BLEND_FAUCET}?userId=${encodeURIComponent(address)}`,
  );
  if (!res.ok)
    throw new TxFailedError("Blend's faucet did not answer. Try again.");
  return (await res.text()).trim();
}

/**
 * A faucet transaction may only add trustlines for, and pay into, `address`,
 * from the test token's issuer. Anything else is refused before it is sent.
 */
export function checkFaucet(
  signedXdr: string,
  address: string,
  issuer = BLEND_TEST_USDC.split(":")[1],
): void {
  const c = config();
  const tx = TransactionBuilder.fromXDR(signedXdr, c.passphrase);
  if (tx instanceof FeeBumpTransaction)
    throw new TxFailedError("That is not the faucet's transaction.");
  if (tx.source !== issuer)
    throw new TxFailedError("That is not the faucet's transaction.");
  for (const op of tx.operations) {
    const ok =
      (op.type === "changeTrust" && op.source === address) ||
      (op.type === "payment" &&
        op.destination === address &&
        (op.source ?? tx.source) === issuer);
    if (!ok) throw new TxFailedError("That is not the faucet's transaction.");
  }
}

/** Horizon's query parameters for one side of a pair, under `prefix`. */
function assetParams(prefix: string, asset: string): Record<string, string> {
  if (asset === "native") return { [`${prefix}_asset_type`]: "native" };
  const [code, issuer] = asset.split(":");
  return {
    [`${prefix}_asset_type`]:
      code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12",
    [`${prefix}_asset_code`]: code,
    [`${prefix}_asset_issuer`]: issuer,
  };
}

async function horizon<T>(path: string, q: Record<string, string>): Promise<T> {
  const c = config();
  const res = await fetch(`${c.horizonUrl}${path}?${new URLSearchParams(q)}`);
  if (!res.ok) throw new TxFailedError("Horizon could not be reached.");
  return (await res.json()) as T;
}

/**
 * What the Stellar DEX holds and has done for `base` priced in `counter`:
 * the order book, the latest trades and a day of hourly candles. Three
 * reads, each Horizon's own answer; nothing here is computed.
 */
export async function dexMarket(base: string, counter: string) {
  const now = Date.now();
  const hour = 3_600_000;
  const end = Math.floor(now / hour) * hour + hour;
  const [book, recent, hours] = await Promise.all([
    horizon<{ bids: unknown[]; asks: unknown[] }>("/order_book", {
      ...assetParams("selling", base),
      ...assetParams("buying", counter),
      limit: "20",
    }),
    horizon<{ _embedded: { records: unknown[] } }>("/trades", {
      ...assetParams("base", base),
      ...assetParams("counter", counter),
      order: "desc",
      limit: "20",
    }),
    horizon<{ _embedded: { records: unknown[] } }>("/trade_aggregations", {
      ...assetParams("base", base),
      ...assetParams("counter", counter),
      start_time: String(end - 24 * hour),
      end_time: String(end),
      resolution: String(hour),
      limit: "24",
    }),
  ]);
  return {
    bids: book.bids,
    asks: book.asks,
    trades: recent._embedded.records,
    candles: hours._embedded.records,
  };
}

/**
 * What a wallet holds for a swap: its lumens and what the reserve locks of
 * them, and one classic asset. Read from Horizon, where the account lives.
 */
export async function walletHoldings(
  address: string,
  asset: string,
): Promise<{
  exists: boolean;
  xlmUnits: bigint;
  subentries: number;
  sponsoring: number;
  sponsored: number;
  xlmSellingLiabilities: bigint;
  assetUnits: bigint;
  trustline: boolean;
}> {
  const c = config();
  const res = await fetch(`${c.horizonUrl}/accounts/${address}`);
  if (res.status === 404)
    return {
      exists: false,
      xlmUnits: 0n,
      subentries: 0,
      sponsoring: 0,
      sponsored: 0,
      xlmSellingLiabilities: 0n,
      assetUnits: 0n,
      trustline: false,
    };
  if (!res.ok) throw new TxFailedError("Horizon could not be reached.");
  const body = (await res.json()) as {
    subentry_count: number;
    num_sponsoring?: number;
    num_sponsored?: number;
    balances: {
      asset_type: string;
      asset_code?: string;
      asset_issuer?: string;
      balance: string;
      selling_liabilities?: string;
    }[];
  };
  const native = body.balances.find((b) => b.asset_type === "native");
  const [code, issuer] = asset.split(":");
  const line = body.balances.find(
    (b) => b.asset_code === code && b.asset_issuer === issuer,
  );
  return {
    exists: true,
    xlmUnits: native ? unitsOf(native.balance) : 0n,
    subentries: body.subentry_count,
    sponsoring: body.num_sponsoring ?? 0,
    sponsored: body.num_sponsored ?? 0,
    xlmSellingLiabilities: native?.selling_liabilities
      ? unitsOf(native.selling_liabilities)
      : 0n,
    assetUnits: line ? unitsOf(line.balance) : 0n,
    trustline: Boolean(line),
  };
}

/**
 * Testnet only: asks Friendbot to create `address` with lumens. Signs
 * nothing; Friendbot pays from its own account. An account that already
 * exists is refused by Friendbot, which is not a failure here.
 */
export async function friendbot(address: string): Promise<void> {
  const c = config();
  if (c.network !== "testnet")
    throw new StellarOffError("Friendbot only exists on testnet.");
  const res = await fetch(
    `${FRIENDBOT_URL}?addr=${encodeURIComponent(address)}`,
    { signal: AbortSignal.timeout(20_000) },
  ).catch(() => null);
  if (!res)
    throw new TxFailedError("Friendbot did not answer. Try again in a minute.");
  if (res.ok || res.status === 400) return;
  throw new TxFailedError("Friendbot did not answer. Try again in a minute.");
}
