import { flushSync } from "react-dom";
import "../styles/theme-reveal.css";

// Experiment: theme switch reveal. A View Transition freezes the old look of the whole app,
// Settings included, and a liquid edge with a soft accent glow grows from the screen center
// to uncover the new theme. Falls back to an instant switch when the webview lacks View Transitions or
// the system asks for reduced motion.

const REVEAL_MS = 1300;
// Gap between the glowing lead edge and the new page edge, as a share of the timeline.
const TRAIL = 0.045;
const SPIN = -Math.PI / 10;
const SVG_NS = "http://www.w3.org/2000/svg";

const root = document.documentElement;
root.style.setProperty("--reveal-duration", `${REVEAL_MS}ms`);

let running = false;

const nextFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const easeOutQuart = (t: number) => 1 - (1 - t) ** 4;
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const round = (value: number) => Math.round(value * 10) / 10;

export async function revealThemeChange(apply: () => void): Promise<void> {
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

type Bands = { svg: SVGSVGElement; tint: SVGPathElement; rim: SVGPathElement[] };

// Colors come from the new theme: an accent tint between the two edges, a layered accent
// glow along the lead edge, and a thin light rim on top like the edge of a glass sheet.
function createBands(): Bands {
  const css = getComputedStyle(root);
  const token = (name: string) => css.getPropertyValue(name).trim();
  const accent = token("--app-accent");
  const accentStrong = token("--app-accent-strong") || accent;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "theme-reveal-bands");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `<defs><linearGradient id="theme-reveal-tint" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${accent}" stop-opacity="0.34"/><stop offset="1" stop-color="${accentStrong}" stop-opacity="0.18"/></linearGradient></defs>`;
  const tint = document.createElementNS(SVG_NS, "path");
  tint.setAttribute("fill-rule", "evenodd");
  tint.setAttribute("fill", "url(#theme-reveal-tint)");
  svg.append(tint);
  // Wide faint strokes under a narrow bright one read as glow without a costly blur filter.
  const strokes: Array<[string, number, number]> = [
    [accent, 22, 0.08],
    [accent, 10, 0.16],
    [accent, 4, 0.4],
    [token("--app-text"), 1.25, 0.7],
  ];
  const rim = strokes.map(([color, width, opacity]) => {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", color);
    path.setAttribute("stroke-width", String(width));
    path.setAttribute("stroke-opacity", String(opacity));
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    return path;
  });
  return { svg, tint, rim };
}

function play(bands: Bands, origin: { x: number; y: number }): Promise<void> {
  const width = window.innerWidth;
  const height = window.innerHeight;
  bands.svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const reach = Math.hypot(Math.max(origin.x, width - origin.x), Math.max(origin.y, height - origin.y));
  const baseAmp = height * 0.035;
  const maxRadius = reach + baseAmp * 2;
  const points = Math.min(220, Math.max(72, Math.round((2 * Math.PI * reach) / 12)));
  const seed = Math.random() * Math.PI * 2;
  const screen = `M-64 -64H${width + 64}V${height + 64}H-64Z`;
  const span = 1 - TRAIL;

  const edge = (progress: number, t: number, lag: number) => {
    const radius = progress * maxRadius;
    // The edge settles as it grows, so it feels like liquid finding its level.
    const amp = Math.min(baseAmp * (1 - progress * 0.6), radius * 0.2);
    const ring = new Float64Array(points);
    for (let i = 0; i < points; i++) {
      const angle = (i / points) * Math.PI * 2;
      const wave =
        0.6 * Math.sin(3 * angle + seed + t * 3 - lag) +
        0.4 * Math.sin(5 * angle - seed * 1.3 - t * 4 + lag);
      ring[i] = Math.max(0, radius + amp * wave);
    }
    return ring;
  };

  // Returns true once the new page edge covers every corner of the screen.
  const frame = (t: number): boolean => {
    const spin = SPIN * easeOutCubic(t);
    const lead = edge(easeOutQuart(clamp01(t / span)), t, 0);
    const page = edge(easeOutQuart(clamp01((t - TRAIL) / span)), t, 0.6);
    for (let i = 0; i < points; i++) page[i] = Math.min(page[i], lead[i]);
    const shape = (ring: Float64Array) => {
      let d = "";
      for (let i = 0; i < points; i++) {
        const angle = (i / points) * Math.PI * 2 + spin;
        d += `${i ? "L" : "M"}${round(origin.x + Math.cos(angle) * ring[i])} ${round(origin.y + Math.sin(angle) * ring[i])}`;
      }
      return `${d}Z`;
    };
    const leadShape = shape(lead);
    bands.tint.setAttribute("d", `${leadShape}${shape(page)}`);
    for (const path of bands.rim) path.setAttribute("d", leadShape);
    // The glow fades out over the last stretch instead of stopping abruptly at the screen edge.
    bands.svg.style.opacity = String(1 - clamp01((t - 0.45) / 0.2));
    root.style.setProperty("--reveal-clip", `path(evenodd, "${screen}${leadShape}")`);
    return page.every((radius) => radius >= reach);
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
