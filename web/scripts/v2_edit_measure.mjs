import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { cpus, platform, release, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { capturePage, captureProfile, launchV2Chrome, openV2 } from './v2_browser_driver.mjs';

const gestures = ['roof', 'house', 'parcel', 'merge', 'block', 'quarter'];
const arg = (name, fallback) => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const selected = arg('gesture', gestures.join(',')).split(',');
const scenario = arg('scenario', 'both');
const population = Number(arg('population', '18000'));
const extent = Number(arg('extent', '6000'));
const repeats = Number(arg('repeats', '30'));
const profile = arg('profile', 'local');
const base = process.env.MAGNA_V2_URL ?? 'http://127.0.0.1:5174';
const localServer = process.env.MAGNA_LOCAL_SERVER ?? 'http://127.0.0.1:8791';
const gpu = !process.argv.includes('--software');
const screenshots = process.argv.includes('--screenshots');
const out = resolve(arg('out', 'out/edit-measure'));
const viewport = { width: 1600, height: 1000 };
const timeout = 180_000;
const seed = arg('seed', 'edit-measure');
const culture = 'european-organic';
const scale = 1.4;
/** The city volumes the application starts with; `detailed` plans every house with the houses crate. */
const architecture = arg('architecture', 'silhouette');

assert(selected.length && selected.every(name => gestures.includes(name)), `Choose a gesture from ${gestures.join(', ')}`);
assert(['fresh', 'reopened', 'both'].includes(scenario), 'Choose fresh, reopened or both');
assert(['local', 'web'].includes(profile), 'Choose local or web');
assert(Number.isInteger(repeats) && repeats >= 0, 'Repeats must be a non-negative integer');
assert(Number.isInteger(population) && population > 0 && Number.isInteger(extent) && extent > 0, 'Population and extent must be positive integers');

const recipe = {
  extent,
  options: { population, culture, seed, mapSize: extent },
  terrain: { relief: 'flat' },
  region: { autoBuildPopulation: 0, placement: { mode: 'list', list: [{ key: 'main', name: '', population, culture, siteType: 'auto', sitePrefs: {} }] }, demography: { isolatedCount: 0 } },
  places: 'main',
};

function revision() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return undefined;
  }
}

/** Chooses points on actual products of the built town. The measured actions still go through the UI. */
function candidates({ gesture, avoid }) {
  const world = window.__v2Test.world();
  const town = world.settlements.find(place => place.main) ?? world.settlements[0];
  const city = world.debug.v2RustCities[town.key];
  const urban = town.urban ?? world.urban;
  const layout = city.layouts[0];
  const cadastral = new Map(city.partitions[0].parcels.map(parcel => [parcel.id, parcel]));
  const houses = urban.buildings.filter(building => building.nativeRequestId && building.nativeParcelId);
  const occupied = new Set(houses.map(building => building.nativeParcelId));
  const inside = (ring, p) => {
    let contained = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i];
      const b = ring[j];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) contained = !contained;
    }
    return contained;
  };
  const centre = ({ outer, holes }) => {
    if (!outer?.length) return;
    const middle = { x: outer.reduce((sum, p) => sum + p.x / outer.length, 0), y: outer.reduce((sum, p) => sum + p.y / outer.length, 0) };
    const points = [
      middle,
      ...outer.map((p, index) => {
        const q = outer[(index + 1) % outer.length];
        return { x: 0.4 * p.x + 0.4 * q.x + 0.2 * middle.x, y: 0.4 * p.y + 0.4 * q.y + 0.2 * middle.y };
      }),
    ];
    return points.find(point => inside(outer, point) && !holes?.some(hole => inside(hole, point)));
  };
  const houseTargets = houses.map(house => ({ id: house.nativeRequestId, point: centre({ outer: house.poly }) }));
  const parcels = urban.parcels.flatMap((parcel, index) => {
    const native = cadastral.get(parcel.nativeId);
    if (native?.use !== 'plot') return [];
    return [{ id: native.id, block: parcel.block, index, shape: native.shape, point: centre(native.shape) }];
  });
  let items;
  if (gesture === 'house' || gesture === 'roof') items = houseTargets;
  if (gesture === 'parcel') items = parcels.filter(parcel => occupied.has(parcel.id));
  if (gesture === 'block')
    items = layout.blocks.flatMap((block, index) => {
      if (block.kind !== 'block') return [];
      return [{ id: String(index), index, point: centre(block.shape) }];
    });
  if (gesture === 'quarter') items = urban.quarters.map((quarter, index) => ({ id: quarter.nativeId ?? String(index), index, point: centre(quarter.poly) }));
  if (gesture === 'merge') {
    const byBlock = new Map();
    for (const parcel of parcels.filter(parcel => parcel.point)) {
      if (!byBlock.has(parcel.block)) byBlock.set(parcel.block, []);
      byBlock.get(parcel.block).push(parcel);
    }
    items = [];
    for (const siblings of byBlock.values()) {
      for (let index = 0; index < siblings.length; index++) {
        const a = siblings[index];
        for (const b of siblings.slice(index + 1)) {
          if (a.shape.outer.filter(p => b.shape.outer.some(q => Math.hypot(p.x - q.x, p.y - q.y) < 0.05)).length < 2) continue;
          items.push({ id: `${a.id}+${b.id}`, point: a.point, parcel: a.id, neighbor: b.id, neighborPoint: b.point });
        }
      }
    }
  }
  const distance = item => Math.hypot(item.point.x - town.center.x, item.point.y - town.center.y);
  const sorted = items.filter(item => item.point).sort((a, b) => distance(a) - distance(b));
  return sorted.find(item => !avoid.includes(item.id)) ?? (gesture === 'merge' ? undefined : sorted[0]);
}

