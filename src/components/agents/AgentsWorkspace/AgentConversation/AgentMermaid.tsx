import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { errorMessage } from "../../../../lib/errors";

let mermaidQueue: Promise<void> = Promise.resolve();

function renderMermaidSvg(
  id: string,
  code: string,
  themeVariables: Record<string, string>,
  darkMode: boolean,
  fontFamily: string,
): Promise<string> {
  const result = mermaidQueue.then(async () => {
    const { default: mermaid } = await import("mermaid");
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "base",
      darkMode,
      fontFamily,
      themeVariables,
      output: { cssVariables: true },
    });
    const rendered = await mermaid.render(id, code);
    return rendered.svg;
  });
  mermaidQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

export function readColor(style: CSSStyleDeclaration, name: string, fallback: string) {
  return style.getPropertyValue(name).trim() || fallback;
}

export function isDarkColor(color: string) {
  const value = color.trim();
  const hex = /^#([\da-f]{6})$/i.exec(value);
  if (hex) {
    const number = Number.parseInt(hex[1], 16);
    const red = (number >> 16) & 255;
    const green = (number >> 8) & 255;
    const blue = number & 255;
    return (red * 299 + green * 587 + blue * 114) / 1000 < 128;
  }
  const rgb = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(value);
  if (rgb) {
    const [red, green, blue] = rgb.slice(1, 4).map(Number);
    return (red * 299 + green * 587 + blue * 114) / 1000 < 128;
  }
  return true;
}

function readMermaidTheme(container: HTMLElement) {
  const style = window.getComputedStyle(container);
  const background = readColor(style, "--app-canvas", "#111315");
  const surface = readColor(style, "--app-surface", "#151719");
  const raised = readColor(style, "--app-raised", "#1b1e21");
  const border = readColor(style, "--app-border", "#2a2d31");
  const text = readColor(style, "--app-text", "#d5d9e0");
  const secondary = readColor(style, "--app-secondary", "#a6abb2");
  const muted = readColor(style, "--app-muted", "#858c95");
  const accent = readColor(style, "--app-accent", "#61afef");
  const accentText = readColor(style, "--app-accent-text", "#111315");
  const success = readColor(style, "--app-success", "#98c379");
  const warning = readColor(style, "--app-warning", "#d19a66");
  const error = readColor(style, "--app-error", "#e06c75");
  const fontFamily = readColor(style, "--font-ui", "sans-serif");
  const fontSize = style.fontSize || "15px";
  const darkMode = isDarkColor(background);
  const themeVariables = {
    darkMode: String(darkMode),
    background,
    fontFamily,
    fontSize,
    primaryColor: surface,
    primaryTextColor: text,
    primaryBorderColor: border,
    secondaryColor: raised,
    secondaryTextColor: secondary,
    secondaryBorderColor: border,
    tertiaryColor: raised,
    tertiaryTextColor: text,
    tertiaryBorderColor: border,
    mainBkg: surface,
    nodeBorder: border,
    nodeTextColor: text,
    lineColor: muted,
    textColor: text,
    clusterBkg: surface,
    clusterBorder: border,
    titleColor: text,
    edgeLabelBackground: surface,
    arrowheadColor: muted,
    noteBkgColor: raised,
    noteTextColor: text,
    noteBorderColor: border,
    actorBkg: surface,
    actorBorder: border,
    actorTextColor: text,
    actorLineColor: muted,
    signalColor: secondary,
    signalTextColor: text,
    labelBoxBkgColor: surface,
    labelBoxBorderColor: border,
    labelTextColor: text,
    loopTextColor: text,
    activationBkgColor: raised,
    activationBorderColor: accent,
    sequenceNumberColor: accentText,
    sectionBkgColor: surface,
    altSectionBkgColor: raised,
    sectionBkgColor2: raised,
    taskBkgColor: accent,
    taskTextColor: accentText,
    taskTextLightColor: accentText,
    taskTextOutsideColor: text,
    taskTextClickableColor: accent,
    activeTaskBkgColor: accent,
    activeTaskBorderColor: accent,
    gridColor: border,
    doneTaskBkgColor: success,
    doneTaskBorderColor: success,
    critBkgColor: error,
    critBorderColor: error,
    todayLineColor: warning,
    personBorder: border,
    personBkg: surface,
    labelColor: text,
    errorBkgColor: error,
    errorTextColor: text,
    transitionColor: border,
    transitionLabelColor: text,
    stateBkg: surface,
    stateLabelColor: text,
    compositeBackground: background,
    compositeTitleBackground: background,
    compositeBorder: border,
    innerEndBackground: raised,
    specialStateColor: accent,
    commitLabelColor: text,
    commitLabelBackground: raised,
    currentCommitLabelColor: accentText,
    currentCommitLabelBackground: accent,
    tagLabelColor: text,
    tagLabelBackground: raised,
    tagLabelBorder: border,
  };
  return { darkMode, fontFamily, themeVariables };
}

