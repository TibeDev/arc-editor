import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const baselinePath = path.join(root, "scripts/ui-baseline.json");
const cachePath = path.join(root, "test-results/check-ui-cache.json");
const update = process.argv.includes("--update");
const scanStarted = Date.now();

const structuralAllowlist = new Set([
  "src/components/common/ThemeColorPicker/ThemeColorPicker.tsx",
  "src/components/ThemeMaker/ThemeMaker.tsx",
  "src/components/common/TerminalView.tsx",
  "src/app/AppShell/TitleBar.tsx",
  "src/app/EditorArea/EditorPane/EditorTabStrip.tsx",
  "src/remote/RemoteApp/files/FileBrowser.tsx",
]);

const hexScopeAllowlist = new Set(["src/styles/tokens.css"]);
const tokenFiles = new Set(["src/styles/tokens.css", "src/styles/fonts.css"]);

const ICON_SCALE = [14, 15, 16, 20];

const targets = {
  componentsHex: 20,
  totalHex: 120,
  forbiddenTokens: 0,
  rawFontSizes: 0,
};

const rules = {
  rawButtons: "Use Button or IconButton from src/ui instead of a raw <button>.",
  rawInputs: "Use Input from src/ui instead of a raw <input>.",
  hex: "Use an --app-* color token instead of a hex literal.",
  forbiddenTokens: "Do not define --settings-*, --macos-*, --bw-*, or local --theme-* variables.",
  rawFontSizes: "Use a --font-* size token instead of a literal font-size.",
  literalSpacing: "Use --space-* tokens for padding, margin, and gap (1px and 2px nudges are allowed).",
  literalRadius: "Use a --radius-* token instead of a literal border-radius.",
  literalZIndex: "Use a --z-* token instead of a literal z-index.",
  literalDuration: "Use --motion-* or --ease-* tokens (instant, fast, base, hold, stagger, distance, scale, loop) instead of a literal transition or animation duration.",
  inlineStyleLiterals: "Move literal colors and sizes out of inline style={{}} objects into CSS with tokens.",
  iconOffScale: `Lucide icon sizes must be one of ${ICON_SCALE.join(", ")} (see docs/design/icons.md).`,
  fontFamily: "Use var(--font-ui) or var(--font-code); only fonts.css and tokens.css declare families.",
  spaceMdAlias: "--space-md is a legacy alias of --space-sm (8px). Use --space-sm in new code.",
  tailwindRawHex: "Use an --app-* token utility (for example bg-app-raised) instead of a raw hex value in a Tailwind class.",
  tailwindRawPx: "Use a --space-* token utility instead of raw px values in Tailwind classes (1px/2px optical exceptions use px or an allowed exception).",
  tailwindArbitrary: "Use named token utilities instead of arbitrary [...] values in Tailwind classes.",
  tailwindStockColor: "Use --app-* color utilities instead of stock Tailwind palette classes.",
  tailwindStockSpacing: "Use named spacing utilities (p-sm, gap-lg, w-xl) instead of stock numeric spacing utilities.",
  tailwindDynamicClass: "Use static full Tailwind class strings (arrays/joins or maps); Tailwind cannot detect dynamic fragments.",
};

const stockPalette = new Set([
  "white", "black", "slate", "gray", "zinc", "neutral", "stone", "red", "orange", "amber",
  "yellow", "lime", "green", "emerald", "teal", "cyan", "sky", "blue", "indigo", "violet",
  "purple", "fuchsia", "pink", "rose",
]);

const utilityRoots = [
  "bg", "text", "border", "ring", "outline", "fill", "stroke", "shadow", "accent", "caret",
  "decoration", "from", "via", "to", "divide", "p", "px", "py", "ps", "pe", "pt", "pr", "pb",
  "pl", "m", "mx", "my", "ms", "me", "mt", "mr", "mb", "ml", "gap", "space", "w", "h", "min-w",
  "min-h", "max-w", "max-h", "size", "basis", "inset", "top", "right", "bottom", "left",
  "start", "end", "translate-x", "translate-y", "rounded", "z", "grid-cols", "grid-rows",
  "col-span", "row-span", "scale", "rotate", "duration", "ease", "opacity", "leading",
  "tracking", "font", "items", "justify", "self", "place-items", "place-content", "content",
  "overflow", "cursor", "flex", "grow", "shrink", "order", "aspect", "columns", "scroll-m",
  "scroll-p", "scroll-mx", "scroll-my", "scroll-px", "scroll-py", "scroll-pt", "scroll-pr",
  "scroll-pb", "scroll-pl", "scroll-mt", "scroll-mr", "scroll-mb", "scroll-ml", "min-w",
  "max-w", "min-h", "max-h", "placeholder",
];

