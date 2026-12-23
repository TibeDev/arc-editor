import type { ThemeColors } from "./settings";

export type ThemeContrast = "low" | "balanced" | "high";
export type ThemeColorfulness = "minimal" | "balanced" | "colorful";
export type ThemeSyntaxIntensity = "subtle" | "balanced" | "expressive";
export type ThemeBackgroundStyle = "flat" | "layered" | "deep";

export type ThemeGenerateOptions = {
  background: string;
  accent: string;
  contrast: ThemeContrast;
  saturation: number;
  colorfulness: ThemeColorfulness;
  syntaxIntensity: ThemeSyntaxIntensity;
  backgroundStyle: ThemeBackgroundStyle;
};

export const DEFAULT_GENERATE_OPTIONS: ThemeGenerateOptions = {
  background: "#111315",
  accent: "#61afef",
  contrast: "balanced",
  saturation: 60,
  colorfulness: "balanced",
  syntaxIntensity: "balanced",
  backgroundStyle: "layered",
};

type Rgb = { r: number; g: number; b: number; a: number };
type Hsl = { h: number; s: number; l: number };

const FALLBACK_BACKGROUND = "#111315";
const FALLBACK_ACCENT = "#61afef";

const TEXT_TARGETS: Record<ThemeContrast, { text: number; secondary: number; muted: number }> = {
  low: { text: 5, secondary: 4.5, muted: 4.5 },
  balanced: { text: 8, secondary: 5.5, muted: 4.5 },
  high: { text: 12, secondary: 8, muted: 5.5 },
};

const TEXT_START: Record<ThemeContrast, { dark: [number, number, number]; light: [number, number, number] }> = {
  low: { dark: [0.72, 0.64, 0.55], light: [0.28, 0.36, 0.45] },
  balanced: { dark: [0.84, 0.74, 0.62], light: [0.16, 0.26, 0.42] },
  high: { dark: [0.9, 0.82, 0.72], light: [0.1, 0.18, 0.3] },
};

const SURFACE_AMOUNTS: Record<ThemeBackgroundStyle, Record<string, number>> = {
  flat: { sidebar: 0, raised: 0.045, input: 0.045, border: 0.14, hover: 0.05, selected: 0.09 },
  layered: { sidebar: 0.03, raised: 0.06, input: 0.06, border: 0.18, hover: 0.06, selected: 0.11 },
  deep: { sidebar: 0.05, raised: 0.1, input: 0.08, border: 0.24, hover: 0.08, selected: 0.14 },
};

const SYNTAX_INTENSITY: Record<ThemeSyntaxIntensity, { contrast: number; saturation: number }> = {
  subtle: { contrast: 3.2, saturation: 0.6 },
  balanced: { contrast: 4, saturation: 1 },
  expressive: { contrast: 4.6, saturation: 1.3 },
};

const SYNTAX_BASE_SATURATION: Record<ThemeColorfulness, number> = {
  minimal: 0.35,
  balanced: 0.55,
  colorful: 0.7,
};

type SyntaxToken =
  | "keyword"
  | "control"
  | "string"
  | "number"
  | "function"
  | "type"
  | "property"
  | "tag"
  | "attribute"
  | "comment"
  | "meta";

const SYNTAX_HUE_OFFSETS: Record<ThemeColorfulness, Record<SyntaxToken, number>> = {
  minimal: { keyword: 25, control: -20, string: -35, number: 10, function: 0, type: -10, property: 5, tag: 30, attribute: -30, comment: 0, meta: 40 },
  balanced: { keyword: 55, control: 205, string: 130, number: 30, function: 0, type: 175, property: 15, tag: 220, attribute: 120, comment: 0, meta: 160 },
  colorful: { keyword: 270, control: 315, string: 130, number: 35, function: 0, type: 190, property: 80, tag: 350, attribute: 110, comment: 300, meta: 220 },
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function parseHex(value: string | undefined): Rgb | null {
  const match = /^#([\da-f]{6})([\da-f]{2})?$/i.exec(value?.trim() ?? "");
  if (!match) return null;
  const [r, g, b] = [0, 2, 4].map((offset) => Number.parseInt(match[1].slice(offset, offset + 2), 16));
  return {
    r,
    g,
    b,
    a: match[2] ? Number.parseInt(match[2], 16) : 255,
  };
}

function colorOr(value: string, fallback: string): Rgb {
  return parseHex(value) ?? parseHex(fallback) ?? { r: 0, g: 0, b: 0, a: 255 };
}

function channelHex(value: number) {
  return Math.round(clamp(value, 0, 255)).toString(16).padStart(2, "0");
}

function toHex({ r, g, b }: Rgb) {
  return `#${channelHex(r)}${channelHex(g)}${channelHex(b)}`;
}

function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const l = (max + min) / 2;
  const delta = max - min;
  if (!delta) return { h: 0, s: 0, l };
  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h: number;
  if (max === red) h = ((green - blue) / delta + (green < blue ? 6 : 0)) * 60;
  else if (max === green) h = ((blue - red) / delta + 2) * 60;
  else h = ((red - green) / delta + 4) * 60;
  return { h, s, l };
}

