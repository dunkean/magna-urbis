// Browser and engine work for the capture mode in regen.mjs.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, openSync, closeSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { exportGridDecor } from '../export_decors.mjs';
import { assertV2GroundVariant, capturePage, launchV2Chrome, openV2, requireCaptureGpu, settleV2 } from '../v2_browser_driver.mjs';
import { frameTown, hideOverlays } from './shot-frame.mjs';

const WEB = fileURLToPath(new URL('../..', import.meta.url));
// Endpoints: --v2/--engine/--neural flags, else V2_BASE, MAGNA_ENGINE and MAGNA_NEURAL, else these free ports.
const SERVICES = { v2: process.env.V2_BASE ?? 'http://127.0.0.1:5174', engine: process.env.MAGNA_ENGINE ?? 'http://127.0.0.1:8798', neuralSource: process.env.MAGNA_NEURAL_SOURCE ?? 'neural-wasm', neural: process.env.MAGNA_NEURAL };
const NEURAL_SOURCES = ['neural-wasm', 'neural', 'neural-python'];
// Every capture draws Full quality with the Extra building detail (Quality control: RoofMode `crafted`).
const QUALITY = 'full';
const DETAIL = 'crafted';
// Each lane owns one Chrome (own profile) and one working page at a time. Six lanes is the page budget of the machine.
const MAX_SLOTS = 6;
// A lane's browser serves the decor export and the capture of up to this many contexts, then restarts to bound memory.
const CONTEXTS_PER_BROWSER = 10;
const EXPORT_MS = 60 * 60_000;
const CAPTURE_MS = 25 * 60_000;
const VIEW_MS = 8 * 60_000;
const STORAGE_TYPES = 'local_storage,indexeddb,cache_storage,service_workers,file_systems';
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
  const source = row.source === 'neural' ? SERVICES.neuralSource : row.source;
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

async function captureViews(browser, row, views, out, decor, result, signal) {
  const page = await capturePage(browser);
  try {
    await captureOnPage(page, row, views, out, decor, result, signal);
  } finally {
    await page.close().catch(() => {});
  }
}

async function captureOnPage(page, row, views, out, decor, result, signal) {
  await openV2(page, SERVICES.v2, { quality: QUALITY, source: 'procedural', profile: 'local', localServer: SERVICES.engine });
  result.renderer = await requireCaptureGpu(page);
  const detail = await page.evaluate(mode => window.__v2Test.buildingDetail(mode), DETAIL);
  if (detail.quality !== QUALITY || detail.effective !== DETAIL) throw new Error(`Expected ${QUALITY} quality and ${DETAIL} building detail, got ${detail.quality}/${detail.effective}`);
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
    const { png, variant, camera, framing, roof } = await bounded(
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
        const { presented: roof } = await page.evaluate(() => window.__v2Test.buildingDetail());
        if (roof !== DETAIL) throw new Error(`The settled ${shot.view} frame drew roof mode ${roof ?? 'none'}, expected ${DETAIL}`);
        const png = await page.locator(MAP_AREA).screenshot({ type: 'png', timeout: 60000 });
        if (navigated || lost) throw new Error(`Lost display during ${shot.view}`);
        return { png, variant: appearance.variant, camera: state.camera, framing, roof };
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
    result.shots.push({ ...shot, variant, roof, camera, ...(framing && { framing }) });
  }
}

/** One worker lane: a long-lived Chrome reused across contexts, restarted after a failure or every CONTEXTS_PER_BROWSER contexts. */
function createLane(id, launchOptions) {
  let launch;
  let used = 0;
  const lane = {
    id,
    async browser(signal, timing) {
      if (!launch) {
        const start = Date.now();
        launch = launchV2Chrome({ ...launchOptions, signal }).then(async browser => {
          // Keep the first tab idle so the persistent context never runs out of pages between contexts.
          await capturePage(browser);
          timing.launchS = seconds(start);
          return browser;
        });
        launch.catch(() => {});
      }
      return launch;
    },
    // Each context starts with clean V2 storage, as it did with a fresh browser per context.
    async resetStorage(browser) {
      const keeper = browser.pages()[0];
      const session = await browser.newCDPSession(keeper);
      try {
        await session.send('Storage.clearDataForOrigin', { origin: new URL(SERVICES.v2).origin, storageTypes: STORAGE_TYPES });
      } finally {
        await session.detach().catch(() => {});
      }
    },
    async finish(failed) {
      used++;
      if (failed || used >= CONTEXTS_PER_BROWSER) await lane.close();
    },
    async close() {
      const closing = launch;
      launch = undefined;
      used = 0;
      // Await launch cleanup too. The next context must never overlap a closing browser.
      const browser = await closing?.catch(() => undefined);
      await browser?.close().catch(error => console.warn(`Lane ${id}: closing Chrome failed: ${error.message}`));
    },
  };
  return lane;
}

