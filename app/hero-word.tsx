"use client";

import { useEffect, useRef } from "react";
import { AuroraText } from "@/components/magicui/aurora-text";
import styles from "./landing.module.css";

const cipher = ["7F+", "0A/", "B9:", "31=", "D4/", "E2+", "68:", "C0/"];

export function HeroWord({ children }: { children: string }) {
  const word = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const element = word.current;
    if (!element || !window.IntersectionObserver) return;
    const motion = window.matchMedia("(prefers-reduced-motion: no-preference) and (forced-colors: none)");
    let visible = false;

    const play = () => {
      if (visible && motion.matches && !document.hidden) element.dataset.decoding = "true";
    };

    const clear = () => { delete element.dataset.decoding; };

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= .45;
      if (visible) play();
      else clear();
    }, { threshold: .45 });
    observer.observe(element);

    function onHover(event: PointerEvent) {
      if (event.pointerType === "mouse") play();
    }

    const onFinish = (event: AnimationEvent) => {
      if (event.target === element.firstElementChild) clear();
    };

    element.addEventListener("pointerenter", onHover);
    element.addEventListener("animationend", onFinish);
    motion.addEventListener("change", clear);
    return () => {
      observer.disconnect();
      element.removeEventListener("pointerenter", onHover);
      element.removeEventListener("animationend", onFinish);
      motion.removeEventListener("change", clear);
      clear();
    };
  }, []);

  return (
    <span ref={word} className={styles.heroWord}>
      <AuroraText className={styles.heroInk} colors={["#22251d", "#494d32", "#8a6b10", "#34362c", "#20211b"]}>{children}</AuroraText>
      <span className={styles.cipher} aria-hidden="true">
        {cipher.map(glyphs => (
          <span className={styles.glyphSlot} key={glyphs}>
            <span className={styles.glyphStrip}>{Array.from(glyphs).join("\n")}</span>
          </span>
        ))}
      </span>
    </span>
  );
}
