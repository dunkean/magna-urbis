/** Two sequential runs of journeys/large with the same map request and viewport.
 * node scripts/v2_large_merge.mjs --web --single-thread --angle=d3d11 --url http://127.0.0.1:5356
 * --only wasm|webgpu limits the run to one backend. No other capture may run concurrently.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { large } from './journeys/journeys.mjs';
import { runJourney } from './journeys/session.mjs';
import { captureProfile } from './v2_browser_driver.mjs';

const option = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i === -1 ? fallback : process.argv[i + 1];
};
const url = option('url', 'http://127.0.0.1:5356');
const out = option('out', 'out/large-merge');
const modes = option('only', 'wasm,webgpu').split(',');
if (!modes.every(mode => ['wasm', 'webgpu'].includes(mode))) throw Error('Expected --only wasm or --only webgpu');
if (!process.argv.includes('--web') || !process.argv.includes('--single-thread')) throw Error('Use --web --single-thread for the browser WASM baseline on both runs.');
mkdirSync(out, { recursive: true });

// This function runs in the page AND the display worker. The worker's User Timing
// entries are not relayed by performance.getEntriesByType in the page.
function mergeTimes(since) {
  return performance
    .getEntriesByType('measure')
    .filter(e => e.name.startsWith('displayprep:merge:') && performance.timeOrigin + e.startTime >= since)
    .map(e => ({ name: e.name.slice('displayprep:merge:'.length), realm: typeof document === 'undefined' ? self.name : 'page', ms: +e.duration.toFixed(3), ...(e.detail && { detail: e.detail }) }));
}

async function collect(page, since) {
  const summary = await page.evaluate(() => {
    const api = window.__v2Test,
      stats = api.world().stats;
    const { backend, timings, counts } = api.stageReport('main');
    const { runtime, terrain } = api.settings();
    return {
      requested: { source: runtime?.source, compute: runtime?.compute, sampling: terrain?.compute, generation: terrain?.generationCompute },
      backend: { ...backend, sampling: stats.samplingBackend, hydrology: stats.hydrologyBackend, reason: stats.generationReason },
      resolution: stats.sourceResolution,
      counts,
      timings,
      display: api.display().live,
    };
  });
  const events = await page.evaluate(mergeTimes, since);
  for (const worker of page.workers()) {
    if (/occupation|^blob:/i.test(worker.url())) events.push(...(await worker.evaluate(mergeTimes, since)));
  }
  const totals = {};
  for (const event of events) totals[event.name] = +((totals[event.name] ?? 0) + event.ms).toFixed(3);
  // The regional run already merges isolated farms. Keep those timings in the
  // trace, but compare the largest (town) pass separately in the table.
  const town = events.filter(e => e.name === 'elapsed').sort((a, b) => b.detail.shapes - a.detail.shapes)[0];
  const inner = town && events.find(e => e.name === 'wasm' && e.detail.shapes === town.detail.shapes);
  return { ...summary, merge: { totals, events, town: town && inner && { shapes: town.detail.shapes, elapsed: town.ms, wasm: inner.ms } } };
}

function check(mode, { backend, timings, counts, merge }) {
  const gpu = mode === 'webgpu';
  if (backend.urban !== 'rust-wasm-cpu' || backend.region !== 'rust-wasm-cpu') throw Error('Regional and urban stages must use browser Rust');
  if (backend.terrain !== (gpu ? 'rust-webgpu' : 'rust-wasm-cpu') || (gpu ? !/gpu/.test(backend.generation) : !['cpu', 'compact-cpu'].includes(backend.generation))) throw Error('Unexpected terrain backend or fallback ' + JSON.stringify(backend));
  if (!counts.buildings || !Number.isFinite(timings['town.houseVolumes'])) throw Error('No fresh house volume timing. Check the running V2 build and the generation cache.');
  if (!merge.town || merge.town.shapes < counts.buildings) throw Error('Missing house merge measurement. Check the V2 build and the worker events.');
}

const results = {};
for (const mode of modes) {
  const gpu = mode === 'webgpu';
  const result = (results[mode] = {});
  const journey = await runJourney('large-' + mode, { url, out, town: false, limit: 600000 }, async j => {
    const { page } = j;
    const profile = captureProfile(page.context());
    result.browser = { angle: profile.backend, renderer: profile.renderer, chrome: profile.chromeVersion };
    if (gpu) {
      // The capture driver's adapter guard rejects a fallback or the wrong PCI device.
      result.browser.adapter = await page.evaluate(async () => {
        const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
        if (!adapter || adapter.info.isFallbackAdapter) throw Error('No hardware WebGPU adapter');
        const { vendor, device, description } = adapter.info;
        return { vendor, device, description };
      });
    }
    // prepareRegion sets the runtime only. The journey supplies its own unchanged
    // seed, extent, population, culture, placement, 3D camera and three styles.
    const since = await page.evaluate(async gpu => {
      await window.__v2Test.prepareRegion({ generation: 'procedural', runtime: { backend: 'rust', autoBackend: false, compute: gpu ? 'gpu' : 'cpu' }, terrain: { compute: gpu ? 'gpu-f32' : 'wasm', generationCompute: gpu ? 'gpu-erosion' : 'cpu' } });
      return performance.timeOrigin + performance.now();
    }, gpu);
    await large({
      ...j,
      step: async (...args) => {
        if (!(await j.step(...args))) throw Error('Failed ' + args[0]);
      },
    });
    result.report = await collect(page, since);
    check(mode, result.report);
  });
  result.journey = journey;
  writeFileSync(join(out, mode + '.json'), JSON.stringify(result, null, 2));
  if (journey.failures) {
    process.exitCode = 1;
    break;
  }
  console.log(mode, result.report.backend, result.report.counts, result.report.merge.town);
}

if (results.wasm?.report && results.webgpu?.report && !process.exitCode) {
  // Nested durations. Do not sum town/region stages or the merge's inner and outer timers.
  const series = ({ report }) => ({ ...report.timings, 'merge.town': report.merge.town.elapsed, 'merge.town.wasm': report.merge.town.wasm });
  const wasm = series(results.wasm),
    webgpu = series(results.webgpu);
  const rows = [...new Set([...Object.keys(wasm), ...Object.keys(webgpu)])].map(stage => ({ stage, wasmMs: wasm[stage] ?? null, webgpuMs: webgpu[stage] ?? null, deltaMs: stage in wasm && stage in webgpu ? +(webgpu[stage] - wasm[stage]).toFixed(3) : null }));
  console.table(rows);
  writeFileSync(join(out, 'comparison.json'), JSON.stringify(rows, null, 2));
}
