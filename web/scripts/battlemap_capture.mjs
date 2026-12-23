// A battlemap view of a real town, without the interface: node scripts/battlemap_capture.mjs [--out out/battlemap] [--at 3490,2060] [--scale 6]
// Saves source.png and context.json (the frame in metres). The dev server is V2_BASE, the engine :8791.
import fs from 'node:fs';
import { capturePage, launchV2Chrome, requireCaptureGpu } from './v2_browser_driver.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback);
const out = arg('out', 'out/battlemap'),
  [x, y] = arg('at', '3490,2060').split(',').map(Number),
  scale = Number(arg('scale', '6'));
const width = 1536,
  height = 1024;
fs.mkdirSync(out, { recursive: true });
const browser = await launchV2Chrome({ backend: 'd3d11', viewport: { width, height }, locale: 'en-US' });
try {
  const page = await capturePage(browser);
  await page.goto(`${process.env.V2_BASE ?? 'http://127.0.0.1:5188'}/v2.html?test=1&lang=en&quality=full&profile=local&localServer=http://127.0.0.1:8791`, { waitUntil: 'domcontentloaded' });
  await requireCaptureGpu(page);
  await page.waitForFunction(() => window.__v2Test?.ready, null, { timeout: 60000 });
  await page.evaluate(() => window.__v2Test.runRegion({ extent: 6000, places: 'main', options: { seed: 'maquette-7', population: 5000 } }));
  await page.addStyleTag({
    content:
      '#places-panel,.app-header,.workbench-bar,.sidebar,.glass,.map-compass,.map-bottom{display:none!important}.workspace{display:block!important;position:fixed!important;inset:0!important;height:100vh!important}.map-area{position:absolute!important;inset:0!important;height:100vh!important}',
  });
  await page.evaluate(c => window.__v2Test.setCamera3d({ ...window.__v2Test.camera3d(), ...c }), { x, y, scale, pitch: 0, yaw: 0 });
  await page.evaluate(() => window.__v2Test.settled({ timeout: 60000 }));
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__v2Test.settled({ timeout: 60000 }));
  await page.screenshot({ path: `${out}/source.png` });
  fs.writeFileSync(
    `${out}/context.json`,
    JSON.stringify({ seed: 'maquette-7', extent: 6000, camera: await page.evaluate(() => window.__v2Test.camera3d()), width, height, metres: { x0: x - width / 2 / scale, y0: y - height / 2 / scale, width: width / scale, height: height / scale } }, null, 2),
  );
} finally {
  await browser.close();
}
