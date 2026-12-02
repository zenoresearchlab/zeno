import { keccak256, TransactionReceiptNotFoundError, type Address, type Hex } from "viem";
import { getProtocolDb } from "../protocol/db";
import {
  operatorBudgets,
  operatorTransactionBudget,
  publicOperatorAccount,
  publicOperatorMode,
  robinhoodClient,
  type RobinhoodChain,
} from "./robinhood";

type Entry = { nonce: number; hash: Hex; raw: Hex };
function journal() {
  const db = getProtocolDb();
  db.exec(`CREATE TABLE IF NOT EXISTS asset_operator_txs(
    chain INTEGER NOT NULL, account TEXT NOT NULL, nonce INTEGER NOT NULL, endpoint TEXT NOT NULL,
    request TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, raw TEXT NOT NULL, spend_day TEXT NOT NULL,
    fee_bound INTEGER NOT NULL CHECK(fee_bound>0), PRIMARY KEY(chain,account,nonce));
    CREATE INDEX IF NOT EXISTS asset_operator_request ON asset_operator_txs(chain,account,endpoint,request,nonce);
    CREATE INDEX IF NOT EXISTS asset_operator_budget ON asset_operator_txs(chain,account,spend_day)`);
  return db;
}

async function broadcast(client: ReturnType<typeof robinhoodClient>, entry: Entry) {
  try {
    const result = await client.sendRawTransaction({ serializedTransaction: entry.raw });
    if (result !== entry.hash) throw new Error("Unexpected transaction hash.");
  } catch {
    // A timeout or an already-known response can follow a successful broadcast.
    // The next reconciliation broadcasts exactly the same signed transaction.
    throw new Error("Operator broadcast is pending. Retry settlement with the same request.");
  }
  return entry.hash;
}

export async function estimateOperatorFee(chain: RobinhoodChain, account: Address, to: Address, data: Hex) {
  const client = robinhoodClient(chain);
  const [network, estimate, price, balance] = await Promise.all([
    client.getChainId(),
    client.estimateGas({ account, to, data }),
    client.getGasPrice(),
    client.getBalance({ address: account, blockTag: "pending" }),
  ]);
  if (network !== chain || price <= BigInt(0))
    throw new Error("Robinhood operator RPC identity or quote is invalid.");
  const gas = (estimate * BigInt(120) + BigInt(99)) / BigInt(100);
  const fee = gas * price;
  if (fee <= BigInt(0) || fee > operatorTransactionBudget())
    throw new Error("The settlement estimate exceeds the configured operator transaction budget.");
  if (balance < fee) throw new Error("The operator wallet needs ETH to cover the settlement fee.");
  return { gas, price, fee };
}

export async function submitOperatorSettlement(
  chain: RobinhoodChain,
  operator: Address,
  endpoint: Address,
  id: Hex,
  data: Hex,
) {
  if (publicOperatorMode() !== "file") throw new Error("The operator confirms settlements in its wallet.");
  const client = robinhoodClient(chain);
  const account = await publicOperatorAccount(operator),
    limits = operatorBudgets(),
    db = journal();
  const who = operator.toLowerCase(),
    where = endpoint.toLowerCase();
  const existing = db
    .prepare(
      `SELECT nonce,hash,raw FROM asset_operator_txs WHERE chain=? AND account=?
    AND endpoint=? AND request=? ORDER BY nonce DESC LIMIT 1`,
    )
    .get(chain, who, where, id) as Entry | undefined;
  if (existing) {
    try {
      const receipt = await client.getTransactionReceipt({ hash: existing.hash });
      if (receipt.status === "success") return existing.hash;
      // A reverted settlement consumed its nonce. A fresh estimate below checks
      // the newly calculated compare-and-set transition before another signature.
    } catch (error) {
      if (!(error instanceof TransactionReceiptNotFoundError)) throw error;
      const nextFinalized = await client.getTransactionCount({ address: operator, blockTag: "finalized" });
      if (nextFinalized <= existing.nonce) return broadcast(client, existing);
    }
  }
  const [{ gas, price, fee }, nonce] = await Promise.all([
    estimateOperatorFee(chain, operator, endpoint, data),
    client.getTransactionCount({ address: operator, blockTag: "pending" }),
  ]);
  // A crash between journalling and broadcasting can leave the next RPC nonce
  // reserved for a different request, including a subsequently cancelled one.
  // Release the queue by broadcasting the original, already-budgeted signature.
  // Two conflicting signed requests must never be broadcast for the same nonce.
  const reserved = db
    .prepare("SELECT nonce,hash,raw FROM asset_operator_txs WHERE chain=? AND account=? AND nonce=?")
    .get(chain, who, nonce) as Entry | undefined;
  if (reserved) {
    await broadcast(client, reserved);
    throw new Error("A previously reserved operator transaction was retried. Check settlement again.");
  }
  const raw = await account.signTransaction({
    type: "legacy",
    chainId: chain,
    to: endpoint,
    data,
    nonce,
    gas,
    gasPrice: price,
    value: BigInt(0),
  });
  const hash = keccak256(raw),
    day = new Date().toISOString().slice(0, 10);
  db.exec("BEGIN IMMEDIATE");
  try {
    const spent = db
      .prepare(
        "SELECT CAST(COALESCE(SUM(fee_bound),0) AS TEXT) AS amount FROM asset_operator_txs WHERE chain=? AND account=? AND spend_day=?",
      )
      .get(chain, who, day) as { amount: string };
    if (BigInt(spent.amount) + fee > limits.day)
      throw new Error("The operator daily signing budget has been reached.");
    // Competing processes may have estimated/derived the same nonce. Only one
    // can reserve and broadcast it; never hand a conflicting signature to RPC.
    const current = db
      .prepare(
        "SELECT hash FROM asset_operator_txs WHERE chain=? AND account=? AND endpoint=? AND request=? ORDER BY nonce DESC LIMIT 1",
      )
      .get(chain, who, where, id);
    if (current?.hash !== existing?.hash)
      throw new Error("Another worker already handled this settlement. Check again.");
    const added = db
      .prepare("INSERT OR IGNORE INTO asset_operator_txs VALUES(?,?,?,?,?,?,?,?,?)")
      .run(chain, who, nonce, where, id, hash, raw, day, fee);
    if (!added.changes)
      throw new Error("The settlement signer is busy. Retry after the pending transaction.");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return broadcast(client, { nonce, hash, raw });
}
