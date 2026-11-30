"use client";

import { useId, useState } from "react";
import { Icon } from "@/components/dashboard/ui";
import { operations, simulateWorkflow } from "@/lib/privacy-demo";
import styles from "./protocol-cards.module.css";

const inputPairs = [operations.sum.defaults, ["36", "28"]] as const;
const pairLabels = inputPairs.map(pair => pair.join(" + "));
const thresholds = ["40", "60"];
const thresholdLabels = thresholds.map(value => `≥ ${value}`);
const audiences = ["Recipient only", "Everyone"];

interface ExampleCardProps {
  icon: string;
  title: string;
  description: string;
  question: string;
  options: string[];
  selected: number;
  onSelect: (index: number) => void;
  resultLabel: string;
  result: string;
}

function ExampleCard({
  icon, title, description, question, options, selected, onSelect, resultLabel, result,
}: ExampleCardProps) {
  const id = useId();
  return (
    <article className={styles.card}>
      <div className={styles.summary}>
        <span className={styles.icon}><Icon name={icon} /></span>
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
      <fieldset className={styles.controls}>
        <legend>{question}</legend>
        <div className={styles.options}>
          {options.map((label, index) => (
            <label key={label}>
              <input
                type="radio"
                name={id}
                checked={selected === index}
                onChange={() => onSelect(index)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <output className={styles.readout} aria-live="polite" aria-atomic="true">
        <span>{resultLabel}</span>
        <strong key={result}>{result}</strong>
      </output>
    </article>
  );
}

export function ProtocolCards() {
  const [pair, setPair] = useState(0);
  const [threshold, setThreshold] = useState(0);
  const [audience, setAudience] = useState(0);
  const sum = simulateWorkflow({ operation: "sum", inputs: [...inputPairs[pair]], trust: "authority", disclosure: "authorized" });
  const total = sum.ok ? sum.value : "Unavailable";
  const check = simulateWorkflow({ operation: "threshold", inputs: [total, thresholds[threshold]], trust: "authority", disclosure: "public" });

  return (
    <div className={styles.cards}>
      <ExampleCard
        icon="security"
        title="Compute privately"
        description="Calculate with encrypted inputs so the underlying values can stay confidential."
        question="Sample inputs"
        options={pairLabels}
        selected={pair}
        onSelect={setPair}
        resultLabel="Sample total"
        result={total}
      />
      <ExampleCard
        icon="proofs"
        title="Verify a claim"
        description="Prove that a condition holds while keeping the evidence behind it private."
        question="Check the total"
        options={thresholdLabels}
        selected={threshold}
        onSelect={setThreshold}
        resultLabel="Claim"
        result={check.ok ? check.value : "Unavailable"}
      />
      <ExampleCard
        icon="keys"
        title="Choose who sees the result"
        description="Specify which outputs an application can share and who may receive them."
        question="Share the total with"
        options={audiences}
        selected={audience}
        onSelect={setAudience}
        resultLabel="Public view"
        result={audience === 0 ? "Hidden" : total}
      />
    </div>
  );
}