function evidence({ gesture, target }) {
  const world = window.__v2Test.world();
  const town = world.settlements.find(place => place.main) ?? world.settlements[0];
  const city = world.debug.v2RustCities[town.key];
  const urban = town.urban ?? world.urban;
  const cadastre = city.partitions[0].parcels;
  if (gesture === 'roof' || gesture === 'house') {
    const building = urban.buildings.find(b => b.nativeRequestId === target.id);
    const native = city.scene?.buildings.find(b => b.id === building?.nativeId);
    return { building, roof: building?.roof, volumes: native?.volumes, roofSystems: native?.volumes.map(v => v.roof_system) };
  }
  if (gesture === 'parcel') return { outline: cadastre.find(p => p.id === target.id)?.shape, houses: urban.buildings.filter(b => b.nativeParcelId === target.id) };
  if (gesture === 'merge') {
    const area = shape =>
      shape?.outer &&
      Math.abs(
        shape.outer.reduce((sum, p, index) => {
          const q = shape.outer[(index + 1) % shape.outer.length];
          return sum + p.x * q.y - q.x * p.y;
        }, 0),
      ) / 2;
    return { kept: area(cadastre.find(p => p.id === target.parcel)?.shape), absorbed: area(cadastre.find(p => p.id === target.neighbor)?.shape), mapped: urban.parcels.some(p => p.nativeId === target.neighbor) };
  }
  const blockIds = new Set(gesture === 'block' ? [target.index] : city.layouts[0].blocks.flatMap((block, index) => (block.quarter === target.index ? [index] : [])));
  const lots = urban.parcels.filter(parcel => blockIds.has(parcel.block));
  const lotIds = new Set(lots.map(parcel => parcel.nativeId));
  return { lots, houses: urban.buildings.filter(building => lotIds.has(building.nativeParcelId)) };
}

const json = JSON.stringify;
function changed(gesture, before, after) {
  if (gesture === 'roof') return !!after.building && json([before.roof, before.roofSystems]) !== json([after.roof, after.roofSystems]);
  if (gesture === 'house') return !!after.building && json(before) !== json(after);
  if (gesture === 'parcel') return !!after.outline && json(before.outline) === json(after.outline) && json(before.houses) !== json(after.houses);
  if (gesture === 'merge') {
    const total = before.kept + before.absorbed;
    return total > 0 && after.absorbed === undefined && !after.mapped && Math.abs(after.kept - total) <= 0.05 * total;
  }
  return json(before) !== json(after);
}

async function clickMap(page, p, shift = false) {
  const point = await page.evaluate(p => {
    const box = document.querySelector('#map').getBoundingClientRect();
    const { cx, cy, scale } = window.__v2Test.getView();
    return { x: box.x + box.width / 2 + (p.x - cx) * scale, y: box.y + box.height / 2 + (p.y - cy) * scale };
  }, p);
  if (shift) await page.keyboard.down('Shift');
  try {
    await page.mouse.click(point.x, point.y);
  } finally {
    if (shift) await page.keyboard.up('Shift');
  }
}

