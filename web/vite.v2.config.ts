import { execFileSync } from 'node:child_process';
import { surfaceLivePlugin } from './scripts/surface_live_plugin';
import { defineConfig, normalizePath, type Connect, type Plugin } from 'vite';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { cp, mkdir, realpath, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, sep } from 'node:path';

const web = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(web, '..');
const output = resolve(web, 'dist-v2');
const vendorNotice = '/*! polygon-clipping 0.15.7\n' + readFileSync(new URL('./src/vendor/polygonClipping.LICENSE.md', import.meta.url), 'utf8') + '\n*/';

/** Keep WASM/workers external so large binaries are downloaded once and cached. */
function externalAssets(): Plugin {
  return {
    name: 'v2-shared-external-assets',
    enforce: 'pre',
    apply: 'build',
    async resolveId(source, importer) {
      if (!/[?&]inline\b/.test(source) || !/[?&](?:url|worker)\b/.test(source)) return null;
      return this.resolve(source.replace(/&inline\b/, ''), importer, { skipSelf: true });
    },
  };
}

/** The town preview's worker shows no interface text (its page translates the progress and the errors): without the
 * translation catalogue its script is about half the size, in the download and in the parsing before the first town. */
function previewWorkerText(): Plugin {
  let preview = false;
  return {
    name: 'v2-preview-worker-text',
    enforce: 'pre',
    buildStart({ input }) {
      preview = Object.values(input).some(entry => entry.includes('cityEmbed.worker'));
    },
    load(id) {
      if (!preview) return null;
      // The names of places and roles stay: they are the town's own.
      if (/[\\/]src[\\/]locales[\\/]\w+\.json$/.test(id)) return JSON.stringify({ ...JSON.parse(readFileSync(id, 'utf8')), ui: {} });
      if (/[\\/]v2[\\/]engineRuntimeMessages\.ts$/.test(id)) return 'export const engineRuntimeEntries = [], engineRuntimeTemplates = [], engineRuntimeAliases = new Map();';
      if (/[\\/]v2[\\/]roadEditorMessages\.ts$/.test(id)) return 'export const roadEditorMessages = [];';
      if (/[\\/]v2[\\/]interfaceMessages\.ts$/.test(id)) return 'export const interfaceEnglish = {}, interfaceFrench = {};';
      return /[\\/]v2[\\/]localeMessages\.ts$/.test(id) ? "export const localeMessages = Object.fromEntries(['es', 'pt', 'zh', 'ar', 'ru', 'ja', 'de', 'it', 'pl', 'ko'].map(code => [code, {}]));" : null;
    },
  };
}

/** Dev server: serve `.wasm?url&inline` as the file itself (application/wasm, cached, streamable), not as a 3x larger base64 JS module. */
function devWasmUrl(): Plugin {
  return {
    name: 'v2-dev-wasm-url',
    enforce: 'pre',
    apply: 'serve',
    async resolveId(source, importer) {
      if (!/\.wasm\?(?:[^&]*&)*inline\b/.test(source) || !/[?&]url\b/.test(source)) return null;
      return this.resolve(source.replace(/&inline\b/, ''), importer, { skipSelf: true });
    },
  };
}

/** Inline WASM outside Vite's root otherwise remains cached after prepare:v2. */
function wasmReload(): Plugin {
  const directories = ['wasm', 'wasm-threads', 'houses', 'interiors'].map(name => normalizePath(resolve(root, `rust/pkg/${name}`)) + '/');
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    name: 'v2-wasm-reload',
    apply: 'serve',
    configureServer(server) {
      // The parent folder: a build replaces these folders, and on Windows a watched folder that is deleted keeps a core busy for ever.
      server.watcher.add(resolve(root, 'rust/pkg'));
      server.httpServer?.once('close', () => clearTimeout(timer));
    },
    handleHotUpdate({ file, server }) {
      if (!directories.some(directory => normalizePath(file).startsWith(directory)) || !/\.(?:js|wasm)$/.test(file)) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        server.moduleGraph.invalidateAll();
        if (server.config.server.hmr !== false) server.ws.send({ type: 'full-reload', path: '*' });
      }, 200);
      return [];
    },
  };
}

