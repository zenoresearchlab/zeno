import {
  encodeFunctionData,
  getAddress,
  isAddress,
  isAddressEqual,
  isHash,
  keccak256,
  stringToHex,
  zeroAddress,
  zeroHash,
  TransactionNotFoundError,
  TransactionReceiptNotFoundError,
  type Address,
  type Hex,
} from "viem";
import { matchesAssetNetwork, selectedPublicAssetChain } from "./network-mode";
import { checkAssetAdmission, readAssetAdmissionPolicy } from "./admission-policy";
import {
  getPublicOperatorAccess,
  isRobinhoodChain,
  publicOperatorMode,
  publicSettlementReady,
  robinhoodNetwork,
} from "./robinhood";
import {
  admitAssetAmount,
  applyAssetDelta,
  assetCipherRef,
  getAssetPublicContext,
  publicAssetAmount,
  revealAssetAmount,
  revealAssetBalance,
} from "./asset-crypto";
import {
  assetAbi,
  assetClient,
  assetEndpoint,
  checkShieldCapacity,
  quoteAssetTransaction,
  quoteWalletSettlement,
  readCustodyAccounting,
  writeAssetSettlement,
  assetEventTx,
  assetOperator,
  assetRequestId,
  tokenAbi,
  verifiedAssetRoute,
  type AssetRoute,
} from "./contracts";
import {
  assetBinding,
  assetKinds,
  maxAssetUnits,
  type AssetChain,
  type AssetKind,
  type AssetSnapshot,
  type PreparedAsset,
} from "./types";
import {
  assetDb,
  auditBalanceRead,
  byId,
  byNonce,
  history,
  operatorQueue,
  publicOperation,
  readCipher,
  recordCipher,
  recordTransferAccess,
  type AssetRow,
} from "./store";

export type AssetSession = { address: Address; chainId: number };
type Input = Record<string, unknown>;
const lower = (address: Address) => address.toLowerCase() as Address;
function peer(chain: AssetChain): 31337 | 31338 {
  if (chain === 31337) return 31338;
  if (chain === 31338) return 31337;
  throw new Error("This Robinhood deployment has no configured confidential bridge.");
}
const kindIndex = (kind: AssetKind) => assetKinds.indexOf(kind);

function chainOf(session: AssetSession): AssetChain {
  if (!matchesAssetNetwork(session.chainId)) throw new Error("Connect to the configured asset network.");
  return session.chainId;
}
function deploymentId(route: AssetRoute) {
  return keccak256(
    stringToHex(
      [
        route.sourceGenesis,
        route.destinationGenesis,
        route.sourceBlock,
        route.destinationBlock,
        route.assets.tokenTx,
        route.assets.canonicalTx,
        route.assets.satelliteTx,
      ].join("/"),
    ),
  );
}
function address(value: unknown) {
  if (typeof value !== "string" || !isAddress(value) || isAddressEqual(value, zeroAddress))
    throw new Error("A valid wallet address is required.");
  return lower(getAddress(value));
}
function hash(value: unknown): Hex {
  if (typeof value !== "string" || !isHash(value) || value.toLowerCase() === zeroHash)
    throw new Error("Invalid request reference.");
  return value.toLowerCase() as Hex;
}
function selectRow(route: AssetRoute, id: unknown) {
  const row = byId(hash(id));
  if (!row || row.deployment !== deploymentId(route)) throw new Error("Asset request unavailable.");
  return row;
}
function own(row: AssetRow, session: AssetSession) {
  if (row.owner !== lower(session.address) || row.chain !== chainOf(session))
    throw new Error("Use the originating wallet and network for this request.");
}
function walletSettlement(route: AssetRoute) {
  return isRobinhoodChain(route.sourceChain) && publicOperatorMode() === "wallet";
}
function isWalletOperator(route: AssetRoute, session: AssetSession) {
  return (
    walletSettlement(route) &&
    session.chainId === route.sourceChain &&
    isAddressEqual(route.operator, session.address)
  );
}
function requestData(row: AssetRow) {
  return encodeFunctionData({
    abi: assetAbi,
    functionName: "request",
    args: [kindIndex(row.kind), row.recipient, row.nonce, row.amount_ref, BigInt(row.public_units)],
  });
}

