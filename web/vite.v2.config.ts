import { execFileSync } from 'node:child_process';
import { surfaceLivePlugin } from './scripts/surface_live_plugin';
import { build as bundle } from 'esbuild';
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

const NO_TABLES = "export const localeMessages = Object.fromEntries(['es', 'pt', 'zh', 'ar', 'ru', 'ja', 'de', 'it', 'pl', 'ko'].map(code => [code, {}]));";
const LOCALE_TABLES = /[\\/]v2[\\/]localeMessages\.ts$/;
/** The community catalogues without their interface texts, which only localeMessages.ts reads. The names of places and roles stay: they are the town's own. */
const withoutInterface = (id: string): string | null => (/[\\/]src[\\/]locales[\\/]\w+\.json$/.test(id) ? JSON.stringify({ ...JSON.parse(readFileSync(id, 'utf8')), ui: {} }) : null);

/** A worker has no language: what it says is English or French, and the page translates it. Without the ten other languages an
 * engine script is about half the size, in the download and in the parsing. The town preview's worker shows no interface
 * text at all (its page translates the progress and the errors). */
function workerText(): Plugin {
  let preview = false;
  return {
    name: 'v2-worker-text',
    enforce: 'pre',
    buildStart({ input }) {
      preview = Object.values(input).some(entry => entry.includes('cityEmbed.worker'));
    },
    load(id) {
      if (LOCALE_TABLES.test(id)) return `${NO_TABLES}\nexport const isCatalogueText = () => false, loadLanguageTable = () => undefined;`;
      if (preview && /[\\/]v2[\\/]engineRuntimeMessages\.ts$/.test(id)) return 'export const engineRuntimeEntries = [], engineRuntimeTemplates = [], engineRuntimeAliases = new Map();';
      if (preview && /[\\/]v2[\\/]roadEditorMessages\.ts$/.test(id)) return 'export const roadEditorMessages = [];';
      if (preview && /[\\/]v2[\\/]interfaceMessages\.ts$/.test(id)) return 'export const interfaceEnglish = {}, interfaceFrench = {};';
      return withoutInterface(id);
    },
  };
}

