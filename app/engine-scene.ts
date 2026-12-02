import { MathUtils, OrthographicCamera, Scene, Vector3, WebGLRenderer } from "three";
import { createEngineMesh, type EngineLayer } from "./engine-mesh";

const homeYaw = -.28;
const homePitch = .61;
const focusHeight = .45;

export function mountEngineScene(
  canvas: HTMLCanvasElement, viewport: HTMLElement, onReady: (ready: boolean) => void,
  anchors: ReadonlyArray<HTMLElement> = [],
) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  const camera = new OrthographicCamera(-3, 3, 2.5, -2.5, 0.1, 40);
  const engine = createEngineMesh();
  scene.add(engine.root);

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let angle = homeYaw;
  let elevation = homePitch;
  let hoverX = 0;
  let hoverY = 0;
  let zoomTarget = 1;
  let ready = false;
  let visible = true;
  let lost = false;
  let frame = 0;
  let lastFrame = 0;
  let nextIdleDraw = 0;
  let idleSeconds = 0;
  let paused = false;
  let width = 0;
  let height = 0;
  let pixelRatio = 0;
  let drag: { id: number; x: number; y: number } | null = null;

  const pose = { yaw: angle, pitch: elevation, scroll: 0, zoom: 1 };
  const projected = new Vector3();

  function projectLabels() {
    engine.labelPositions.forEach((point, index) => {
      const label = anchors[index];
      if (!label) return;
      projected.copy(point).project(camera);
      // Reserve space for both words on narrow screens as the camera orbits.
      const gutter = Math.min(42, width * .14);
      const x = MathUtils.clamp((projected.x + 1) / 2, gutter / width, 1 - gutter / width);
      const y = MathUtils.clamp((1 - projected.y) / 2, .08, .87);
      label.style.setProperty("--projected-x", `${(x * 100).toFixed(2)}%`);
      label.style.setProperty("--projected-y", `${(y * 100).toFixed(2)}%`);
    });
  }

  function scheduleFrame() {
    if (!frame && visible && !lost && !document.hidden) frame = requestAnimationFrame(draw);
  }

  function requestFrame() {
    nextIdleDraw = 0;
    scheduleFrame();
  }

  function stopFrames() {
    cancelAnimationFrame(frame);
    frame = 0;
    lastFrame = 0;
    nextIdleDraw = 0;
  }

  function syncVisibility() {
    if (visible && !document.hidden) requestFrame();
    else stopFrames();
  }

  function draw(time: number) {
    frame = 0;
    if (time + 1 < nextIdleDraw) {
      scheduleFrame();
      return;
    }
    const nextWidth = viewport.clientWidth;
    const nextHeight = viewport.clientHeight;
    if (!nextWidth || !nextHeight) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const resized = nextWidth !== width || nextHeight !== height || ratio !== pixelRatio;
    if (resized) {
      width = nextWidth;
      height = nextHeight;
      pixelRatio = ratio;
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      const halfHeight = Math.max(2.14, 3.63 * height / width);
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
      camera.right = halfHeight * width / height;
      camera.left = -camera.right;
    }

    const scroll = parseFloat(viewport.style.getPropertyValue("--landing-parallax")) || 0;
    const target = {
      yaw: angle + (motion.matches ? 0 : hoverX),
      pitch: elevation + (motion.matches ? 0 : hoverY),
      scroll: motion.matches ? 0 : MathUtils.clamp(scroll / 60, 0, 1),
      zoom: zoomTarget,
    };
    const elapsed = lastFrame ? Math.min(time - lastFrame, 64) : 16;
    const blend = motion.matches ? 1 : 1 - Math.exp(-elapsed / 90);
    let moving = false;
    let cameraChanged = resized || !ready;
    for (const axis of ["yaw", "pitch", "scroll", "zoom"] as const) {
      if (axis !== "scroll" && pose[axis] !== target[axis]) cameraChanged = true;
      pose[axis] = MathUtils.lerp(pose[axis], target[axis], blend);
      if (Math.abs(target[axis] - pose[axis]) < .0003) pose[axis] = target[axis];
      else moving = true;
    }
    const floating = !motion.matches && !paused && drag === null;
    if (floating) idleSeconds += elapsed / 1000;
    engine.animate(motion.matches ? 0 : idleSeconds, pose.scroll);
    lastFrame = moving || floating ? time : 0;
    if (cameraChanged) {
      camera.position.set(
        10 * Math.sin(pose.yaw) * Math.cos(pose.pitch),
        focusHeight + 10 * Math.sin(pose.pitch),
        10 * Math.cos(pose.yaw) * Math.cos(pose.pitch),
      );
      camera.lookAt(0, focusHeight, 0);
      camera.zoom = pose.zoom;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      projectLabels();
    }
    renderer.render(scene, camera);
    if (!ready) { ready = true; onReady(true); }
    if (moving || floating) {
      // Render ambient movement at 30 fps. User input can request the very next frame.
      nextIdleDraw = moving ? 0 : time + 1000 / 30;
      scheduleFrame();
    }
  }

  function pointerDown(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    hoverX = hoverY = 0;
    canvas.setPointerCapture(event.pointerId);
    requestFrame();
  }

  function pointerMove(event: PointerEvent) {
    if (drag && event.pointerId === drag.id) {
      angle = MathUtils.clamp(angle - (event.clientX - drag.x) * .007, -.55, .17);
      elevation = MathUtils.clamp(elevation + (event.clientY - drag.y) * .005, .38, .90);
      drag.x = event.clientX;
      drag.y = event.clientY;
    } else if (event.pointerType === "mouse" && !motion.matches) {
      const rect = canvas.getBoundingClientRect();
      hoverX = ((event.clientX - rect.left) / rect.width - .5) * .10;
      hoverY = (.5 - (event.clientY - rect.top) / rect.height) * .08;
    } else return;
    requestFrame();
  }

  function resetHover() { hoverX = hoverY = 0; requestFrame(); }
  function release() { drag = null; resetHover(); }

  function onKey(event: KeyboardEvent) {
    switch (event.key) {
      case "ArrowLeft": angle = Math.max(-.55, angle - .12); break;
      case "ArrowRight": angle = Math.min(.17, angle + .12); break;
      case "ArrowUp": elevation = Math.min(.90, elevation + .10); break;
      case "ArrowDown": elevation = Math.max(.38, elevation - .10); break;
      case "Home": angle = homeYaw; elevation = homePitch; idleSeconds = 0; break;
      default: return;
    }
    event.preventDefault();
    resetHover();
  }

  function contextLost(event: Event) {
    event.preventDefault();
    lost = true;
    ready = false;
    release();
    stopFrames();
    onReady(false);
  }

  function contextRestored() { lost = false; width = 0; requestFrame(); }

  const size = new ResizeObserver(requestFrame);
  size.observe(viewport);
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncVisibility();
  });
  visibility.observe(viewport);

  // The homepage already calculates scroll travel for each parallax section.
  const scrollTravel = new MutationObserver(requestFrame);
  scrollTravel.observe(viewport, { attributes: true, attributeFilter: ["style"] });

  const events = new AbortController();
  const options = { signal: events.signal };
  canvas.addEventListener("pointerdown", pointerDown, options);
  canvas.addEventListener("pointermove", pointerMove, options);
  canvas.addEventListener("pointerleave", resetHover, options);
  canvas.addEventListener("lostpointercapture", release, options);
  canvas.addEventListener("keydown", onKey, options);
  canvas.addEventListener("webglcontextlost", contextLost, options);
  canvas.addEventListener("webglcontextrestored", contextRestored, options);
  document.addEventListener("visibilitychange", syncVisibility, options);
  window.addEventListener("resize", requestFrame, options);
  motion.addEventListener("change", resetHover, options);
  requestFrame();

  return {
    update(layer: EngineLayer, zoomed: boolean, idlePaused: boolean) {
      paused = idlePaused;
      zoomTarget = zoomed ? 1.10 : 1;
      engine.selectLayer(layer);
      requestFrame();
    },
    dispose() {
      events.abort();
      visibility.disconnect();
      size.disconnect();
      scrollTravel.disconnect();
      stopFrames();
      engine.dispose();
      renderer.dispose();
    },
  };
}