const seconds = start => Math.round((Date.now() - start) / 100) / 10;

async function exportDecor(lane, row, signal, timing) {
  const existing = readDecor(row);
  if (existing) return existing;
  const start = Date.now();
  const decor = await bounded(
    async () => {
      const browser = await lane.browser(signal, timing);
      await lane.resetStorage(browser);
      const stats = await exportGridDecor(browser, row, { url: SERVICES.v2, server: SERVICES.engine, neural: SERVICES.neural, neuralSource: SERVICES.neuralSource, rejectedSeeds: SERVICES.rejectedSeeds, signal });
      return !stats.failed && readDecor(row);
    },
    EXPORT_MS,
    'Terrain export',
    signal,
  );
  timing.exportS = seconds(start);
  if (!decor) throw new Error(`Terrain export failed for ${row.key}`);
  return decor;
}

async function captureContext(lane, row, views, out, decor, signal, timing) {
  const result = { terrainSeed: decor.seed, shots: [] };
  const start = Date.now();
  try {
    await bounded(
      async () => {
        const browser = await lane.browser(signal, timing);
        await lane.resetStorage(browser);
        await captureViews(browser, row, views, out, decor, result, signal);
      },
      CAPTURE_MS,
      'V2 context capture',
      signal,
    );
  } catch (error) {
    result.error = String(error.message ?? error);
    result.skippedViews = row.shots.slice(result.shots.length).map(shot => shot.view);
  }
  timing.captureS = seconds(start);
  return result;
}

/** Exports, then captures one pending context in the lane's browser and writes its state file atomically. */
async function runContext(lane, job, plan, out, heights) {
  const { row, marker, fingerprint } = job;
  const controller = new AbortController();
  const { signal } = controller;
  const timing = {};
  const start = Date.now();
  let report;
  let terrain;
  try {
    await waitForCargo();
    terrain = await exportDecor(lane, row, signal, timing);
    const owner = heights.get(terrain.heightHash);
    if (owner && owner !== row.key) throw new Error(`The terrain height field duplicates ${owner}`);
    heights.set(terrain.heightHash, row.key);
    await waitForCargo();
    report = await captureContext(lane, row, plan.rules.views, out, terrain.meta, signal, timing);
  } catch (error) {
    report = { error: String(error.message ?? error), skippedViews: row.shots.map(shot => shot.view) };
  } finally {
    controller.abort();
    await lane.finish(Boolean(report?.error) || !report);
  }
  timing.totalS = seconds(start);
  writeFileSync(`${marker}.tmp`, JSON.stringify({ fingerprint, heightHash: terrain?.heightHash, lane: lane.id, timing, ...report }, null, 2));
  renameSync(`${marker}.tmp`, marker);
  return { ...report, timing };
}

