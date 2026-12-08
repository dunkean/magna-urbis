// Browser and engine work for the capture mode in regen.mjs.
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, openSync, closeSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { assertV2GroundVariant, capturePage, launchV2Chrome, openV2, require4090, settleV2 } from '../v2_browser_driver.mjs';
import { frameTown, hideOverlays } from './shot-frame.mjs';

const WEB = fileURLToPath(new URL('../..', import.meta.url));
const BASE = process.env.V2_BASE ?? 'http://127.0.0.1:5191';
const LOCAL = 'http://127.0.0.1:8791';
const AFFINITY = '0xFFFE00';
const CAPTURE_MS = 25 * 60_000;
const VIEW_MS = 8 * 60_000;
const MAP_AREA = '.map-area';
const MAP_ONLY_CSS = `html,body,#app{width:100%!important;height:100%!important;overflow:hidden!important}.app-header,.workbench-bar,#sidebar,.mobile-toggle,.map-topbar,.map-bottom,.map-compass,.map-tools,.map-hint,.inspector-mode,.places-panel,.inspector,.toast,.hint,.legend-strip,.progress-card{visibility:hidden!important;pointer-events:none!important}.workspace{display:block!important;position:fixed!important;inset:0!important;height:100vh!important}.map-area{position:absolute!important;inset:0!important;width:100%!important;height:100%!important}`;

