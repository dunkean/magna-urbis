// Drives the relief brush on a real map: node scripts/sculpt_probe.mjs [--out out/sculpt] [--extent 8000] [--style satellite] [--seed x]
// One headless page on the capture card and the :8791 engine; prints the frame times of a stroke and saves the pictures.
import fs from 'node:fs';
import path from 'node:path';
import { capturePage, launchV2Chrome, requireCaptureGpu } from './v2_browser_driver.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback);
const out = arg('out', 'out/sculpt'),
  extent = Number(arg('extent', '8000')),
  style = arg('style', ''),
  seed = arg('seed', 'sculpt-1');
fs.mkdirSync(out, { recursive: true });
/** Longest inclusive times of a CPU profile, page code only. */
function summarize(profile) {
  const byId = new Map(profile.nodes.map(n => [n.id, n])),
    parent = new Map(profile.nodes.flatMap(n => (n.children ?? []).map(c => [c, n.id]))),
    total = new Map();
  profile.samples.forEach((id, i) => {
    const seen = new Set();
    for (let at = id; at; at = parent.get(at)) {
      const { functionName, url, lineNumber } = byId.get(at).callFrame,
        key = `${functionName || '(anonymous)'} ${url.split('/').pop().split('?')[0]}:${lineNumber + 1}`;
      if (!seen.has(key)) total.set(key, (total.get(key) ?? 0) + profile.timeDeltas[i] / 1000);
      seen.add(key);
    }
  });
  for (const [key, ms] of [...total].sort((a, b) => b[1] - a[1]).slice(0, 45)) console.log(`    ${ms.toFixed(0).padStart(6)} ms  ${key}`);
}
const browser = await launchV2Chrome({ backend: arg('angle', 'vulkan'), viewport: { width: 1500, height: 900 }, locale: 'en-US' });
try {
  const page = await capturePage(browser);
  page.on('console', m => m.type() === 'error' && console.log('[error]', m.text().slice(0, 300)));
  page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 500)));
  await page.goto(`${process.env.V2_BASE ?? 'http://127.0.0.1:5188'}/v2.html?test=1&lang=en&quality=full&profile=local&localServer=http://127.0.0.1:8791`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await requireCaptureGpu(page);
  await page.waitForFunction(() => window.__v2Test?.ready, null, { timeout: 60000 });
  let t = Date.now();
  const lap = name => (console.log(name, Date.now() - t, 'ms'), (t = Date.now()));
  await page.evaluate(([extent, seed]) => window.__v2Test.runRegion({ extent, options: { seed, population: 1500 } }), [extent, seed]);
  lap('region');
  if (style) await page.evaluate(s => window.__v2Test.setShotAppearance(s, 'summer'), style);
  await page.evaluate(() => window.__v2Test.settled({ timeout: 60000 }));
  lap('settled');
  const shot = async name => {
    await page.evaluate(() => window.__v2Test.settled({ timeout: 40000 }));
    await page.screenshot({ path: path.join(out, `${name}.png`), timeout: 60000 });
    lap(`shot ${name}`);
  };
  await page.evaluate(() => document.head.append(Object.assign(document.createElement('style'), { textContent: '#places-panel{display:none!important}' })));
  const camera = patch => page.evaluate(patch => window.__v2Test.setCamera3d({ ...window.__v2Test.camera3d(), ...patch }), patch);
  const [mx, my] = arg('centre', '0.55,0.24')
    .split(',')
    .map(v => Number(v) * extent);
  await camera({ x: mx, y: my, scale: Number(arg('scale', '0.42')) });
  await shot('0-before');
  await page.evaluate(() => document.querySelector('[data-zone-mode="relief"]').click());
  const set = (label, value) =>
    page.evaluate(
      ([label, value]) => {
        const field = [...document.querySelectorAll('#zone-layer-tool label')].find(l => l.textContent.includes(label)).querySelector('input,select');
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
      },
      [label, String(value)],
    );
  const box = await page.locator('#map-canvas').boundingBox();
  const at = (u, v) => [box.x + box.width * u, box.y + box.height * v];
  await page.evaluate(() => {
    window.__frames = [];
    let last = performance.now();
    const tick = now => (window.__frames.push(now - last), (last = now), requestAnimationFrame(tick));
    requestAnimationFrame(tick);
  });
  const stroke = async (name, points, shotInside) => {
    await page.mouse.move(...at(...points[0]));
    await page.mouse.down();
    await page.evaluate(() => ((window.__frames.length = 0), (window.__strokeAt = performance.now())));
    for (const p of points.slice(1)) await page.mouse.move(...at(...p), { steps: 45 });
    const frames = (await page.evaluate(() => window.__frames.slice())).sort((a, b) => a - b);
    console.log(`stroke ${name}: ${frames.length} frames, median ${frames[frames.length >> 1]?.toFixed(1)} ms, p95 ${frames[Math.floor(frames.length * 0.95)]?.toFixed(1)} ms, worst ${frames.at(-1)?.toFixed(1)} ms`);
    console.log('  tool on:', await page.evaluate(() => document.querySelector('[data-zone-mode="relief"]').getAttribute('aria-pressed')));
    console.log(
      '  ground during the stroke:',
      JSON.stringify(await page.evaluate(() => Object.fromEntries(['material:revision', 'material:root-upload', 'material:root-presented'].map(name => [name, performance.getEntriesByName(name).filter(m => m.startTime > window.__strokeAt).length])))),
    );
    if (shotInside) await page.screenshot({ path: path.join(out, `${shotInside}.png`), timeout: 30000 });
    await page.evaluate(() => (window.__frames.length = 0));
    const cdp = argv.includes('--profile') ? await page.context().newCDPSession(page) : undefined;
    if (cdp) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.start');
    }
    t = Date.now();
    await page.mouse.up();
    await page.waitForTimeout(100);
    await page.evaluate(() => window.__v2Test.settled({ timeout: 60000 }));
    console.log('  release: worst frame', (await page.evaluate(() => Math.max(...window.__frames))).toFixed(0), 'ms');
    lap(`  release to settled ${name}`);
    if (cdp) summarize((await cdp.send('Profiler.stop')).profile);
  };
  await set('Radius', arg('radius', '350'));
  await set('Amount', arg('amount', '60'));
  await stroke(
    'raise',
    [
      [0.42, 0.6],
      [0.5, 0.45],
      [0.6, 0.42],
    ],
    '1-during',
  );
  await shot('2-raised');
  await set('Relief tool', 'flatten');
  await stroke('flatten', [
    [0.36, 0.3],
    [0.44, 0.28],
  ]);
  await shot('3-flattened');
  if (!argv.includes('--no-tilt')) {
    await camera({ pitch: 0.95 });
    await shot('4-tilted');
    await set('Relief tool', 'raise');
    await stroke(
      'raise tilted',
      [
        [0.6, 0.6],
        [0.7, 0.62],
      ],
      '5-tilted-during',
    );
    await shot('6-tilted-after');
    await camera({ pitch: 0 });
  }
  for (let k = 0; k < 3; k++) {
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(700);
  }
  await shot('7-undone');
  console.log(
    JSON.stringify(
      await page.evaluate(() => {
        const w = window.__v2Test.stageReport?.();
        return { status: document.querySelector('#zone-layer-tool [role=status]')?.textContent, error: w?.error };
      }),
    ),
  );
} finally {
  await browser.close();
}
