import { cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

/** PDF.js loads these at runtime: Turkish-capable fonts, character maps and image decoders. */
const pdfAssets = {
  name: 'pdf-assets',
  closeBundle() {
    for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
      cpSync(at(`node_modules/pdfjs-dist/${dir}`), at(`dist/pdfjs/${dir}`), { recursive: true });
    }
  },
};

export default defineConfig({
  root: at('web'),
  plugins: [pdfAssets],
  build: {
    outDir: at('dist'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
    rollupOptions: { input: { index: at('web/index.html'), ders: at('web/ders.html'), sinif: at('web/sinif.html') } },
  },
});
