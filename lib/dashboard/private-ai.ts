export type TrainingCategory = { label: string; examples: string };
export type Classification =
  | { status: "classified"; label: string; matches: string[] }
  | { status: "inconclusive"; reason: string }
  | { status: "invalid"; reason: string };

export const classifierLimits = { input: 4000, label: 40, examples: 6000 } as const;

export const starterCategories: [TrainingCategory, TrainingCategory] = [
  {
    label: "Billing",
    examples: [
      "Please send a copy of my invoice",
      "I need a refund for a duplicate charge",
      "My payment was declined at checkout",
      "The invoice shows a charge after cancellation",
    ].join("\n"),
  },
  {
    label: "Technical support",
    examples: [
      "The app crashes when I open settings",
      "I see a connection error on the login screen",
      "The password reset link has expired",
      "The app freezes after the update",
    ].join("\n"),
  },
];

export const sampleText = "My invoice shows a duplicate charge. Can I get a refund?";

const stopWords = new Set(
  "a an and are as at be but by can could do does for from had has have how i if in into is it me my of on or our please s t that the their this to was we were what when will with would you your".split(" "),
);

function wordCounts(text: string) {
  const counts = new Map<string, number>();
  let total = 0;
  const words = text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? [];
  for (const word of words) {
    if (stopWords.has(word)) continue;
    counts.set(word, (counts.get(word) ?? 0) + 1);
    total++;
  }
  return { counts, total };
}

export function classifyText(input: string, categories: [TrainingCategory, TrainingCategory]): Classification {
  if (typeof input !== "string" || input.length > classifierLimits.input || !input.trim()) {
    return { status: "invalid", reason: `Enter between 1 and ${classifierLimits.input} characters to classify.` };
  }
  if (!Array.isArray(categories) || categories.length !== 2) {
    return { status: "invalid", reason: "Provide two training categories." };
  }
  for (const category of categories) {
    if (typeof category?.label !== "string" || category.label.length > classifierLimits.label || !category.label.trim()) {
      return { status: "invalid", reason: `Give each category a name of up to ${classifierLimits.label} characters.` };
    }
    if (typeof category.examples !== "string" || category.examples.length > classifierLimits.examples) {
      return { status: "invalid", reason: `Use up to ${classifierLimits.examples} characters of examples per category.` };
    }
  }
  const labels = categories.map(({ label }) => label.normalize("NFKC").trim().toLowerCase());
  if (labels[0] === labels[1]) {
    return { status: "invalid", reason: "Give the two categories different names." };
  }

  const [first, second] = categories.map(({ examples }) => wordCounts(examples));
  if (!first.total || !second.total) {
    return { status: "invalid", reason: "Add an example with a topic word to each category." };
  }
  const vocabulary = new Set([...first.counts.keys(), ...second.counts.keys()]);
  const evidence = [];
  let score = 0;
  for (const [word, frequency] of wordCounts(input).counts) {
    const firstCount = first.counts.get(word) ?? 0;
    const secondCount = second.counts.get(word) ?? 0;
    // Ignore unknown words and equal counts so corpus size alone cannot turn either into evidence.
    if (firstCount === secondCount) continue;
    // Equal class priors cancel in the log odds. Add-one smoothing handles unseen words in either category.
    const firstLikelihood = (firstCount + 1) / (first.total + vocabulary.size);
    const secondLikelihood = (secondCount + 1) / (second.total + vocabulary.size);
    const contribution = frequency * Math.log(firstLikelihood / secondLikelihood);
    score += contribution;
    evidence.push({ word, contribution });
  }
  if (!evidence.length) {
    return { status: "inconclusive", reason: "The text has no words that distinguish these categories. Try more specific examples." };
  }
  if (Math.abs(score) < 1e-9) {
    return { status: "inconclusive", reason: "The examples give both categories equal support. Add more distinctive examples." };
  }
  const winner = score > 0 ? first : second;
  const matches = evidence
    .filter(({ word, contribution }) => winner.counts.has(word) && Math.sign(contribution) === Math.sign(score))
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
    .slice(0, 6)
    .map(({ word }) => word);
  if (!matches.length) {
    return { status: "inconclusive", reason: "The text needs a clearer match to the training examples." };
  }
  return { status: "classified", label: categories[score > 0 ? 0 : 1].label.trim(), matches };
}
