// Adapted from Magic UI: https://magicui.design/docs/components/aurora-text
// MIT License; see LICENSE.md in this directory.
import type { ReactNode } from "react";
import styles from "./text-effects.module.css";

type AuroraTextProps = {
  children: ReactNode;
  className?: string;
  colors?: string[];
  speed?: number;
};

export function AuroraText({
  children,
  className = "",
  colors = ["#FF0080", "#7928CA", "#0070F3", "#38bdf8"],
  speed = 1,
}: AuroraTextProps) {
  return (
    <span className={`${styles.aurora} ${className}`}>
      <span
        className={styles.ink}
        style={{
          backgroundImage: `linear-gradient(105deg, ${[...colors, colors[0]].join(", ")})`,
          animationDuration: `${4 / speed}s`,
        }}
      >
        {children}
      </span>
    </span>
  );
}
