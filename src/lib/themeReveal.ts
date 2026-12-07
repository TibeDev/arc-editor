import { flushSync } from "react-dom";
import type { ThemeColors } from "./settings";
import "../styles/theme-reveal.css";

// Experiment: theme switch reveal. A View Transition freezes the old look of the whole app,
// Settings included, and wobbly rings in the new theme's palette grow from the screen center
// to uncover the new theme. Falls back to an instant switch when the webview lacks View Transitions or
// the system asks for reduced motion.

const REVEAL_MS = 1300;
// Each layer grows over SPAN of the timeline and starts STAGGER after the one before it.
// A smaller stagger ends the reveal sooner without making any layer move faster.
const SPAN = 0.68;
const STAGGER = 0.055;
const SPIN = -Math.PI / 4;
const SVG_NS = "http://www.w3.org/2000/svg";
const SPARKLE_COUNT = 70;
// shortcut: core count is a rough proxy for weak hardware; add frame-time sampling if it misfires.
const LOW_POWER = (navigator.hardwareConcurrency ?? 8) <= 4;
const QUALITY = LOW_POWER
  ? { rings: 2, points: 80, sparkles: 16 }
  : { rings: 4, points: 120, sparkles: SPARKLE_COUNT };

const root = document.documentElement;
root.style.setProperty("--reveal-duration", `${REVEAL_MS}ms`);

let running = false;

const nextFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const easeOutQuart = (t: number) => 1 - (1 - t) ** 4;
const round = (value: number) => Math.round(value);
// Samples for the snapshot clip animation; the browser interpolates between them.
const CLIP_STEPS = 48;

export async function revealThemeChange(apply: () => void, colors: ThemeColors): Promise<void> {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (running || reducedMotion || typeof document.startViewTransition !== "function") {
    apply();
    return;
  }
  running = true;
  const origin = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  try {
    root.dataset.themeReveal = "";
    let bands: Bands | null = null;
    const transition = document.startViewTransition(async () => {
      flushSync(apply);
      bands = createBands(colors);
      document.body.append(bands.svg);
      await nextFrame();
    });
    try {
      await transition.ready;
    } catch {
      return;
    }
    if (bands) await play(bands, origin);
    // The new theme covers the screen now: end the transition so input works again at once.
    transition.skipTransition();
    await transition.finished.catch(() => undefined);
  } finally {
    document.querySelector(".theme-reveal-bands")?.remove();
    root.style.removeProperty("--reveal-clip");
    delete root.dataset.themeReveal;
    running = false;
  }
}

type Bands = { svg: SVGSVGElement; rings: SVGPathElement[]; sparkles: SVGPathElement };

// Ring colors come from the theme being switched to, mostly its syntax colors, so each
// theme gets its own reveal palette.
function createBands(colors: ThemeColors): Bands {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "theme-reveal-bands");
  svg.setAttribute("aria-hidden", "true");
  // A sweep across three syntax colors, so this layer shifts hue as it travels outward.
  svg.innerHTML = `<defs><linearGradient id="theme-reveal-sweep" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${colors.function}"/><stop offset="0.5" stop-color="${colors.type}"/><stop offset="1" stop-color="${colors.number}"/></linearGradient></defs>`;
  const fills = [colors.accent, colors.keyword, "url(#theme-reveal-sweep)", colors.string].slice(0, QUALITY.rings);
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
  const points = Math.min(QUALITY.points, Math.max(64, Math.round((2 * Math.PI * reach) / 10)));
  const seeds = Array.from({ length: edgeCount }, (_, index) => index * 2.17 + Math.random() * 6);
  const sparkles = Array.from({ length: QUALITY.sparkles }, () => ({
    angle: Math.random() * Math.PI * 2,
    distance: Math.random() * maxRadius,
    size: 3 + Math.random() * 8,
  }));
  const screen = `M-64 -64H${width + 64}V${height + 64}H-64Z`;

  const radiiAt = (t: number): Float64Array[] => {
    const radii: Float64Array[] = [];
    for (let edge = 0; edge < edgeCount; edge++) {
      const progress = easeOutQuart(clamp01((t - edge * STAGGER) / SPAN));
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
    return radii;
  };
  const holeClip = (hole: Float64Array) => {
    let holeRadius = 1;
    for (let i = 0; i < points; i++) holeRadius = Math.max(holeRadius, hole[i]);
    const r = round(holeRadius);
    return `path(evenodd, "${screen}M${round(origin.x - r)} ${round(origin.y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z")`;
  };

  // The old snapshot's clip is one Web Animation on the view-transition pseudo element, so only
  // that pseudo element restyles. Setting it every frame through a custom property on <html>
  // restyled the whole app every frame, which made the reveal stutter.
  let clipAnimation: Animation | null = null;
  try {
    clipAnimation = root.animate(
      { clipPath: Array.from({ length: CLIP_STEPS + 1 }, (_, step) => holeClip(radiiAt(step / CLIP_STEPS)[edgeCount - 1])) },
      { duration: REVEAL_MS, easing: "linear", fill: "forwards", pseudoElement: "::view-transition-old(root)" },
    );
  } catch {
    clipAnimation = null;
  }

  // Returns true once the new page edge covers every corner of the screen.
  const frame = (t: number): boolean => {
    const spin = SPIN * easeOutQuart(t);
    const radii = radiiAt(t);
    const shape = (ring: Float64Array) => {
      let d = "";
      for (let i = 0; i < points; i++) {
        const angle = (i / points) * Math.PI * 2 + spin;
        d += `${i ? "L" : "M"}${round(origin.x + Math.cos(angle) * ring[i])} ${round(origin.y + Math.sin(angle) * ring[i])}`;
      }
      return `${d}Z`;
    };
    const shapes = radii.map(shape);
    // Each ring covers only the band between it and the next one in. The colors are opaque,
    // so this looks the same as filling every ring to the center but rasterizes far fewer pixels.
    bands.rings.forEach((path, index) => path.setAttribute("d", `${shapes[index]}${shapes[index + 1]}`));
    // A plain circular hole clips the snapshot; the opaque rings cover everything between it
    // and the old edge. Without Web Animations on the pseudo element, fall back to per-frame updates.
    if (!clipAnimation) root.style.setProperty("--reveal-clip", holeClip(radii[edgeCount - 1]));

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
    return radii[edgeCount - 1].every((radius) => radius >= reach);
  };

  return new Promise((resolve) => {
    const start = performance.now();
    const step = (now: number) => {
      const t = clamp01((now - start) / REVEAL_MS);
      if (frame(t) || t >= 1) resolve();
      else requestAnimationFrame(step);
    };
    frame(0);
    requestAnimationFrame(step);
  });
}
