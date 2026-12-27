export const AGENT_VISUAL_KIT_CSS = [
  "*,*::before,*::after{box-sizing:border-box}",
  "body{font-family:var(--font-ui);line-height:1.5;padding:1rem}",
  "h1,h2,h3,h4,p{margin:0 0 .75rem}",
  "h1{font-size:1.5rem;font-weight:650}",
  "h2{font-size:1.25rem;font-weight:650}",
  "h3{font-size:1.05rem;font-weight:600}",
  "a{color:var(--app-accent)}",
  ".arc-muted{color:var(--app-muted)}",
  ".arc-note{color:var(--app-muted);font-size:.833rem}",
  ".arc-num{font-family:var(--font-code);font-variant-numeric:tabular-nums;text-align:right}",
  ".arc-card,.arc-panel{background:var(--app-surface);border:1px solid var(--app-border);border-radius:.75rem;padding:1rem}",
  ".arc-card+.arc-card{margin-top:.75rem}",
  ".arc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(9rem,1fr));gap:.75rem}",
  ".arc-row{display:flex;align-items:center;justify-content:space-between;gap:.75rem;flex-wrap:wrap}",
  ".arc-stat{background:var(--app-surface);border:1px solid var(--app-border-subtle);border-radius:.625rem;padding:.875rem;display:flex;flex-direction:column;gap:.25rem;min-width:0}",
  ".arc-stat-label{color:var(--app-muted);font-size:.75rem;text-transform:uppercase;letter-spacing:.04em}",
  ".arc-stat-value{font-size:1.5rem;font-weight:650;line-height:1.15;font-variant-numeric:tabular-nums}",
  ".arc-stat-delta{font-size:.75rem;font-weight:600;color:var(--app-secondary)}",
  ".arc-stat-delta[data-tone=\"success\"],.arc-badge[data-tone=\"success\"]{color:var(--app-success)}",
  ".arc-stat-delta[data-tone=\"warning\"],.arc-badge[data-tone=\"warning\"]{color:var(--app-warning)}",
  ".arc-stat-delta[data-tone=\"error\"],.arc-badge[data-tone=\"error\"]{color:var(--app-error)}",
  ".arc-stat-delta[data-tone=\"muted\"],.arc-stat-delta[data-tone=\"accent\"],.arc-badge[data-tone=\"muted\"],.arc-badge[data-tone=\"accent\"]{color:var(--app-accent)}",
  ".arc-table{width:100%;border-collapse:collapse;font-size:.875rem}",
  ".arc-table th,.arc-table td{padding:.5rem .625rem;border-bottom:1px solid var(--app-border-subtle);text-align:left;vertical-align:top}",
  ".arc-table th{color:var(--app-muted);font-size:.75rem;font-weight:600;text-transform:uppercase;letter-spacing:.03em}",
  ".arc-table tbody tr:hover{background:var(--app-hover)}",
  ".arc-table tr:last-child td{border-bottom:0}",
  ".arc-badge{display:inline-flex;align-items:center;gap:.25rem;padding:.125rem .5rem;border-radius:999px;font-size:.75rem;font-weight:600;line-height:1.4;background:var(--app-raised);border:1px solid var(--app-border-subtle);color:var(--app-secondary)}",
  ".arc-badge[data-tone=\"success\"]{background:color-mix(in srgb,var(--app-success) 14%,transparent);border-color:color-mix(in srgb,var(--app-success) 35%,transparent)}",
  ".arc-badge[data-tone=\"warning\"]{background:color-mix(in srgb,var(--app-warning) 16%,transparent);border-color:color-mix(in srgb,var(--app-warning) 35%,transparent)}",
  ".arc-badge[data-tone=\"error\"]{background:color-mix(in srgb,var(--app-error) 14%,transparent);border-color:color-mix(in srgb,var(--app-error) 35%,transparent)}",
  ".arc-badge[data-tone=\"accent\"]{background:color-mix(in srgb,var(--app-accent) 14%,transparent);border-color:color-mix(in srgb,var(--app-accent) 35%,transparent)}",
  ".arc-callout{border-left:3px solid var(--app-accent);background:var(--app-raised);border-radius:.375rem;padding:.75rem .875rem;margin:.75rem 0;color:var(--app-secondary)}",
  ".arc-callout[data-tone=\"success\"]{border-left-color:var(--app-success)}",
  ".arc-callout[data-tone=\"warning\"]{border-left-color:var(--app-warning)}",
  ".arc-callout[data-tone=\"error\"]{border-left-color:var(--app-error)}",
  ".arc-callout[data-tone=\"muted\"]{border-left-color:var(--app-muted)}",
  ".arc-progress{height:.5rem;background:var(--app-raised);border-radius:999px;overflow:hidden}",
  ".arc-progress-bar{height:100%;background:var(--app-accent);border-radius:inherit;min-width:2px}",
  ".arc-bars{display:flex;align-items:flex-end;gap:.375rem;height:8rem;padding-top:.5rem;border-bottom:1px solid var(--app-border)}",
  ".arc-bar{flex:1 1 0;min-width:.5rem;background:var(--app-accent);border-radius:.25rem .25rem 0 0;opacity:.85}",
  ".arc-bar:hover{opacity:1}",
  ".arc-graph,.arc-gauge{display:block;width:100%;min-width:0}",
  ".arc-graph svg,.arc-gauge svg{display:block;width:100%;height:auto;overflow:visible}",
  ".arc-graph svg text,.arc-gauge svg text{font-family:var(--font-ui)}",
  ".arc-graph-grid{stroke:var(--app-border-subtle);stroke-width:1;stroke-dasharray:3 4}",
  ".arc-graph-line{fill:none;stroke:var(--app-accent);stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}",
  ".arc-graph-area{fill:color-mix(in srgb,var(--app-accent) 16%,transparent);stroke:none}",
  ".arc-graph-dot{fill:var(--app-surface);stroke:var(--app-accent);stroke-width:2}",
  ".arc-graph-axis{fill:var(--app-muted);font-size:.6875rem}",
  ".arc-graph[data-tone=\"success\"] .arc-graph-line,.arc-graph[data-tone=\"success\"] .arc-graph-dot{stroke:var(--app-success)}",
  ".arc-graph[data-tone=\"success\"] .arc-graph-area{fill:color-mix(in srgb,var(--app-success) 16%,transparent)}",
  ".arc-graph[data-tone=\"warning\"] .arc-graph-line,.arc-graph[data-tone=\"warning\"] .arc-graph-dot{stroke:var(--app-warning)}",
  ".arc-graph[data-tone=\"warning\"] .arc-graph-area{fill:color-mix(in srgb,var(--app-warning) 16%,transparent)}",
  ".arc-graph[data-tone=\"error\"] .arc-graph-line,.arc-graph[data-tone=\"error\"] .arc-graph-dot{stroke:var(--app-error)}",
  ".arc-graph[data-tone=\"error\"] .arc-graph-area{fill:color-mix(in srgb,var(--app-error) 16%,transparent)}",
  ".arc-graph[data-tone=\"muted\"] .arc-graph-line,.arc-graph[data-tone=\"muted\"] .arc-graph-dot{stroke:var(--app-muted)}",
  ".arc-gauge svg{max-width:12rem;margin-inline:auto}",
  ".arc-gauge-track{fill:none;stroke:var(--app-raised);stroke-width:10;stroke-linecap:round}",
  ".arc-gauge-value{fill:none;stroke:var(--app-accent);stroke-width:10;stroke-linecap:round}",
  ".arc-gauge-number{fill:var(--app-text);font-size:1.5rem;font-weight:650}",
  ".arc-gauge-label{fill:var(--app-muted);font-size:.75rem}",
  ".arc-gauge[data-tone=\"success\"] .arc-gauge-value{stroke:var(--app-success)}",
  ".arc-gauge[data-tone=\"warning\"] .arc-gauge-value{stroke:var(--app-warning)}",
  ".arc-gauge[data-tone=\"error\"] .arc-gauge-value{stroke:var(--app-error)}",
  ".arc-gauge[data-tone=\"muted\"] .arc-gauge-value{stroke:var(--app-muted)}",
].join("\n");

