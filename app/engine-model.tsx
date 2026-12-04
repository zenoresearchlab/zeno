"use client";

import { useEffect, useId, useRef, useState } from "react";
import { EngineDrawing } from "./engine-drawing";
import type { mountEngineScene } from "./engine-scene";
import inspector from "./engine-model.module.css";

const stages = [
  { kind: "input", name: "Encrypt", station: "Source client", description: "Your browser encrypts 17 and 25. On the local Gateway route, your wallet signs a transaction that records a commitment to the encrypted inputs." },
  { kind: "policy", name: "Compute", station: "ZENO Engine", description: "After the destination receiver accepts the request, the Engine adds the two encrypted inputs off-chain and returns an encrypted sum." },
  { kind: "output", name: "Decrypt", station: "Original tab", description: "Once the receiver records the result digest, the sending wallet can retrieve the encrypted sum. The original browser tab holds the key and decrypts the result to 42." },
] as const;

export function EngineModel() {
  const [closeUp, setCloseUp] = useState(false);
  const [paused, setPaused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [ready, setReady] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReturnType<typeof mountEngineScene> | null>(null);
  const groupId = useId();
  const stage = stages[activeIndex];
  const controls = useRef({ kind: stage.kind, closeUp, paused });
  const motionLabel = paused ? "Play model animation" : "Pause model animation";

  useEffect(() => {
    controls.current = { kind: stage.kind, closeUp, paused };
    scene.current?.update(stage.kind, closeUp, paused);
  }, [stage.kind, closeUp, paused]);

  useEffect(() => {
    const element = viewport.current;
    if (ready || !element) return;
    const observer = new IntersectionObserver(([entry]) => {
      element.toggleAttribute("data-fallback-visible", entry.isIntersecting);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      element.removeAttribute("data-fallback-visible");
    };
  }, [ready]);

  useEffect(() => {
    let disposed = false;
    async function load() {
      try {
        const { mountEngineScene } = await import("./engine-scene");
        if (disposed || !canvas.current || !viewport.current) return;
        const stations = viewport.current.querySelectorAll<HTMLElement>("[data-station]");
        scene.current = mountEngineScene(canvas.current, viewport.current, setReady, Array.from(stations));
        const { kind, closeUp, paused } = controls.current;
        scene.current.update(kind, closeUp, paused);
      } catch (error) {
        // The prerendered drawing supports stage selection even without WebGL.
        if (disposed) return;
        if (process.env.NODE_ENV === "development") console.warn("Zeno engine preview unavailable.", error);
        setReady(false);
      }
    }
    void load();
    return () => {
      disposed = true;
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  return (
    <figure className={inspector.instrument} aria-label="Illustration of a local encrypted computation">
      <div
        ref={viewport}
        className={inspector.viewport}
        data-close-up={closeUp}
        data-paused={paused}
        data-renderer={ready ? "webgl" : "drawing"}
        data-parallax="engine"
      >
        {!ready && <EngineDrawing activeLayer={stage.kind} />}
        <canvas ref={canvas} className={inspector.canvas} data-ready={ready}
          role="img" aria-hidden={!ready} tabIndex={ready ? 0 : -1}
          aria-label="The browser encrypts the inputs, the Engine adds them, and the original tab decrypts the result. Drag or use the arrow keys to rotate. Press Home to reset the view."
          title="Drag to rotate" />
        <div className={inspector.markers} aria-hidden="true">
          {stages.map(entry => (
            <span key={entry.kind} className={inspector.marker} data-station={entry.kind} data-selected={stage.kind === entry.kind}>
              {entry.station}
            </span>
          ))}
        </div>
      </div>

      <figcaption className={inspector.controls}>
        <div className={inspector.tools}>
          <fieldset className={inspector.selector}>
            <legend className={inspector.legend}>Inspect a stage of the encrypted calculation</legend>
            {stages.map((entry, index) => (
              <label key={entry.name} className={inspector.option}>
                <input
                  type="radio"
                  name={groupId}
                  checked={index === activeIndex}
                  onChange={() => setActiveIndex(index)}
                  aria-controls={`${groupId}-explanation`}
                />
                <span>{entry.name}</span>
              </label>
            ))}
          </fieldset>
          <button
            type="button"
            className={`${inspector.toolButton} ${inspector.motionToggle}`}
            aria-label={motionLabel}
            title={motionLabel}
            onClick={() => setPaused(current => !current)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              {paused ? <path d="M7 4.5v15l12-7.5Z" /> : <path d="M6 4h4v16H6zm8 0h4v16h-4z" />}
            </svg>
          </button>
          <button
            type="button"
            className={inspector.toolButton}
            aria-label={closeUp ? "Zoom out of protocol model" : "Zoom in on protocol model"}
            title={closeUp ? "Zoom out" : "Zoom in"}
            onClick={() => setCloseUp(current => !current)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m16 16 5 5M8 10.5h5" />
              {!closeUp && <path d="M10.5 8v5" />}
            </svg>
          </button>
        </div>
        <p id={`${groupId}-explanation`} aria-live="polite" aria-atomic="true">
          {stage.description}
        </p>
      </figcaption>
    </figure>
  );
}
