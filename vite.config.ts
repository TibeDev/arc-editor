import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const stripMermaidPureComment: Plugin = {
  name: 'strip-mermaid-pure-comment',
  enforce: 'pre',
  transform(code, id) {
    const modulePath = id.replaceAll('\\', '/');
    if (!modulePath.endsWith('/@mermaid-js/core/dist/theme/vocabulary.js')) return null;
    return {
      code: code.replace('Called `@__PURE__` with no spread', 'Called pure with no spread'),
      map: null,
    };
  },
};

export default defineConfig({
  plugins: [stripMermaidPureComment, react(), tailwindcss()],
  clearScreen: false,
  server: {
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  optimizeDeps: { exclude: ['rioterm'] },
  build: {
    // Monaco and Mermaid are lazy-loaded vendor chunks in a local desktop app.
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const modulePath = id.replaceAll('\\', '/');
          if (
            modulePath.includes('/node_modules/react/') ||
            modulePath.includes('/node_modules/react-dom/') ||
            modulePath.includes('/node_modules/scheduler/')
          )
            return 'react-vendor';
        },
      },
    },
  },
});
