import assert from "node:assert/strict";
import test from "node:test";
import { simulateWorkflow, policyConflict } from "../lib/privacy-demo.ts";

const config = { operation: "sum", inputs: ["24", "18"], trust: "authority", disclosure: "authorized" };

test("examples produce the intended arithmetic and backend recommendation", () => {
  assert.deepEqual(simulateWorkflow(config), { ok: true, value: "42", label: "Illustrative sum", backend: "fhe" });
  assert.equal(simulateWorkflow({ ...config, operation: "average", inputs: ["12", "24", "36"], trust: "distributed" }).value, "24");
  assert.equal(simulateWorkflow({ ...config, operation: "threshold", inputs: ["18", "18"] }).value, "Condition met");
  assert.equal(simulateWorkflow({ ...config, operation: "threshold", inputs: ["17", "18"] }).value, "Condition not met");
});

test("routing refuses incompatible trust assumptions instead of silently weakening policy", () => {
  for (const operation of ["sum", "threshold"]) {
    assert.ok(policyConflict({ operation, trust: "distributed" }));
    assert.equal(simulateWorkflow({ ...config, operation, trust: "distributed" }).ok, false);
  }
  assert.equal(policyConflict({ operation: "average", trust: "distributed" }), null);
});

test("missing, invalid, unbounded, and mismatched inputs are rejected", () => {
  for (const inputs of [["", "2"], [" ", "2"], ["NaN", "2"], ["Infinity", "2"], ["1000001", "2"], ["2"], ["2", "3", "4"]]) {
    assert.equal(simulateWorkflow({ ...config, inputs }).ok, false, JSON.stringify(inputs));
  }
});

test("zero, negatives, decimals, and boundary values remain valid", () => {
  assert.equal(simulateWorkflow({ ...config, inputs: ["0", "0"] }).value, "0");
  assert.equal(simulateWorkflow({ ...config, inputs: ["-0.1", "0.3"] }).value, "0.2");
  assert.equal(simulateWorkflow({ ...config, inputs: ["1000000", "-1000000"] }).value, "0");
});