export async function assetSnapshot(session: AssetSession, includeBalanceRef = false): Promise<AssetSnapshot> {
  const wallet = lower(session.address),
    selected = selectedPublicAssetChain();
  const base: AssetSnapshot = {
    available: false,
    reason: "",
    deployment: null,
    chain: session.chainId,
    canonicalChain: selected ?? 31337,
    bridgeChain:
      selected === null && (session.chainId === 31337 || session.chainId === 31338)
        ? peer(session.chainId)
        : null,
    wallet,
    token: null,
    canonical: null,
    satellite: null,
    publicUnits: null,
    allowance: null,
    canClaim: false,
    decimals: 6,
    maxUnits: String(maxAssetUnits),
    admission: readAssetAdmissionPolicy(),
    operations: [],
  };
  if (!matchesAssetNetwork(session.chainId)) {
    if (selected !== null)
      return { ...base, reason: `Switch to ${robinhoodNetwork(selected).name} (chain ${selected}) to use mock USDC in this workspace.` };
    return {
      ...base,
      reason: isRobinhoodChain(session.chainId)
        ? `Mock USDC is not configured for ${robinhoodNetwork(session.chainId).name} in this workspace.`
        : "This workspace supports mock USDC on local chains 31337 and 31338.",
    };
  }
  let route: AssetRoute;
  try {
    route = await verifiedAssetRoute(session.chainId);
  } catch {
    return {
      ...base,
      reason:
        selected !== null
          ? `This workspace could not verify the mock USDC vault on ${robinhoodNetwork(selected).name}.`
          : "This workspace could not verify the local mock USDC endpoints.",
    };
  }
  const deployment = deploymentId(route);
  Object.assign(base, {
    deployment,
    token: route.assets.token,
    canonical: route.assets.canonical,
    satellite: selected === null ? route.assets.satellite : null,
    operations: history(deployment, wallet),
    operatorWallet: walletSettlement(route) ? route.operator : null,
  });
  if (isWalletOperator(route, session)) base.operatorRequests = operatorQueue(deployment, wallet);
  try {
    base.custody = await readCustodyAccounting(route);
  } catch {
    return { ...base, reason: "Canonical mock asset custody could not be verified. Settlement is paused." };
  }
  if (session.chainId === route.sourceChain) {
    const contract = { address: route.assets.token, abi: tokenAbi } as const;
    const client = assetClient(route.sourceChain);
    const [balance, allowance, claimed] = await Promise.all([
      client.readContract({ ...contract, functionName: "balanceOf", args: [wallet] }),
      client.readContract({ ...contract, functionName: "allowance", args: [wallet, route.assets.canonical] }),
      client.readContract({ ...contract, functionName: "claimed", args: [wallet] }),
    ]);
    Object.assign(base, { publicUnits: String(balance), allowance: String(allowance), canClaim: !claimed });
  }
  if (!isWalletOperator(route, session) && !getPublicOperatorAccess(session.chainId, wallet))
    return {
      ...base,
      reason: "Settlement sponsorship is unavailable for this wallet on the selected network.",
    };
  if (!(await publicSettlementReady(session.chainId, route.operator)))
    return { ...base, reason: "Settlement requires the configured operator and gas budget." };
  try {
    await getAssetPublicContext();
  } catch {
    return { ...base, reason: "The asset key service is unavailable." };
  }
  if (includeBalanceRef) base.balanceRef = await readBalanceRef(route, chainOf(session), wallet, true);
  return { ...base, available: true };
}