const stockColorPattern = new RegExp(
  `^(?:-?(?:bg|text|border(?:-[trblxy])?|ring(?:-offset)?|outline|decoration|divide|fill|stroke|shadow|accent|caret|from|via|to|placeholder(?:-color)?|marker)-(?:${[...stockPalette].join("|")})(?:-\\d{2,3})?(?:\\/\\d+)?)$`,
);

const stockSpacingPrefixes = [
  "p", "px", "py", "ps", "pe", "pt", "pr", "pb", "pl",
  "m", "mx", "my", "ms", "me", "mt", "mr", "mb", "ml",
  "gap", "gap-x", "gap-y", "space-x", "space-y",
  "w", "h", "min-w", "min-h", "max-w", "max-h", "size", "basis",
  "inset", "inset-x", "inset-y", "top", "right", "bottom", "left", "start", "end",
  "translate-x", "translate-y", "scroll-m", "scroll-p", "scroll-mx", "scroll-my", "scroll-px",
  "scroll-py", "scroll-pt", "scroll-pr", "scroll-pb", "scroll-pl", "scroll-mt", "scroll-mr",
  "scroll-mb", "scroll-ml",
];
const stockSpacingPattern = new RegExp(
  `^(?:-?(?:${stockSpacingPrefixes.join("|")})-(?:\\d+(?:\\.\\d+)?))$`,
);
const allowedStockSpacing = new Set(["0", "0.5"]);

