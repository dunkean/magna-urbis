// Native V2 city stage reports, screenshots and replay requests for catalogue maps.
import { mkdirSync, writeFileSync } from 'node:fs';
import { capturePage, launchV2Chrome, openV2, prepareV2City, requireCaptureGpu, runV2Stage, settleV2, V2_BASE } from './v2_browser_driver.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const server = option('server', 'http://127.0.0.1:8791');
const maps = option('maps', 'city-01-river-plain-s,city-09-boreal-river-s,city-13-temperate-valley-s').split(',');
const out = option('out', 'out/city-bench');
const zoom = option('zoom', '').split(',').map(Number);
const gpu = args.includes('--gpu');
mkdirSync(out, { recursive: true });
const reports = [];
const browser = await launchV2Chrome({ gpu, viewport: { width: 1500, height: 1000 } });
try {
  const page = await capturePage(browser);
  for (const id of maps) {
    await openV2(page, option('url', V2_BASE), { profile: 'local', localServer: server, quality: 'full' });
    const renderer = gpu ? await requireCaptureGpu(page) : undefined;
    const start = Date.now();
    await prepareV2City(page, id);
    await runV2Stage(page, 'region');
    await runV2Stage(page, 'settlements');
    await page.evaluate(() => window.__v2Test.captureRequests());
    const quarters = await runV2Stage(page, 'city-quarters');
    writeFileSync(`${out}/${id}-quarters-request.json`, await page.evaluate(() => window.__v2Test.capture('quarters')));
    const parcels = args.includes('--parcels') ? await runV2Stage(page, 'city-parcels') : undefined;
    const probe = await page.evaluate(() => window.__v2Test.cityProbe());
    writeFileSync(`${out}/${id}-layout.json`, JSON.stringify(probe.layouts[0]));
    if (parcels) writeFileSync(`${out}/${id}-partition.json`, JSON.stringify(probe.partitions[0]));
    await page.evaluate(({ center, radius }) => window.__v2Test.setView({ cx: center.x, cy: center.y, scale: 1000 / Math.max(200, radius * 2.4) }), probe);
    await settleV2(page);
    await page.locator('#map').screenshot({ path: `${out}/${id}.png` });
    if (zoom.length === 3 && zoom.every(Number.isFinite) && zoom[2] > 0) {
      await page.evaluate(([cx, cy, mpp]) => window.__v2Test.setView({ cx, cy, scale: 1 / mpp }), zoom);
      await settleV2(page);
      await page.locator('#map').screenshot({ path: `${out}/${id}-zoom.png` });
    }
    const report = { id, renderer, ms: Date.now() - start, quarters, parcels };
    reports.push(report);
    console.log(JSON.stringify(report));
  }
} finally {
  await browser.close();
  writeFileSync(`${out}/result.json`, JSON.stringify(reports, null, 2));
}