async function quote(route: AssetRoute, row: AssetRow): Promise<PreparedAsset> {
  const operation = publicOperation(row),
    result = { operation, quote: null, approval: null };
  if (row.source_tx || row.submitted_tx || row.status !== "awaiting wallet") return result;
  checkAssetAdmission(readAssetAdmissionPolicy(), row.kind, row.chain === route.sourceChain,
    row.recipient === row.owner, BigInt(row.public_units));
  const endpoint = assetEndpoint(route, row.chain);
  const custody = await readCustodyAccounting(route);
  if (row.kind === "shield") {
    const c = { abi: tokenAbi, address: route.assets.token } as const,
      client = assetClient(row.chain);
    const [balance, allowance] = await Promise.all([
      client.readContract({ ...c, functionName: "balanceOf", args: [row.owner] }),
      client.readContract({ ...c, functionName: "allowance", args: [row.owner, endpoint] }),
    ]);
    const units = BigInt(row.public_units);
    checkShieldCapacity(custody, units);
    if (balance < units) throw new Error("Insufficient public mock USDC.");
    if (allowance < units)
      return {
        ...result,
        approval: await quoteAssetTransaction(row.chain, {
          from: row.owner,
          to: c.address,
          data: encodeFunctionData({ abi: tokenAbi, functionName: "approve", args: [endpoint, units] }),
        }),
      };
  }
  return {
    ...result,
    quote: await quoteAssetTransaction(row.chain, { from: row.owner, to: endpoint, data: requestData(row) }),
  };
}