const allowedArbitraryUtility = new Map([
  ["h-[20px]", "badge height matches existing 20px row optical size; no spacing token exists"],
  ["size-[6px]", "badge status dot diameter; optical size with no spacing token"],
  ["max-w-[52ch]", "empty-state description measure in characters"],
  ["w-[26px]", "view-switch item width keeps the two icon cells aligned with the reference"],
  ["min-h-[26px]", "select option row height matches the existing 26px menu row rhythm"],
  ["w-[min(360px,calc(100vw-32px))]", "dialog size width is a calculated viewport constraint"],
  ["w-[min(460px,calc(100vw-32px))]", "dialog size width is a calculated viewport constraint"],
  ["w-[min(640px,calc(100vw-32px))]", "dialog size width is a calculated viewport constraint"],
  ["max-h-[calc(100vh-48px)]", "dialog viewport max-height is calculated layout"],
  ["grid-cols-[repeat(auto-fit,minmax(220px,1fr))]", "gallery responsive auto-fit grid track"],
  ["w-[220px]", "gallery menu preview width"],
  ["h-[min(600px,calc(100vh-48px))]", "gallery settings dialog demo height"],
  ["min-h-[420px]", "window minimum height matches the base reset; no spacing token exists"],
  ["size-[20px]", "titlebar brand mark size"],
  ["w-[34px]", "titlebar window control hit target width"],
  ["w-[244px]", "file explorer default width"],
  ["flex-[0_0_244px]", "file explorer default flex basis"],
  ["min-w-[140px]", "file explorer minimum width"],
  ["w-[198px]", "context menu width"],
  ["max-h-[min(420px,calc(100vh-var(--space-2xl)))]", "context menu max height viewport calculation"],
  ["min-w-[180px]", "shared menu minimum width"],
  ["w-[220px]", "gallery menu preview width"],
  ["w-[268px]", "toolbar icon picker width"],
  ["max-h-[220px]", "toolbar icon picker grid max height"],
  ["w-[min(640px,94vw)]", "command palette dialog width"],
  ["max-h-[70vh]", "command palette dialog max height"],
  ["h-[48px]", "command palette input height"],
  ["max-h-[calc(70vh-48px)]", "command palette results max height"],
  ["min-h-[40px]", "command palette result row height"],
  ["w-[30px]", "collapsed file explorer width"],
  ["flex-[0_0_30px]", "collapsed file explorer flex basis"],
  ["w-[244px]", "file explorer default width"],
  ["h-[28px]", "editor and file explorer footer height"],
  ["flex-[0_0_28px]", "editor and file explorer footer flex basis"],
  ["min-w-[110px]", "editor tab minimum width"],
  ["max-w-[190px]", "editor tab maximum width"],
  ["h-[36px]", "editor tab height"],
  ["w-[14px]", "theme swatch and icon column size"],
  ["h-[14px]", "theme swatch and icon column size"],
  ["w-[24px]", "toolbar launch icon button size"],
  ["h-[24px]", "toolbar launch icon button size"],
  ["w-[2px]", "resize divider width"],
  ["flex-[0_0_2px]", "resize divider flex basis"],
  ["w-[10px]", "toolbar group badge minimum width"],
  ["h-[10px]", "toolbar group badge height"],
  ["min-w-[10px]", "toolbar group badge minimum width"],
  ["w-[18px]", "search row tool button width"],
  ["h-[20px]", "badge height and search row tool button height"],
  ["h-[22px]", "inline rename input height"],
  ["min-h-[30px]", "GitHub input minimum height"],
  ["min-h-[32px]", "row minimum height"],
  ["max-h-[270px]", "GitHub changes list max height"],
  ["h-[48px]", "GitHub and command palette header height"],
  ["w-[17px]", "GitHub change status chip size"],
  ["h-[17px]", "GitHub change status chip size"],
  ["flex-[0_0_17px]", "GitHub change status chip flex basis"],
  ["max-w-[360px]", "GitHub heading subtitle max width"],
  ["min-h-[220px]", "GitHub unavailable state minimum height"],
  ["min-h-[56px]", "GitHub textarea minimum height"],
  ["max-h-[140px]", "GitHub textarea maximum height"],
  ["h-[64px]", "GitHub empty changes height"],
  ["min-h-[160px]", "GitHub loading height"],
  ["w-[min(460px,calc(100%-var(--space-3xl)))]", "GitHub card and dialog width"],
  ["w-[min(1200px,calc(100%-var(--space-3xl)))]", "GitHub section max width"],
  ["max-w-[370px]", "GitHub setup card paragraph measure"],
  ["max-w-[340px]", "GitHub help copy measure"],
  ["h-[32px]", "GitHub branch input height"],
  ["w-[34px]", "titlebar window control width"],
  ["w-[26px]", "view switch cell and toolbar popup button width"],
  ["h-[24px]", "view switch cell and toolbar button height"],
  ["min-h-[36px]", "startup chooser option minimum height"],
  ["min-h-[112px]", "startup chooser choice minimum height"],
  ["w-[min(300px,calc(100%_-_var(--space-3xl)-var(--space-xs)))]", "welcome content width"],
  ["w-[min(180px,70vw)]", "welcome logo width"],
  ["max-w-[44ch]", "startup chooser paragraph measure"],
  ["w-[min(560px,100%)]", "startup chooser panel width"],
  ["h-[min(600px,calc(100vh-48px))]", "gallery settings dialog demo height"],
  ["content-['']", "pseudo-element content reset for rules drawn with utilities"],
  ["flex-[0_0_14px]", "tree icon column flex basis"],
  ["flex-[0_0_32px]", "file explorer search row flex basis"],
  ["h-[26px]", "tree and menu row height"],
  ["min-w-[23px]", "welcome shortcut keycap width"],
  ["top-[10px]", "image toolbar offset"],
  ["right-[12px]", "image toolbar offset"],
  ["min-w-[42px]", "image zoom readout width"],
  ["h-[36px]", "editor tab height"],
  ["h-[32px]", "toolbar icon picker button height"],
  ["tracking-[0.15em]", "device code spacing"],
  ["w-[min(360px,calc(100vw_-_var(--space-2xl)))]", "toast and update banner width calculation"],
  ["w-[6px]", "toast dot diameter"],
  ["h-[6px]", "toast dot diameter"],
  ["max-w-[120px]", "profile login truncation width"],
  ["max-w-[min(260px,calc(100vw_-_var(--space-xl)))]", "profile menu max width"],
  ["w-[min(180px,70vw)]", "welcome logo width"],
  ["min-w-[152px]", "welcome open button width"],
  ["pt-[12vh]", "command palette top spacing"],
  ["w-[min(560px,100%)]", "startup chooser panel width"],
  ["min-h-[112px]", "startup chooser choice height"],
  ["max-w-[220px]", "browser tab title truncation width"],
  ["min-h-[18px]", "debug console line minimum height"],
  ["min-h-[26px]", "run debug variable row height"],
  ["min-h-[48px]", "run debug header height"],
  ["w-[min(760px,calc(100%-var(--space-3xl)))]", "run debug content width"],
  ["backdrop-blur-[16px]", "remote mobile topbar and bottom nav glass blur"],
  ["backdrop-saturate-[1.2]", "remote mobile chrome glass saturation"],
  ["gap-[3px]", "remote compact meta spacing"],
  ["gap-[7px]", "remote setting row gap"],
  ["gap-[9px]", "remote skeleton and badge gap"],
  ["gap-[10px]", "remote touch control gap"],
  ["gap-[11px]", "remote file row gap"],
  ["grid-cols-[216px_minmax(0,1fr)]", "remote wide settings two-column layout"],
  ["grid-rows-[auto_auto_minmax(0,1fr)]", "remote shell row layout"],
  ["h-[40px]", "remote topbar control height"],
  ["h-[44px]", "remote touch target minimum"],
  ["h-[var(--app-vh,100dvh)]", "remote shell viewport height with runtime keyboard inset"],
  ["leading-[1.6]", "remote note line height"],
  ["leading-[18px]", "remote compact code line height"],
  ["max-w-[420px]", "remote narrow content measure"],
  ["min-h-[34px]", "remote compact control minimum"],
  ["min-h-[44px]", "remote touch target minimum"],
  ["min-h-[46px]", "remote banner minimum"],
  ["min-h-[48px]", "remote list row minimum"],
  ["min-h-[52px]", "remote nav target minimum"],
  ["min-w-[18px]", "remote badge minimum width"],
  ["pb-[calc(6px_+_var(--sab))]", "remote bottom nav safe-area padding"],
  ["pb-[var(--sab)]", "remote bottom safe-area inset"],
  ["pl-[var(--sal)]", "remote left safe-area inset"],
  ["pr-[var(--sar)]", "remote right safe-area inset"],
  ["pt-[6px]", "remote compact top padding"],
  ["pt-[var(--sat)]", "remote top safe-area inset"],
  ["px-[10px]", "remote compact horizontal padding"],
  ["px-[20px]", "remote wide topbar horizontal padding"],
  ["px-[32px]", "remote wide content horizontal padding"],
  ["px-[5px]", "remote badge horizontal padding"],
  ["px-[6px]", "remote compact chip horizontal padding"],
  ["py-[10px]", "remote compact vertical padding"],
  ["py-[28px]", "remote empty state vertical padding"],
  ["py-[2px]", "remote badge vertical padding"],
  ["py-[6px]", "remote compact vertical padding"],
  ["right-[calc(50%_-_22px)]", "remote toast centering offset"],
  ["shadow-[0_1px_3px_rgba(0,0,0,0.5)]", "remote nav badge shadow matches original"],
  ["text-[10px]", "remote nav badge micro label size"],
  ["top-[5px]", "remote file row optical offset"],
  ["w-[min(760px,100%)]", "remote wide content max width"],
]);


