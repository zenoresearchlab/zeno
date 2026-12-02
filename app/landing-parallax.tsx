"use client";

import { useEffect, useRef, type ReactNode } from "react";

function clampProgress(value: number) {
  return Math.max(0, Math.min(1, value));
}

export function LandingParallax({ children }: { children: ReactNode }) {
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    const content = main.current;
    if (!content) return;

    const scenes = Array.from(content.querySelectorAll<HTMLElement>("[data-parallax]"));
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const compact = window.matchMedia("(max-width: 760px)");
    let frame = 0;

    function paint() {
      frame = 0;
      const { innerHeight, scrollY } = window;
      const distance = compact.matches ? 36 : 60;
      const updates = scenes.flatMap(scene => {
        const { top, bottom, height } = scene.getBoundingClientRect();
        if (top >= innerHeight || bottom <= 0) return [];

        // The engine starts in its original position, including on taller displays.
        if (scene.dataset.parallax === "engine") {
          const documentTop = top + scrollY;
          const start = Math.max(0, documentTop - innerHeight);
          const travel = Math.max(1, documentTop + height * 0.65 - start);
          const amount = Math.min(distance, height * 0.16);
          return [{ scene, offset: clampProgress((scrollY - start) / travel) * amount }];
        }

        const progress = clampProgress((innerHeight - top) / (innerHeight + height));
        return [{ scene, offset: (progress * 2 - 1) * distance }];
      });

      for (const { scene, offset } of updates) {
        scene.style.setProperty("--landing-parallax", `${offset.toFixed(2)}px`);
      }
    }

    function schedule() {
      if (!frame) frame = window.requestAnimationFrame(paint);
    }

    const resizeObserver = new ResizeObserver(schedule);

    function stop() {
      window.cancelAnimationFrame(frame);
      frame = 0;
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("pageshow", schedule);
      resizeObserver.disconnect();
      for (const scene of scenes) scene.style.removeProperty("--landing-parallax");
    }

    const syncMotionPreference = () => {
      if (reducedMotion.matches) {
        stop();
        return;
      }
      window.addEventListener("scroll", schedule, { passive: true });
      window.addEventListener("resize", schedule);
      window.addEventListener("pageshow", schedule);
      resizeObserver.observe(content);
      schedule();
    };

    syncMotionPreference();
    reducedMotion.addEventListener("change", syncMotionPreference);
    return () => {
      stop();
      reducedMotion.removeEventListener("change", syncMotionPreference);
    };
  }, []);

  return <main id="main" ref={main}>{children}</main>;
}