async function prepareGesture(page, gesture, target) {
  await page.evaluate(({ point, scale }) => window.__v2Test.setView({ cx: point.x, cy: point.y, scale }), { point: target.point, scale });
  await page.evaluate(timeout => window.__v2Test.settled({ timeout }), timeout);
  const level = ['house', 'roof'].includes(gesture) ? 'house' : gesture === 'merge' ? 'parcel' : gesture;
  const picker = page.locator('#inspect-target');
  if (!(await picker.isVisible())) await page.locator('[data-editor-open=city]').click();
  await picker.selectOption(level);
  await clickMap(page, target.point);
  const choice = ['roof', 'house'].includes(gesture) ? '#house-native-controls' : `#inspector[data-scope="${level}"] #subdivision-actions`;
  await page.locator(choice).waitFor({ timeout: 10_000 });
  if (level === 'house') assert.equal(await page.locator(choice).getAttribute('data-request-id'), target.id, 'House picked through its visible footprint');
  if (gesture === 'merge') {
    await clickMap(page, target.neighborPoint, true);
    return '#selection-merge';
  }
  if (gesture === 'roof') {
    const roof = page.locator('#house-native-controls select[data-setting-path="overrides.roof"]');
    await roof.waitFor({ state: 'attached', timeout: 15_000 });
    if (!(await roof.isVisible())) await page.locator('#house-native-controls details.urban-advanced > summary').click();
    const value = await roof.evaluate(element => {
      const options = [...element.options].filter(option => option.value && option.value !== element.value && !option.disabled);
      return options.find(option => ['RF-HIP', 'RF-GABLE', 'RF-FLAT'].includes(option.value))?.value ?? options[0]?.value;
    });
    assert(value, 'An alternative roof is available');
    await roof.selectOption(value);
    return '#house-native-apply';
  }
  if (gesture === 'house') return '#house-reroll';
  if (gesture === 'parcel') return '#subdivision-actions .subdivision-reroll-houses';
  return '#subdivision-actions .subdivision-reroll';
}

const percentile = (values, rate) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * rate) - 1];
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return undefined;
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2;
}
function summarize(samples) {
  const cold = samples[0];
  const warm = samples.slice(1).filter(sample => sample.outcome === 'changed');
  const timings = Object.fromEntries(
    [...new Set(warm.flatMap(sample => Object.keys(sample.trace.run.durationsMs)))].map(key => {
      const values = warm.map(sample => sample.trace.run.durationsMs[key]).filter(Number.isFinite);
      return [key, { n: values.length, p50: median(values), p95: percentile(values, 0.95) }];
    }),
  );
  return { cold: cold?.outcome, warm: warm.length, timings };
}

