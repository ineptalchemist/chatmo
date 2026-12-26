import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// D38: native/src imports the shared pure contracts, generated lexicons and
// fixtures by relative path (`../shared`, `../src/lexicons`, `../fixtures`).
// Build resolves them as ordinary relative imports; dev needs Vite's fs allow
// list widened to the repository root.
export default defineConfig({
  base: './',
  server: {
    fs: {
      allow: [fileURLToPath(new URL('..', import.meta.url))],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
});
