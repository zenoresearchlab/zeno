import assert from "node:assert/strict";
import test from "node:test";
import { classifierLimits, classifyText, sampleText, starterCategories } from "../lib/dashboard/private-ai.ts";

const themes = [
  { label: "Garden", examples: "green\nsoil" },
  { label: "Ocean", examples: "blue water" },
];

test("the starter model recognizes both English support topics", () => {
  const billing = classifyText(sampleText, starterCategories);
  assert.equal(billing.status, "classified");
  assert.equal(billing.label, "Billing");
  assert.ok(billing.matches.includes("refund"));
  const technical = classifyText("Getting a password reset error", starterCategories);
  assert.equal(technical.status, "classified");
  assert.equal(technical.label, "Technical support");
  assert.ok(technical.matches.includes("password"));
});

test("editable examples drive the classifier with equal priors and repeated-word evidence", () => {
  assert.equal(classifyText("soil water", themes).status, "inconclusive");
  assert.deepEqual(classifyText("water blue blue soil unknown", themes), {
    status: "classified", label: "Ocean", matches: ["blue", "water"],
  });
  assert.deepEqual(classifyText("water", [
    { label: "Greenhouse", examples: "water\n\n compost" },
    { label: "Beach", examples: "sand surf" },
  ]), { status: "classified", label: "Greenhouse", matches: ["water"] });
});

test("out-of-vocabulary, shared and filler terms produce an inconclusive result", () => {
  const categories = [
    { label: "A", examples: "the common apple pear orange" },
    { label: "B", examples: "common bean" },
  ];
  for (const input of ["🥝 !", "the and please", "bananas", "common", "unseen common"]) {
    assert.equal(classifyText(input, categories).status, "inconclusive", input);
  }
  assert.deepEqual(classifyText("unknown common bean", categories), {
    status: "classified", label: "B", matches: ["bean"],
  });
});

test("the classifier abstains if smoothing alone favors a class with no supporting word", () => {
  const categories = [
    { label: "A", examples: "salt " + "pepper ".repeat(50) },
    { label: "B", examples: "cocoa" },
  ];
  assert.equal(classifyText("salt", categories).status, "inconclusive");
});

test("normalization and tokenization treat equivalent accented and full-width words alike", () => {
  const categories = [
    { label: " Drinks ", examples: "Café\nthé" },
    { label: "Desserts", examples: "crème\nflan" },
  ];
  assert.deepEqual(classifyText("ＣＡＦＥ\u0301!", categories), {
    status: "classified", label: "Drinks", matches: ["café"],
  });
});

test("the result explains the prediction with at most six distinct supporting words", () => {
  const examples = "red green pink black brown purple yellow";
  const result = classifyText(examples, [
    { label: "Color", examples },
    { label: "Size", examples: "tall wide" },
  ]);
  assert.equal(result.status, "classified");
  assert.equal(result.matches.length, 6);
  assert.equal(new Set(result.matches).size, 6);
});

test("invalid inputs and ambiguous labels yield actionable errors without throwing", () => {
  for (const input of [null, 14, "", "  ", "x".repeat(classifierLimits.input + 1)]) {
    assert.equal(classifyText(input, themes).status, "invalid");
  }
  for (const categories of [
    null, [], new Array(2), [themes[0]], [themes[0], null], [...themes, themes[0]],
    [{ label: " ", examples: "vegetables" }, themes[1]],
    [{ label: "ocean", examples: "vegetables" }, themes[1]],
    [{ label: " ＯＣＥＡＮ ", examples: "vegetables" }, themes[1]],
    [{ label: "x".repeat(classifierLimits.label + 1), examples: "fruit" }, themes[1]],
    [themes[0], { label: "Fruit", examples: "" }],
    [themes[0], { label: "Fruit", examples: "the and a" }],
    [themes[0], { label: "Fruit", examples: 4 }],
    [themes[0], { label: "Fruit", examples: "x".repeat(classifierLimits.examples + 1) }],
  ]) {
    const result = classifyText("soil", categories);
    assert.equal(result.status, "invalid");
    assert.ok(result.reason.length);
  }
  const padded = {
    label: "x".repeat(classifierLimits.label),
    examples: "soil".padEnd(classifierLimits.examples),
  };
  assert.equal(classifyText("soil".padEnd(classifierLimits.input), [padded, themes[1]]).status, "classified");
});
