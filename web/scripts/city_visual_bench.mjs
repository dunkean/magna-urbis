// Capture manifest-selected V2 cases and retain the applied inputs and frame for visual review.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { normalizeLayoutConfig, normalizeParcelConfig } from '../../rust/bridge/urbanConfig.ts';
import { capturePage, assertV2Backend, launchV2Chrome, openV2, requireCaptureGpu, runV2Stage, setV2Style, settleV2, V2_BASE } from './v2_browser_driver.mjs';
import { cityVisualCoverage } from './city_visual_coverage.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const manifestPath = option('manifest', fileURLToPath(new URL('../tests/fixtures/CITY_VISUAL_BENCH_52_PROPOSED.json', import.meta.url)));
const output = resolve(option('out', 'out/city-visual-bench'));
const raw = await readFile(manifestPath, 'utf8');
const manifest = JSON.parse(raw);
const cultures = JSON.parse(await readFile(new URL('../../rust/crates/core/src/urban/catalogue.json', import.meta.url), 'utf8')).cultures;
const gate = option('gate', 'p0');
const limit = Number(option('limit', '1'));
const tokens = option('only', '').split(',').filter(Boolean);
const selected = manifest.cases.filter(item => (gate === 'all' || (item.gate ?? 'p0') === gate) && (!tokens.length || tokens.some(token => (token.endsWith('*') ? item.id.startsWith(token.slice(0, -1)) : token === item.id)))).slice(0, limit);
if (!selected.length) throw new Error('No visual cases match the selection');
const dryRun = args.includes('--dry-run');
const summary = { manifest: manifestPath, manifestSha256: createHash('sha256').update(raw).digest('hex'), dryRun, coverage: cityVisualCoverage(manifest, cultures, selected), cases: [] };
await mkdir(output, { recursive: true });
const save = () => writeFile(resolve(output, dryRun ? 'prepared.json' : 'report.json'), JSON.stringify(summary, null, 2));
const server = option('server', 'http://127.0.0.1:8791');

class UnsupportedCase extends Error {}

function checkInputs(wanted, actual, path) {
  if (wanted === undefined) return;
  if (wanted && typeof wanted === 'object' && !Array.isArray(wanted) && actual && typeof actual === 'object') {
    for (const [key, value] of Object.entries(wanted)) checkInputs(value, Object.hasOwn(actual, key) ? actual[key] : undefined, `${path}.${key}`);
  } else if (!isDeepStrictEqual(wanted, actual)) {
    throw new UnsupportedCase(`${path} cannot be applied as specified (requested ${JSON.stringify(wanted)}, applied ${JSON.stringify(actual)})`);
  }
}

function checkKeys(input, keys, path) {
  for (const key of Object.keys(input)) if (!keys.includes(key)) throw new UnsupportedCase(`Unsupported ${path}.${key}`);
}

function requestFor(item) {
  if (item.exactInput) throw new UnsupportedCase('This case requires a frozen legacy URL.');
  if (!/^[a-z0-9_-]+$/i.test(item.id) || !cultures[item.culture] || !Number.isSafeInteger(item.population) || item.population < 1 || !item.seed) throw new Error(`Invalid visual case ${item.id}`);
  if (!['silhouette', 'compact', 'detailed'].includes(item.architecture)) throw new UnsupportedCase(`Unsupported architecture ${item.architecture}`);
  const { camera } = item;
  if (camera?.kind !== 'overview' && (camera?.kind !== 'fixed' || ![camera.cx, camera.cy, camera.mpp].every(Number.isFinite) || camera.mpp <= 0)) throw new UnsupportedCase('Unsupported camera');
  const settlement = item.settlement ?? {};
  checkKeys(settlement, ['kind', 'siteType', 'sitePrefs', 'position'], 'settlement');
  if (settlement.kind && settlement.kind !== 'settlement') throw new UnsupportedCase(`Unsupported settlement kind ${settlement.kind}`);
  checkKeys(settlement.sitePrefs ?? {}, ['mountainFace', 'woodland', 'weights'], 'settlement.sitePrefs');
  const urban = item.urban ?? {};
  checkKeys(urban, ['quarterSeed', 'parcelSeed', 'layoutConfig', 'parcelConfig', 'buildingState'], 'urban');
  checkKeys(urban.buildingState ?? {}, ['seed', 'settings'], 'urban.buildingState');
  const seeds = { composition: urban.quarterSeed, parcels: urban.parcelSeed, houses: urban.buildingState?.seed };
  for (const [stage, seed] of Object.entries(seeds)) {
    if (seed !== undefined && (typeof seed !== 'string' || !seed.length)) throw new UnsupportedCase(`Invalid ${stage} seed`);
  }
  const layout = structuredClone(urban.layoutConfig ?? {});
  if (layout.programme?.role !== undefined) {
    const { role, ...programme } = layout.programme;
    if (!['isolated-farm', 'isolated-mill', 'isolated-shrine', 'isolated-inn', 'isolated-tower', 'roadside-temple'].includes(role) || (programme.intent && programme.intent !== role)) throw new UnsupportedCase(`Legacy programme role ${role} has no equivalent intent in this case`);
    layout.programme = { ...programme, intent: role };
  }
  const parcels = urban.parcelConfig ?? {};
  const houses = urban.buildingState?.settings ?? {};
  checkInputs(layout, normalizeLayoutConfig(layout), 'urban.layoutConfig');
  checkInputs(parcels, normalizeParcelConfig(parcels), 'urban.parcelConfig');
  checkKeys(houses, ['parcel_fit', 'culture', 'floors', 'typology', 'house_config', 'houses'], 'urban.buildingState.settings');
  if (houses.parcel_fit !== undefined && typeof houses.parcel_fit !== 'boolean') throw new UnsupportedCase('parcel_fit must be a boolean');
  if (item.architecture === 'silhouette' && (seeds.houses !== undefined || Object.keys(houses).length)) throw new UnsupportedCase('V2 silhouettes do not run house planning with the requested seed and settings.');
  return {
    decor: item.artifact,
    population: item.population,
    culture: item.culture,
    architecture: item.architecture,
    seed: item.seed,
    seeds,
    site: settlement.siteType,
    sitePrefs: settlement.sitePrefs,
    autoPosition: !settlement.position,
    position: settlement.position,
    urban: { layout, parcels, houses },
  };
}