function splitUtility(token) {
  let depth = 0;
  let index = -1;
  for (let i = 0; i < token.length; i += 1) {
    const ch = token[i];
    if (ch === "[") depth += 1;
    else if (ch === "]") depth = Math.max(0, depth - 1);
    else if (ch === ":" && depth === 0) index = i;
  }
  return index >= 0 ? token.slice(index + 1) : token;
}

function readStringLiterals(text) {
  const results = [];
  for (let i = 0; i < text.length; i += 1) {
    const quote = text[i];
    if (quote !== "'" && quote !== '"' && quote !== "`") continue;
    const previous = text[i - 1];
    if (quote !== "`" && /\w/.test(previous ?? "")) continue;
    let j = i + 1;
    let value = "";
    let closed = false;
    while (j < text.length) {
      const ch = text[j];
      if (ch === "\\") {
        value += text[j + 1] ?? "";
        j += 2;
        continue;
      }
      if (ch === quote) {
        closed = true;
        break;
      }
      if (quote === "`" && ch === "$" && text[j + 1] === "{") {
        let depth = 1;
        let k = j + 2;
        while (k < text.length && depth > 0) {
          const inner = text[k];
          if (inner === "{") depth += 1;
          else if (inner === "}") depth -= 1;
          else if (inner === '"' || inner === "'" || inner === "`") {
            const innerQuote = inner;
            k += 1;
            while (k < text.length) {
              if (text[k] === "\\") {
                k += 2;
                continue;
              }
              if (text[k] === innerQuote) break;
              k += 1;
            }
          }
          k += 1;
        }
        value += "\u0000";
        j = k;
        continue;
      }
      value += ch;
      j += 1;
    }
    if (closed) results.push({ value, template: quote === "`" });
    i = j;
  }
  return results;
}