export async function prepareAsset(session: AssetSession, input: Input) {
  const chain = chainOf(session),
    owner = lower(session.address);
  const kind = input.kind as AssetKind;
  if (!assetKinds.includes(kind)) throw new Error("Unknown asset operation.");
  const custody = kind === "shield" || kind === "unshield";
  const recipient = address(input.recipient ?? (custody ? owner : null)),
    nonce = hash(input.nonce);
  if (custody && (chain !== (selectedPublicAssetChain() ?? 31337) || recipient !== owner))
    throw new Error("Use your own wallet on the canonical custody network.");
  if (kind === "bridge" && isRobinhoodChain(chain))
    throw new Error("No confidential bridge is configured on this deployment.");
  if (!getPublicOperatorAccess(chain, owner) || !getPublicOperatorAccess(chain, recipient))
    throw new Error("Settlement sponsorship must be enabled for both participating wallets.");
  if (kind === "send" && recipient === owner) throw new Error("Choose a different recipient for Send.");
  if (
    Object.keys(input).some(
      (k) => !["action", "kind", "recipient", "nonce", custody ? "publicUnits" : "sealed"].includes(k),
    )
  )
    throw new Error("Unexpected asset request fields.");
  const publicUnits = custody ? input.publicUnits : "0";
  if (
    typeof publicUnits !== "string" ||
    (custody && (!/^[1-9][0-9]{0,10}$/.test(publicUnits) || BigInt(publicUnits) > maxAssetUnits))
  )
    throw new Error("Enter a supported positive quantity in six-decimal base units.");
  if (!custody && (typeof input.sealed !== "string" || input.sealed.length > 2048 || !input.sealed))
    throw new Error("A sealed transfer amount is required.");
  const route = await verifiedAssetRoute(chain),
    deployment = deploymentId(route);
  if (!(await publicSettlementReady(chain, route.operator)))
    throw new Error("Settlement signer or fee budget unavailable.");
  const binding = assetBinding(deployment, chain, kind, owner, recipient, nonce);
  const tag = keccak256(stringToHex(custody ? publicUnits : (input.sealed as string)));
  let row = byNonce(deployment, chain, owner, nonce);
  if (!row) {
    checkAssetAdmission(readAssetAdmissionPolicy(), kind, chain === route.sourceChain,
      recipient === owner, BigInt(publicUnits));
    const amount = custody
      ? await publicAssetAmount(BigInt(publicUnits), binding)
      : await admitAssetAmount(binding, input.sealed as string);
    const ref = assetCipherRef(amount);
    const id = assetRequestId(
      route,
      chain,
      owner,
      kindIndex(kind),
      recipient,
      nonce,
      ref,
      BigInt(publicUnits),
    );
    const db = assetDb(),
      now = new Date().toISOString();
    db.exec("BEGIN IMMEDIATE");
    try {
      recordCipher(ref, amount);
      db.prepare(
        `INSERT INTO asset_operations(id,deployment,chain,kind,owner,recipient,nonce,binding,amount_ref,public_units,input_tag,status,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,'awaiting wallet',?,?) ON CONFLICT(deployment,chain,owner,nonce) DO NOTHING`,
      ).run(id, deployment, chain, kind, owner, recipient, nonce, binding, ref, publicUnits, tag, now, now);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    row = byNonce(deployment, chain, owner, nonce)!;
  }
  if (row.binding !== binding || row.input_tag !== tag)
    throw new Error("This wallet nonce already belongs to a different request.");
  return quote(route, row);
}

function readBalanceRef(route: AssetRoute, chain: AssetChain, owner: Address, forDisclosure: boolean) {
  return assetClient(chain).readContract({
    abi: assetAbi,
    address: assetEndpoint(route, chain),
    functionName: "balanceRef",
    args: [owner],
    blockTag: forDisclosure && isRobinhoodChain(chain) ? "finalized" : "latest",
  });
}
async function previous(route: AssetRoute, chain: AssetChain, owner: Address, forDisclosure = false) {
  const ref = await readBalanceRef(route, chain, owner, forDisclosure);
  if (ref === zeroHash) return { ref, body: null };
  const body = readCipher(ref);
  if (assetCipherRef(body) !== ref) throw new Error("Balance commitment mismatch.");
  return { ref, body };
}
async function transition(
  route: AssetRoute,
  chain: AssetChain,
  owner: Address,
  amount: string,
  direction: "credit" | "debit",
) {
  const state = await previous(route, chain, owner);
  const body = await applyAssetDelta(owner, chain, state.body, amount, direction);
  const next = assetCipherRef(body);
  // Persist the authenticated preimage before submitting its commitment. A worker
  // can recover from chain logs even if it exits immediately after mining.
  recordCipher(next, body);
  return [state.ref, next] as const;
}
function amountOf(row: AssetRow) {
  const body = readCipher(row.amount_ref);
  if (assetCipherRef(body) !== row.amount_ref) throw new Error("Amount commitment mismatch.");
  return body;
}

async function settlementArgs(route: AssetRoute, row: AssetRow) {
  const chain = row.chain,
    amount = amountOf(row);
  const sender = await transition(
    route,
    chain,
    row.owner,
    amount,
    row.kind === "shield" ? "credit" : "debit",
  );
  const receiver =
    row.kind === "send"
      ? await transition(route, chain, row.recipient, amount, "credit")
      : ([zeroHash, zeroHash] as const);
  return [row.id, sender[0], sender[1], receiver[0], receiver[1]] as const;
}
async function destinationSettlement(route: AssetRoute, row: AssetRow) {
  const dest = peer(row.chain);
  await readCustodyAccounting(route);
  const [prev, next] = await transition(route, dest, row.recipient, amountOf(row), "credit");
  return assetOperator(dest, route).writeContract({
    chain: null,
    address: assetEndpoint(route, dest),
    abi: assetAbi,
    functionName: "receiveBridge",
    args: [row.id, row.owner, row.recipient, row.nonce, row.amount_ref, prev, next],
  });
}

async function resolveSubmission(route: AssetRoute, row: AssetRow, submitted: Hex) {
  const client = assetClient(row.chain);
  try {
    const tx = await client.getTransaction({ hash: submitted });
    if (
      !tx.to ||
      !isAddressEqual(tx.to, assetEndpoint(route, row.chain)) ||
      !isAddressEqual(tx.from, row.owner) ||
      tx.input !== requestData(row) ||
      tx.value !== BigInt(0)
    )
      throw new Error("Wallet transaction does not match this asset request.");
    assetDb().prepare("UPDATE asset_operations SET submitted_tx=? WHERE id=?").run(submitted, row.id);
    const receipt = await client.getTransactionReceipt({ hash: submitted });
    if (receipt.status === "reverted") {
      assetDb()
        .prepare("UPDATE asset_operations SET error=?,submitted_tx=NULL WHERE id=? AND source_tx IS NULL")
        .run("Wallet transaction reverted. Review a fresh quote to retry.", row.id);
    }
  } catch (error) {
    if (error instanceof TransactionNotFoundError && row.submitted_tx === submitted) {
      assetDb()
        .prepare(
          "UPDATE asset_operations SET submitted_tx=NULL,error=? WHERE id=? AND submitted_tx=? AND source_tx IS NULL",
        )
        .run(
          "The node no longer sees this wallet transaction. Check your wallet before retrying.",
          row.id,
          submitted,
        );
    }
    if (!(error instanceof TransactionNotFoundError) && !(error instanceof TransactionReceiptNotFoundError))
      throw error;
  }
}

// Each invocation advances at most one chain. The event indexed by request ID
// is authoritative even when an earlier submitter lost its transaction hash.
export async function resumeAsset(session: AssetSession, id: unknown, submitted?: unknown) {
  if (selectedPublicAssetChain() !== null) chainOf(session);
  const route = await verifiedAssetRoute(),
    row = selectRow(route, id);
  if (![row.owner, row.recipient].includes(lower(session.address)) && !isWalletOperator(route, session))
    throw new Error("Asset request unavailable.");
  await advanceAsset(route, row, submitted);
  let current = byId(row.id)!;
  if (!current.source_tx && ![row.owner, row.recipient].includes(lower(session.address)))
    throw new Error("Asset request unavailable.");
  if (
    row.status === "failed" &&
    current.status === "failed" &&
    walletSettlement(route) &&
    row.owner === lower(session.address)
  ) {
    assetDb()
      .prepare(
        "UPDATE asset_operations SET status='pending',error=NULL,updated_at=? WHERE id=? AND status='failed'",
      )
      .run(new Date().toISOString(), row.id);
    current = byId(row.id)!;
  }
  return publicOperation(current, session.address);
}

async function confirmedRequest(route: AssetRoute, row: AssetRow) {
  const chain = row.chain;
  if (!matchesAssetNetwork(chain) || (isRobinhoodChain(chain) && row.kind === "bridge"))
    throw new Error("Request network does not match the asset deployment.");
  const source = await assetEventTx(route, chain, row.id, "Requested");
  if (!source) return null;
  const entry = await assetClient(chain).readContract({
    address: assetEndpoint(route, chain),
    abi: assetAbi,
    functionName: "requests",
    args: [row.id],
  });
  if (
    !isAddressEqual(entry[0], row.owner) ||
    !isAddressEqual(entry[1], row.recipient) ||
    entry[2] !== kindIndex(row.kind) ||
    entry[3] !== row.amount_ref ||
    entry[4] !== BigInt(row.public_units) ||
    assetRequestId(route, chain, row.owner, entry[2], row.recipient, row.nonce, row.amount_ref, entry[4]) !==
      row.id
  )
    throw new Error("Confirmed source request does not match the encrypted operation.");
  return { source, status: entry[5] };
}

async function advanceAsset(route: AssetRoute, row: AssetRow, submitted?: unknown) {
  const db = assetDb(),
    chain = row.chain,
    timestamp = () => new Date().toISOString();
  const request = await confirmedRequest(route, row);
  if (!request) {
    if (submitted || row.submitted_tx)
      await resolveSubmission(route, row, hash(submitted ?? row.submitted_tx));
    return;
  }
  const { source, status } = request;
  if (submitted && hash(submitted) !== source) throw new Error("Incorrect source transaction.");
  db.prepare(
    "UPDATE asset_operations SET source_tx=?,status='pending',error=NULL,updated_at=? WHERE id=? AND status='awaiting wallet'",
  ).run(source, timestamp(), row.id);
  if (status === 3) {
    const cancellation = await assetEventTx(route, chain, row.id, "Cancelled");
    if (!cancellation) return;
    db.prepare(
      "UPDATE asset_operations SET status='cancelled',settlement_tx=?,error=NULL,updated_at=? WHERE id=?",
    ).run(cancellation, timestamp(), row.id);
    return;
  }
  let settlement = await assetEventTx(route, chain, row.id, "Settled");
  // The sequencer may already have applied the debit while the corresponding
  // block is still awaiting finality. Re-evaluating now would use the new balance.
  if (status === 2 && !settlement) return;
  const step = async (dest: boolean) => {
    const network = dest ? peer(chain) : chain;
    try {
      const tx = dest
        ? await destinationSettlement(route, row)
        : await writeAssetSettlement(route, chain, await settlementArgs(route, row));
      await assetClient(network).waitForTransactionReceipt({
        hash: tx,
        timeout: 12000,
        pollingInterval: 100,
      });
    } catch (error) {
      // Only policy rejection of the caller's own confirmed debit is reported as
      // failed. A concurrent CAS loss, a pending receipt or an offline relay can retry.
      if (!dest && error instanceof Error && error.message === "Insufficient confidential balance.") {
        db.prepare(
          "UPDATE asset_operations SET status='failed',error=?,updated_at=? WHERE id=? AND status IN ('pending','failed')",
        ).run(
          "Insufficient confidential balance. Cancel the pending request or fund it and retry.",
          timestamp(),
          row.id,
        );
      } else {
        const message = dest
          ? "Funds remain in transit. Retry delivery when the destination and key service are available."
          : "Settlement paused. Check the network, operator gas budget and key service, then retry or cancel.";
        db.prepare(
          "UPDATE asset_operations SET error=?,updated_at=? WHERE id=? AND status IN ('pending','in transit')",
        ).run(message, timestamp(), row.id);
      }
    }
    return assetEventTx(route, network, row.id, dest ? "BridgeReceived" : "Settled");
  };
  if (!settlement) {
    if (walletSettlement(route)) return;
    if (!getPublicOperatorAccess(chain, row.owner) || !getPublicOperatorAccess(chain, row.recipient)) return;
    settlement = await step(false);
    if (!settlement) return;
    // Deliberately checkpoint the source debit before attempting remote delivery.
    db.prepare(
      "UPDATE asset_operations SET status=?,settlement_tx=?,error=NULL,updated_at=? WHERE id=? AND destination_tx IS NULL",
    ).run(row.kind === "bridge" ? "in transit" : "completed", settlement, timestamp(), row.id);
    return;
  }
  if (row.kind === "bridge") {
    db.prepare(
      "UPDATE asset_operations SET status='in transit',settlement_tx=?,error=NULL,updated_at=? WHERE id=? AND destination_tx IS NULL",
    ).run(settlement, timestamp(), row.id);
    const destTx = (await assetEventTx(route, peer(chain), row.id, "BridgeReceived")) || (await step(true));
    if (!destTx) return;
    db.prepare("UPDATE asset_operations SET destination_tx=? WHERE id=?").run(destTx, row.id);
  }
  db.prepare(
    "UPDATE asset_operations SET status='completed',settlement_tx=?,error=NULL,updated_at=? WHERE id=? AND status<>'completed'",
  ).run(settlement, timestamp(), row.id);
}

// The local relay only reconciles requests that have a verified wallet event
// on the configured endpoint. A sweep fixes an upper bound before scanning so
// newer wallet drafts cannot starve earlier in-flight settlements.
export async function relayAssetBatch(cursor = { after: 0, through: 0 }, limit = 8) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("Invalid relay batch size.");
  const route = await verifiedAssetRoute(),
    deploy = deploymentId(route),
    db = assetDb();
  const through =
    cursor.through ||
    Number(
      db.prepare("SELECT MAX(rowid) AS id FROM asset_operations WHERE deployment=?").get(deploy)?.id ?? 0,
    );
  const rows = db
    .prepare(
      `SELECT rowid AS position,* FROM asset_operations
    WHERE deployment=? AND rowid>? AND rowid<=? AND status IN ('awaiting wallet','pending','in transit')
    ORDER BY rowid LIMIT ?`,
    )
    .all(deploy, cursor.after, through, limit) as unknown as (AssetRow & { position: number })[];
  let advanced = 0;
  for (const row of rows) {
    try {
      await advanceAsset(route, row);
      if (row.status !== byId(row.id)?.status) advanced++;
    } catch {
      /* Leave the durable request for a later pass after a node recovers. */
    }
  }
  const after = rows.at(-1)?.position ?? through;
  const wrapped = rows.length < limit || after >= through;
  return {
    cursor: wrapped ? { after: 0, through: 0 } : { after, through },
    scanned: rows.length,
    advanced,
    wrapped,
  };
}

