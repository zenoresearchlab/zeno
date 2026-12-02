// Optional local settlement worker. Only the chain can authorize a request.
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { getProtocolDb } from "../lib/protocol/db";
import { selectedAssetNetwork } from "../lib/assets/network-mode";
import { relayAssetBatch } from "../lib/assets/service";

const batchSize = 8;
const pageDelay = 2000;
const sweepDelay = 20000;
const leaseDuration = 120000;

type Cursor = { after: number; through: number };
type Advance = (
  cursor: Cursor,
  limit: number,
) => Promise<{ cursor: Cursor; scanned: number; advanced: number; wrapped: boolean }>;
type Progress = { after_row: number; through_row: number; due: number; lease_until: number; errors: number };
type Outcome = { wait: number; advanced: number; unavailable: boolean };

function setup(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS asset_relay_progress (
      id INTEGER PRIMARY KEY CHECK(id=1), after_row INTEGER NOT NULL DEFAULT 0, through_row INTEGER NOT NULL DEFAULT 0,
      due INTEGER NOT NULL DEFAULT 0, lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0, errors INTEGER NOT NULL DEFAULT 0);
    INSERT OR IGNORE INTO asset_relay_progress(id) VALUES(1)`);
}

/** Persist progress beside operation records. A crash before checkpointing
 * rechecks the same bounded page; the contracts authorize each settlement once. */
export async function runRelayTick(db: DatabaseSync, advance: Advance = relayAssetBatch): Promise<Outcome> {
  setup(db);
  const now = Date.now(),
    lease = randomUUID();
  const acquired = db
    .prepare(
      `UPDATE asset_relay_progress SET lease=?,lease_until=?
    WHERE id=1 AND due<=? AND lease_until<=? RETURNING *`,
    )
    .get(lease, now + leaseDuration, now, now) as Progress | undefined;
  if (!acquired) {
    const existing = db
      .prepare("SELECT due,lease_until FROM asset_relay_progress WHERE id=1")
      .get() as Progress;
    return {
      wait: Math.max(250, Math.min(sweepDelay, Math.max(existing.due, existing.lease_until) - now)),
      advanced: 0,
      unavailable: false,
    };
  }
  const heartbeat = setInterval(() => {
    try {
      db.prepare("UPDATE asset_relay_progress SET lease_until=? WHERE id=1 AND lease=?").run(
        Date.now() + leaseDuration,
        lease,
      );
    } catch {
      /* An expired lease can be reclaimed safely using the same chain receipts. */
    }
  }, leaseDuration / 3);
  heartbeat.unref();
  try {
    const result = await advance({ after: acquired.after_row, through: acquired.through_row }, batchSize);
    const wait = result.wrapped ? sweepDelay : pageDelay;
    db.prepare(
      `UPDATE asset_relay_progress SET after_row=?,through_row=?,due=?,lease=NULL,lease_until=0,errors=0
      WHERE id=1 AND lease=?`,
    ).run(result.cursor.after, result.cursor.through, Date.now() + wait, lease);
    return { wait, advanced: result.advanced, unavailable: false };
  } catch {
    const errors = Math.min(4, acquired.errors + 1),
      wait = Math.min(60000, 5000 * 2 ** (errors - 1));
    db.prepare(
      `UPDATE asset_relay_progress SET due=?,errors=?,lease=NULL,lease_until=0
      WHERE id=1 AND lease=?`,
    ).run(Date.now() + wait, errors, lease);
    return { wait, advanced: 0, unavailable: true };
  } finally {
    clearInterval(heartbeat);
  }
}

async function main() {
  const target = selectedAssetNetwork();
  if (target === "local" && process.env.ZENO_LOCAL_CHAINS !== "1")
    throw new Error("Enable ZENO_LOCAL_CHAINS=1 for this disposable relay.");
  if (process.argv.slice(2).some((arg) => arg !== "--once")) throw new Error("Usage: assets:relay [--once]");
  const once = process.argv.includes("--once");
  const db = getProtocolDb(),
    stop = new AbortController();
  const cancel = () => stop.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    console.log(`Asset relay ready for ${target}. Checking confirmed wallet requests.`);
    while (!stop.signal.aborted) {
      const outcome = await runRelayTick(db);
      if (outcome.unavailable)
        console.error("Asset route unavailable. The relay will retry from its checkpoint.");
      if (outcome.advanced) console.log("Advanced asset requests:", outcome.advanced);
      if (once) {
        if (outcome.unavailable) process.exitCode = 1;
        break;
      }
      try {
        await delay(outcome.wait, undefined, { signal: stop.signal });
      } catch (error) {
        if (!stop.signal.aborted) throw error;
      }
    }
  } finally {
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Asset relay unavailable.");
    process.exitCode = 1;
  });
}
