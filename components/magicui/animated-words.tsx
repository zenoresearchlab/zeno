"use client";

// Based on Magic UI Text Animate. See LICENSE.md in this directory.
import { Fragment, useRef } from "react";
import { useInView } from "motion/react";
import styles from "./text-effects.module.css";

type AnimatedWordsProps = {
  text: string;
  by?: "word" | "character";
  effect?: "resolve" | "lift" | "ink";
  onLoad?: boolean;
};

export function AnimatedWords({ text, by = "word", effect = "resolve", onLoad = false }: AnimatedWordsProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: effect === "resolve" ? "0px" : "0px 0px 20px 0px" });
  const words = text.split(" ");
  const headingStep = by === "character" ? 48 : 80;
  // Longer paragraphs should settle as quickly as a short introduction.
  const stagger = effect === "ink" ? Math.min(24, 350 / Math.max(1, words.length - 1)) : headingStep;
  let segmentIndex = 0;

  return (
    <span ref={ref} className={styles.text} data-effect={effect} data-entered={onLoad || inView}>
      <span className={styles.srOnly}>{text}</span>
      <span aria-hidden="true">
        {words.map((word, index) => (
          <Fragment key={index}>
            {index > 0 && " "}
            <span className={styles.word}>
              {(by === "character" ? Array.from(word) : [word]).map((segment, position) => (
                <span
                  key={position}
                  className={styles.segment}
                  style={{ animationDelay: `calc(var(--text-delay, 0ms) + ${Math.round(segmentIndex++ * stagger)}ms)` }}
                >
                  {segment}
                </span>
              ))}
            </span>
          </Fragment>
        ))}
      </span>
    </span>
  );
}
