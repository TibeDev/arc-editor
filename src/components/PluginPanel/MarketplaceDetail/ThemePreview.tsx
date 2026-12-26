import type { ThemeColors } from "../../../lib/marketplace";

export type PreviewTone = "text" | "keyword" | "string" | "property" | "function";

export const PALETTE_LABELS: Record<keyof ThemeColors, string> = {
  background: "Background",
  editor: "Editor",
  sidebar: "Sidebar",
  border: "Border",
  text: "Text",
  keyword: "Keyword",
  string: "String",
  function: "Function",
  number: "Number",
  type: "Type",
  comment: "Comment",
  accent: "Accent",
};

const PREVIEW_TONES: Record<PreviewTone, keyof ThemeColors> = {
  text: "text",
  keyword: "keyword",
  string: "string",
  property: "text",
  function: "function",
};

function previewLines(name: string, colors: ThemeColors): { text: string; tone: PreviewTone }[][] {
  return [
    [
      { text: "import", tone: "keyword" },
      { text: " { ", tone: "text" },
      { text: "defineTheme", tone: "property" },
      { text: " } ", tone: "text" },
      { text: "from", tone: "keyword" },
      { text: ' "arc/themes"', tone: "string" },
      { text: ";", tone: "text" },
    ],
    [
      { text: "export default", tone: "keyword" },
      { text: " ", tone: "text" },
      { text: "defineTheme", tone: "function" },
      { text: "({", tone: "text" },
    ],
    [
      { text: "  ", tone: "text" },
      { text: "name", tone: "property" },
      { text: ": ", tone: "text" },
      { text: JSON.stringify(name), tone: "string" },
      { text: ",", tone: "text" },
    ],
    [
      { text: "  ", tone: "text" },
      { text: "accent", tone: "property" },
      { text: ": ", tone: "text" },
      { text: JSON.stringify(colors.accent), tone: "string" },
      { text: ",", tone: "text" },
    ],
    [
      { text: "  ", tone: "text" },
      { text: "background", tone: "property" },
      { text: ": ", tone: "text" },
      { text: JSON.stringify(colors.background), tone: "string" },
      { text: ",", tone: "text" },
    ],
    [
      { text: "  ", tone: "text" },
      { text: "keyword", tone: "property" },
      { text: ": ", tone: "text" },
      { text: JSON.stringify(colors.keyword), tone: "string" },
      { text: ",", tone: "text" },
    ],
    [{ text: "});", tone: "text" }],
  ];
}


const PREVIEW_BAR_CLASSES = {
  title: "marketplace-detail-preview-bar marketplace-detail-preview-bar--title block flex-none rounded-xs w-[calc(var(--space-3xl)_+_var(--space-xs))] h-[calc(var(--space-xs)_+_2px)] opacity-90",
  wide: "marketplace-detail-preview-bar marketplace-detail-preview-bar--wide block flex-none rounded-xs w-[calc(var(--space-3xl)_+_var(--space-lg)_+_2px)] h-[calc(var(--space-xs)_+_1px)] opacity-65",
  mid: "marketplace-detail-preview-bar marketplace-detail-preview-bar--mid block flex-none rounded-xs w-[calc(var(--space-3xl)_+_var(--space-sm))] h-[calc(var(--space-xs)_+_1px)] opacity-45",
  short: "marketplace-detail-preview-bar marketplace-detail-preview-bar--short block flex-none rounded-xs w-[calc(var(--space-3xl)_-_2px)] h-[calc(var(--space-xs)_+_1px)] opacity-35",
} as const;

export default function ThemePreview({ name, colors }: { name: string; colors: ThemeColors }) {
  const lines = previewLines(name, colors);
  return (
    <div
      className="marketplace-detail-preview flex h-[calc(var(--space-3xl)*7_+_var(--space-sm))] max-820:h-[calc(var(--space-3xl)*6_+_var(--space-sm))] max-560:h-[calc(var(--space-3xl)*5_+_var(--space-xl)_+_var(--space-xs))] overflow-hidden border border-app-border-subtle rounded-xl font-code text-md leading-[calc(var(--leading-normal)_+_0.25)] max-560:text-sm"
      aria-hidden="true"
      style={{ background: colors.editor, borderColor: colors.border }}
    >
      <div
        className="marketplace-detail-preview-side w-[calc(var(--space-3xl)*2_+_var(--space-lg))] max-560:w-[calc(var(--space-3xl)_+_var(--space-2xl))] flex-none flex flex-col gap-sm p-lg max-560:p-sm border-r border-app-border"
        style={{ background: colors.sidebar, borderRightColor: colors.border }}
      >
        <span
          className={PREVIEW_BAR_CLASSES.title}
          style={{ background: colors.function }}
        />
        <span
          className={PREVIEW_BAR_CLASSES.wide}
          style={{ background: colors.comment }}
        />
        <span
          className={PREVIEW_BAR_CLASSES.mid}
          style={{ background: colors.comment }}
        />
        <span
          className={PREVIEW_BAR_CLASSES.short}
          style={{ background: colors.comment }}
        />
        <div className="marketplace-detail-preview-swatches mt-auto flex gap-xs">
          {[colors.background, colors.sidebar, colors.border, colors.keyword, colors.function].map(
            (color, index) => <i key={index} className="block w-lg h-lg border border-app-border rounded-xs" style={{ background: color }} />,
          )}
        </div>
      </div>
      <div className="marketplace-detail-preview-code flex-1 min-w-0 px-xl py-lg max-560:px-lg max-560:py-sm overflow-hidden" style={{ color: colors.text }}>
        {lines.map((parts, index) => (
          <div className="marketplace-detail-preview-line whitespace-pre" key={index}>
            <span
              className="marketplace-detail-preview-line-number inline-block w-[calc(var(--space-xl)_+_2px)] mr-lg text-right"
              style={{ color: colors.comment }}
            >
              {index + 1}
            </span>
            {parts.map((part, partIndex) => (
              <span key={partIndex} style={{ color: colors[PREVIEW_TONES[part.tone]] }}>
                {part.text}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