function isDynamicUtilityToken(beforeToken, afterToken) {
  const token = beforeToken;
  if (!token.endsWith("-")) return false;
  return utilityRoots.some((root) => token === `${root}-` || token.startsWith(`${root}-`));
}

function isTokenDerivedArbitrary(utility) {
  const match = utility.match(/\[([^\]]+)\]/);
  if (!match) return false;
  const content = match[1];
  if (/#[\da-f]{3,8}\b/i.test(content)) return false;
  const pxValues = [...content.matchAll(/(?<![\w-])(\d*\.?\d+)px\b/gi)].map((entry) => Number(entry[1]));
  if (pxValues.some((value) => value > 2)) return false;
  const vars = [...content.matchAll(/var\((--[a-z0-9-]+)\)/gi)].map((entry) => entry[1]);
  if (!vars.length) return false;
  const known = /^--(?:app-|space-|font-|radius-|motion-|ease-|z-|control-|titlebar-|tab-strip-|leading-|glass-)/;
  if (!vars.every((name) => known.test(name))) return false;
  const rest = content.replaceAll(/var\(--[a-z0-9-]+\)/gi, "");
  return /^[a-z0-9_%.,()+\-/*\s]+$/i.test(rest);
}

function countTailwindClasses(text) {
  const counts = {
    tailwindRawHex: 0,
    tailwindRawPx: 0,
    tailwindArbitrary: 0,
    tailwindStockColor: 0,
    tailwindStockSpacing: 0,
    tailwindDynamicClass: 0,
  };
  const literals = readStringLiterals(text);
  for (const literal of literals) {
    const tokens = literal.value.split(/\s+/).filter(Boolean);
    for (const token of tokens) {
      const utility = splitUtility(token);
      if (!utility) continue;
      if (allowedArbitraryUtility.has(token) || allowedArbitraryUtility.has(utility)) continue;
      const arbitraryMatch = /^[a-z][a-z0-9-]*-\[[^\]\s]+\]$|^\[[a-z][a-z0-9-]*:[^\]\s]*\]$/.test(utility);
      if (arbitraryMatch && !isTokenDerivedArbitrary(utility)) {
        counts.tailwindArbitrary += 1;
        if (/#[\da-f]{3,8}\b/i.test(utility)) counts.tailwindRawHex += 1;
        if (/\b\d*\.?\d+px\b/.test(utility)) counts.tailwindRawPx += 1;
      }
      if (stockColorPattern.test(utility)) counts.tailwindStockColor += 1;
      if (stockSpacingPattern.test(utility)) {
        const value = utility.replace(/^-?(?:[a-z-]+)-/, "");
        if (!allowedStockSpacing.has(value)) counts.tailwindStockSpacing += 1;
      }
    }
    if (literal.template && literal.value.includes("\u0000")) {
      const parts = literal.value.split("\u0000");
      for (let index = 0; index < parts.length - 1; index += 1) {
        const beforeToken = (parts[index].match(/[^\s]*$/) ?? [""])[0];
        const after = parts[index + 1] ?? "";
        const afterToken = (after.match(/^[^\s]*/) ?? [""])[0];
        if (isDynamicUtilityToken(beforeToken, afterToken)) counts.tailwindDynamicClass += 1;
      }
    }
  }
  const concatPattern = /(["'])([^"'\\]*(?:\\.[^"'\\]*)*)\1\s*\+\s*([a-zA-Z_$])/g;
  for (const match of text.matchAll(concatPattern)) {
    const token = (match[2].match(/[^\s]*$/) ?? [""])[0];
    if (isDynamicUtilityToken(token, "")) counts.tailwindDynamicClass += 1;
  }
  const reverseConcatPattern = /\+\s*(["'])([^"'\\]*(?:\\.[^"'\\]*)*)\1/g;
  for (const match of text.matchAll(reverseConcatPattern)) {
    const after = (match[2].match(/^[^\s]*/) ?? [""])[0];
    if (/^-\d/.test(after)) counts.tailwindDynamicClass += 1;
  }
  return counts;
}

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const full = path.join(directory, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    }),
  );
  return nested.flat();
}

