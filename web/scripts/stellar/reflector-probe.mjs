// Asks Reflector's fiat FX feed what it actually serves, by simulation (no
// fees, no key). Run: node scripts/stellar/reflector-probe.mjs [testnet|mainnet]
// What it prints is what docs/HACKATHON.md §3.4 and features/stellar/fx.ts rely on.
import {
  Account,
  BASE_FEE,
  Contract,
  Networks,
  nativeToScVal,
  rpc,
  scValToNative,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";

const network = process.argv[2] === "mainnet" ? "mainnet" : "testnet";
const FEED = {
  testnet: "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
  mainnet: "CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC",
}[network];
const RPC =
  process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
const SOURCE = "GCS3J6OYLOY4DIG7HRFLTA6E2EBB6TCEWC62V6IDT5PM7OZUHNLFOPZU";
const server = new rpc.Server(RPC);
const passphrase = network === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;

async function view(fn, ...args) {
  const tx = new TransactionBuilder(new Account(SOURCE, "0"), {
    fee: BASE_FEE,
    networkPassphrase: passphrase,
  })
    .addOperation(new Contract(FEED).call(fn, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) return { error: sim.error.slice(0, 160) };
  return scValToNative(sim.result.retval);
}

const other = (sym) =>
  xdr.ScVal.scvVec([
    nativeToScVal("Other", { type: "symbol" }),
    nativeToScVal(sym, { type: "symbol" }),
  ]);
const show = (v) =>
  JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

console.log("feed", network, FEED);
for (const fn of ["base", "decimals", "resolution", "last_timestamp"])
  console.log(fn, show(await view(fn)));
const assets = await view("assets");
console.log("assets", show(assets));
const now = Math.floor(Date.now() / 1000);
for (const sym of [
  "IDR",
  "MXN",
  "TRY",
  "CLP",
  "BRL",
  "PHP",
  "ARS",
  "EUR",
  "NGN",
  "KES",
]) {
  const p = await view("lastprice", other(sym));
  const age = p?.timestamp ? `${now - Number(p.timestamp)}s old` : "";
  console.log("lastprice", sym, show(p), age);
}