const planned = selected.map(item => {
  const row = { id: item.id, camera: item.camera, pairedWith: item.pairedWith, legacyExactInput: item.exactInput?.path, auxiliary: (item.auxiliaryViews ?? []).map(view => ({ id: view.id, status: 'unsupported', reason: 'V2 has no retained architecture comparison API' })) };
  try {
    return { item, row: { ...row, status: 'prepared', request: requestFor(item) } };
  } catch (error) {
    if (!(error instanceof UnsupportedCase)) throw error;
    return { item, row: { ...row, status: 'unsupported', reason: error.message } };
  }
});
summary.cases = planned.map(({ row }) => row);
await save();
if (dryRun) {
  console.log(`Prepared ${planned.filter(({ row }) => row.request).length} of ${planned.length} selected visual cases`);
} else {
  let browser;
  try {
    let page;
    for (const { item, row } of planned) {
      row.ok = false;
      try {
        if (!row.request) {
          process.exitCode = 1;
          continue;
        }
        const { request } = row;
        browser ??= await launchV2Chrome({ viewport: manifest.defaults?.viewport ?? { width: 1500, height: 1000 }, deviceScaleFactor: manifest.defaults?.deviceScaleFactor ?? 1 });
        page ??= await capturePage(browser);
        await openV2(page, option('url', V2_BASE), { profile: 'local', localServer: server, quality: 'full' });
        row.renderer = await requireCaptureGpu(page);
        row.prepared = await page.evaluate(request => window.__v2Test.prepare(request), request);
        row.reports = [await runV2Stage(page, 'region'), await runV2Stage(page, 'settlements')];
        assertV2Backend(row.reports.at(-1), { region: 'rust-native-cpu' });
        row.applied = await page.evaluate(() => window.__v2Test.cityInputs());
        checkInputs({ decor: request.decor, decorSeed: item.source?.decorSeed, culture: request.culture, population: request.population, center: request.position, seeds: request.seeds, urban: request.urban }, row.applied, 'scenario');
        for (const id of ['city-quarters', 'city-parcels', 'city-buildings']) {
          row.reports.push(await runV2Stage(page, id));
          assertV2Backend(row.reports.at(-1), { urban: 'rust-native-cpu' });
        }
        const { counts, buildings } = row.reports.at(-1);
        if (buildings?.architecture !== request.architecture) throw new Error(`Expected ${request.architecture} buildings, got ${buildings?.architecture ?? 'no architecture'}`);
        if (!counts.buildings || !buildings.admitted || (request.architecture !== 'silhouette' && buildings.admitted === buildings.silhouettes)) throw new Error('The requested architecture produced no admitted buildings');
        if (manifest.defaults?.background) await setV2Style(page, manifest.defaults.background);
        const fixed = item.camera.kind === 'fixed' ? { cx: item.camera.cx, cy: item.camera.cy, scale: 1 / item.camera.mpp } : undefined;
        await page.evaluate(view => (view ? window.__v2Test.setView(view) : window.__v2Test.view('2d')), fixed);
        row.frame = await settleV2(page, Number(option('timeout-ms', '180000')));
        if (!row.frame?.frame) throw new Error('V2 did not report a complete map frame');
        row.appliedCamera = row.frame.frame.view;
        checkInputs(fixed, row.appliedCamera, 'camera');
        row.image = `${item.id}.png`;
        await page.locator('#map').screenshot({ path: resolve(output, row.image) });
        row.display = await page.evaluate(() => window.__v2Test.display());
        row.status = 'captured';
        row.visualReview = 'pending';
        row.ok = true;
      } catch (error) {
        if (error instanceof UnsupportedCase) {
          row.status = 'unsupported';
          row.reason = error.message;
        } else {
          row.status = 'failed';
          row.error = error.message;
        }
        process.exitCode = 1;
      } finally {
        await save();
        console.log(JSON.stringify({ id: row.id, status: row.status, reason: row.reason, error: row.error, image: row.image }));
      }
    }
  } finally {
    await browser?.close();
  }
}
