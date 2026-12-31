/** Measure the 14 km shared neural map on one hardware adapter. Requires the local model files.
 * From web: node scripts/v2_neural_orbit.mjs --url http://127.0.0.1:5180 --angle=d3d11
 * Set MAGNA_FAN_MAX for an automatic stop on NVIDIA systems. No artificial frame pacing. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { capturePage, captureProfile, launchV2Chrome, openV2 } from './v2_browser_driver.mjs';

const code = 'dwes75203cb1-000z3q0z4pv_o01na8o40';
const option = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i === -1 ? fallback : process.argv[i + 1];
};
const url = option('url', 'http://127.0.0.1:5180');
const out = option('out', 'out/neural-orbit');
assert(['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname), 'Use a local V2 server with local neural assets');
assert(!Number(process.env.MAGNA_PAGE_REST), 'Frame pacing affects these measurements. Unset MAGNA_PAGE_REST before the run.');
mkdirSync(out, { recursive: true });
const context = await launchV2Chrome({ webgpu: true, backend: 'default', freshProfile: true, viewport: { width: 1800, height: 1080 } });
const report = { code, profile: captureProfile(context), measurements: [] };
const dump = () => writeFileSync(join(out, 'orbit.json'), JSON.stringify(report, null, 2));
const stop = reason => {
  report.stopped = reason;
  console.error(reason);
  context.close().catch(() => {});
};
const deadline = setTimeout(() => stop('Neural run timed out'), 840000);
const maxFan = Number(process.env.MAGNA_FAN_MAX);
const guard =
  maxFan > 0 &&
  setInterval(
    () =>
      execFile('nvidia-smi', ['--query-gpu=fan.speed', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 2400 }, (err, text) => {
        if (!err && parseFloat(text) > maxFan) stop('Fan above ' + maxFan + '%');
      }),
    2500,
  );

// A rAF callback is not necessarily a complete compositor draw. Observe both.
async function gesture(page, round, dy) {
  await page.evaluate(() => {
    const live = window.__muLive;
    const run = (window.orbitCounts = { start: performance.now(), points: [], frames: live.frames });
    const update = t => {
      if (window.orbitCounts !== run) return;
      run.points.push([t, live.frames, window.__v2Test.getView().scale]);
      requestAnimationFrame(update);
    };
    requestAnimationFrame(update);
  });
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, dy);
    if (i < 5) await page.waitForTimeout(120);
  }
  await page.waitForTimeout(2000);
  const m = await page.evaluate(() => {
    const { start, points, frames } = window.orbitCounts;
    delete window.orbitCounts;
    const end = points.at(-1),
      first = points.find(p => Math.abs(p[2] - end[2]) < 1e-5);
    if (!first || first[2] === points[0][2] || !window.__muLive.active) throw Error('Missing camera motion or compositor');
    const movement = points.filter(p => p[0] <= first[0] + 50);
    const gaps = movement
      .slice(1)
      .map((p, i) => p[0] - movement[i][0])
      .sort((a, b) => a - b);
    return {
      startScale: points[0][2],
      scale: end[2],
      pitch: window.__v2Test.camera3d().pitch,
      moveFrames: first[1] - frames,
      moveMs: first[0] - start,
      pauseDraws: end[1] - first[1],
      samples: movement.length,
      gap50: gaps[Math.floor(gaps.length * 0.5)],
      gap95: gaps[Math.floor(gaps.length * 0.95)],
      pending: Object.keys(window.__muLive.pending).filter(k => window.__muLive.pending[k]),
      materialPending: window.__v2Test.style().materialPending,
    };
  });
  console.log({ round, dy, ...m });
  report.measurements.push({ round, dy, ...m });
  dump();
}

try {
  const page = await capturePage(context);
  console.log(report.profile.renderer);
  await openV2(page, url, { profile: 'web', ui: 'beta', threads: 'off' });
  report.settings = await page.evaluate(async code => {
    const a = window.__v2Test,
      { settings } = await a.decodeCode(code);
    await a.loadSettings(settings);
    return { season: settings.appearance.composition.effects.season, extent: settings.extent, source: settings.runtime.source, seed: settings.options.seed };
  }, code);
  console.log(report.settings);
  dump();
  await page.keyboard.press('Escape');
  const consent = page
    .locator('#neural-download-warning [data-continue]')
    .click({ timeout: 45000 })
    .catch(() => {});
  report.info = await page.evaluate(async () => {
    const a = window.__v2Test;
    await a.buildingDetail('ultra');
    await a.generateLoaded('main');
    await a.settled({ timeout: 90000 });
    const w = a.world(),
      town = w?.settlements?.find(s => s.urban?.buildings?.length);
    if (!town || w.mapSize !== 14000 || a.stageReport().backend.generation !== 'neural') throw Error('Missing neural town on 14 km');
    return { size: w.mapSize, town: town.center, buildings: town.urban.buildings.length, quality: await a.buildingDetail(), backend: a.stageReport().backend, sampling: w.stats.samplingBackend };
  });
  await consent;
  console.log(report.info);
  dump();
  await page.keyboard.press('Escape');
  await page.locator('[data-beta-tool=hand]').click({ timeout: 6000 });
  const shot = async (label, view) => {
    await page.evaluate(async view => {
      const a = window.__v2Test;
      if (view) a.setCamera3d(view);
      await a.settled({ timeout: 90000 });
    }, view);
    await page.locator('#map').screenshot({ path: join(out, label + '.jpg'), quality: 92, timeout: 30000 });
  };
  const { size, town } = report.info;
  const overview = { x: size / 2, y: size / 2, scale: 960 / size, pitch: 0, yaw: 0 },
    near = { ...town, scale: 0.32, pitch: 0, yaw: 0 };
  await shot('original', overview);
  await shot('original-near', near);
  await page.evaluate(async () => {
    const a = window.__v2Test;
    await a.setShotAppearance('satellite', 0.5);
    await a.settled({ timeout: 90000 });
  });
  await shot('summer-regional', overview);
  await shot('summer-near', near);
  await page.waitForTimeout(3000);
  await shot('summer-late');
  await shot('summer-closer', { ...near, scale: 0.64 });
  await shot('orbit', { ...town, scale: 1.55, pitch: 0.82, yaw: 0.4 });
  const rect = await page.locator('#map').boundingBox();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  for (let round = 1; round <= 2; round++) for (const dy of [-120, 120]) await gesture(page, round, dy);
} finally {
  clearTimeout(deadline);
  clearInterval(guard);
  dump();
  await context.close();
}
