import { useEffect, useMemo, useRef, useState } from "react";
import { Select } from "../../../../ui";
import { isDarkColor, readColor, useThemeRevision } from "./AgentMermaid";
import { AGENT_VISUAL_KIT_CSS, AGENT_VISUAL_KIT_JS } from "./agentVisualKit";

const SANDBOX = "allow-scripts allow-forms allow-modals allow-popups allow-downloads";
const DEFAULT_VISUAL_HEIGHT = 180;

const THEME_VARIABLES: [string, string][] = [
  ["--app-accent", "#61afef"],
  ["--app-accent-strong", "#7cc0ff"],
  ["--app-accent-text", "#111315"],
  ["--app-border", "#2a2d31"],
  ["--app-border-subtle", "#24282c"],
  ["--app-canvas", "#111315"],
  ["--app-error", "#e06c75"],
  ["--app-highlight", "#23272b"],
  ["--app-hover", "#1d2125"],
  ["--app-input", "#171a1d"],
  ["--app-muted", "#858c95"],
  ["--app-raised", "#1b1e21"],
  ["--app-secondary", "#a6abb2"],
  ["--app-selected", "#20262d"],
  ["--app-success", "#98c379"],
  ["--app-surface", "#151719"],
  ["--app-text", "#d5d9e0"],
  ["--app-warning", "#d19a66"],
  ["--app-warning-ink", "#111315"],
  ["--font-code", "monospace"],
  ["--font-ui", "sans-serif"],
];

type VisualTheme = {
  dark: boolean;
  variables: Record<string, string>;
};

const DEFAULT_THEME: VisualTheme = {
  dark: true,
  variables: Object.fromEntries(THEME_VARIABLES),
};

function readVisualTheme(container: HTMLElement): VisualTheme {
  const style = window.getComputedStyle(container);
  const variables: Record<string, string> = {};
  for (const [name, fallback] of THEME_VARIABLES) {
    variables[name] = readColor(style, name, fallback);
  }
  return {
    dark: isDarkColor(variables["--app-canvas"] ?? "#111315"),
    variables,
  };
}

const HEIGHT_SCRIPT = `<script>(function(){var last=-1,pending=false;function measure(){if(!document.body)return 0;return Math.ceil(Math.max(document.body.scrollHeight,document.body.getBoundingClientRect().height));}function report(){pending=false;if(!document.body)return;document.documentElement.style.overflow="hidden";document.body.style.overflow="hidden";var height=measure();if(height<=0||height===last)return;last=height;parent.postMessage({type:"arc-visual-height",height:height},"*");}function schedule(){if(pending)return;pending=true;requestAnimationFrame(report);}function start(){report();if(typeof ResizeObserver!=="undefined"){var observer=new ResizeObserver(schedule);if(document.body)observer.observe(document.body);observer.observe(document.documentElement);}if(typeof MutationObserver!=="undefined"){new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true,attributes:true,characterData:true});}window.addEventListener("resize",schedule);if(document.fonts&&document.fonts.ready)document.fonts.ready.then(schedule);}if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",start);}else{start();}window.addEventListener("load",schedule);setTimeout(schedule,60);setTimeout(schedule,300);})();</script>`;

function themedDocument(html: string, theme: VisualTheme): string {
  const declarations = Object.entries(theme.variables)
    .map(([name, value]) => `${name}:${value};`)
    .join("");
  const css = `:root{${declarations}color-scheme:${theme.dark ? "dark" : "light"};}html,body{background:var(--app-canvas);color:var(--app-text);font-family:var(--font-ui);overflow:hidden;}body{margin:0;}`.replaceAll(
    "</style",
    "<\\/style",
  );
  const kitCss = AGENT_VISUAL_KIT_CSS.replaceAll("</style", "<\\/style");
  const kitJs = AGENT_VISUAL_KIT_JS;
  const injected = `<style data-arc-visual-theme>${css}</style><style data-arc-visual-kit>${kitCss}</style><script data-arc-visual-kit-script>${kitJs}</script>${HEIGHT_SCRIPT}`;
  if (/<\/head\s*>/i.test(html)) {
    return html.replace(/<\/head\s*>/i, `${injected}</head>`);
  }
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (match) => `${match}${injected}`);
  }
  if (/<html[^>]*>/i.test(html)) {
    return html.replace(/<html[^>]*>/i, (match) => `${match}<head>${injected}</head>`);
  }
  return `${injected}${html}`;
}

