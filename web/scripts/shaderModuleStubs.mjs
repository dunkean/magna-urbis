/** Node loader for the shader generators (npm run shaders:wgsl*) and the V2 fixture scripts: they only need GLSL
 * strings and plain data, but the import graph reaches Vite-only modules. `*?raw` imports load the file as a string
 * default export, as Vite does; the WASM bridges (`*.wasm?url&inline`, `import.meta.glob`) resolve to an inert stub
 * whose every export is a function returning a pending promise. */
import { registerHooks } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const stub = new URL('./shaderModuleStub.cjs', import.meta.url).href;
const rawDir = join(tmpdir(), 'magna-raw-modules');
mkdirSync(rawDir, { recursive: true });
/** A `?raw` file as a CommonJS module on disk: tsx compiles the sources to `require` calls, which take neither a load
 * hook source (Node 24 breaks tsx's own chunks once a sync load hook exists) nor a data: URL. */
function rawModule(spec, parentURL) {
  const text = readFileSync(fileURLToPath(new URL(spec.replace(/\?raw$/, ''), parentURL)), 'utf8');
  const file = join(rawDir, `${createHash('sha1').update(text).digest('hex')}.cjs`);
  writeFileSync(file, `module.exports = { __esModule: true, default: ${JSON.stringify(text)} };`);
  return pathToFileURL(file).href;
}
registerHooks({
  resolve(spec, context, next) {
    if (/\.wasm(\?|$)|\/wasmThreads(\.ts)?$|\/wasmRuntime(\.ts)?$/.test(spec)) return { url: stub, format: 'commonjs', shortCircuit: true };
    if (/\?raw$/.test(spec)) return { url: rawModule(spec, context.parentURL), format: 'commonjs', shortCircuit: true };
    return next(spec, context);
  },
});
