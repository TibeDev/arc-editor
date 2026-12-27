import { defineConfig } from "vite";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const stripMermaidPureComment: Plugin = {
  name: "strip-mermaid-pure-comment",
  enforce: "pre",
  transform(code, id) {
    const modulePath = id.replaceAll("\\", "/");
    if (!modulePath.endsWith("/@mermaid-js/core/dist/theme/vocabulary.js")) return null;
    return {
      code: code.replace("Called `@__PURE__` with no spread", "Called pure with no spread"),
      map: null,
    };
  },
};

export default defineConfig({
  root: "src/remote",
  plugins: [stripMermaidPureComment, react(), tailwindcss()],
  clearScreen: false,
  build: {
    // Mermaid is a lazy-loaded vendor chunk in the remote entry.
    chunkSizeWarningLimit: 5000,
    outDir: "../../src-tauri/remote-dist",
    emptyOutDir: false,
  },
});
