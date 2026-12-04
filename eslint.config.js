import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import jsxA11y from "eslint-plugin-jsx-a11y";

const nameAttributes = new Set(["aria-label", "aria-labelledby", "title", "label"]);

function isIconOnly(children) {
  const meaningful = children.filter(
    (child) => !(child.type === "JSXText" && child.value.trim() === ""),
  );
  if (meaningful.length === 0) return false;
  return meaningful.every(
    (child) =>
      child.type === "JSXElement" &&
      child.openingElement.name.type === "JSXIdentifier" &&
      /^[A-Z]/.test(child.openingElement.name.name) &&
      child.children.length === 0,
  );
}

const iconButtonName = {
  meta: {
    type: "problem",
    messages: {
      missing:
        "Icon-only button needs an accessible name: add aria-label (or use IconButton with label).",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXElement(node) {
        const opening = node.openingElement;
        if (opening.name.type !== "JSXIdentifier") return;
        const tag = opening.name.name;
        const attributes = opening.attributes.filter((attribute) => attribute.type === "JSXAttribute");
        const has = (name) => attributes.some((attribute) => attribute.name.name === name);
        if (opening.attributes.some((attribute) => attribute.type === "JSXSpreadAttribute")) return;
        if ([...nameAttributes].some(has)) return;
        const iconOnlyButton = tag === "button" && isIconOnly(node.children);
        const iconOnlyPrimitive = tag === "Button" && has("iconOnly");
        if (iconOnlyButton || iconOnlyPrimitive) context.report({ node: opening, messageId: "missing" });
      },
    };
  },
};

const a11yWarnings = Object.fromEntries(
  Object.entries(jsxA11y.flatConfigs.recommended.rules)
    .filter(([, setting]) => (Array.isArray(setting) ? setting[0] : setting) !== "off")
    .map(([rule]) => [rule, "warn"]),
);

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "src-tauri/**",
      "node_modules/**",
      "test-results/**",
      "playwright-report/**",
      "src/remote/public/**",
    ],
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parser: tseslint.parser,
      ecmaVersion: 2022,
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser },
    },
    linterOptions: { reportUnusedDisableDirectives: "off" },
    plugins: {
      "@typescript-eslint": tseslint.plugin,
      "react-hooks": reactHooks,
      "jsx-a11y": jsxA11y,
      arc: { rules: { "icon-button-name": iconButtonName } },
    },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      ...a11yWarnings,
      "arc/icon-button-name": "error",
    },
  },
  {
    files: ["src/components/agents/**/*.{ts,tsx}"],
    ignores: ["src/components/agents/DesktopAgentsWorkspace.tsx", "src/components/agents/host.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@tauri-apps/*"],
              message:
                "src/components/agents/ is shared with the remote SPA. Put Tauri calls in DesktopAgentsWorkspace.tsx behind the AgentsHost adapter.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/remote/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@tauri-apps/*"],
              message: "The remote SPA runs in a browser and must not import Tauri modules.",
            },
            {
              group: ["**/pluginRuntime", "**/pluginInvoke", "**/TerminalView", "**/terminalOutput", "**/terminalBuffer", "**/updater", "**/tauriTransport", "rioterm"],
              message: "The remote SPA must not import the plugin runtime, terminal, updater, or Tauri-only modules.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["e2e/**/*.ts", "playwright.config.ts", "vite*.config.ts"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ["scripts/**/*.mjs", "eslint.config.js"],
    languageOptions: { globals: { ...globals.node } },
    rules: { ...js.configs.recommended.rules },
  },
);