async function bounded(work, ms, description, signal) {
  signal.throwIfAborted();
  let timer;
  let onAbort;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${description} exceeded ${ms / 1000} s`)), ms);
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([work(), deadline]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}

async function waitForCargo() {
  if (process.platform !== 'win32') return;
  const command = "if (Get-Process cargo,rustc -ErrorAction SilentlyContinue) { 'busy' }";
  while (execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8', windowsHide: true }).trim()) {
    console.log('Waiting for the shared Rust build to finish');
    await sleep(30000);
  }
}

function readDecor(row) {
  const file = join(WEB, 'decors', `${row.decorId}.decor`);
  let raw;
  let header;
  let offset;
  try {
    raw = gunzipSync(readFileSync(file));
    if (raw.length < 12 || raw.readUInt32LE(0) !== 0x4344554d || raw.readUInt32LE(4) !== 1) return undefined;
    offset = 12 + raw.readUInt32LE(8);
    header = JSON.parse(raw.subarray(12, offset));
  } catch (error) {
    if (error.code === 'ENOENT' || error.code?.startsWith('Z_') || error instanceof SyntaxError) return undefined;
    throw error;
  }
  const { meta, n } = header;
  if (!Number.isSafeInteger(n) || n < 1 || raw.length !== offset + n * n * 17 || !meta?.tags || !meta?.settlements) return undefined;
  const source = row.source === 'neural' ? 'neural-python' : row.source;
  // An exporter retry appends -1, -2, etc. Its requested seed identifies the plan
  // even when an actual retry seed happens to match a different plan's seed.
  const seedBase = meta.tags.requestedSeed ?? meta.seed;
  const retryPrefix = `${seedBase}-`;
  const seedMatches = row.seed == null || (seedBase === row.seed && typeof meta.seed === 'string' && (meta.seed === row.seed || (meta.seed.startsWith(retryPrefix) && /^[1-9]\d*$/.test(meta.seed.slice(retryPrefix.length)))));
  if (
    meta.id !== row.decorId ||
    !seedMatches ||
    meta.width !== row.mapSizeM ||
    meta.tags.climate !== row.biome ||
    meta.tags.debugGrid !== row.key ||
    meta.tags.terrain !== row.terrain ||
    meta.tags.source !== source ||
    meta.tags.hydrology !== 'rust' ||
    meta.tags.river !== row.river ||
    meta.tags.coast !== (row.coastForms.join('+') || 'inland') ||
    meta.settlements.length !== row.settlementCount ||
    meta.settlements[0].population !== row.population ||
    meta.settlements[0].culture !== row.culture ||
    (row.coastForms.length && (meta.stats.minHeight >= 0 || meta.stats.riverKm <= 0))
  ) {
    return undefined;
  }
  // The format stores the height field first. Ignore the unique seed and other metadata.
  const heightHash = createHash('sha256')
    .update(raw.subarray(offset, offset + n * n * 4))
    .digest('hex');
  return { meta, heightHash };
}

async function prepareDecor(row, out, captureFlags) {
  const existing = readDecor(row);
  if (existing) return existing;
  const input = join(out, 'state', `${row.key}.terrain-input.json`);
  writeFileSync(input, JSON.stringify([row]));
  const args = ['scripts/export_decors.mjs', '--set', 'biome', '--rows', input, '--url', BASE, '--server', LOCAL, '--force', ...captureFlags];
  // The exporter closes its browser in finally. Await the process before opening the capture page.
  const exit = await new Promise((resolveExit, reject) => {
    const child = spawn(process.execPath, args, { cwd: WEB, env: { ...process.env, AFFINITY }, stdio: 'inherit', windowsHide: true });
    child.once('error', reject);
    child.once('close', resolveExit);
  });
  const result = exit === 0 && readDecor(row);
  if (!result) throw new Error(`Terrain export failed for ${row.key} (exit ${exit})`);
  return result;
}

async function captureViews(browser, row, views, out, decor, result, signal) {
  const page = await capturePage(browser);
  await openV2(page, BASE, { quality: 'full', source: 'procedural', profile: 'local', localServer: LOCAL });
  result.renderer = await require4090(page);
  let navigated = false;
  let lost = false;
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) navigated = true;
  });
  page.on('console', message => {
    if (/context lost|CONTEXT_LOST/i.test(message.text())) lost = true;
  });
  await page.addStyleTag({ content: MAP_ONLY_CSS });
  await page.evaluate(async () => {
    const api = window.__v2Test;
    const settings = api.settings();
    settings.appearance.city = { ...settings.appearance.city, trees3d: true };
    await api.loadSettings(settings);
  });
  const request = { decor: row.decorId, culture: row.culture, population: row.population, seed: decor.seed };
  await bounded(() => page.evaluate(request => window.__v2Test.prepare(request), request), 120000, 'V2 prepare', signal);
  await bounded(() => page.evaluate(() => window.__v2Test.run()), 600000, 'V2 town generation', signal);

  const summary = await page.evaluate(() => ({ ...window.__v2Test.summary(), settlements: window.__v2Test.world()?.settlements?.length }));
  const town = summary.town;
  if (!town?.buildings || summary.decor !== row.decorId || summary.mapSize !== row.mapSizeM || summary.settlements !== row.settlementCount) {
    throw new Error(`Expected one built settlement in ${row.decorId}`);
  }

  result.settlement = town;
  let appearance;
  for (const shot of row.shots) {
    const { png, variant, camera, framing } = await bounded(
      async () => {
        const { camera, pairedWith } = views[shot.view];
        const appearanceKey = JSON.stringify([shot.style, shot.seasonValue, shot.composition]);
        if (appearance?.key !== appearanceKey) {
          const variant = await bounded(() => page.evaluate(({ style, seasonValue, composition }) => window.__v2Test.setShotAppearance(style, seasonValue, composition), shot), 180000, `${shot.style} appearance`, signal);
          appearance = { key: appearanceKey, variant };
        }
        let framing;
        if (pairedWith) {
          const pair = result.shots.find(previous => previous.view === pairedWith);
          if (!pair) throw new Error(`Missing captured frame ${pairedWith} for ${shot.view}`);
          const { x, y, scale } = pair.camera;
          const dx = x - row.mapSizeM / 2;
          const dy = y - row.mapSizeM / 2;
          const yaw = row.context === 'coast' && Math.hypot(dx, dy) > 200 ? Math.atan2(dx, dy) : 0;
          await page.evaluate(view => window.__v2Test.setCamera3d(view), { x, y, scale, yaw, pitch: Math.PI / 2 - 0.72, navigation: 'orbit' });
        } else {
          framing = await page.evaluate(frameTown, { kind: camera, root: MAP_AREA });
        }
        await page.evaluate(hideOverlays, MAP_AREA);
        const frame = await settleV2(page);
        const state = await page.evaluate(() => ({ camera: window.__v2Test.camera3d(), town: window.__v2Test.summary().town }));
        if (navigated || lost || !frame?.compositor.active || !state.town || state.town.x !== town.x || state.town.y !== town.y || (pairedWith ? state.camera.pitch <= 0.3 : state.camera.pitch !== 0)) {
          throw new Error(`The settled ${shot.view} frame lost its camera, renderer or settlement`);
        }
        await assertV2GroundVariant(page, appearance.variant);
        const png = await page.locator(MAP_AREA).screenshot({ type: 'png', timeout: 60000 });
        if (navigated || lost) throw new Error(`Lost display during ${shot.view}`);
        return { png, variant: appearance.variant, camera: state.camera, framing };
      },
      VIEW_MS,
      `${shot.view} capture`,
      signal,
    );

    // Only a view that beat the deadline can publish its image.
    signal.throwIfAborted();
    const file = join(out, shot.image);
    mkdirSync(dirname(file), { recursive: true });
    const temporary = `${file}.tmp`;
    writeFileSync(temporary, png);
    renameSync(temporary, file);
    result.shots.push({ ...shot, variant, camera, ...(framing && { framing }) });
  }
}

async function captureContext(row, views, out, decor, options) {
  const controller = new AbortController();
  const { signal } = controller;
  const result = { terrainSeed: decor.seed, shots: [] };
  let launch;
  try {
    await bounded(
      async () => {
        launch = launchV2Chrome({ ...options, viewport: { width: 1400, height: 1000 }, locale: 'en-US', signal });
        const browser = await launch;
        signal.throwIfAborted();
        await captureViews(browser, row, views, out, decor, result, signal);
      },
      CAPTURE_MS,
      'V2 context capture',
      signal,
    );
  } catch (error) {
    result.error = String(error.message ?? error);
    result.skippedViews = row.shots.slice(result.shots.length).map(shot => shot.view);
  } finally {
    controller.abort();
    // Await launch cleanup too. The next row must never overlap a closing browser.
    const browser = await launch?.catch(() => undefined);
    await browser?.close();
  }
  return result;
}

export async function captureGrid(plan, out, values) {
  const keys = values.rows?.split(',');
  const rows = keys ? plan.contexts.filter(row => keys.includes(row.key)) : plan.contexts;
  if (keys?.some(key => !rows.some(row => row.key === key))) throw new Error('Unknown context key in --rows');
  const backend = values.angle ?? (process.platform === 'win32' ? 'd3d11' : 'vulkan');
  if (!['d3d11', 'vulkan'].includes(backend)) throw new Error('The debug grid uses hardware ANGLE d3d11 or vulkan');
  const captureFlags = [`--angle=${backend}`];
  if (values['fresh-profile']) captureFlags.push('--fresh-profile');
  if (values['profile-worker']) captureFlags.push(`--profile-worker=${values['profile-worker']}`);
  const options = { backend, freshProfile: values['fresh-profile'], profileWorker: values['profile-worker'] };
  const renderer = process.env.MAGNA_DEBUG_GRID_RENDER;
  const captureCode = readFileSync(fileURLToPath(import.meta.url));
  const framingCode = readFileSync(new URL('./shot-frame.mjs', import.meta.url));

  const lock = join(WEB, 'out/debug-grid/.capture.lock');
  mkdirSync(dirname(lock), { recursive: true });
  const fd = openSync(lock, 'wx');
  try {
    writeFileSync(fd, String(process.pid));
    mkdirSync(join(out, 'state'), { recursive: true });
    const heights = new Map();
    let failed = 0;
    for (const [i, row] of rows.entries()) {
      const marker = join(out, 'state', `${row.key}.json`);
      const fingerprint = createHash('sha256')
        .update(captureCode)
        .update(framingCode)
        .update(JSON.stringify({ row, views: plan.rules.views, backend, renderer }))
        .digest('hex');
      try {
        const previous = existsSync(marker) ? JSON.parse(readFileSync(marker, 'utf8')) : undefined;
        const done = !values.redo && previous?.fingerprint === fingerprint && !previous.error && previous.heightHash && row.shots.every(shot => existsSync(join(out, shot.image)));
        if (!done) {
          if (previous) unlinkSync(marker);
          console.log(`[${i + 1}/${rows.length}] ${row.key}`);
          await waitForCargo();
        }
        const terrain = done ? previous : await prepareDecor(row, out, captureFlags);
        const owner = heights.get(terrain.heightHash);
        if (owner) throw new Error(`The terrain height field duplicates ${owner}`);
        heights.set(terrain.heightHash, row.key);
        if (done) continue;
        await waitForCargo();
        const report = await captureContext(row, plan.rules.views, out, terrain.meta, options);
        writeFileSync(`${marker}.tmp`, JSON.stringify({ fingerprint, heightHash: terrain.heightHash, ...report }, null, 2));
        renameSync(`${marker}.tmp`, marker);
        if (report.error) throw new Error(report.error);
      } catch (error) {
        failed++;
        console.error(`${row.key}: ${error.message}`);
      }
    }
    if (failed) throw new Error(`${failed} debug grid contexts failed`);
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}
