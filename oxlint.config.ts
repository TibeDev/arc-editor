import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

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
    "scripts/agent-bench/tasks/**",
  ],
  jsPlugins: [{ name: "arc", specifier: "./scripts/lint/arc-plugin.mjs" }],
  rules: {
    "react/rules-of-hooks": "error",
    "react/exhaustive-deps": "warn",
    ...a11yWarnings,
    "arc/icon-button-name": "error",

    "@nkzw/no-instanceof": "off",
    "curly": "off",
    "eqeqeq": ["error", "smart"],
    "import/no-namespace": "off",
    "no-console": ["error", { allow: ["warn", "error", "info"] }],
    "quality/no-unknown-returns": "off",
    "quality/no-unsafe-dictionary-type": "off",
    "typescript/array-type": "off",
    "typescript/no-unsafe-type-assertion": "off",
    "unicorn/numeric-separators-style": "off",
    "unicorn/prefer-string-raw": "off",
  },
  overrides: [
    {
      files: ["scripts/**/*.mjs"],
      rules: { "no-console": "off" },
    },
    {
      files: ["src/components/agents/**/*.{ts,tsx}"],
      excludeFiles: ["src/components/agents/DesktopAgentsWorkspace/DesktopAgentsWorkspace.tsx", "src/components/agents/host.tsx"],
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
      files: ["**/*.{ts,tsx,mts,cts}"],
    },
  ],
});