function v2Resources(): Plugin {
  // Isolated local hosts need explicit permission to embed the preview across sites.
  const embedPolicy: Connect.NextHandleFunction = (req, res, next) => {
    if (new URL(req.url ?? '/', 'http://localhost').pathname.endsWith('/embed.html')) res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
  };
  const sources = [
    { prefix: '/scientific/', directory: resolve(root, 'docs/scientific') },
    { prefix: '/neural/', directory: resolve(root, 'rust/pkg/neural-web') },
  ];
  const devSources = [...sources, { prefix: '/decors/', directory: resolve(web, 'decors') }];
  return {
    name: 'v2-resources',
    configurePreviewServer(server) {
      server.middlewares.use(embedPolicy);
    },
    configureServer(server) {
      server.middlewares.use(embedPolicy);
      server.middlewares.use((req, res, next) => {
        const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
        if (pathname === '/' || pathname === '/index.html') {
          res.writeHead(302, { Location: `/v2.html${new URL(req.url ?? '/', 'http://localhost').search}` });
          res.end();
          return;
        }
        for (const source of devSources) {
          if (!pathname.startsWith(source.prefix)) continue;
          let relative: string;
          try {
            relative = decodeURIComponent(pathname.slice(source.prefix.length)) || 'index.html';
          } catch {
            next();
            return;
          }
          const path = resolve(source.directory, relative);
          if (!path.startsWith(source.directory + sep) || !existsSync(path) || !statSync(path).isFile()) {
            next();
            return;
          }
          const extension = path.split('.').pop();
          res.setHeader(
            'Content-Type',
            ({ html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' } as Record<string, string>)[
              extension ?? ''
            ] ?? 'application/octet-stream',
          );
          if (source.prefix === '/decors/') res.setHeader('Cache-Control', 'no-store');
          createReadStream(path).pipe(res);
          return;
        }
        next();
      });
    },
    async closeBundle() {
      // index.html works at /magna-urbis/v2/ on GitHub Pages and inside Tauri.
      if (existsSync(resolve(output, 'v2.html'))) await rename(resolve(output, 'v2.html'), resolve(output, 'index.html'));
      // Desktop's explicit entry also supports direct links and development parity.
      if (existsSync(resolve(output, 'index.html'))) await cp(resolve(output, 'index.html'), resolve(output, 'v2.html'));
      await mkdir(output, { recursive: true });
      // Copy only the optional neural runtime, never local model caches or Python environments.
      for (const source of sources)
        if (existsSync(source.directory))
          await cp(await realpath(source.directory), resolve(output, source.prefix.slice(1)), {
            recursive: true,
            filter: path => !path.endsWith('.gitignore') && !path.endsWith('.ts') && !path.endsWith('.mjs') && !(process.env.MAGNA_DESKTOP_BUILD === '1' && source.prefix === '/neural/' && path.split(sep).includes('models')),
          });
      // GitHub Pages must not run Jekyll over the bundled asset tree.
      const { writeFile } = await import('node:fs/promises');
      await writeFile(resolve(output, '.nojekyll'), '');
    },
  };
}

const buildDate = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
let buildCommit = 'local';
try {
  buildCommit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
} catch {
  /* Source archives have no Git metadata. */
}

export default defineConfig({
  define: { 'import.meta.env.VITE_BUILD_DATE': JSON.stringify(buildDate), 'import.meta.env.VITE_BUILD_COMMIT': JSON.stringify(buildCommit) },
  root: resolve(web, 'src/ui'),
  appType: 'mpa',
  base: './',
  cacheDir: resolve(web, 'out/.vite-v2'),
  plugins: [externalAssets(), devWasmUrl(), v2Resources(), wasmReload(), surfaceLivePlugin()],
  esbuild: { legalComments: 'inline' },
  // Cross-origin isolation for the WASM threads package (static hosting: public/coi-serviceworker.js).
  server: { host: '127.0.0.1', port: 5174, strictPort: true, fs: { allow: [root] }, headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' } },
  preview: { headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' } },
  build: {
    outDir: output,
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 6000,
    rollupOptions: { preserveEntrySignatures: 'exports-only', input: { studio: resolve(web, 'src/ui/v2.html'), embed: resolve(web, 'src/ui/embed.html') }, output: { banner: vendorNotice, entryFileNames: 'assets/[name]-[hash].js' } },
  },
  worker: { format: 'es', plugins: () => [externalAssets(), previewWorkerText()], rollupOptions: { output: { banner: vendorNotice } } },
});
