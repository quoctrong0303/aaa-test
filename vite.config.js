import { defineConfig } from 'vite';
import { resolve } from 'path';
// Each page is built on its own (PAGE=main|studio) into one self-contained bundle,
// so the game and the studio never share a split chunk.
const page = process.env.PAGE || 'main';
export default defineConfig({
  base: './',
  resolve: { alias: process.env.ARTIFACT ? { '@gradio/client': resolve(__dirname, 'src/studio/gradio-stub.js') } : {} },
  build: {
    target: 'es2020', assetsInlineLimit: 0, chunkSizeWarningLimit: 6000,
    emptyOutDir: page === 'main',
    rollupOptions: {
      input: resolve(__dirname, page === 'main' ? 'index.html' : 'studio.html'),
      output: { inlineDynamicImports: true },
    },
  },
  worker: { format: 'es' },
});