function svgNode(
  name: string,
  attrs: Record<string, string>,
  text?: string,
): SVGElement {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
  if (text !== undefined) node.textContent = text;
  return node;
}

function parseNumbers(value: string | null): number[] {
  return (value ?? "")
    .split(/[\s,;]+/)
    .filter((part) => part !== "")
    .map(Number)
    .filter((part) => Number.isFinite(part));
}

function parseLabels(value: string | null): string[] {
  return (value ?? "")
    .split(/[,;|]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function attributeNumber(node: Element, name: string): number {
  const value = node.getAttribute(name);
  return value === null || value.trim() === "" ? Number.NaN : Number(value);
}

function formatNumber(value: number): string {
  return Math.abs(value - Math.round(value)) < 0.001
    ? Math.round(value).toLocaleString("en-US")
    : String(Math.round(value * 100) / 100);
}

function renderGraph(node: HTMLElement) {
  if (node.hasAttribute("data-arc-rendered")) return;
  const values = parseNumbers(node.getAttribute("data-arc-graph"));
  if (values.length < 2) return;
  node.classList.add("arc-graph");
  node.setAttribute("data-arc-rendered", "true");
  const unit = node.getAttribute("data-arc-unit") ?? "";
  const labels = parseLabels(node.getAttribute("data-arc-labels"));
  const width = 560;
  const height = 190;
  const top = 18;
  const left = 44;
  const right = 16;
  const bottom = 30;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const rawMin = attributeNumber(node, "data-arc-min");
  const rawMax = attributeNumber(node, "data-arc-max");
  const dataMin = Math.min(...values);
  const minValue = Number.isFinite(rawMin) ? rawMin : dataMin < 0 ? dataMin : 0;
  let maxValue = Number.isFinite(rawMax) ? rawMax : Math.max(...values);
  if (maxValue <= minValue) maxValue = minValue + 1;
  const span = maxValue - minValue;
  const xAt = (index: number) =>
    left + (index * plotWidth) / (values.length - 1);
  const yAt = (value: number) =>
    top + (1 - (value - minValue) / span) * plotHeight;
  const svg = svgNode("svg", {
    viewBox: "0 0 " + width + " " + height,
    role: "img",
    "aria-label": node.getAttribute("data-arc-label") || "Line graph",
  });
  for (let step = 0; step < 4; step += 1) {
    const y = top + (plotHeight * step) / 3;
    const value = maxValue - (span * step) / 3;
    svg.append(
      svgNode("line", {
        class: "arc-graph-grid",
        x1: String(left),
        x2: String(width - right),
        y1: y.toFixed(1),
        y2: y.toFixed(1),
      }),
    );
    svg.append(
      svgNode(
        "text",
        {
          class: "arc-graph-axis",
          x: String(left - 8),
          y: (y + 4).toFixed(1),
          "text-anchor": "end",
        },
        formatNumber(value) + unit,
      ),
    );
  }
  const points = values.map(
    (value, index) => xAt(index).toFixed(1) + "," + yAt(value).toFixed(1),
  );
  const firstX = xAt(0).toFixed(1);
  const lastX = xAt(values.length - 1).toFixed(1);
  const baseline = (top + plotHeight).toFixed(1);
  if (node.hasAttribute("data-arc-area")) {
    svg.append(
      svgNode("path", {
        class: "arc-graph-area",
        d:
          "M " +
          firstX +
          "," +
          baseline +
          " L " +
          points.join(" L ") +
          " L " +
          lastX +
          "," +
          baseline +
          " Z",
      }),
    );
  }
  svg.append(
    svgNode("path", { class: "arc-graph-line", d: "M " + points.join(" L ") }),
  );
  if (values.length <= 24) {
    values.forEach((value, index) => {
      svg.append(
        svgNode("circle", {
          class: "arc-graph-dot",
          cx: xAt(index).toFixed(1),
          cy: yAt(value).toFixed(1),
          r: "3",
        }),
      );
    });
  }
  labels.forEach((label, index) => {
    const x =
      labels.length === values.length
        ? xAt(index)
        : labels.length === 1
          ? left + plotWidth / 2
          : left + (index * plotWidth) / (labels.length - 1);
    svg.append(
      svgNode(
        "text",
        {
          class: "arc-graph-axis",
          x: x.toFixed(1),
          y: String(height - 8),
          "text-anchor": "middle",
        },
        label,
      ),
    );
  });
  node.replaceChildren(svg);
}

function renderGauge(node: HTMLElement) {
  if (node.hasAttribute("data-arc-rendered")) return;
  const raw = attributeNumber(node, "data-arc-gauge");
  if (!Number.isFinite(raw)) return;
  node.classList.add("arc-gauge");
  node.setAttribute("data-arc-rendered", "true");
  const rawMax = attributeNumber(node, "data-arc-max");
  const max = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 100;
  const value = Math.max(0, Math.min(raw, max));
  const ratio = max > 0 ? value / max : 0;
  const unit = node.getAttribute("data-arc-unit") ?? "";
  const label = node.getAttribute("data-arc-label") ?? "";
  const width = 180;
  const height = 160;
  const cx = 90;
  const cy = 88;
  const radius = 62;
  const start = -120;
  const end = 120;
  const polar = (degrees: number) => {
    const radians = ((degrees - 90) * Math.PI) / 180;
    return [
      cx + radius * Math.cos(radians),
      cy + radius * Math.sin(radians),
    ] as const;
  };
  const arc = (from: number, to: number) => {
    const startPoint = polar(from);
    const endPoint = polar(to);
    const large = Math.abs(to - from) > 180 ? 1 : 0;
    return (
      "M " +
      startPoint[0].toFixed(1) +
      " " +
      startPoint[1].toFixed(1) +
      " A " +
      radius +
      " " +
      radius +
      " 0 " +
      large +
      " 1 " +
      endPoint[0].toFixed(1) +
      " " +
      endPoint[1].toFixed(1)
    );
  };
  const display = formatNumber(value) + unit;
  const svg = svgNode("svg", {
    viewBox: "0 0 " + width + " " + height,
    role: "img",
    "aria-label": (label ? label + ": " : "") + display,
  });
  svg.append(svgNode("path", { class: "arc-gauge-track", d: arc(start, end) }));
  if (ratio > 0.001) {
    svg.append(
      svgNode("path", {
        class: "arc-gauge-value",
        d: arc(start, start + (end - start) * ratio),
      }),
    );
  }
  svg.append(
    svgNode(
      "text",
      {
        class: "arc-gauge-number",
        x: String(cx),
        y: String(cy + 4),
        "text-anchor": "middle",
      },
      display,
    ),
  );
  if (label) {
    svg.append(
      svgNode(
        "text",
        {
          class: "arc-gauge-label",
          x: String(cx),
          y: String(cy + 24),
          "text-anchor": "middle",
        },
        label,
      ),
    );
  }
  node.replaceChildren(svg);
}

export function runAgentVisualKit() {
  document
    .querySelectorAll<HTMLElement>("[data-arc-graph]:not([data-arc-rendered])")
    .forEach(renderGraph);
  document
    .querySelectorAll<HTMLElement>("[data-arc-gauge]:not([data-arc-rendered])")
    .forEach(renderGauge);
}

export function initAgentVisualKit() {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", runAgentVisualKit, {
      once: true,
    });
  } else {
    runAgentVisualKit();
  }
}

const VISUAL_KIT_FUNCTIONS = [
  svgNode,
  parseNumbers,
  parseLabels,
  attributeNumber,
  formatNumber,
  renderGraph,
  renderGauge,
  runAgentVisualKit,
];

export const AGENT_VISUAL_KIT_JS =
  "(function(){" +
  VISUAL_KIT_FUNCTIONS.map((fn) => fn.toString()).join("\n") +
  "\n(" +
  initAgentVisualKit.toString() +
  ")();})();";
