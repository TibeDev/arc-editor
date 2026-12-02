import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "src/remote",
  plugins: [react()],
  clearScreen: false,
  build: {
    outDir: "../../src-tauri/remote-dist",
    emptyOutDir: false,
  },
});
