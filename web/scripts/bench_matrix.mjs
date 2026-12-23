// Compare V2 generation backends and thread modes through the same stage chain.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertV2Backend, capturePage, launchV2Chrome, openV2, requireCaptureGpu, runV2Stage, settleV2, V2_BASE } from './v2_browser_driver.mjs';
import { launchWebGpuChrome } from './webgpu_headless.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const url = option('url', V2_BASE);
const localServer = option('server', 'http://127.0.0.1:8791');
const pythonServer = option('python', 'http://127.0.0.1:8793');
const width = Number(option('width', '3000'));
const seed = option('seed', 'bench-matrix');
const out = resolve(option('out', 'out/bench-matrix'));
const cases = [
  { id: 'web-cpu-single', backend: 'rust', source: 'procedural', compute: 'cpu', threads: 'off' },
  { id: 'web-cpu-threads', backend: 'rust', source: 'procedural', compute: 'cpu', threads: 'on' },
  { id: 'native-cpu', backend: 'native', source: 'procedural', compute: 'cpu' },
  { id: 'python-native', backend: 'native', source: 'neural-python', compute: 'auto' },
  ...(args.includes('--hardware')
    ? [
        { id: 'web-gpu-erosion-single', backend: 'rust', source: 'procedural', compute: 'gpu', threads: 'off' },
        { id: 'web-gpu-erosion-threads', backend: 'rust', source: 'procedural', compute: 'gpu', threads: 'on' },
      ]
    : []),
].filter(item => item.id.includes(option('only', '')));
if (!cases.length) throw new Error('No matching V2 scenarios');
mkdirSync(out, { recursive: true });
const rows = [];
for (const { id, backend, source, compute, threads } of cases) {
  const row = { id, backend, source, compute, threads, stages: {} };
  const gpu = args.includes('--hardware');
  let browser;
  try {
    const missing = backend === 'native' && !(await reachable(localServer)) ? 'Native engine unavailable' : source === 'neural-python' && !(await reachable(pythonServer)) ? 'Python neural service unavailable' : undefined;
    if (missing) {
      row.skipped = missing;
      if (option('only', '')) process.exitCode = 1;
      continue;
    }
    const viewport = { width: 1600, height: 1000 };
    browser = compute === 'gpu' ? await launchWebGpuChrome({ viewport }) : await launchV2Chrome({ gpu, viewport });
    const page = await capturePage(browser);
    await openV2(page, url, { profile: backend === 'native' ? 'local' : 'web', localServer, pythonServer, ...(threads ? { threads } : {}) });
    if (gpu) row.renderer = await requireCaptureGpu(page);
    await page.evaluate(patch => window.__v2Test.prepareRegion(patch), {
      extent: width,
      options: { seed, population: 500 },
      settlementCount: 1,
      generation: source === 'neural-python' ? 'neural' : 'procedural',
      runtime: { autoBackend: false, backend, source, compute, localServer, pythonServer },
    });
    const t0 = Date.now();
    const engine = backend === 'native' ? 'rust-native-cpu' : 'rust-wasm-cpu';
    const relief =
      source === 'neural-python' ? { terrain: 'python-cuda', generation: 'neural' } : backend === 'native' ? { generation: 'native' } : compute === 'gpu' ? { generation: ['gpu-erosion-f32', 'compact-gpu-f32'] } : { terrain: engine, generation: ['cpu', 'compact-cpu'] };
    row.stages.region = await runV2Stage(page, 'region');
    assertV2Backend(row.stages.region, relief);
    row.stages.settlements = await runV2Stage(page, 'settlements');
    assertV2Backend(row.stages.settlements, { region: engine });
    for (const stage of ['city-quarters', 'city-parcels', 'city-buildings']) {
      row.stages[stage] = await runV2Stage(page, stage);
      assertV2Backend(row.stages[stage], { urban: engine });
    }
    row.ms = Date.now() - t0;
    await settleV2(page);
    row.display = await page.evaluate(() => window.__v2Test.display());
    row.screenshot = `${id}.png`;
    await page.locator('#map').screenshot({ path: resolve(out, row.screenshot) });
    row.ok = true;
  } catch (error) {
    row.error = error.message;
    process.exitCode = 1;
  } finally {
    await browser?.close();
    rows.push(row);
    writeFileSync(resolve(out, 'report.json'), JSON.stringify({ url, localServer, pythonServer, width, seed, rows }, null, 2));
    console.log(JSON.stringify(row));
  }
}

async function reachable(service) {
  try {
    return (await fetch(`${service}/status`, { signal: AbortSignal.timeout(5000) })).ok;
  } catch {
    return false;
  }
}