function observeTheme(container: HTMLElement, onChange: () => void) {
  const shell = container.closest(".app-shell");
  if (!shell) return () => undefined;
  const observer = new MutationObserver((records) => {
    let changed = false;
    for (const record of records) {
      if (record.type === "attributes") {
        changed = true;
        continue;
      }
      if (record.target === shell && record.type === "childList") {
        for (const node of [...record.addedNodes, ...record.removedNodes]) {
          if (node instanceof HTMLStyleElement) {
            changed = true;
            if (record.addedNodes.length) {
              observer.observe(node, {
                childList: true,
                characterData: true,
                subtree: true,
              });
            }
          }
        }
        continue;
      }
      changed = true;
    }
    if (changed) onChange();
  });
  for (const child of Array.from(shell.children)) {
    if (child instanceof HTMLStyleElement) {
      observer.observe(child, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
  }
  observer.observe(shell, {
    childList: true,
    attributes: true,
    attributeFilter: ["class", "style"],
  });
  return () => observer.disconnect();
}

export function useThemeRevision(ref: RefObject<HTMLElement | null>) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    return observeTheme(container, () => setRevision((value) => value + 1));
  }, [ref]);
  return revision;
}

export default function AgentMermaid({ code }: { code: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rawId = useId();
  const renderId = useMemo(
    () => `agents-mermaid-${rawId.replaceAll(/[^a-zA-Z0-9_-]/g, "")}`,
    [rawId],
  );
  const revision = useThemeRevision(containerRef);
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    setSvg("");
    setError("");
    const timer = window.setTimeout(() => {
      const { darkMode, fontFamily, themeVariables } =
        readMermaidTheme(container);
      void renderMermaidSvg(renderId, code, themeVariables, darkMode, fontFamily)
        .then((result) => {
          if (!cancelled) setSvg(result);
        })
        .catch((error_: unknown) => {
          if (!cancelled) setError(errorMessage(error_));
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [code, renderId, revision]);

  return (
    <div className="agents-mermaid my-lg p-sm overflow-x-auto border border-app-border-subtle rounded-md bg-app-surface" ref={containerRef}>
      {svg ? (
        <div
          className="agents-mermaid-diagram *:block *:max-w-full *:h-auto *:mx-auto"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : error ? (
        <div className="agents-mermaid-error flex flex-col gap-sm text-app-muted text-sm">
          <span>Diagram could not be rendered.</span>
          <pre className="m-0 overflow-x-auto scrollbar-none p-lg rounded-md border-0 bg-transparent font-code text-md leading-[calc(var(--leading-normal)*1.033333)]">
            <code>{code}</code>
          </pre>
        </div>
      ) : (
        <div className="agents-mermaid-status text-app-muted text-sm">Rendering diagram…</div>
      )}
    </div>
  );
}