await mkdir(out, { recursive: true });
const report = { recipe, profile, viewport, scale, repeats, base, localServer, gpu, platform: platform(), os: release(), cpu: cpus()[0]?.model, ramBytes: totalmem(), checkout: revision(), runs: [] };
let context;
try {
  context = await launchV2Chrome({ gpu, viewport });
  report.browser = captureProfile(context);
  const states = scenario === 'both' ? ['fresh', 'reopened'] : [scenario];
  for (const state of states) {
    for (const gesture of selected) {
      const page = await capturePage(context);
      const group = { state, gesture, errors: [], samples: [] };
      report.runs.push(group);
      page.setDefaultTimeout(15_000);
      page.on('pageerror', error => group.errors.push(error.message));
      const calls = [];
      const requestFinished = async request => {
        if (new URL(request.url()).origin !== new URL(localServer).origin) return;
        const timing = request.timing();
        const bytes = await request.sizes().catch(() => undefined);
        calls.push({ path: new URL(request.url()).pathname, timing, bytes });
      };
      context.on('requestfinished', requestFinished);
      try {
        await openV2(page, base, { profile, localServer });
        await page.evaluate(
          async ({ recipe, architecture }) => {
            const api = window.__v2Test;
            const settings = api.settings();
            settings.urban ??= { backend: 'rust' };
            settings.urban.architecture = architecture;
            settings.urban.layout = { ...settings.urban.layout, fortification: 'none' };
            await api.loadSettings(settings);
            await api.runRegion(recipe);
            await api.settled();
          },
          { recipe, architecture },
        );
        if (state === 'reopened') group.project = await page.evaluate(() => window.__v2Test.projectRoundTrip());
        group.setup = await page.evaluate(() => {
          const api = window.__v2Test;
          const display = api.display();
          return {
            release: document.querySelector('.changelog-versions h3')?.textContent,
            build: document.querySelector('#build-info')?.textContent,
            backend: api.stageReport().backend,
            mapSize: api.world().mapSize,
            seeds: api.settings().options.seed,
            appearance: api.settings().appearance,
            quality: display.effectiveQuality,
            pixelRatio: devicePixelRatio,
          };
        });
        assert.equal(group.setup.backend.urban, profile === 'local' ? 'rust-native-cpu' : 'rust-wasm-cpu', 'Actual urban backend');
        assert.equal(group.setup.mapSize, extent, 'Actual map extent');
        await page.locator('#family-tab-map').click();
        await page.locator('[data-editor-open=city]').click();
        const avoid = [];
        for (let attempt = 0, warm = 0; attempt < Math.max(1, 4 * (repeats + 1)); attempt++) {
          const sample = { cold: attempt === 0, outcome: 'setup-failed' };
          group.samples.push(sample);
          await page.evaluate(() => window.__v2Test.editTrace.enable());
          try {
            const target = await page.evaluate(candidates, { gesture, avoid });
            assert(target, 'No eligible target left in this town');
            sample.target = target;
            avoid.push(target.id);
            const selector = await prepareGesture(page, gesture, target);
            sample.selector = selector;
            const before = await page.evaluate(evidence, { gesture, target });
            const control = page.locator(selector);
            sample.outcome = 'action-unavailable';
            await control.waitFor({ timeout: 5000 });
            sample.outcome = 'action-disabled';
            assert(await control.isEnabled(), (await control.getAttribute('title')) ?? selector);
            await page.evaluate(selector => window.__v2Test.editTrace.arm(selector), selector);
            sample.outcome = 'click-intercepted';
            await control.click({ timeout: 5000 });
            sample.outcome = 'command-missing';
            await page.waitForFunction(() => window.__v2Test.editTrace.status(), undefined, { timeout: 5000 });
            sample.outcome = 'run-incomplete';
            await page.waitForFunction(
              () => {
                const status = window.__v2Test.editTrace.status();
                return status && status !== 'running';
              },
              undefined,
              { timeout, polling: 25 },
            );
            sample.trace = await page.evaluate(() => window.__v2Test.editTrace.report());
            sample.outcome = 'engine-refused';
            assert.equal(sample.trace.run.status, 'done', sample.trace.run.error);
            assert(sample.trace.run.click?.trusted, 'The edit is attributed to the actual visible click');
            sample.outcome = 'result-invisible';
            const frame = await page.evaluate(async timeout => {
              const api = window.__v2Test;
              const state = await api.settled({ timeout });
              return { request: state?.frame?.request, presenter: state?.frame?.presenter, observedAt: performance.timeOrigin + performance.now() };
            }, timeout);
            sample.frame = frame;
            sample.trace = await page.evaluate(() => window.__v2Test.editTrace.report());
            assert.equal(frame.request, sample.trace.run.request, 'The final frame presents the edited render request');
            assert(
              sample.trace.run.render.some(entry => entry.name === 'v2:render:first-useful-frame'),
              'The edited request reached a useful frame',
            );
            const after = await page.evaluate(evidence, { gesture, target });
            sample.outcome = changed(gesture, before, after) ? 'changed' : 'no-effect';
            const { run } = sample.trace;
            run.durationsMs.firstUsefulFrame = run.render.find(entry => entry.name === 'v2:render:first-useful-frame')?.ms;
            run.durationsMs.finalFrame = run.render.find(entry => entry.name === 'v2:render:visible-complete')?.ms;
            run.durationsMs.settledObserved = frame.observedAt - run.startEpochMs;
            sample.http = calls.filter(call => call.timing.startTime >= run.startEpochMs && call.timing.startTime <= frame.observedAt);
            if (sample.outcome === 'changed' && !sample.cold) warm++;
            if (warm >= repeats) break;
          } catch (error) {
            sample.error = error.message;
            sample.trace ??= await page.evaluate(() => window.__v2Test.editTrace.report());
            if (sample.outcome !== 'engine-refused') break;
          }
        }
        group.summary = summarize(group.samples);
        if (screenshots) {
          await page.evaluate(timeout => window.__v2Test.settled({ timeout }), timeout);
          await page.screenshot({ path: join(out, `${state}-${gesture}.png`) });
        }
        console.log(`${state}/${gesture}: cold ${group.summary.cold}, ${group.summary.warm}/${repeats} effective warm edits`);
      } catch (error) {
        group.errors.push(error.message);
      } finally {
        context.off('requestfinished', requestFinished);
        await page.close();
        await writeFile(join(out, 'report.json'), json(report, null, 2));
      }
    }
  }
} finally {
  await context?.close();
  await writeFile(join(out, 'report.json'), json(report, null, 2));
}
if (report.runs.some(run => run.errors.length || run.summary?.cold !== 'changed' || run.summary?.warm !== repeats)) process.exitCode = 1;
