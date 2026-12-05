import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { text } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import { formatUnits, getAddress, isAddress, parseUnits, zeroHash, zeroAddress } from "viem";
import { encodeVaultProof, statementHash } from "./encoding.mjs";
import { proveHolderTransition } from "./holder.mjs";
import { amountRef, balanceRef, randomSalt } from "./openings.mjs";

const field = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
class InputError extends Error {}
function check(condition, message) {
  if (!condition) throw new InputError(message);
}

function wallet(value) {
  check(typeof value === "string" && isAddress(value) && getAddress(value) !== zeroAddress, "Expected a nonzero wallet or vault address.");
  return getAddress(value);
}

function word(value) {
  check(typeof value === "string" && /^0x[0-9a-fA-F]{64}$/.test(value), "Expected a 32-byte hex value.");
  return value.toLowerCase();
}

function ref(value) {
  const result = word(value);
  check(BigInt(result) < field, "Invalid balance or amount commitment.");
  return result;
}

function decimal(value, limit = 1n << 256n) {
  check(typeof value === "string" && /^(0|[1-9][0-9]{0,77})$/.test(value) && BigInt(value) < limit, "Invalid unsigned decimal integer.");
  return value;
}

function usdUnits(value) {
  check(typeof value === "string" && /^(?:0|[1-9][0-9]{0,71})(?:\.[0-9]{1,6})?$/.test(value), "Enter a positive USDG amount with up to six decimal places.");
  const units = parseUnits(value, 6).toString();
  check(units !== "0", "The amount must be positive.");
  return decimal(units);
}

