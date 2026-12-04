import type { ReactNode } from "react";
import styles from "../documentation.module.css";
export { CodeBlock } from "./code-block";

export function DocTable({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return <div className={styles.tableScroll} role="region" aria-label={headers.join(", ")} tabIndex={0}>
    <table>
      <thead><tr>{headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
      <tbody>{rows.map((cells, i) => <tr key={i}>{cells.map((cell, j) =>
        j === 0 ? <th key={j} scope="row">{cell}</th> : <td key={j}>{cell}</td>
      )}</tr>)}</tbody>
    </table>
  </div>;
}

export function Flow({ label, steps }: { label: string; steps: { title: string; detail: string }[] }) {
  return <figure className={styles.flow}>
    <figcaption>{label}</figcaption>
    <ol>{steps.map(step => <li key={step.title}><strong>{step.title}</strong><span>{step.detail}</span></li>)}</ol>
  </figure>;
}
