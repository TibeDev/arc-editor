import { flushSync } from "react-dom";
import "../styles/theme-reveal.css";

// Experiment: theme switch reveal. The Settings dialog slides off screen, a View Transition
// freezes the old look, and wobbly colored rings grow from the click point to uncover the
// new theme. Then the dialog slides back. Falls back to an instant switch when the webview
// lacks View Transitions or the system asks for reduced motion.

const AWAY_MS = 360;
const REVEAL_MS = 1300;
const STAGGER = 0.08;
const SPIN = -Math.PI / 4;
const SVG_NS = "http://www.w3.org/2000/svg";
const SPARKLE_COUNT = 70;

const root = document.documentElement;
root.style.setProperty("--reveal-away", `${AWAY_MS}ms`);
root.style.setProperty("--reveal-duration", `${REVEAL_MS}ms`);

let lastPointer: { x: number; y: number } | null = null;
window.addEventListener(
  "pointerdown",
  (event) => {
    lastPointer = { x: event.clientX, y: event.clientY };
  },
  { capture: true, passive: true },
);

let running = false;

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });
const nextFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const easeOutQuart = (t: number) => 1 - (1 - t) ** 4;
const round = (value: number) => Math.round(value * 10) / 10;

export async function revealThemeChange(apply: () => void): Promise<void> {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (running || reducedMotion || typeof document.startViewTransition !== "function") {
    apply();
    return;
  }
  running = true;
  const origin = lastPointer ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  try {
    root.dataset.themeReveal = "";
    await wait(AWAY_MS);
    let bands: Bands | null = null;
    const transition = document.startViewTransition(async () => {
      flushSync(apply);
      bands = createBands();
      document.body.append(bands.svg);
      await nextFrame();
    });
    try {
      await transition.ready;
    } catch {
      return;
    }
    if (bands) await play(bands, origin);
    await transition.finished.catch(() => undefined);
  } finally {
    document.querySelector(".theme-reveal-bands")?.remove();
    root.style.removeProperty("--reveal-clip");
    delete root.dataset.themeReveal;
    running = false;
  }
}

type Bands = { svg: SVGSVGElement; rings: SVGPathElement[]; sparkles: SVGPathElement };

// Ring colors come from the new theme, so each theme gets its own reveal palette.
function createBands(): Bands {
  const css = getComputedStyle(root);
  const token = (name: string) => css.getPropertyValue(name).trim();
  const cell = Math.max(16, Math.round(window.innerHeight * 0.03));
  const half = cell / 2;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "theme-reveal-bands");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `<defs><pattern id="theme-reveal-checks" patternUnits="userSpaceOnUse" width="${cell}" height="${cell}"><rect width="${cell}" height="${cell}" fill="${token("--app-canvas")}"/><rect x="${half}" width="${half}" height="${half}" fill="${token("--app-accent")}"/><rect y="${half}" width="${half}" height="${half}" fill="${token("--app-accent")}"/></pattern></defs>`;
  const fills = [token("--app-warning"), "url(#theme-reveal-checks)", token("--app-accent-strong")];
  const rings = fills.map((fill) => {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("fill-rule", "evenodd");
    path.setAttribute("fill", fill);
    svg.append(path);
    return path;
  });
  const sparkles = document.createElementNS(SVG_NS, "path");
  sparkles.setAttribute("fill", fills[0]);
  svg.append(sparkles);
  return { svg, rings, sparkles };
}

function play(bands: Bands, origin: { x: number; y: number }): Promise<void> {
  const width = window.innerWidth;
  const height = window.innerHeight;
  bands.svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const reach = Math.hypot(Math.max(origin.x, width - origin.x), Math.max(origin.y, height - origin.y));
  const baseAmp = height * 0.07;
  const maxRadius = reach + baseAmp * 2;
  const edgeCount = bands.rings.length + 1;
  const points = Math.min(240, Math.max(64, Math.round((2 * Math.PI * reach) / 10)));
  const seeds = Array.from({ length: edgeCount }, (_, index) => index * 2.17 + Math.random() * 6);
  const sparkles = Array.from({ length: SPARKLE_COUNT }, () => ({
    angle: Math.random() * Math.PI * 2,
    distance: Math.random() * maxRadius,
    size: 3 + Math.random() * 8,
  }));
  const screen = `M-64 -64H${width + 64}V${height + 64}H-64Z`;
  const span = 1 - STAGGER * (edgeCount - 1);

  const frame = (t: number) => {
    const spin = SPIN * easeOutQuart(t);
    const radii: Float64Array[] = [];
    for (let edge = 0; edge < edgeCount; edge++) {
      const progress = easeOutQuart(clamp01((t - edge * STAGGER) / span));
      const radius = progress * maxRadius;
      const amp = Math.min(baseAmp * (1 - progress * 0.5), radius * 0.3);
      const seed = seeds[edge];
      const ring = new Float64Array(points);
      for (let i = 0; i < points; i++) {
        const angle = (i / points) * Math.PI * 2;
        const wobble =
          0.55 * Math.sin(3 * angle + seed + t * 5) +
          0.3 * Math.sin(7 * angle - seed * 1.7 - t * 8) +
          0.15 * Math.sin(13 * angle + seed * 2.3 + t * 11);
        // Inner edges never pass the edge outside them, so rings keep their order.
        ring[i] = Math.max(0, radius + amp * wobble);
        if (edge > 0) ring[i] = Math.min(ring[i], radii[edge - 1][i]);
      }
      radii.push(ring);
    }
    const shape = (ring: Float64Array) => {
      let d = "";
      for (let i = 0; i < points; i++) {
        const angle = (i / points) * Math.PI * 2 + spin;
        d += `${i ? "L" : "M"}${round(origin.x + Math.cos(angle) * ring[i])} ${round(origin.y + Math.sin(angle) * ring[i])}`;
      }
      return `${d}Z`;
    };
    const shapes = radii.map(shape);
    const page = shapes[edgeCount - 1];
    bands.rings.forEach((path, index) => path.setAttribute("d", `${shapes[index]}${page}`));
    root.style.setProperty("--reveal-clip", `path(evenodd, "${screen}${shapes[0]}")`);

    // Sparkles pop just ahead of the leading ring and shrink as it passes them.
    const lead = radii[0];
    const zone = height * 0.06;
    let dots = "";
    for (const sparkle of sparkles) {
      const index = Math.round(((((sparkle.angle - spin) / (Math.PI * 2)) % 1) + 1) % 1 * points) % points;
      const gap = sparkle.distance - lead[index];
      if (gap <= 0 || gap > zone) continue;
      const size = sparkle.size * (1 - gap / zone) ** 0.7;
      if (size < 0.8) continue;
      const x = round(origin.x + Math.cos(sparkle.angle) * sparkle.distance);
      const y = round(origin.y + Math.sin(sparkle.angle) * sparkle.distance);
      const r = round(size / 2);
      dots += `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;
    }
    bands.sparkles.setAttribute("d", dots);
  };

  return new Promise((resolve) => {
    const start = performance.now();
    const step = (now: number) => {
      const t = clamp01((now - start) / REVEAL_MS);
      frame(t);
      if (t >= 1) resolve();
      else requestAnimationFrame(step);
    };
    frame(0);
    requestAnimationFrame(step);
  });
}