function hslToRgb({ h, s, l }: Hsl): Rgb {
  const hueValue = ((h % 360) + 360) % 360;
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const segment = hueValue / 60;
  const x = chroma * (1 - Math.abs((segment % 2) - 1));
  const match = l - chroma / 2;
  const [red, green, blue] = segment < 1 ? [chroma, x, 0]
    : segment < 2 ? [x, chroma, 0]
      : segment < 3 ? [0, chroma, x]
        : segment < 4 ? [0, x, chroma]
          : segment < 5 ? [x, 0, chroma]
            : [chroma, 0, x];
  return {
    r: Math.round((red + match) * 255),
    g: Math.round((green + match) * 255),
    b: Math.round((blue + match) * 255),
    a: 255,
  };
}

function hslHex(h: number, s: number, l: number) {
  return toHex(hslToRgb({ h, s: clamp(s, 0, 1), l: clamp(l, 0, 1) }));
}

function linearChannel(channel: number) {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(color: string) {
  const { r, g, b } = colorOr(color, FALLBACK_BACKGROUND);
  return 0.2126 * linearChannel(r) + 0.7152 * linearChannel(g) + 0.0722 * linearChannel(b);
}

function contrastRatio(a: string, b: string) {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function mixHex(color: string, toward: string, amount: number) {
  const from = colorOr(color, FALLBACK_BACKGROUND);
  const to = colorOr(toward, FALLBACK_BACKGROUND);
  return toHex({
    r: from.r + (to.r - from.r) * amount,
    g: from.g + (to.g - from.g) * amount,
    b: from.b + (to.b - from.b) * amount,
    a: 255,
  });
}

function ensureContrast(color: string, background: string, target: number) {
  const normalized = toHex(colorOr(color, FALLBACK_BACKGROUND));
  if (contrastRatio(normalized, background) >= target) return normalized;
  const hsl = rgbToHsl(colorOr(normalized, FALLBACK_BACKGROUND));
  const step = 0.005;
  for (let index = 1; index <= Math.ceil(1 / step); index += 1) {
    const delta = index * step;
    for (const lightness of [hsl.l - delta, hsl.l + delta]) {
      if (lightness < 0 || lightness > 1) continue;
      const candidate = hslHex(hsl.h, hsl.s, lightness);
      if (contrastRatio(candidate, background) >= target) return candidate;
    }
  }
  return contrastRatio("#ffffff", background) >= contrastRatio("#000000", background)
    ? "#ffffff"
    : "#000000";
}

function readableOn(background: string) {
  const white = contrastRatio("#ffffff", background);
  const dark = contrastRatio("#111315", background);
  const whiteMeets = white >= 4.5;
  const darkMeets = dark >= 4.5;
  if (whiteMeets && darkMeets) return white >= dark ? "#ffffff" : "#111315";
  if (whiteMeets) return "#ffffff";
  if (darkMeets) return "#111315";
  return white >= dark ? "#ffffff" : "#111315";
}

function hue(base: number, offset: number) {
  return ((base + offset) % 360 + 360) % 360;
}

export function generateThemeColors(options: ThemeGenerateOptions): ThemeColors {
  const background = toHex(colorOr(options.background, FALLBACK_BACKGROUND));
  const accent = toHex(colorOr(options.accent, FALLBACK_ACCENT));
  const accentHsl = rgbToHsl(colorOr(accent, FALLBACK_ACCENT));
  const backgroundHsl = rgbToHsl(colorOr(background, FALLBACK_BACKGROUND));
  const isDark = relativeLuminance(background) < 0.5;
  const saturation = clamp(Number.isFinite(options.saturation) ? options.saturation : 0, 0, 100);
  const saturationFactor = clamp(saturation / 100, 0, 1);
  const targets = TEXT_TARGETS[options.contrast] ?? TEXT_TARGETS.balanced;
  const starts = (TEXT_START[options.contrast] ?? TEXT_START.balanced)[isDark ? "dark" : "light"];

  const amounts = SURFACE_AMOUNTS[options.backgroundStyle] ?? SURFACE_AMOUNTS.layered;
  const worstSurfaceAmount = Math.max(
    amounts.sidebar,
    amounts.raised,
    amounts.input,
    amounts.hover,
    amounts.selected,
  );
  const textSaturation = 0.04 + 0.06 * saturationFactor;
  let text = ensureContrast(hslHex(backgroundHsl.h, textSaturation, starts[0]), background, targets.text);
  const ensureInterface = (color: string, target: number) => {
    let next = color;
    for (let pass = 0; pass < 2; pass += 1) {
      const worstSurface = mixHex(background, text, worstSurfaceAmount);
      next = ensureContrast(next, background, target);
      next = ensureContrast(next, worstSurface, target);
    }
    return next;
  };
  text = ensureInterface(text, targets.text);
  const secondaryText = ensureInterface(hslHex(backgroundHsl.h, textSaturation, starts[1]), targets.secondary);
  const muted = ensureInterface(hslHex(backgroundHsl.h, textSaturation, starts[2]), targets.muted);
  const lineNumber = ensureContrast(
    mixHex(background, muted, 0.82),
    background,
    targets.muted * 0.85,
  );
  const surface = (key: string) => mixHex(background, text, amounts[key] ?? 0);
  const border = surface("border");

  const accentStrong = ensureContrast(
    hslHex(accentHsl.h, accentHsl.s, accentHsl.l + (isDark ? 0.08 : -0.08)),
    background,
    3,
  );
  const semanticSaturation = clamp(0.65 * saturationFactor, 0, 0.8);
  const semanticLightness = isDark ? 0.7 : 0.4;
  const warning = ensureContrast(hslHex(35, semanticSaturation, semanticLightness), background, 3.2);
  const error = ensureContrast(hslHex(5, semanticSaturation, semanticLightness), background, 3.2);
  const success = ensureContrast(hslHex(145, semanticSaturation, semanticLightness), background, 3.2);

  const intensity = SYNTAX_INTENSITY[options.syntaxIntensity] ?? SYNTAX_INTENSITY.balanced;
  const baseSaturation = SYNTAX_BASE_SATURATION[options.colorfulness] ?? SYNTAX_BASE_SATURATION.balanced;
  const tokenSaturation = clamp(baseSaturation * intensity.saturation * saturationFactor, 0, 0.9);
  const seedLightness = isDark ? 0.72 : 0.34;
  const offsets = SYNTAX_HUE_OFFSETS[options.colorfulness] ?? SYNTAX_HUE_OFFSETS.balanced;
  const token = (name: SyntaxToken, target = intensity.contrast) =>
    ensureContrast(hslHex(hue(accentHsl.h, offsets[name]), tokenSaturation, seedLightness), background, target);
  const syntax = {
    keyword: token("keyword"),
    control: token("control"),
    string: token("string"),
    number: token("number"),
    function: token("function"),
    type: token("type"),
    tag: token("tag"),
    attribute: token("attribute"),
    meta: token("meta"),
  };
  const propertyCandidate = token("property");
  const property = contrastRatio(propertyCandidate, text) < 1.35
    ? ensureContrast(hslHex(accentHsl.h, tokenSaturation * 0.6, seedLightness), background, intensity.contrast)
    : propertyCandidate;
  const comment = ensureContrast(
    hslHex(hue(accentHsl.h, offsets.comment), tokenSaturation * 0.5, isDark ? 0.58 : 0.44),
    background,
    2.6,
  );

  return {
    background,
    sidebar: surface("sidebar"),
    editor: background,
    raised: surface("raised"),
    border,
    text,
    secondaryText,
    muted,
    selected: surface("selected"),
    hover: surface("hover"),
    lineNumber,
    activeLine: `${text}0d`,
    cursor: text,
    selection: `${accent}66`,
    indentGuide: border,
    ...syntax,
    property,
    comment,
    operator: text,
    invalid: readableOn(error),
    invalidBackground: error,
    accent,
    accentStrong,
    accentText: readableOn(accent),
    highlight: `${text}14`,
    input: surface("input"),
    warning,
    error,
    success,
  };
}
