// Runs towns.trace.ts on the threads package copied to MAGNA_TRACE_ENGINE, with its pool in node:worker_threads.
import { defineConfig } from 'vitest/config';

const engine = process.env.MAGNA_TRACE_ENGINE!.replaceAll('\\', '/'),
  glue = `/@fs/${engine}/magna_urbis_wasm.js`;
const swap = (code: string, from: string, to: string) => {
  if (code.split(from).length !== 2) throw new Error(`The engine's loader has changed: ${from}`);
  return code.replace(from, () => to);
};
export default defineConfig({
  root: new URL('../..', import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, ''),
  cacheDir: `./out/.vitest-cache-trace-${process.env.MAGNA_TRACE_PART?.[0] ?? ''}`,
  plugins: [
    {
      name: 'threads-engine',
      enforce: 'pre',
      transform(code, id) {
        if (id.endsWith('/pkg/wasm/magna_urbis_wasm.js')) return `export * from '${glue}'; export { default } from '${glue}';`;
        if (!id.endsWith('/bridge/wasmRuntime.ts')) return;
        const memory = 'if (exports?.memory instanceof',
          read = `.readFile(/pkg\\/wasm\\//.test(file) ? '${engine}/magna_urbis_wasm_bg.wasm' : file)`;
        return swap(swap(code, '.readFile(file)', read), memory, `await (await import('${glue}')).initThreadPool(4);\n  ${memory}`);
      },
    },
  ],
  server: { fs: { strict: false } },
  test: { include: ['scripts/preview_engine/towns.trace.ts'], setupFiles: ['./tests/setup/coreWasm.ts'], pool: 'threads', minWorkers: 1, maxWorkers: 1 },
});
