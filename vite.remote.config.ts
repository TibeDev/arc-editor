import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  root: "src/remote",
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  build: {
    outDir: "../../src-tauri/remote-dist",
    emptyOutDir: false,
  },
});
