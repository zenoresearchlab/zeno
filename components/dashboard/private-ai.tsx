"use client";

import { useState } from "react";
import {
  classifierLimits, classifyText, sampleText, starterCategories,
  type Classification, type TrainingCategory,
} from "@/lib/dashboard/private-ai";
import { Icon, Panel } from "./ui";
import styles from "./private-ai.module.css";

const textFieldProps = { autoComplete: "off", autoCorrect: "off", spellCheck: false } as const;
type SessionResult = Classification | { status: "cleared" };

function Result({ result }: { result: SessionResult }) {
  if (result.status === "cleared") return <p className="d-field-note">Session cleared. The starter categories are ready to use again.</p>;
  if (result.status !== "classified") {
    return (
      <div className={styles.result}>
        <h3>{result.status === "invalid" ? "Check your inputs" : "No clear match"}</h3>
        <p>{result.reason}</p>
      </div>
    );
  }
  return (
    <div className={styles.result}>
      <p className={styles.caption}>Predicted category</p>
      <strong className={styles.prediction}>{result.label}</strong>
      <p>Words supporting this prediction</p>
      <ul className={styles.words}>
        {result.matches.map(word => <li key={word}>{word}</li>)}
      </ul>
    </div>
  );
}

export function PrivateAiWorkspace() {
  const [text, setText] = useState(sampleText);
  const [categories, setCategories] = useState(starterCategories);
  const [editing, setEditing] = useState(false);
  const [result, setResult] = useState<SessionResult | null>(null);

  function editText(value: string) {
    setText(value);
    setResult(null);
  }

  function editCategory(index: number, field: keyof TrainingCategory, value: string) {
    const next: [TrainingCategory, TrainingCategory] = [...categories];
    next[index] = { ...next[index], [field]: value };
    setCategories(next);
    setResult(null);
  }

  function clearSession() {
    setText("");
    setCategories(starterCategories);
    setEditing(false);
    setResult({ status: "cleared" });
  }

  return (
    <div className="d-work-columns">
      <Panel title="Text classifier">
        <div className="d-form-body">
          <label htmlFor="ai-message">Message to classify
            <textarea
              id="ai-message" {...textFieldProps} rows={4} maxLength={classifierLimits.input}
              value={text} placeholder="Enter a message…" onChange={event => editText(event.target.value)}
            />
          </label>
          <div className={styles.privacyNote}>
            <Icon name="security" />
            <p>The classifier reads plaintext in this tab. Your message, training examples, and prediction stay in browser memory.</p>
          </div>
          <div className="d-form-actions">
            <button className="d-button d-button-yellow" type="button" onClick={() => setResult(classifyText(text, categories))}>
              Classify text
            </button>
            <button className="d-button d-button-outline" type="button" onClick={clearSession}>Clear session</button>
            {!text && categories === starterCategories && (
              <button className="d-text-button" type="button" onClick={() => editText(sampleText)}>Use sample message</button>
            )}
          </div>
          <div className={result ? undefined : "d-sr-only"} role="status" aria-atomic="true">
            {result && <Result result={result} />}
          </div>
        </div>
      </Panel>

      <Panel title="Training examples" description="This Naive Bayes classifier learns from the words in each category.">
        <div className="d-form-body">
          <div id="ai-training-examples" className={styles.categories}>
            {editing && <p className="d-field-note">Give each category a distinct name and enter one example per line.</p>}
            {categories.map((category, index) => {
              if (editing) {
                return (
                  <fieldset key={index} className={styles.categoryFields}>
                    <legend>Category {index + 1}</legend>
                    <label>Name
                      <input {...textFieldProps} value={category.label} maxLength={classifierLimits.label}
                        onChange={event => editCategory(index, "label", event.target.value)} />
                    </label>
                    <label>Examples
                      <textarea {...textFieldProps} rows={4} value={category.examples} maxLength={classifierLimits.examples}
                        onChange={event => editCategory(index, "examples", event.target.value)} />
                    </label>
                  </fieldset>
                );
              }
              const examples = category.examples.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
              return (
                <div className={styles.category} key={index}>
                  <div>
                    <h3>{category.label.trim() || `Category ${index + 1}`}</h3>
                    <small>{examples.length} {examples.length === 1 ? "example" : "examples"}</small>
                  </div>
                  {examples.length > 0 && <p>{examples[0]}</p>}
                </div>
              );
            })}
          </div>
          <div>
            <button className="d-button d-button-outline" type="button" aria-expanded={editing}
              aria-controls="ai-training-examples" onClick={() => setEditing(!editing)}>
              {editing ? "Done editing" : "Edit training examples"}
            </button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
