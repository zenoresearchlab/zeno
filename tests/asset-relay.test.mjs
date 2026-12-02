import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { runRelayTick } from "../scripts/assets-relay.ts";

test("the local relay preserves its cursor, respects its lease and backs off failed batches", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    let release, started;
    const first = new Promise((resolve) => {
      started = resolve;
    });
    const processing = runRelayTick(db, async (cursor, limit) => {
      assert.deepEqual(cursor, { after: 0, through: 0 });
      assert.equal(limit, 8);
      started();
      await new Promise((resolve) => {
        release = resolve;
      });
      return { cursor: { after: 8, through: 12 }, scanned: 8, advanced: 1, wrapped: false };
    });
    await first;
    let extraCalls = 0;
    const idle = await runRelayTick(db, async () => {
      extraCalls++;
    });
    assert.ok(idle.wait > 0);
    assert.equal(extraCalls, 0);
    release();
    assert.equal((await processing).advanced, 1);
    const cursor = () => ({ ...db.prepare("SELECT after_row,through_row FROM asset_relay_progress").get() });
    assert.deepEqual(cursor(), { after_row: 8, through_row: 12 });
    await runRelayTick(db, async () => {
      extraCalls++;
    });
    assert.equal(extraCalls, 0);
    db.prepare("UPDATE asset_relay_progress SET due=0").run();
    const failed = await runRelayTick(db, async () => {
      throw new Error("offline");
    });
    assert.equal(failed.unavailable, true);
    assert.ok(failed.wait >= 5000);
    assert.deepEqual(cursor(), { after_row: 8, through_row: 12 });
    db.prepare("UPDATE asset_relay_progress SET due=0,lease='interrupted',lease_until=1").run();
    const resumed = await runRelayTick(db, async (position) => {
      assert.deepEqual(position, { after: 8, through: 12 });
      return { cursor: { after: 0, through: 0 }, scanned: 4, advanced: 2, wrapped: true };
    });
    assert.equal(resumed.advanced, 2);
    assert.ok(resumed.wait >= 20000);
    assert.deepEqual(cursor(), { after_row: 0, through_row: 0 });
  } finally {
    db.close();
  }
});
