"use client";

// Based on Magic UI Text Animate. See LICENSE.md in this directory.
import { Fragment, useRef } from "react";
import { useInView } from "motion/react";
import styles from "./text-effects.module.css";

type AnimatedWordsProps = {
  text: string;
  by?: "word" | "character";
  onLoad?: boolean;
};

export function AnimatedWords({ text, by = "word", onLoad = false }: AnimatedWordsProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  let segmentIndex = 0;

  return (
    <span ref={ref} className={styles.text} data-entered={onLoad || inView}>
      <span className={styles.srOnly}>{text}</span>
      <span aria-hidden="true">
        {text.split(" ").map((word, index) => (
          <Fragment key={index}>
            {index > 0 && " "}
            <span className={styles.word}>
              {(by === "character" ? Array.from(word) : [word]).map((segment, position) => (
                <span
                  key={position}
                  className={styles.segment}
                  style={{ animationDelay: `${segmentIndex++ * (by === "character" ? 48 : 80)}ms` }}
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