let previousCache = {};
try {
  const parsed = JSON.parse(readFileSync(cachePath, "utf8"));
  if (parsed.version === 7) previousCache = parsed.files ?? {};
} catch {
  previousCache = {};
}

const files = (await walk(path.join(root, "src")))
  .map((file) => path.relative(root, file).split(path.sep).join("/"))
  .sort();

const metricNames = Object.keys(rules);
const counts = Object.fromEntries(metricNames.map((metric) => [metric, {}]));
const nextCache = {};
let cacheHits = 0;

function bump(metric, file, amount = 1) {
  if (!amount) return;
  counts[metric][file] = (counts[metric][file] ?? 0) + amount;
}

function declarations(css, property) {
  const pattern = new RegExp(`(?:^|[;{\\s])(?:${property})\\s*:\\s*([^;}]+)`, "g");
  return [...css.matchAll(pattern)].map((match) => match[1]);
}

function stripComments(css) {
  return css.replaceAll(/\/\*[\s\S]*?\*\//g, "");
}

function countLiteralSpacing(css) {
  let total = 0;
  for (const value of declarations(css, "(?:padding|margin)(?:-[a-z-]+)?|gap|row-gap|column-gap")) {
    for (const match of value.matchAll(/(?<![\w.-])(\d*\.?\d+)px/g)) {
      if (Number(match[1]) > 2) total += 1;
    }
  }
  return total;
}

function countLiteralRadius(css) {
  return declarations(css, "border(?:-[a-z]+)*-radius")
    .filter((value) => /(?<![\w.-])(?:\d*\.?\d*[1-9]\d*px|\d+%)/.test(value.replaceAll(/var\([^)]*\)/g, "")))
    .length;
}

function countLiteralZIndex(css) {
  return declarations(css, "z-index").filter((value) => /^-?[1-9]\d*\s*$/.test(value.trim().replace(/!important/, "").trim())).length;
}

function countLiteralDuration(css) {
  let total = 0;
  for (const value of declarations(css, "transition(?:-duration)?|animation(?:-duration)?")) {
    total += (value.replaceAll(/var\([^)]*\)/g, "").match(/(?<![\w.-])\d*\.?\d+m?s\b/g) ?? []).length;
  }
  return total;
}