async function readSmallFile(file) {
  check(typeof file === "string" && file.length > 0, "Missing JSON input file. See --help.");
  const handle = await open(file, "r");
  try {
    const info = await handle.stat();
    check(info.isFile() && info.size <= 64 * 1024, "Expected a JSON file smaller than 64 KiB.");
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

async function readJson(file) {
  return JSON.parse(await readSmallFile(file));
}

// Copy the exact verified bytes to a private directory. The prover child and the
// recipient-proof check read this snapshot even if the release folder changes.
async function withVerifiedArtifacts(source, pin, callback) {
  const raw = await readSmallFile(join(source, "manifest.json"));
  if (pin !== undefined) {
    check(createHash("sha256").update(raw).digest("hex") === pin, "Artifact manifest differs from the pinned release.");
  }
  const manifest = JSON.parse(raw);
  check(manifest.publicSignals === 15 && (manifest.profile === "supplied-ceremony" ||
    (pin === undefined && manifest.profile === "development-only")), "Invalid ceremony profile for this context.");
  const snapshot = await mkdtemp(join(tmpdir(), "zeno-usdg-artifacts-"));
  try {
    for (const name of ["transition.wasm", "final.zkey", "vkey.json"]) {
      const digest = createHash("sha256");
      await pipeline(createReadStream(join(source, name)), async function* (chunks) {
        for await (const chunk of chunks) {
          digest.update(chunk);
          yield chunk;
        }
      }, createWriteStream(join(snapshot, name), { flags: "wx", mode: 0o600 }));
      check(digest.digest("hex") === manifest.sha256?.[name], "A proving artifact differs from the verified manifest.");
    }
    return await callback(snapshot);
  } finally {
    await rm(snapshot, { recursive: true, force: true });
  }
}

async function syncDir(path) {
  const directory = await open(path, "r");
  try { await directory.sync(); } finally { await directory.close(); }
}

async function createOutput(directory) {
  check(typeof directory === "string" && directory.length > 0, "Choose a new output directory with --out.");
  const path = resolve(directory);
  await mkdir(path, { mode: 0o700 }); // Exclusive reservation, even if another process races.
  await syncDir(dirname(path));
  return path;
}

async function save(directory, name, data) {
  const handle = await open(join(directory, name), "wx", 0o600);
  try {
    await handle.writeFile(JSON.stringify(data, null, 2) + "\n");
    await handle.sync();
  } finally {
    await handle.close();
  }
  await syncDir(directory);
}

function deployment(data) {
  check(data?.version === 1 && data.chainId === 4663, "Expected a version 1 Robinhood Chain Mainnet file.");
  const domain = word(data.domain);
  check(domain !== zeroHash, "Missing vault domain.");
  const scope = { version: 1, chainId: 4663, vault: wallet(data.vault), domain };
  if (Object.hasOwn(data, "artifactManifestSha256")) {
    check(typeof data.artifactManifestSha256 === "string" && /^[0-9a-f]{64}$/.test(data.artifactManifestSha256), "Invalid artifact manifest SHA-256.");
    scope.artifactManifestSha256 = data.artifactManifestSha256;
  }
  return scope;
}

function sameDeployment(ctx, data) {
  const other = deployment(data);
  check(other.vault === ctx.vault && other.domain === ctx.domain, "File belongs to another vault or domain.");
}

function opening(ctx, record) {
  const value = decimal(record?.value);
  const salt = decimal(record.salt, field);
  const identifier = ref(record.ref);
  if (identifier === zeroHash) {
    check(value === "0" && salt === "0", "Empty state requires a zero value and salt.");
  } else {
    check(balanceRef({ ...ctx, value, salt }) === identifier, "The recovery opening does not match its commitment.");
  }
  return { ref: identifier, value, salt };
}

async function restore(ctx, recoveryPath) {
  if (!recoveryPath) {
    check(ctx.balanceRef === zeroHash, "A nonempty commitment requires the matching --recovery file.");
    return { ref: zeroHash, value: "0", salt: "0" };
  }
  const file = await readJson(recoveryPath);
  sameDeployment(ctx, file);
  check(wallet(file.holder) === ctx.holder, "Recovery file belongs to another wallet.");
  const records = [opening(ctx, file.previous), opening(ctx, file.next)];
  const current = records.find(record => record.ref === ctx.balanceRef);
  check(current, "Neither opening in the recovery file matches the current vault reference.");
  return current;
}

function nextOpening(ctx, previous, units, debit) {
  const balance = BigInt(previous.value) + (debit ? -1n : 1n) * BigInt(units);
  check(balance >= 0n && balance < (1n << 256n), "This change exceeds the available balance or the supported range.");
  const value = balance.toString();
  const salt = randomSalt().toString();
  return { value, salt, ref: balanceRef({ ...ctx, value, salt }) };
}

function publicFile(ctx, transition) {
  return { version: 1, chainId: 4663, vault: ctx.vault, transition };
}

function leg(artifacts, ctx, transition, role, previous, next, amount, amountSalt = "0") {
  return proveHolderTransition(artifacts, {
    domain: ctx.domain, transition, leg: role, amount, amountSalt,
    oldValue: previous.value, oldSalt: previous.salt, newValue: next.value, newSalt: next.salt,
  });
}

function publicTerms(data) {
  const nonce = word(data.nonce);
  check(nonce !== zeroHash, "Nonce must be nonzero.");
  return { kind: 1, owner: wallet(data.owner), recipient: wallet(data.recipient), nonce, publicAmount: "0",
    amountCommitment: ref(data.amountCommitment), previousOwner: ref(data.previousOwner), nextOwner: ref(data.nextOwner) };
}

function transferTerms(ctx, offer) {
  sameDeployment(ctx, offer);
  check(ctx.artifactManifestSha256 === offer.artifactManifestSha256, "Offer belongs to another artifact release.");
  const terms = publicTerms(offer);
  const amount = decimal(offer.amount);
  const amountSalt = decimal(offer.amountSalt, field);
  check(terms.owner !== terms.recipient && terms.owner !== ctx.vault && terms.recipient !== ctx.vault, "Invalid transfer participants.");
  check(terms.nextOwner !== zeroHash && terms.nextOwner !== terms.previousOwner, "Expected a fresh sender commitment.");
  const commitment = amountRef({ domain: ctx.domain, sender: terms.owner, recipient: terms.recipient,
    nonce: terms.nonce, value: amount, salt: amountSalt });
  check(commitment === terms.amountCommitment, "Transfer amount opening does not match the offer.");
  return { terms, amount, amountSalt };
}

async function privateAmount() {
  if (!process.stdin.isTTY) return usdUnits((await text(process.stdin)).trim());
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try { return usdUnits((await rl.question("Agreed private amount in USDG: ")).trim()); } finally { rl.close(); }
}

const help = `Usage: node proofs/usdg/companion.mjs COMMAND --context FILE [--recovery FILE] [options]
  balance
  shield     --amount USDG --nonce BYTES32 --artifacts DIR --out NEW_DIR
  unshield   --amount USDG --artifacts DIR --out NEW_DIR
  offer      --recipient ADDRESS --artifacts DIR --out NEW_DIR
  accept     --from ADDRESS --offer FILE --artifacts DIR --out NEW_DIR
  finalize   --recovery SENDER_OFFER_RECOVERY --response FILE --artifacts DIR --out NEW_DIR
For isolated test contexts only, pass --development.
Offer and accept read the agreed private USDG amount from the terminal or stdin.
See docs/usdg-holder.md for backups, private delivery, retries and on-chain steps.`;

const flags = {
  balance: [], shield: ["amount", "nonce", "artifacts", "out"], unshield: ["amount", "artifacts", "out"],
  offer: ["recipient", "artifacts", "out"], accept: ["from", "offer", "artifacts", "out"], finalize: ["recovery", "response", "artifacts", "out"],
};

async function run() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "--help" || command === "-h") { console.log(help); return; }
  check(Object.hasOwn(flags, command), help);
  const opts = Object.fromEntries([...flags[command], "context", "recovery"].map(key => [key, { type: "string" }]));
  const { values } = parseArgs({ args, options: { ...opts, development: { type: "boolean" } } });
  check(flags[command].every(name => values[name]), help);
  const source = await readJson(values.context);
  const scope = deployment(source);
  if (values.development) check(scope.artifactManifestSha256 === undefined, "Development mode cannot override a pinned release.");
  else check(scope.artifactManifestSha256, "Expected the reviewed artifact manifest SHA-256 in the App context.");
  const ctx = { ...scope, holder: wallet(source.holder), balanceRef: ref(source.balanceRef) };
  check(ctx.holder !== ctx.vault, "The holder must be a wallet.");
  const previous = await restore(ctx, values.recovery);

  if (command === "balance") { console.log(formatUnits(BigInt(previous.value), 6) + " USDG"); return; }
  await withVerifiedArtifacts(values.artifacts, scope.artifactManifestSha256,
    artifacts => prepare(command, { ...values, artifacts }, scope, ctx, previous));
  console.log("Saved the output files. Back up recovery.private.json before continuing.");
}

