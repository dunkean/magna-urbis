/** Time the built neural WASM in a real WebGPU browser and check its regional maps.
 * From web: node scripts/neural_browser_check.mjs [--runtime=DIR] [--passes=3]
 * DIR holds the JS and WASM pair, rust/pkg/neural-web by default, which also supplies the weights. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { capturePage, launchV2Chrome } from './v2_browser_driver.mjs';

const option = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const prepared = fileURLToPath(new URL('../../rust/pkg/neural-web', import.meta.url));
const runtime = resolve(option('runtime', prepared));
const types = { js: 'text/javascript', wasm: 'application/wasm' };
const server = createServer(async (request, response) => {
  if (request.url === '/') return response.setHeader('content-type', 'text/html').end('<!doctype html>');
  const root = request.url.startsWith('/models/') ? prepared : runtime;
  const bytes = await readFile(join(root, request.url)).catch(() => undefined);
  if (!bytes) return response.writeHead(404).end();
  response.setHeader('content-type', types[request.url.split('.').pop()] ?? 'application/octet-stream').end(bytes);
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const context = await launchV2Chrome({ webgpu: true, backend: 'default', freshProfile: true });
try {
  const page = await capturePage(context);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const report = await page.evaluate(
    async passes => {
      const module = await import('/magna_urbis_neural_wasm.js');
      await module.default({ module_or_path: '/magna_urbis_neural_wasm_bg.wasm' });
      const weights = await Promise.all(['coarse.safetensors', 'base.nf4', 'decoder.safetensors'].map(async f => new Uint8Array(await (await fetch(`/models/${f}`)).arrayBuffer())));
      let started = performance.now();
      const engine = await module.NeuralRelief.create(...weights);
      const report = { createMs: Math.round(performance.now() - started), maps: [] };
      for (let pass = 0; pass < passes; pass++) {
        const output = await engine.generate_json(JSON.stringify({ seed: '42', relief: 'mountains' }), '');
        const heights = output.heights;
        report.maps.push({ ...JSON.parse(output.meta), count: heights.length, finite: heights.every(Number.isFinite), sum: heights.reduce((a, b) => a + b, 0) });
        output.free();
      }
      return report;
    },
    Number(option('passes', 3)),
  );
  for (const map of report.maps) {
    assert.equal(map.count, 1334 * 1334);
    assert.ok(map.finite, 'non-finite height');
    assert.equal(map.sum, report.maps[0].sum, 'the same request must give the same map');
  }
  console.log(`create ${report.createMs} ms (${report.maps[0].precision})`);
  for (const m of report.maps) console.log(`${Math.round(m.totalMs)} ms [coarse ${Math.round(m.coarseMs)} base ${Math.round(m.baseMs)} decoder ${Math.round(m.decoderMs)} recon ${Math.round(m.reconstructionMs)}] ${m.evaluations.join('/')}`);
} finally {
  await context.close();
  server.close();
}
