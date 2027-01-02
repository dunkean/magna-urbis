import { build as bundle } from 'esbuild';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { normalizePath, type Plugin } from 'vite';

const MARK = '<!--start-->';
/**
 * The gallery's own start (src/gallery/start.ts), written into its page: it shows the loading bar and asks for the engine before
 * any other script is there, and it knows the engine's size without the server's word, which is about the packed file.
 */
export function galleryStartPlugin(web: string): Plugin {
  const engine = resolve(web, '../rust/pkg/wasm/magna_urbis_wasm_bg.wasm');
  return {
    name: 'v2-gallery-start',
    transformIndexHtml: {
      order: 'post',
      async handler(html, { filename, bundle: files }) {
        if (!filename.endsWith('buildings.html')) return;
        const { outputFiles } = await bundle({ entryPoints: [resolve(web, 'src/gallery/start.ts')], bundle: true, minify: true, write: false, format: 'iife', target: 'es2022', charset: 'utf8', logLevel: 'error' });
        let url = `/@fs/${normalizePath(engine)}`,
          preloads = '';
        if (files) {
          const made = Object.values(files),
            bytes = readFileSync(engine),
            asset = made.find(file => file.type === 'asset' && file.fileName.endsWith('.wasm') && Buffer.from(file.source).equals(bytes));
          if (!asset) throw new Error('The gallery does not find its engine among the files of the site.');
          url = `./${asset.fileName}`;
          // The page's large script is asked for with its small one, not after it.
          const chunks = made.filter(file => file.type === 'chunk'),
            main = chunks.find(chunk => chunk.moduleIds.some(id => /[\\/]gallery[\\/]main\.ts$/.test(id))),
            needed = new Set(main ? [main.fileName] : []);
          for (const name of needed) for (const next of chunks.find(chunk => chunk.fileName === name)?.imports ?? []) needed.add(next);
          preloads = [...needed].map(name => `<link rel="modulepreload" crossorigin href="./${name}">`).join('');
        }
        const script = `window.galleryEngine=${JSON.stringify({ url, bytes: statSync(engine).size })};${outputFiles[0].text.replaceAll('</', '<\\/')}`;
        return html.replace(MARK, () => `<script>${script}</script>`).replace('</head>', () => `${preloads}</head>`);
      },
    },
  };
}
