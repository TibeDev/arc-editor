import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

// jsx-a11y recommended (eslint-plugin-jsx-a11y 6.x) as warnings, ratcheted by scripts/lint-baseline.json.
// alt-text stays an error because the preset makes it one.
const a11yWarnings = Object.fromEntries(
  [
    "anchor-has-content",
    "anchor-is-valid",
    "aria-activedescendant-has-tabindex",
    "aria-props",
    "aria-proptypes",
    "aria-role",
    "aria-unsupported-elements",
    "autocomplete-valid",
    "click-events-have-key-events",
    "heading-has-content",
    "html-has-lang",
    "iframe-has-title",
    "img-redundant-alt",
    "interactive-supports-focus",
    "label-has-associated-control",
    "media-has-caption",
    "mouse-events-have-key-events",
    "no-access-key",
    "no-autofocus",
    "no-distracting-elements",
    "no-interactive-element-to-noninteractive-role",
    "no-noninteractive-element-interactions",
    "no-noninteractive-element-to-interactive-role",
    "no-noninteractive-tabindex",
    "no-redundant-roles",
    "no-static-element-interactions",
    "role-has-required-aria-props",
    "role-supports-aria-props",
    "scope",
    "tabindex-no-positive",
  ].map((rule) => [`jsx-a11y/${rule}`, "warn" as const]),
);

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [
    ...cloudflare.ignorePatterns,
    "dist/**",
    "src-tauri/**",
    "test-results/**",
    "playwright-report/**",
    "src/remote/public/**",
    ".claude/worktrees/**",
  ],
  jsPlugins: [{ name: "arc", specifier: "./scripts/lint/arc-plugin.mjs" }],
  rules: {
    "react/rules-of-hooks": "error",
    "react/exhaustive-deps": "warn",
    ...a11yWarnings,
    "arc/icon-button-name": "error",

    // Preset rules that fail today, off for the passing baseline. The comment is the finding count.
    // Phase 6 of plans/codebase-quality-overhaul.md re-enables or justifies them one per commit.
    "@nkzw/no-instanceof": "off", // 5
    "@nkzw/require-use-effect-arguments": "off", // 2
    "curly": "off", // 1328
    "eqeqeq": ["error", "smart"],
    "import/consistent-type-specifier-style": "off", // 68
    "import/no-namespace": "off", // 7
    "no-console": ["error", { allow: ["warn", "error", "info"] }],
    "no-control-regex": "off", // 5
    "no-useless-assignment": "off", // 3
    "quality/no-array-filter-map": "off", // 17
    "quality/no-chained-type-assertions": "off", // 11
    "quality/no-conditional-empty-object-spread": "off", // 17
    "quality/no-known-value-widening": "off", // 19
    "quality/no-unknown-returns": "off", // 72
    "quality/no-unsafe-dictionary-type": "off", // 42
    "react/button-has-type": "off", // 62
    "react/globals": "off", // 3
    "react/immutability": "off", // 1
    "react/no-unescaped-entities": "off", // 6
    "react/purity": "off", // 5
    "react/refs": "off", // 16
    "react/set-state-in-effect": "off", // 27
    "typescript/array-type": "off", // 437
    "typescript/await-thenable": "off", // 28
    "typescript/consistent-type-imports": "off", // 2
    "typescript/no-explicit-any": "off", // 2
    "typescript/no-floating-promises": "off", // 1
    "typescript/no-misused-promises": "off", // 3
    "typescript/no-misused-spread": "off", // 2
    "typescript/no-non-null-assertion": "off", // 29
    "typescript/no-unnecessary-type-assertion": "off", // 17
    "typescript/no-unsafe-assignment": "off", // 23
    "typescript/no-unsafe-call": "off", // 1
    "typescript/no-unsafe-return": "off", // 19
    "typescript/no-unsafe-type-assertion": "off", // 155
    "typescript/require-array-sort-compare": "off", // 2
    "typescript/switch-exhaustiveness-check": "off", // 1
    "typescript/unbound-method": "off", // 4
    "typescript/use-unknown-in-catch-callback-variable": "off", // 13
    "unicorn/catch-error-name": "off", // 51
    "unicorn/consistent-function-scoping": "off", // 15
    "unicorn/no-useless-spread": "off", // 2
    "unicorn/numeric-separators-style": "off", // 28
    "unicorn/prefer-at": "off", // 2
    "unicorn/prefer-dom-node-append": "off", // 1
    "unicorn/prefer-set-has": "off", // 5
    "unicorn/prefer-string-raw": "off", // 27
    "unicorn/prefer-string-replace-all": "off", // 71
    "unicorn/prefer-top-level-await": "off", // 1
  },
  overrides: [
    {
      // These scripts are CLIs; console output is their interface.
      files: ["scripts/**/*.mjs"],
      rules: { "no-console": "off" },
    },
    {
      // Oxlint matches `@tauri-apps/*` against one path segment only, so the groups use `**` to also
      // cover deep imports such as `@tauri-apps/api/core` (ESLint's gitignore-style `*` matched those).
      files: ["src/components/agents/**/*.{ts,tsx}"],
      excludeFiles: ["src/components/agents/DesktopAgentsWorkspace.tsx", "src/components/agents/host.tsx"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                group: ["@tauri-apps/**"],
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
                group: ["@tauri-apps/**"],
                message: "The remote SPA runs in a browser and must not import Tauri modules.",
              },
              {
                group: [
                  "**/pluginRuntime",
                  "**/pluginInvoke",
                  "**/TerminalView",
                  "**/terminalOutput",
                  "**/terminalBuffer",
                  "**/updater",
                  "**/tauriTransport",
                  "rioterm",
                ],
                message: "The remote SPA must not import the plugin runtime, terminal, updater, or Tauri-only modules.",
              },
            ],
          },
        ],
      },
    },
    {
      // The preset re-enables this for TypeScript files; keep it off with the baseline above.
      files: ["**/*.{ts,tsx,mts,cts}"],
      rules: { "typescript/no-floating-promises": "off" },
    },
  ],
});
