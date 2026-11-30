// Repeatable V2 stage timings and geometry hashes on a deterministic decor.
// From web/: node scripts/generation_perf.mjs [V2 base URL] [report.json] [reference.json]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { capturePage, launchV2Chrome, openV2, runV2Stage, setV2Style, settleV2, V2_BASE } from './v2_browser_driver.mjs';

const base = process.argv[2] ?? V2_BASE;
const output = process.argv[3] ?? 'out/generation-perf/current.json';
const reference = process.argv[4] ? JSON.parse(readFileSync(process.argv[4], 'utf8')) : undefined;
const hash = data =>
  createHash('sha256')
    .update(JSON.stringify(data, (key, value) => (key === 'ms' || key === 'timings' ? undefined : value)))
    .digest('hex');
mkdirSync(dirname(output), { recursive: true });
const browser = await launchV2Chrome({ gpu: false, viewport: { width: 1500, height: 1000 } });
try {
  const page = await capturePage(browser);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await openV2(page, base, { profile: 'web', threads: 'off' });
  // A portable, deterministic decor avoids the neural service and GPU variance.
  const bytes = await page.evaluate(
    async moduleUrl => {
      const { encodeDecor } = await import(moduleUrl);
      const n = 64,
        width = 3200,
        size = n * n;
      const paths = [
        [
          { x: 100, y: 1600 },
          { x: 3100, y: 1600 },
        ],
        [
          { x: 1600, y: 100 },
          { x: 1600, y: 3100 },
        ],
      ];
      const segments = paths.map((path, i) => ({ path, class: 'main', surface: 'dirt', profile: 'european', width: 6, a: i * 2, b: i * 2 + 1, length: 3000, grade: 0, importance: 1, crossings: [] }));
      const roads = { segments, junctions: [], warnings: [], unreachable: [], routes: 2, lengthByClass: { main: 6000 }, lengthBySurface: { dirt: 6000 }, ms: 0 };
      const meta = {
        format: 'magna-decor',
        version: 1,
        id: 'generation-perf',
        label: 'Performance fixture',
        tags: { relief: 'flat', coast: 'inland', roads: 'main', culture: 'european-organic' },
        seed: 'generation-perf',
        width,
        query: '',
        created: '2026-10-14T00:00:00Z',
        settlements: [],
        roadConfig: null,
        roads,
        waterSvg: '',
        stats: { land: 1, minHeight: 20, maxHeight: 20, roadKm: 6, riverKm: 0 },
      };
      return Array.from(encodeDecor({ meta, raster: { n, width, height: new Float32Array(size).fill(20), water: new Uint8Array(size), waterLevel: new Float32Array(size).fill(20), riverWidth: new Float32Array(size), riverIds: new Int32Array(size).fill(-1) } }));
    },
    `/@fs/${process.cwd().replaceAll('\\', '/')}/src/ui/decor.ts`,
  );
  await page.route('**/decors/generation-perf.decor', route => route.fulfill({ body: Buffer.from(bytes), contentType: 'application/octet-stream' }));
  const cases = [];
  for (const [name, population, culture, tissue] of [
    ['organic-town', 3000, 'european-organic', 'organic'],
    ['organic-city', 10000, 'european-organic', 'organic'],
    ['grid-town', 4000, 'chinese', 'grid'],
  ]) {
    const request = { decor: 'generation-perf', culture, population, seed: 'generation-perf', footprint: 'compact', fortification: 'none', params: { tissue } };
    const runs = [];
    let hashes, counts;
    // Repeat the same recipe in a fresh page realm. The first run warms browser and WASM caches.
    for (let i = 0; i < 4; i++) {
      await openV2(page, base, { profile: 'web', threads: 'off' });
      await page.evaluate(request => window.__v2Test.prepare(request), request);
      const stages = [];
      for (const id of ['region', 'settlements', 'city-quarters', 'city-parcels']) stages.push(await runV2Stage(page, id));
      await settleV2(page);
      const { layouts, partitions } = await page.evaluate(() => window.__v2Test.cityProbe());
      const actual = { layouts: hash(layouts), parcels: hash(partitions) };
      assert(stages.at(-1).counts.parcels > 0, `${name}: no parcels`);
      if (hashes) assert.deepEqual(actual, hashes, `${name}: repeated generation changed geometry`);
      if (i) runs.push(stages);
      hashes = actual;
      counts = stages.at(-1).counts;
    }
    await setV2Style(page, 'atlas');
    await settleV2(page);
    await page.locator('#export-open').click();
    await page.locator('#export-format').selectOption('svg');
    await page.locator('#export-crop').uncheck();
    const [svg] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.locator('#export-go').click()]);
    const svgPath = join(dirname(output), `${basename(output, '.json')}-${name}.svg`);
    await svg.saveAs(svgPath);
    hashes.svg = createHash('sha256').update(readFileSync(svgPath)).digest('hex');
    const result = { name, counts, hashes, runs };
    if (reference) assert.deepEqual(result.hashes, reference.cases.find(row => row.name === name)?.hashes, `${name}: geometry changed`);
    cases.push(result);
    console.log(JSON.stringify(result));
  }
  assert.deepEqual(errors, []);
  writeFileSync(output, JSON.stringify({ browser: browser.browser().version(), cases, errors }, null, 2));
} finally {
  await browser.close();
}