export async function assetAction(session: AssetSession, token: string, input: Input) {
  if (selectedPublicAssetChain() !== null) chainOf(session);
  if (input.action === "prepare") return prepareAsset(session, input);
  if (input.action === "resume") return resumeAsset(session, input.id, input.submittedTx);
  const route = await verifiedAssetRoute(),
    wallet = lower(session.address);
  if (input.action === "operatorQuote") {
    if (!isWalletOperator(route, session))
      throw new Error("Connect the settlement operator wallet on this network.");
    const row = selectRow(route, input.id);
    const request = await confirmedRequest(route, row);
    if (
      request?.status !== 1 ||
      !getPublicOperatorAccess(row.chain, row.owner) ||
      !getPublicOperatorAccess(row.chain, row.recipient)
    )
      throw new Error("This request is not pending and eligible for wallet settlement.");
    try {
      const quote = await quoteWalletSettlement(route, row.chain, wallet, await settlementArgs(route, row));
      return { quote, operation: publicOperation(row, wallet) };
    } catch (error) {
      if (error instanceof Error && error.message === "Insufficient confidential balance.") {
        assetDb()
          .prepare(
            "UPDATE asset_operations SET status='failed',error=?,updated_at=? WHERE id=? AND status='pending'",
          )
          .run(
            "Insufficient confidential balance. Cancel the pending request or fund it and retry.",
            new Date().toISOString(),
            row.id,
          );
        if (wallet !== row.owner) throw new Error("The confidential transfer could not settle.");
      }
      throw error;
    }
  }
  if (input.action === "details") {
    const row = selectRow(route, input.id);
    if (row.status !== "completed" && row.owner !== wallet)
      throw new Error("Confirmed transfer information is required.");
    if (row.kind === "shield" || row.kind === "unshield") {
      if (row.owner !== wallet) throw new Error("Asset request unavailable.");
      return { units: row.public_units };
    }
    const units = await revealAssetAmount(token, row.owner, row.chain, amountOf(row), row.binding, row.id);
    recordTransferAccess(row, wallet, session.chainId, { event: "amount_read" });
    return { units };
  }
  if (input.action === "grant" || input.action === "revoke") {
    const row = selectRow(route, input.id),
      reader = address(input.reader);
    if (row.owner !== wallet || row.status !== "completed" || (row.kind !== "send" && row.kind !== "bridge"))
      throw new Error("Only the originating wallet may grant disclosure for a completed Send or Bridge.");
    if (input.action === "revoke")
      recordTransferAccess(row, wallet, session.chainId, { event: "revoke", reader });
    else {
      const expires = Number(input.expiresAt),
        now = Date.now();
      if (
        input.purpose !== "transfer amount" ||
        !Number.isSafeInteger(expires) ||
        expires <= now ||
        expires > now + 30 * 86400000
      )
        throw new Error("Choose a transfer amount grant expiring within 30 days.");
      recordTransferAccess(row, wallet, session.chainId, { event: "grant", reader, expiresAt: expires });
    }
    return { ok: true };
  }
  const chain = chainOf(session);
  if (input.action === "context") return getAssetPublicContext();
  if (input.action === "reveal") {
    const state = await previous(route, chain, wallet, true);
    const units = await revealAssetBalance(token, wallet, chain, state.body);
    auditBalanceRead(deploymentId(route), chain, wallet, state.ref);
    return { units, balanceRef: state.ref, deployment: deploymentId(route) };
  }
  if (input.action === "faucet" && chain === route.sourceChain)
    return quoteAssetTransaction(chain, {
      from: wallet,
      to: route.assets.token,
      data: encodeFunctionData({ abi: tokenAbi, functionName: "faucet" }),
    });
  const row = selectRow(route, input.id);
  own(row, session);
  if (input.action === "quote") return quote(route, row);
  if (input.action === "cancel")
    return quoteAssetTransaction(chain, {
      from: wallet,
      to: assetEndpoint(route, chain),
      data: encodeFunctionData({ abi: assetAbi, functionName: "cancel", args: [row.id] }),
    });
  throw new Error("Unknown asset operation.");
}