async function prepare(command, values, scope, ctx, previous) {
  if (command === "shield" || command === "unshield") {
    const shield = command === "shield";
    const amount = usdUnits(values.amount);
    const nonce = shield ? word(values.nonce) : "0x" + randomBytes(32).toString("hex");
    check(nonce !== zeroHash, "Nonce must be nonzero.");
    const next = nextOpening(ctx, previous, amount, !shield);
    const transition = { kind: shield ? 0 : 2, owner: ctx.holder, recipient: ctx.holder, nonce, publicAmount: amount,
      amountCommitment: zeroHash, previousOwner: previous.ref, nextOwner: next.ref, previousRecipient: zeroHash, nextRecipient: zeroHash };
    const out = await createOutput(values.out);
    await save(out, "recovery.private.json", { ...scope, holder: ctx.holder, previous, next, statement: statementHash(ctx.domain, transition) });
    const proof = await leg(values.artifacts, ctx, transition, shield ? 0 : 3, previous, next, amount);
    await save(out, "execute.json", { ...publicFile(ctx, transition), proof: encodeVaultProof(transition, [proof]) });
    return;
  }

  if (command === "offer") {
    const recipient = wallet(values.recipient);
    check(recipient !== ctx.holder && recipient !== ctx.vault, "Select another receiving wallet.");
    const amount = await privateAmount();
    const next = nextOpening(ctx, previous, amount, true);
    const nonce = "0x" + randomBytes(32).toString("hex");
    const amountSalt = randomSalt().toString();
    const amountCommitment = amountRef({ domain: ctx.domain, sender: ctx.holder, recipient, nonce, value: amount, salt: amountSalt });
    const offer = { ...scope, owner: ctx.holder, recipient, nonce, amountCommitment, previousOwner: previous.ref, nextOwner: next.ref, amount, amountSalt };
    const out = await createOutput(values.out);
    await save(out, "recovery.private.json", { ...scope, holder: ctx.holder, previous, next, offer });
    await save(out, "offer.private.json", offer);
    return;
  }

  if (command === "accept") {
    const { terms, amount, amountSalt } = transferTerms(ctx, await readJson(values.offer));
    check(terms.recipient === ctx.holder && terms.owner === wallet(values.from), "Offer addresses differ from the intended participants.");
    check(amount === await privateAmount(), "The agreed private amount differs from the offer.");
    const next = nextOpening(ctx, previous, amount, false);
    const transition = { ...terms, previousRecipient: previous.ref, nextRecipient: next.ref };
    const statement = statementHash(ctx.domain, transition);
    const out = await createOutput(values.out);
    await save(out, "recovery.private.json", { ...scope, holder: ctx.holder, previous, next, statement });
    const credit = await leg(values.artifacts, ctx, transition, 2, previous, next, amount, amountSalt);
    const approval = { ...publicFile(ctx, transition), statement };
    await save(out, "response.json", { ...approval, credit });
    await save(out, "approval.json", approval);
    return;
  }

  const file = await readJson(values.recovery);
  const { terms, amount, amountSalt } = transferTerms(ctx, file.offer);
  const next = opening(ctx, file.next);
  check(terms.owner === ctx.holder && previous.ref === terms.previousOwner && next.ref === terms.nextOwner,
    "Sender recovery does not match the offer and current balance reference.");
  const response = await readJson(values.response);
  check(response.version === 1 && response.chainId === 4663 && wallet(response.vault) === ctx.vault, "Response belongs to another deployment.");
  const transition = { ...terms, previousRecipient: ref(response.transition.previousRecipient), nextRecipient: ref(response.transition.nextRecipient) };
  const statement = statementHash(ctx.domain, transition);
  check(Object.entries(transition).every(([key, value]) => response.transition[key] === value) && word(response.statement) === statement,
    "Recipient response does not match the sender's offer.");
  const debit = await leg(values.artifacts, ctx, transition, 1, previous, next, amount, amountSalt);
  const proof = encodeVaultProof(transition, [debit, response.credit]);
  const { initializeCurve } = await import("./runtime.mjs");
  const { groth16 } = await import("snarkjs");
  await initializeCurve();
  check(await groth16.verify(await readJson(join(values.artifacts, "vkey.json")), response.credit.publicSignals, response.credit.proof),
    "Recipient proof does not verify under the selected artifact set.");
  const out = await createOutput(values.out);
  await save(out, "recovery.private.json", { ...scope, holder: ctx.holder, previous, next, statement });
  await save(out, "execute.json", { ...publicFile(ctx, transition), proof });
}

if (import.meta.main) run().catch(error => {
  // JSON, file paths and prover errors may contain holder input.
  if (error instanceof InputError) console.error(error.message);
  else if (error?.code === "EEXIST") console.error("Output already exists. Choose a new directory.");
  else if (error?.code === "ENOENT") console.error("An input file, artifact or parent directory is missing.");
  else console.error("Could not prepare the holder file. Check the inputs and proof artifacts; keep existing recovery files.");
  process.exitCode = 1;
});
