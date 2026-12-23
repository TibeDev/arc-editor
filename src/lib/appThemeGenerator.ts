import { validateAppThemeCss } from "./appThemes";

export type AppThemeDraft = {
  name: string;
  feel: string;
  base: string;
  traits: string[];
};

export type GeneratedAppTheme = {
  manifest: {
    id: string;
    name: string;
    description: string;
    tags: string[];
    interfaceFont: string;
    editorFont: string;
    terminalFont: string;
    defaultColorTheme: string;
  };
  css: string;
};

export function appThemeBaseId(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 64)
    .replaceAll(/-+$/g, "");
  const safe = base || "custom-theme";
  return safe.length >= 2 ? safe : `${safe}x`;
}

export function generateAppTheme(id: string, draft: AppThemeDraft): GeneratedAppTheme {
  const traits = new Set(draft.traits);
  const scope = `.app-theme-${id}`;
  const rules: string[] = [];

  const density = traits.has("Compact density")
    ? "compact"
    : traits.has("Spacious density")
      ? "spacious"
      : draft.base === "arc-classic"
        ? "compact"
        : "default";
  if (density === "compact") {
    rules.push(`${scope} {
  --space-xs: 3px;
  --space-sm: 6px;
  --space-md: 6px;
  --space-lg: 8px;
  --space-xl: 12px;
  --space-2xl: 18px;
  --space-3xl: 24px;
  --control-height-sm: 26px;
  --control-height-md: 28px;
  --control-height-lg: 32px;
  --tab-strip-height: 32px;
}
${scope} .tree-row { padding-top: 2px; padding-bottom: 2px; }`);
  } else if (density === "spacious") {
    rules.push(`${scope} {
  --space-sm: 10px;
  --space-md: 10px;
  --space-lg: 16px;
  --space-xl: 20px;
  --space-2xl: 28px;
  --space-3xl: 36px;
  --control-height-sm: 32px;
  --control-height-md: 36px;
  --control-height-lg: 40px;
  --tab-strip-height: 40px;
}
${scope} .tree-row { padding-top: 5px; padding-bottom: 5px; }`);
  }

  const corners = traits.has("Square corners")
    ? "square"
    : traits.has("Rounded corners") || draft.base === "arc-sonoma"
      ? "rounded"
      : draft.base === "arc-modern"
        ? "soft"
        : "square";
  if (corners === "square") {
    rules.push(`${scope} {
  --radius-xs: 0px;
  --radius-sm: 1px;
  --radius-md: 2px;
  --radius-lg: 2px;
  --radius-xl: 3px;
  --radius-pill: 2px;
}`);
  } else if (corners === "rounded") {
    rules.push(`${scope} {
  --radius-xs: 4px;
  --radius-sm: 7px;
  --radius-md: 10px;
  --radius-lg: 14px;
  --radius-xl: 20px;
  --radius-pill: 8px;
}`);
  } else {
    rules.push(`${scope} {
  --radius-xs: 3px;
  --radius-sm: 5px;
  --radius-md: 7px;
  --radius-lg: 10px;
  --radius-xl: 14px;
  --radius-pill: 6px;
}`);
  }

  if (traits.has("Borderless chrome")) {
    rules.push(`${scope} .titlebar,
${scope} .file-explorer,
${scope} .editor-root,
${scope} .editor-tab,
${scope} .explorer-heading,
${scope} .editor-footer,
${scope} .github-header { border-color: transparent; }`);
  }
  if (traits.has("Uppercase labels")) {
    rules.push(`${scope} .explorer-heading,
${scope} .settings-section-heading,
${scope} .plugin-section-heading,
${scope} .github-section-heading,
${scope} .theme-choice-name small,
${scope} .ui-badge {
  text-transform: uppercase;
  letter-spacing: 0.06em;
}`);
  }
  if (traits.has("Monospace interface")) {
    rules.push(`${scope} { font-family: var(--font-code); }`);
  }
  if (traits.has("Quiet transitions")) {
    rules.push(`${scope} { --motion-fast: 90ms; --motion-base: 140ms; }`);
  }
  if (traits.has("Expressive transitions")) {
    rules.push(`${scope} { --motion-fast: 170ms; --motion-base: 260ms; }`);
  }
  if (traits.has("Custom scrollbars")) {
    rules.push(`${scope} ::-webkit-scrollbar { width: 8px; height: 8px; }
${scope} ::-webkit-scrollbar-thumb {
  border: 2px solid transparent;
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--app-muted) 45%, transparent);
}`);
  }
  if (traits.has("Glass chrome")) {
    rules.push(`${scope} .titlebar,
${scope} .settings-panel,
${scope} .command-palette-dialog {
  background: color-mix(in srgb, var(--app-surface) 82%, transparent);
  backdrop-filter: blur(18px) saturate(1.3);
}`);
  }
  if (traits.has("Minimal chrome")) {
    rules.push(`${scope} .file-explorer,
${scope} .editor-root,
${scope} .editor-tab,
${scope} .titlebar { box-shadow: none; }
${scope} .editor-tab.active { background: transparent; }`);
  }
  if (!rules.length) {
    rules.push(`${scope} {
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 8px;
}`);
  }

  const css = `${rules.join("\n\n")}\n`;
  const name = draft.name.trim();
  const manifest = {
    id,
    name,
    description:
      draft.feel.trim().slice(0, 200) || "A custom Arc app theme generated from your Build answers.",
    tags: draft.traits.slice(0, 3).map((trait) => trait.slice(0, 32)),
    interfaceFont: traits.has("Monospace interface")
      ? '"JetBrains Mono", ui-monospace, monospace'
      : "",
    editorFont: "",
    terminalFont: "",
    defaultColorTheme: "",
  };
  const validation = validateAppThemeCss(css, id);
  if (!validation.ok) {
    throw new Error(`Generated app theme CSS is invalid: ${validation.reason}.`);
  }
  return { manifest, css };
}