export async function captureGrid(plan, out, values) {
  SERVICES.v2 = values.v2 ?? SERVICES.v2;
  SERVICES.engine = values.engine ?? SERVICES.engine;
  SERVICES.neuralSource = values['neural-source'] ?? SERVICES.neuralSource;
  SERVICES.neural = values.neural ?? SERVICES.neural;
  // The in-process export honours the exporter's rejected-seed file (see export_decors.mjs).
  const rejectFile = process.env.MAGNA_DEBUG_GRID_REJECTED_SEEDS;
  SERVICES.rejectedSeeds = rejectFile ? JSON.parse(readFileSync(rejectFile, 'utf8')) : {};
  if (!NEURAL_SOURCES.includes(SERVICES.neuralSource)) throw new Error(`Unknown neural source ${SERVICES.neuralSource}; use ${NEURAL_SOURCES.join(', ')}`);
  if (SERVICES.neuralSource !== 'neural-wasm' && !SERVICES.neural) throw new Error(`The ${SERVICES.neuralSource} source needs --neural <service URL>`);
  const slots = Number(values.slots ?? 1);
  if (!Number.isInteger(slots) || slots < 1 || slots > MAX_SLOTS) throw new Error(`--slots takes 1 to ${MAX_SLOTS} lanes`);
  console.log(`V2 ${SERVICES.v2}, engine ${SERVICES.engine}, neural ${SERVICES.neuralSource}${SERVICES.neural ? ` at ${SERVICES.neural}` : ' in the capture browser'}, ${QUALITY} quality, ${DETAIL} building detail, ${slots} lane(s)`);
  const keys = values.rows?.split(',');
  const rows = keys ? plan.contexts.filter(row => keys.includes(row.key)) : plan.contexts;
  if (keys?.some(key => !rows.some(row => row.key === key))) throw new Error('Unknown context key in --rows');
  const backend = values.angle ?? (process.platform === 'win32' ? 'd3d11' : 'vulkan');
  if (!['d3d11', 'vulkan'].includes(backend)) throw new Error('The debug grid uses hardware ANGLE d3d11 or vulkan');
  const worker = values['profile-worker'];
  const laneOptions = i => ({ backend, webgpu: SERVICES.neuralSource === 'neural-wasm', freshProfile: values['fresh-profile'], profileWorker: slots === 1 ? worker : `${worker ?? 'grid'}-${i}`, viewport: { width: 1400, height: 1000 }, locale: 'en-US', acceptDownloads: true });
  const renderer = process.env.MAGNA_DEBUG_GRID_RENDER;
  const captureCode = readFileSync(fileURLToPath(import.meta.url));
  const framingCode = readFileSync(new URL('./shot-frame.mjs', import.meta.url));
  const exportCode = readFileSync(new URL('../export_decors.mjs', import.meta.url));

  const lock = join(WEB, 'out/debug-grid/.capture.lock');
  mkdirSync(dirname(lock), { recursive: true });
  const fd = openSync(lock, 'wx');
  try {
    writeFileSync(fd, String(process.pid));
    mkdirSync(join(out, 'state'), { recursive: true });
    // Completed contexts claim their height fields first; pending ones are checked as their terrain arrives.
    const heights = new Map();
    const pending = [];
    for (const row of rows) {
      const marker = join(out, 'state', `${row.key}.json`);
      const fingerprint = createHash('sha256')
        .update(captureCode)
        .update(framingCode)
        .update(exportCode)
        .update(JSON.stringify({ row, views: plan.rules.views, backend, renderer, neuralSource: SERVICES.neuralSource, detail: DETAIL }))
        .digest('hex');
      const previous = existsSync(marker) ? JSON.parse(readFileSync(marker, 'utf8')) : undefined;
      const done = !values.redo && previous?.fingerprint === fingerprint && !previous.error && previous.heightHash && row.shots.every(shot => existsSync(join(out, shot.image)));
      if (done) {
        const owner = heights.get(previous.heightHash);
        if (owner) console.error(`${row.key}: the terrain height field duplicates ${owner}`);
        heights.set(previous.heightHash, row.key);
        continue;
      }
      if (previous) unlinkSync(marker);
      pending.push({ row, marker, fingerprint });
    }
    console.log(`${rows.length - pending.length} context(s) complete, ${pending.length} to capture`);
    let next = 0;
    let failed = 0;
    const lanes = Array.from({ length: Math.min(slots, pending.length) }, (_, i) => createLane(i, laneOptions(i)));
    await Promise.all(
      lanes.map(async lane => {
        try {
          while (next < pending.length) {
            const index = next++;
            const job = pending[index];
            console.log(`[lane ${lane.id}] [${index + 1}/${pending.length}] ${job.row.key}`);
            const report = await runContext(lane, job, plan, out, heights);
            const times = Object.entries(report.timing)
              .map(([step, s]) => `${step.replace(/S$/, '')} ${s} s`)
              .join(', ');
            if (report.error) {
              failed++;
              console.error(`[lane ${lane.id}] ${job.row.key}: ${report.error} (${times})`);
            } else console.log(`[lane ${lane.id}] ${job.row.key}: ${report.shots.length} views (${times})`);
          }
        } finally {
          await lane.close();
        }
      }),
    );
    if (failed) throw new Error(`${failed} debug grid contexts failed`);
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}
