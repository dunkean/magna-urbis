// V2 regional road review at full extent and at the steepest segment.
import { mkdirSync, writeFileSync } from 'node:fs';
import { capturePage, launchV2Chrome, openV2, requireCaptureGpu, runV2Stage, settleV2, V2_BASE } from './v2_browser_driver.mjs';

const base = process.argv[2] ?? V2_BASE;
const relief = process.argv[3] ?? 'mountains';
const seed = process.argv[4] ?? '7';
const tag = `${relief}-${seed}${process.env.TAG ?? ''}`;
const out = 'out/terrain-roads';
mkdirSync(out, { recursive: true });
const browser = await launchV2Chrome({ viewport: { width: 1600, height: 1100 } });
try {
  const page = await capturePage(browser);
  await openV2(page, base, { quality: 'full' });
  const renderer = await requireCaptureGpu(page);
  await page.evaluate(patch => window.__v2Test.prepareRegion(patch), {
    extent: 30000,
    settlementCount: 10,
    options: { seed, population: 20000, coast: 'none' },
    runtime: { backend: 'rust', compute: 'cpu', source: 'procedural' },
    terrain: { relief, motifSize: 4000, hydrology: { enabled: true } },
    region: { roads: JSON.parse(process.env.ROADS ?? '{}') },
  });
  await runV2Stage(page, 'region');
  if (process.env.DUMP) await page.evaluate(() => window.__v2Test.captureRequests());
  const report = await runV2Stage(page, 'settlements');
  const roads = await page.evaluate(() => window.__v2Test.regionalRoads());
  const steepest = roads?.segments.reduce((best, segment) => (!best || segment.grade > best.grade ? segment : best), null);
  if (!steepest?.path.length) throw new Error('No routed segment to frame');
  if (process.env.DUMP) writeFileSync(`${out}/${tag}-dump.json`, await page.evaluate(() => window.__v2Test.capture('roads')));
  await page.evaluate(() => document.querySelector('#fit-map').click());
  await settleV2(page);
  await page.locator('#map').screenshot({ path: `${out}/${tag}-full.png` });
  const target = steepest.path[Math.floor(steepest.path.length / 2)];
  const [cx, cy, scale] = process.env.ZOOM?.split(',').map(Number) ?? [target.x, target.y, 0.25];
  await page.evaluate(view => window.__v2Test.setView(view), { cx, cy, scale });
  await settleV2(page);
  await page.locator('#map').screenshot({ path: `${out}/${tag}-zoom.png` });
  console.log(JSON.stringify({ renderer, report, segments: roads.segments.length, junctions: roads.junctions.length, routes: roads.routes, byClass: roads.lengthByClass, bySurface: roads.lengthBySurface, steepest }));
} finally {
  await browser.close();
}