/** The built page: one file per language, fetched when it is shown, in place of the ten tables of localeMessages.ts in its script. */
function languageFiles(): Plugin {
  const PREFIX = 'virtual:language/';
  let tables: Promise<Record<string, Record<string, string>>> | undefined;
  const read = async (path: string) => {
    const { outputFiles } = await bundle({ entryPoints: [path], bundle: true, write: false, format: 'esm', platform: 'neutral', logLevel: 'error' });
    return (await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)).localeMessages;
  };
  return {
    name: 'v2-language-files',
    enforce: 'pre',
    apply: 'build',
    // The workshop starts after its language (startLanguage.ts): its files are asked for at once all the same.
    transformIndexHtml: {
      order: 'post',
      handler(_html, { filename, bundle: files }) {
        const chunks = Object.values(files ?? {}).filter(file => file.type === 'chunk'),
          main = filename.endsWith('v2.html') && chunks.find(chunk => chunk.moduleIds.some(id => /[\\/]v2[\\/]main\.ts$/.test(id)));
        if (!main) return;
        const needed = new Set([main.fileName]);
        for (const name of needed) for (const next of chunks.find(chunk => chunk.fileName === name)?.imports ?? []) needed.add(next);
        const styles = new Set([...needed].flatMap(name => [...(chunks.find(chunk => chunk.fileName === name)?.viteMetadata?.importedCss ?? [])]));
        // A first visit reloads once to become isolated (coi-serviceworker.js): what it asked for before that would be thrown away.
        const ask = `if (window.crossOriginIsolated !== false || !navigator.serviceWorker) for (const name of ${JSON.stringify([...needed])}) document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', crossOrigin: '', href: './' + name }));`;
        return [{ tag: 'script', children: ask }, ...[...styles].map(name => ({ tag: 'link', attrs: { rel: 'stylesheet', crossorigin: true, href: `./${name}` } }))];
      },
    },
    resolveId: id => (id.startsWith(PREFIX) ? `\0${id}` : null),
    async load(id) {
      if (id.startsWith(`\0${PREFIX}`)) return `export default JSON.parse(${JSON.stringify(JSON.stringify((await tables!)[id.slice(PREFIX.length + 1)]))});`;
      if (!LOCALE_TABLES.test(id)) return withoutInterface(id);
      const known = await (tables ??= read(id));
      return `${NO_TABLES}
const files = { ${Object.keys(known)
        .map(code => `${code}: () => import('${PREFIX}${code}')`)
        .join(', ')} };
const loads = {}, loaded = new Set();
export function loadLanguageTable(code) {
  if (!Object.hasOwn(files, code) || loaded.has(code)) return;
  return (loads[code] ??= files[code]().then(file => {
    Object.assign(localeMessages[code], file.default);
    loaded.add(code);
  }, error => {
    delete loads[code];
    throw error;
  }));
}
let texts;
export const isCatalogueText = text => (texts ??= new Set(${JSON.stringify(Object.keys(known.es))})).has(text);`;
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
  const directories = ['wasm', 'wasm-threads', 'wasm-threads-preview', 'houses', 'interiors'].map(name => normalizePath(resolve(root, `rust/pkg/${name}`)) + '/');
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

/** An isolated preview frame asks for its engine from the head of its page, four scripts before the code that uses it, and with it
 * for the small files of the engine's threads, which are otherwise asked for one after the other once it has come. The frame
 * that will reload itself to become isolated (src/v2/embedIsolation.ts) asks for nothing yet. */
function previewHead(): Plugin {
  return {
    name: 'v2-preview-head',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, { filename, bundle: files }) {
        if (!filename.endsWith('embed.html') || !files) return;
        const made = Object.values(files),
          // Compile once for the whole pool. The split package still supports
          // engine=split comparisons but can fault synchronously on each thread.
          addressIn = (folder: string) => made.find(file => file.type === 'chunk' && file.moduleIds.some(id => normalizePath(id).includes(`/${folder}/magna_urbis_wasm_bg.wasm`))),
          address = addressIn('wasm-threads'),
          text = (file: (typeof made)[number]) => (file.type === 'chunk' ? file.code : String(file.source)),
          loaders = made.filter(file => /magna_urbis_wasm-[\w-]+\.js$/.test(file.fileName) && !text(file).includes('magna_urbis_wasm_deferred')).map(file => file.fileName.split('/').pop()!),
          engine = address?.type === 'chunk' && /magna_urbis_wasm_bg-[\w-]+\.wasm/.exec(address.code)?.[0],
          helper = made.find(file => /workerHelpers-[\w-]+\.js$/.test(file.fileName) && loaders.some(name => text(file).includes(name))),
          glue = helper && loaders.find(name => text(helper).includes(name));
        if (!engine || !helper || !glue) return console.warn('The preview does not find its engine: it asks for it later.');
        const small = [helper.fileName.split('/').pop(), glue];
        return [
          {
            tag: 'script',
            children: `if (window.crossOriginIsolated && parent !== window && !/[?&](threads=off|profile=local|engine=split)\\b/.test(location.search)) {
              const asset = name => fetch('./assets/' + name, { cache: 'force-cache' });
              if (WebAssembly.compileStreaming) {
                window.magnaPreviewModule = WebAssembly.compileStreaming(asset('${engine}')).catch(() => undefined);
              }
              for (const name of ${JSON.stringify(small)}) asset(name).then(answer => answer.body.pipeTo(new WritableStream())).catch(() => {});
            }`,
          },
        ];
      },
    },
  };
}

/** The changelog shows the four latest versions: the older ones stay out of the page's script. */
function latestNotes(): Plugin {
  return {
    name: 'v2-latest-notes',
    enforce: 'pre',
    apply: 'build',
    load(id) {
      if (!/DESKTOP_RELEASE_NOTES\.md\?raw$/.test(id)) return null;
      const versions = readFileSync(id.slice(0, -'?raw'.length), 'utf8').split(/^(?=## )/m);
      return `export default ${JSON.stringify(
        versions
          .filter(part => part.startsWith('## '))
          .slice(0, 4)
          .join(''),
      )};`;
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
    { prefix: '/pilot/', directory: resolve(root, 'rust/pkg/workshop') },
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
      for (const file of ['magna_urbis_interiors_wasm.js', 'magna_urbis_interiors_wasm_bg.wasm']) {
        if (!existsSync(resolve(root, 'rust/pkg/workshop', file))) throw Error('Missing workshop WASM. Run npm run prepare:v2.');
      }
      // Never ship local model caches or Python environments.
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
  define: { 'import.meta.env.VITE_ATELIER_PILOT': JSON.stringify('1'), 'import.meta.env.VITE_BUILD_DATE': JSON.stringify(buildDate), 'import.meta.env.VITE_BUILD_COMMIT': JSON.stringify(buildCommit) },
  root: resolve(web, 'src/ui'),
  appType: 'mpa',
  base: './',
  cacheDir: resolve(web, 'out/.vite-v2'),
  plugins: [externalAssets(), languageFiles(), previewHead(), latestNotes(), devWasmUrl(), v2Resources(), wasmReload(), surfaceLivePlugin()],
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
  worker: { format: 'es', plugins: () => [externalAssets(), workerText()], rollupOptions: { output: { banner: vendorNotice } } },
});
