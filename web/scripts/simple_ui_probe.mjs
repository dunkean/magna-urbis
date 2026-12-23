// Drives the simple interface on a real map: node scripts/simple_ui_probe.mjs [--out out/simple] [--lang fr] [--paint]
// --paint: only the forest, sea, lake and dry-land brushes, with the towns before and after each stroke.
// One headless page on the capture card and the :8791 engine: each step, a brush stroke, a town placed by hand, the switch.
import fs from 'node:fs';
import path from 'node:path';
import { capturePage, launchV2Chrome, requireCaptureGpu } from './v2_browser_driver.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback);
const out = arg('out', 'out/simple');
fs.mkdirSync(out, { recursive: true });
const browser = await launchV2Chrome({ backend: arg('angle', 'd3d11'), viewport: { width: 1600, height: 1000 }, locale: 'en-US' });
try {
  const page = await capturePage(browser);
  page.on('console', m => m.type() === 'error' && console.log('[error]', m.text().slice(0, 300)));
  page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 500)));
  await page.goto(`${process.env.V2_BASE ?? 'http://127.0.0.1:5188'}/v2.html?test=1&ui=simple&lang=${arg('lang', 'fr')}&quality=full&profile=local&localServer=${process.env.ENGINE ?? 'http://127.0.0.1:8791'}`, { waitUntil: 'domcontentloaded' });
  await requireCaptureGpu(page);
  await page.waitForFunction(() => window.__v2Test?.ready, null, { timeout: 60000 });
  let t = Date.now();
  const lap = name => (console.log(name, Date.now() - t, 'ms'), (t = Date.now()));
  const settled = () => page.evaluate(() => window.__v2Test.settled({ timeout: 40000 }));
  const shot = async name => {
    await settled();
    await page.screenshot({ path: path.join(out, `${name}.png`), timeout: 60000 });
    lap(`shot ${name}`);
  };
  await shot('0-empty');
  await page.evaluate(() => window.__v2Test.runRegion({ extent: 8000, options: { seed: 'sculpt-1', population: 1500 } }));
  lap('region');
  await shot('1-terrain');
  const box = await page.locator('#map-canvas').boundingBox();
  const at = (u, v) => [box.x + box.width * u, box.y + box.height * v];
  if (argv.includes('--paint')) {
    // A stroke may run several stages in a row: idle means idle for four seconds (the map is shown between two stages).
    const idle = async () => {
      for (let quiet = 0; quiet < 20; await page.waitForTimeout(200)) quiet = (await page.evaluate(() => document.querySelector('#app').getAttribute('aria-busy') === 'true')) ? 0 : quiet + 1;
    };
    const facts = () =>
      page.evaluate(() => {
        const w = window.__v2Test.world();
        return {
          towns: w.settlements.length,
          built: w.settlements.filter(s => s.urban || (s.main && w.urban)).length,
          roads: w.roads.length,
          rivers: w.terrain.rivers.length,
          water: w.terrain.water.reduce((n, v) => n + (v ? 1 : 0), 0),
          areas: w.landuse.areas.length,
          farms: w.landuse.farmsteads.length,
        };
      });
    console.log('start', JSON.stringify(await facts()));
    for (const [tool, points] of [
      [
        'forest',
        [
          [0.22, 0.52],
          [0.34, 0.58],
        ],
      ],
      [
        'sea',
        [
          [0.47, 0.72],
          [0.47, 0.6],
          [0.42, 0.52],
        ],
      ],
      [
        'lake',
        [
          [0.27, 0.3],
          [0.31, 0.31],
        ],
      ],
      [
        'land',
        [
          [0.6, 0.78],
          [0.66, 0.84],
        ],
      ],
    ]) {
      await page.click(`[data-tool="${tool}"]`);
      t = Date.now();
      await page.mouse.move(...at(...points[0]));
      await page.mouse.down();
      for (const p of points.slice(1)) await page.mouse.move(...at(...p), { steps: 25 });
      await page.screenshot({ path: path.join(out, `p-${tool}-a.png`) });
      await page.mouse.up();
      await page.waitForTimeout(400);
      await idle();
      lap(tool);
      await shot(`p-${tool}-b`);
      console.log(tool, JSON.stringify(await facts()), await page.evaluate(() => document.querySelector('.toast:not([hidden])')?.textContent ?? ''));
    }
    // Saved and opened again, the map must be the same to the metre.
    const ground = () =>
      page.evaluate(() => {
        const { terrain } = window.__v2Test.world();
        let sum = 0;
        terrain.height.data.forEach((height, i) => (sum = (sum + Math.round(height * 100) * ((i % 9973) + 1)) % 1e12));
        return sum;
      });
    const saved = await ground();
    if (!argv.includes('--no-save')) {
      const { bytes } = await page.evaluate(() => window.__v2Test.projectRoundTrip());
      console.log('reopened', bytes, 'bytes, same ground:', saved === (await ground()), JSON.stringify(await facts()));
      throw new Error('done');
    }
    await page.click('.simple-header .simple-square');
    await page.waitForTimeout(1500);
    await shot('p-undo');
    console.log('undo', JSON.stringify(await facts()));
    process.exitCode = 0;
    throw new Error('done');
  }
  await page.click('[data-tool="raise"]');
  await page.mouse.move(...at(0.3, 0.3));
  await page.mouse.down();
  await page.mouse.move(...at(0.45, 0.32), { steps: 40 });
  await page.screenshot({ path: path.join(out, '2-stroke.png') });
  await page.mouse.up();
  await page.click('[data-step="towns"]');
  await shot('3-towns');
  await page.click('[data-tool="place"]');
  const spots = [
    [0.3, 0.7],
    [0.7, 0.3],
    [0.25, 0.35],
    [0.75, 0.7],
    [0.5, 0.2],
  ];
  for (const spot of spots) {
    await page.mouse.move(...at(...spot), { steps: 4 });
    await page.mouse.click(...at(...spot));
    if (await page.evaluate(() => !document.querySelector('#simple-build').disabled)) break;
  }
  await page.screenshot({ path: path.join(out, '4-outline.png') });
  const before = await page.evaluate(() => window.__v2Test.world?.()?.settlements?.length ?? document.querySelectorAll('.simple-places [data-town]').length);
  await page.click('#simple-build');
  await page.waitForFunction(() => document.querySelector('#app').getAttribute('aria-busy') === 'true', null, { timeout: 20000 }).catch(() => console.log('no run seen'));
  await page.waitForFunction(() => document.querySelector('#app').getAttribute('aria-busy') !== 'true', null, { timeout: 60000 });
  await shot('5-built');
  console.log('towns', before, '->', await page.evaluate(() => document.querySelectorAll('.simple-places [data-town]').length));
  // Remove the town just built, then a river drawn by hand.
  await page.click('[data-tool="remove"]');
  const placed = await page.evaluate(() => {
    const places = window.__v2Test.world().settlements;
    return { count: places.length, at: places[places.length - 1].center, size: window.__v2Test.world().mapSize };
  });
  const onMap = p => {
    const side = Math.min(box.width, box.height) - 24;
    return [box.x + box.width / 2 + (p.x / placed.size - 0.5) * side, box.y + box.height / 2 + (p.y / placed.size - 0.5) * side];
  };
  await page.mouse.click(...onMap(placed.at));
  await page.click('#remove-custom-settlement-dialog button:last-of-type >> nth=-1', { timeout: 5000 });
  await page.waitForTimeout(2500);
  await shot('5b-removed');
  console.log('removed', placed.count, '->', await page.evaluate(() => window.__v2Test.world().settlements.length));
  await page.click('[data-tool="move"]');
  await shot('5c-move');
  await page.click('[data-tool="hand"]');
  await page.click('[data-step="terrain"]');
  await page.click('[data-tool="river"]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(out, '5d-river.png') });
  await page.click('[data-tool="hand"]');
  await page.click('[data-step="style"]');
  await page.click('[data-style="satellite"]');
  await shot('6-style');
  await page.click('.simple-view button:nth-child(2)');
  await page.waitForTimeout(1200);
  await shot('7-tilted');
  await page.click('.simple-header .simple-square:last-of-type');
  await page.screenshot({ path: path.join(out, '8-menu.png') });
  await page.click('#simple-leave');
  await shot('9-full');
} catch (error) {
  if (error.message !== 'done') throw error;
} finally {
  await browser.close();
}
