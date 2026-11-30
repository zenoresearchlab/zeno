"use client";

import Image from "next/image";
import { useId, useState } from "react";
import { Ripple } from "@/components/magicui/ripple";
import engineImage from "@/public/images/zeno-engine.webp";
import styles from "./landing.module.css";
import inspector from "./engine-model.module.css";

const layers = [
  { name: "Input", description: "Start with a private account balance and a public minimum.", x: "66%", y: "31%" },
  { name: "Policy", description: "Check whether the private balance meets the minimum.", x: "69%", y: "62%" },
  { name: "Output", description: "Share the eligibility decision while keeping the balance private.", x: "63%", y: "81%" },
];

export function EngineModel() {
  const [closeUp, setCloseUp] = useState(false);
  const [selection, setSelection] = useState<number | null>(null);
  const groupId = useId();
  const activeIndex = selection ?? 0;
  const layer = layers[activeIndex];

  return (
    <figure className={inspector.instrument}>
      <div className={`${styles.model} ${inspector.viewport}`} data-close-up={closeUp}>
        <div className={styles.modelImage}>
          <Image
            src={engineImage}
            alt="An exploded concept model of the Zeno engine, with an engraved graphite plate above yellow circuitry."
            fill
            preload
            sizes="(max-width: 760px) 92vw, (max-width: 1440px) 46vw, 630px"
          />
        </div>
        <div className={`${styles.modelImage} ${inspector.overlay}`} aria-hidden="true">
          <div className={inspector.plane}>
            <div className={inspector.marker} style={{ left: layer.x, top: layer.y }}>
              {selection !== null && <Ripple key={activeIndex} className={inspector.signal} mainCircleSize={24} mainCircleOpacity={0.8} numCircles={2} />}
            </div>
          </div>
        </div>
        <span className={styles.modelLabel}>
          <span className={styles.viewfinder} aria-hidden="true" />
          Engine concept
        </span>
        <span className={styles.register} aria-hidden="true" />
        <span className={styles.modelScale} aria-hidden="true" />
        <button
          type="button"
          className={styles.zoom}
          aria-label={closeUp ? "Zoom out of engine model" : "Zoom in on engine model"}
          title={closeUp ? "Zoom out" : "Zoom in"}
          onClick={() => setCloseUp(!closeUp)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 5 5M8 10.5h5" />
            {!closeUp && <path d="M10.5 8v5" />}
          </svg>
        </button>
      </div>

      <figcaption className={inspector.controls}>
        <fieldset className={inspector.selector}>
          <legend className={inspector.legend}>Inspect the engine layers</legend>
          {layers.map((entry, index) => (
            <label key={entry.name} className={inspector.option}>
              <input
                type="radio"
                name={groupId}
                checked={index === activeIndex}
                onChange={() => setSelection(index)}
                aria-controls={`${groupId}-explanation`}
              />
              <span>{entry.name}</span>
            </label>
          ))}
        </fieldset>
        <p id={`${groupId}-explanation`} aria-live="polite" aria-atomic="true">
          <span key={activeIndex}>{layer.description}</span>
        </p>
      </figcaption>
    </figure>
  );
}
