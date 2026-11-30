import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const vendorNotice = '/*! polygon-clipping 0.15.7\n' + readFileSync(path('./src/vendor/polygonClipping.LICENSE.md'), 'utf8') + '\n*/';
const isolationHeaders = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' };

/** Let the browser cache WASM and workers as separate assets. */
function externalAssets(): Plugin {
  return {
    name: 'v1-external-assets',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (!/[?&](?:url|worker)&inline\b/.test(source)) return null;
      return this.resolve(source.replace(/&inline\b/, ''), importer, { skipSelf: true });
    },
  };
}

export default defineConfig({
  root: path('./src/ui'),
  appType: 'mpa',
  base: './',
  cacheDir: path('./out/.vite-v1'),
  optimizeDeps: { entries: ['index.html'] },
  plugins: [externalAssets()],
  esbuild: { legalComments: 'inline' },
  server: { host: '127.0.0.1', port: 5173, strictPort: true, fs: { allow: [path('..')] }, headers: isolationHeaders },
  preview: { headers: isolationHeaders },
  build: { outDir: path('./dist'), emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 6000, rollupOptions: { output: { banner: vendorNotice } } },
  worker: { format: 'es', plugins: () => [externalAssets()], rollupOptions: { output: { banner: vendorNotice } } },
});
