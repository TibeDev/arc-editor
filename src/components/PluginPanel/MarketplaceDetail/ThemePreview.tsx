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


export default function ThemePreview({ name, colors }: { name: string; colors: ThemeColors }) {
  const lines = previewLines(name, colors);
  return (
    <div
      className="marketplace-detail-preview"
      aria-hidden="true"
      style={{ background: colors.editor, borderColor: colors.border }}
    >
      <div
        className="marketplace-detail-preview-side"
        style={{ background: colors.sidebar, borderRightColor: colors.border }}
      >
        <span
          className="marketplace-detail-preview-bar marketplace-detail-preview-bar--title"
          style={{ background: colors.function }}
        />
        <span
          className="marketplace-detail-preview-bar marketplace-detail-preview-bar--wide"
          style={{ background: colors.comment }}
        />
        <span
          className="marketplace-detail-preview-bar marketplace-detail-preview-bar--mid"
          style={{ background: colors.comment }}
        />
        <span
          className="marketplace-detail-preview-bar marketplace-detail-preview-bar--short"
          style={{ background: colors.comment }}
        />
        <div className="marketplace-detail-preview-swatches">
          {[colors.background, colors.sidebar, colors.border, colors.keyword, colors.function].map(
            (color, index) => <i key={index} style={{ background: color }} />,
          )}
        </div>
      </div>
      <div className="marketplace-detail-preview-code" style={{ color: colors.text }}>
        {lines.map((parts, index) => (
          <div className="marketplace-detail-preview-line" key={index}>
            <span
              className="marketplace-detail-preview-line-number"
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