export type AgentVisualVersion = {
  id?: string;
  html: string;
  title?: string;
};

function versionKey(version: AgentVisualVersion, index: number): string {
  return version.id ?? String(index);
}

export default function AgentVisualCard({
  html,
  title,
  versions,
  defaultVersion = "last",
}: {
  html?: string;
  title?: string;
  versions?: AgentVisualVersion[];
  defaultVersion?: "first" | "last";
}) {
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [theme, setTheme] = useState<VisualTheme>(DEFAULT_THEME);
  const [frameHeight, setFrameHeight] = useState({
    html: "",
    height: DEFAULT_VISUAL_HEIGHT,
  });
  const containerRef = useRef<HTMLElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const revision = useThemeRevision(containerRef);
  const list: AgentVisualVersion[] = versions?.length
    ? versions
    : [{ html: html ?? "", title }];
  const pickedIndex = pickedKey
    ? list.findIndex((version, index) => versionKey(version, index) === pickedKey)
    : -1;
  const selectedIndex =
    pickedIndex >= 0
      ? pickedIndex
      : defaultVersion === "first"
        ? 0
        : list.length - 1;
  const current = list[selectedIndex] ?? list[0];
  const selectedKey = versionKey(current, selectedIndex);
  const label =
    current.title?.trim() ||
    title?.trim() ||
    list.find((version) => version.title?.trim())?.title?.trim() ||
    "HTML visual";
  const versionOptions = list.map((version, index) => ({
    value: versionKey(version, index),
    label: `Version ${index + 1}${version.title?.trim() ? ` · ${version.title.trim()}` : ""}`,
  }));
  useEffect(() => {
    const container = containerRef.current;
    if (container) setTheme(readVisualTheme(container));
  }, [revision]);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as { type?: string; height?: unknown } | null;
      if (
        !data ||
        data.type !== "arc-visual-height" ||
        typeof data.height !== "number" ||
        !Number.isFinite(data.height)
      ) {
        return;
      }
      const next = Math.min(Math.max(Math.ceil(data.height), 24), 100000);
      setFrameHeight({ html: current.html, height: next });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [current.html]);
  const srcdoc = useMemo(
    () => themedDocument(current.html, theme),
    [current.html, theme],
  );
  return (
    <article
      ref={containerRef}
      className="agents-visual-card flex flex-col min-w-0"
      aria-label={label}
    >
      {list.length > 1 ? (
        <div className="agents-visual-versions flex flex-none items-center justify-end pb-xs">
          <div className="w-[calc(var(--space-3xl)*7)] max-w-full min-w-0">
            <Select
              size="sm"
              ariaLabel="Visual version"
              value={selectedKey}
              options={versionOptions}
              onChange={(value) => setPickedKey(value)}
            />
          </div>
        </div>
      ) : null}
      <div
        className="agents-visual-body min-w-0 min-h-0 bg-app-canvas"
        style={{
          height: `${frameHeight.html === current.html ? frameHeight.height : DEFAULT_VISUAL_HEIGHT}px`,
        }}
      >
        <iframe
          ref={frameRef}
          title={label}
          sandbox={SANDBOX}
          scrolling="no"
          srcDoc={srcdoc}
          className="agents-visual-frame block w-full h-full min-h-0 border-0 overflow-hidden bg-app-canvas"
        />
      </div>
    </article>
  );
}