function countFontFamily(css) {
  return declarations(css, "font-family").filter((value) => !/^\s*(var\(|inherit|initial|unset)/.test(value)).length;
}

function countInlineStyleLiterals(tsx) {
  return [...tsx.matchAll(/style=\{\{([\s\S]*?)\}\}/g)].filter((match) =>
    /#[\da-f]{3,8}\b|rgba?\(|hsla?\(|["'`]-?\d*\.?\d+(?:px|rem|em)\b|:\s*-?\d*\.?\d+\s*(?:,|$)/im.test(match[1]),
  ).length;
}

function countIconOffScale(tsx) {
  if (!/from\s+["']lucide-react["']/.test(tsx)) return 0;
  return [...tsx.matchAll(/\bsize=\{(\d+)\}/g)].filter((match) => !ICON_SCALE.includes(Number(match[1]))).length;
}

function scanFile(file, text) {
  const isTsx = file.endsWith(".tsx");
  const isCss = file.endsWith(".css");
  const metrics = {};
  const add = (metric, amount = 1) => {
    if (amount) metrics[metric] = (metrics[metric] ?? 0) + amount;
  };
  if (isCss) text = stripComments(text);
  const inUi = file.startsWith("src/ui/");
  const inDesktopCss = ["src/styles/", "src/components/", "src/ui/"].some((prefix) => file.startsWith(prefix));
  if (isTsx && !inUi && !structuralAllowlist.has(file)) {
    add("rawButtons", (text.match(/<button\b/g) ?? []).length);
    add("rawInputs", (text.match(/<input\b/g) ?? []).length);
  }
  if (isCss && inDesktopCss && !hexScopeAllowlist.has(file)) {
    add("hex", (text.match(/#[\da-f]{3,8}\b/gi) ?? []).length);
  }
  if (isCss && inDesktopCss) {
    add("rawFontSizes", (text.match(/font-size:\s*(?!var\()[\w.]+/g) ?? []).length);
  }
  add("forbiddenTokens", (text.match(/--(settings|macos|bw)-[\w-]+|--theme-[\w-]+/g) ?? []).length);
  if (isCss && !tokenFiles.has(file)) {
    add("literalSpacing", countLiteralSpacing(text));
    add("literalRadius", countLiteralRadius(text));
    add("literalZIndex", countLiteralZIndex(text));
    add("literalDuration", countLiteralDuration(text));
    add("fontFamily", countFontFamily(text));
    add("spaceMdAlias", (text.match(/var\(--space-md\)/g) ?? []).length);
  }
  if (isTsx) {
    add("inlineStyleLiterals", countInlineStyleLiterals(text));
    add("iconOffScale", countIconOffScale(text));
    add("fontFamily", (text.match(/fontFamily:\s*["'`]/g) ?? []).length);
  }
  if (isTsx || file.endsWith(".ts")) {
    for (const [metric, amount] of Object.entries(countTailwindClasses(text))) add(metric, amount);
  }
  return metrics;
}

async function processFile(file) {
  const isTsx = file.endsWith(".tsx");
  const isCss = file.endsWith(".css");
  if (!isTsx && !isCss && !file.endsWith(".ts")) return;
  if (file.startsWith("src/dev/")) return;
  const full = path.join(root, file);
  const info = await stat(full);
  const cached = previousCache[file];
  if (
    cached &&
    cached.mtimeMs === info.mtimeMs &&
    cached.ctimeMs === info.ctimeMs &&
    cached.size === info.size
  ) {
    cacheHits += 1;
    nextCache[file] = cached;
    for (const [metric, amount] of Object.entries(cached.metrics ?? {})) bump(metric, file, amount);
    return;
  }
  const raw = await readFile(full, "utf8");
  const metrics = scanFile(file, raw);
  nextCache[file] = {
    mtimeMs: info.mtimeMs,
    ctimeMs: info.ctimeMs,
    size: info.size,
    metrics,
  };
  for (const [metric, amount] of Object.entries(metrics)) bump(metric, file, amount);
}

const concurrency = 32;
let cursor = 0;
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (cursor < files.length) {
      const file = files[cursor];
      cursor += 1;
      await processFile(file);
    }
  }),
);
try {
  await mkdir(path.dirname(cachePath), { recursive: true });
  await writeFile(cachePath.replace(/\.json$/, ".tmp.json"), JSON.stringify({ version: 7, files: nextCache }, null, 2));
  await rename(cachePath.replace(/\.json$/, ".tmp.json"), cachePath);
} catch {
  // Cache is best-effort and must not change check results.
}

const totals = Object.fromEntries(
  Object.entries(counts).map(([metric, perFile]) => [
    metric,
    Object.values(perFile).reduce((sum, value) => sum + value, 0),
  ]),
);
const componentsHex = Object.entries(counts.hex)
  .filter(([file]) => file.startsWith("src/components/"))
  .reduce((sum, [, value]) => sum + value, 0);

let baseline;
try {
  baseline = JSON.parse(await readFile(baselinePath, "utf8"));
} catch {
  baseline = null;
}

if (update) {
  const nextFiles = {};
  const refused = [];
  for (const [metric, perFile] of Object.entries(counts)) {
    const previousMetric = baseline?.files?.[metric];
    nextFiles[metric] = {};
    for (const [file, value] of Object.entries(perFile).sort(([a], [b]) => a.localeCompare(b))) {
      const previous = previousMetric?.[file];
      if (previousMetric && (previous ?? 0) < value) refused.push(`${metric} ${file}: ${previous ?? 0} -> ${value}`);
      nextFiles[metric][file] = value;
    }
  }
  if (refused.length) {
    console.error("Refused to raise UI baseline:\n" + refused.join("\n"));
    process.exit(1);
  }
  baseline = { totals, componentsHex, files: nextFiles, updated: new Date().toISOString().slice(0, 10) };
  await writeFile(baselinePath, JSON.stringify(baseline, null, 2) + "\n");
  console.log("Updated scripts/ui-baseline.json");
}

if (!baseline) {
  console.error("Missing scripts/ui-baseline.json. Run with --update first.");
  process.exit(1);
}

const failures = [];

const allowedCssFiles = new Set([
  "src/components/ThemeMaker/ThemeMaker.css",
  "src/components/common/ThemeColorPicker/ThemeColorPicker.css",
  "src/components/settings/common/settings-contract.css",
  "src/dev/preview.css",
  "src/remote/remote-base.css",
  "src/styles/app/base.css",
  "src/styles/app/editor.css",
  "src/styles/app/file-icons.css",
  "src/styles/app-themes.css",
  "src/styles/app-themes/modern.css",
  "src/styles/fonts.css",
  "src/styles/layout-overrides.css",
  "src/styles/motion.css",
  "src/styles/pluginExtensions.css",
  "src/styles/styles.css",
  "src/styles/tailwind.css",
  "src/styles/tokens.css",
]);
for (const file of files) {
  if (file.endsWith(".css") && !allowedCssFiles.has(file)) {
    failures.push(`css file: ${file} is not in the approved CSS layer. Use Tailwind utilities in TSX; add only an intentional exception to allowedCssFiles.`);
  }
}

const tailwindCss = stripComments(await readFile(path.join(root, "src/styles/tailwind.css"), "utf8"));
for (const line of tailwindCss.split(/\r?\n/)) {
  if (/^\s*\.[A-Za-z_-][\w-]*(?:[^,{]*)?[,{]\s*$/.test(line)) {
    failures.push(`tailwind.css: found raw component selector "${line.trim()}". Component styles belong in TSX utilities, not tailwind.css.`);
  }
}

for (const metric of Object.keys(counts)) {
  for (const [file, value] of Object.entries(counts[metric])) {
    const previous = baseline.files?.[metric]?.[file] ?? 0;
    if (value > previous) {
      const label = previous === 0 ? `${file} has ${value} (new code starts at 0)` : `${file} ${previous} -> ${value}`;
      failures.push(`${metric}: ${label}\n    rule: ${rules[metric]}`);
    }
  }
}
for (const [metric, perFile] of Object.entries(baseline.files ?? {})) {
  for (const file of Object.keys(perFile)) {
    if (!existsSync(path.join(root, file))) {
      failures.push(`baseline: ${metric} lists ${file}, which no longer exists. Run node scripts/check-ui.mjs --update to prune it.`);
    }
  }
}

const targetChecks = [
  ["componentsHex", componentsHex, targets.componentsHex],
  ["totalHex", totals.hex, targets.totalHex],
  ["forbiddenTokens", totals.forbiddenTokens, targets.forbiddenTokens],
  ["rawFontSizes", totals.rawFontSizes, targets.rawFontSizes],
];
for (const [name, value, limit] of targetChecks) {
  if (value > limit) failures.push(`target ${name}: ${value} > ${limit}`);
}

console.log(
  `${Object.entries(totals).map(([metric, value]) => `${metric}: ${value}`).join("\n")}\nui scan: ${files.length} files, ${cacheHits} cached, ${Date.now() - scanStarted}ms`,
);

if (failures.length) {
  console.error("\nUI ratchet failed:\n" + failures.join("\n"));
  process.exit(1);
}
console.log("\nUI ratchet passed.");
