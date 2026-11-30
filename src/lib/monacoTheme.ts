import type * as Monaco from "monaco-editor";
import type { ThemeColors, ThemeDefinition } from "./settings";

export function monacoThemeBase(background: string): "vs" | "vs-dark" {
  const match = /^#?([\da-f]{6})([\da-f]{2})?$/i.exec(background.trim());
  if (!match) return "vs-dark";
  const [red, green, blue] = [0, 2, 4].map((offset) => Number.parseInt(match[1].slice(offset, offset + 2), 16) / 255);
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return luminance > 0.5 ? "vs" : "vs-dark";
}

function colorHash(colors: ThemeColors): string {
  const source = Object.keys(colors)
    .sort()
    .map((key) => `${key}:${colors[key as keyof ThemeColors] ?? ""}`)
    .join("|");
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function monacoThemeId(theme: ThemeDefinition): string {
  return `arc-${theme.id}-${colorHash(theme.colors)}`;
}

function withAlpha(color: string, alpha: number): string {
  const match = /^#?([\da-f]{6})([\da-f]{2})?$/i.exec(color.trim());
  if (!match) return color;
  const opacity = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, "0");
  return `#${match[1]}${opacity}`;
}

export function buildMonacoTheme(theme: ThemeDefinition): Monaco.editor.IStandaloneThemeData {
  const c = theme.colors;
  const highlight = c.highlight ?? c.selected;
  return {
    base: monacoThemeBase(c.editor),
    inherit: true,
    rules: [
      { token: "keyword", foreground: c.keyword },
      { token: "keyword.control", foreground: c.control },
      { token: "keyword.operator", foreground: c.operator },
      { token: "string", foreground: c.string },
      { token: "regexp", foreground: c.string },
      { token: "number", foreground: c.number },
      { token: "function", foreground: c.function },
      { token: "type", foreground: c.type },
      { token: "type.identifier", foreground: c.type },
      { token: "class", foreground: c.type },
      { token: "interface", foreground: c.type },
      { token: "enum", foreground: c.type },
      { token: "typeParameter", foreground: c.type },
      { token: "property", foreground: c.property },
      { token: "attribute.name", foreground: c.property },
      { token: "tag", foreground: c.tag },
      { token: "metatag", foreground: c.tag },
      { token: "attribute.value", foreground: c.attribute },
      { token: "comment", foreground: c.comment, fontStyle: "italic" },
      { token: "operator", foreground: c.operator },
      { token: "delimiter", foreground: c.operator },
      { token: "annotation", foreground: c.meta },
      { token: "namespace", foreground: c.type },
      { token: "invalid", foreground: c.invalid, background: c.invalidBackground },
    ],
    colors: {
      "editor.background": c.editor,
      "editor.foreground": c.text,
      "editorLineNumber.foreground": c.lineNumber,
      "editorLineNumber.activeForeground": c.text,
      "editor.lineHighlightBackground": c.activeLine,
      "editorCursor.foreground": c.cursor,
      "editor.selectionBackground": c.selection,
      "editor.selectionHighlightBackground": c.selection,
      "editorIndentGuide.background1": c.indentGuide,
      "editorIndentGuide.activeBackground1": c.muted,
      "editorBracketMatch.background": c.activeLine,
      "editorBracketMatch.border": c.accent,
      "editorSuggestWidget.background": c.raised,
      "editorSuggestWidget.border": c.border,
      "editorSuggestWidget.foreground": c.text,
      "editorSuggestWidget.selectedBackground": c.selected,
      "editorSuggestWidget.highlightForeground": c.accent,
      "editorHoverWidget.background": c.raised,
      "editorHoverWidget.border": c.border,
      "editorHoverWidget.foreground": c.text,
      "editorWidget.background": c.raised,
      "editorWidget.border": c.border,
      "editorWidget.foreground": c.text,
      "editor.findMatchBackground": highlight,
      "editor.findMatchHighlightBackground": withAlpha(highlight, 0.45),
      "editor.findRangeHighlightBackground": c.activeLine,
      "editorGutter.background": "#00000000",
      "scrollbarSlider.background": withAlpha(c.border, 0.5),
      "scrollbarSlider.hoverBackground": withAlpha(c.border, 0.7),
      "scrollbarSlider.activeBackground": withAlpha(c.border, 0.9),
      "minimap.background": c.editor,
      "editorError.foreground": c.error,
      "editorWarning.foreground": c.warning,
      "editorOverviewRuler.border": "#00000000",
    },
  };
}

export function applyMonacoTheme(monaco: typeof Monaco, theme: ThemeDefinition): void {
  const id = monacoThemeId(theme);
  monaco.editor.defineTheme(id, buildMonacoTheme(theme));
  monaco.editor.setTheme(id);
}
