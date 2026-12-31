/** Run one browser and one map. Preparation and driver waits never enter the click-to-frame timings.
 * From web/ use node scripts/v2_3d_edit_measure.mjs --web --single-thread --url=http://127.0.0.1:5356 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { runJourney } from './journeys/session.mjs';

const option = (name, fallback) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const url = option('url', process.env.MAGNA_V2_URL ?? 'http://127.0.0.1:5356'),
  out = resolve(option('out', 'out/3d-edit-measure')),
  gestures = option('gesture', 'house,density,tissue,culture').split(','),
  repeats = Number(option('repeats', 1)),
  pitch = Number(option('pitch', 0.75)),
  recipe = { seed: option('seed', 'pal'), population: Number(option('population', 1200)), extent: Number(option('extent', 3000)) },
  apply = '#beta-card .bt-card-foot .bt-redraw',
  timeout = 120000;
assert(gestures.every(g => ['house', 'density', 'tissue', 'culture'].includes(g)));
assert(Number.isInteger(repeats) && repeats > 0 && pitch > 0 && pitch < Math.PI / 2);

/** Pick through the visible map. Prefer occupied blocks and an ordinary dwelling near the centre. */
function targets(world, town, urban) {
  const centre = town.core ?? town.center,
    lots = new Map(world.debug.v2RustCities[town.key].partitions[0].parcels.map(p => [p.id, p]));
  return urban.buildings
    .filter(b => b.nativeRequestId && lots.get(b.nativeParcelId)?.use === 'plot' && (b.role ?? b.kind) === 'domestic')
    .map(b => {
      const x = b.poly.reduce((n, p) => n + p.x / b.poly.length, 0),
        y = b.poly.reduce((n, p) => n + p.y / b.poly.length, 0);
      return { x, y, id: b.nativeRequestId, distance: Math.hypot(x - centre.x, y - centre.y) };
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 10);
}

async function select(j, house) {
  const { page } = j;
  const places = await j.town(targets);
  assert(places.length, 'No ordinary dwelling with a native edit target');
  for (const point of places) {
    await page.keyboard.press('Escape');
    await j.tool('select');
    await page.locator(`.bt-levels button[data-level="${house ? 'building' : 'quarter'}"]`).click();
    await j.look(point, house ? 6 : 1.6);
    await page.mouse.click(330, 420);
    const card = page.locator(`#beta-card[data-kind="${house ? 'building' : 'quarter'}"]:visible`);
    if (
      !(await card.waitFor({ timeout: 2500 }).then(
        () => true,
        () => false,
      ))
    )
      continue;
    if (
      house &&
      (await page
        .locator('#house-native-controls')
        .getAttribute('data-request-id')
        .catch(() => undefined)) !== point.id
    )
      continue;
    await j.look(point, house ? 8 : 1.6, 330, 420, pitch);
    await card.waitFor();
    return point;
  }
  throw new Error('No matching card at the selected level');
}

/** Read the generated product, never the draft preview. */
function evidence({ gesture, point }) {
  const api = window.__v2Test,
    world = api.world(),
    town = world.settlements[0];
  if (gesture === 'house') {
    const building = (town.urban ?? world.urban).buildings.find(b => b.nativeRequestId === point.id);
    const native = world.debug.v2RustCities[town.key].scene.buildings.find(b => b.id === building?.nativeId);
    return building && { storeys: building.storeys, height: building.height, massing: native?.programme?.massing?.map(p => [p.floors, p.eave_m]), walls: native?.volumes?.map(v => v.wall_height_m) };
  }
  const entries = api.settings().urban?.local?.[town.key]?.layout?.overrides?.quarters ?? {};
  return Object.fromEntries(Object.entries(entries).map(([id, settings]) => [id, settings[gesture]]));
}

async function change(page, gesture, before) {
  const row = page.locator(`#beta-card [data-card-setting="${gesture === 'house' ? 'overrides.floors' : gesture}"]`);
  await row.waitFor();
  if (gesture === 'density') {
    const input = row.locator('input[type=number]');
    const value = Number(await input.inputValue()) >= 1.4 ? '0.7' : '1.5';
    await input.fill(value);
    await input.press('Tab');
    return value;
  }
  const alternatives = gesture === 'house' ? ((before?.massing?.[0]?.[0] ?? before?.storeys) === 2 ? ['3', '1'] : ['2', '3']) : gesture === 'culture' ? ['medina', 'chinese'] : ['grid', 'organic'];
  for (const value of alternatives) {
    const button = row.locator(`button[data-value="${value}"]:not([aria-pressed=true])`);
    if (await button.isVisible()) {
      await button.click();
      return value;
    }
    const select = row.locator('select');
    if ((await select.isVisible()) && (await select.inputValue()) !== value && (await select.locator(`option[value="${value}"]`).count())) {
      await select.selectOption(value);
      return value;
    }
  }
  throw new Error(`No alternative ${gesture} on the card`);
}

const samples = [];
await mkdir(out, { recursive: true });
const result = await runJourney('3d-edits', { url, out, town: false, limit: timeout * (1 + repeats * gestures.length) }, async j => {
  const { page } = j;
  await page.evaluate(async ({ seed, population, extent }) => {
    const main = { key: 'main', name: '', population, culture: 'european-organic', siteType: 'auto', sitePrefs: {} };
    await window.__v2Test.runRegion({ extent, options: { population, culture: main.culture, seed, mapSize: extent }, region: { autoBuildPopulation: 0, placement: { mode: 'list', list: [main] } }, places: 'main' });
    await window.__v2Test.settled({ timeout: 90000 });
  }, recipe);
  for (let round = 1; round <= repeats; round++)
    for (const gesture of gestures) {
      const sample = { gesture, round };
      samples.push(sample);
      await j.step(
        `${round} ${gesture}`,
        async () => {
          const point = (sample.point = await select(j, gesture === 'house'));
          sample.before = await page.evaluate(evidence, { gesture, point });
          sample.value = await change(page, gesture, sample.before);
          await page.locator(apply).waitFor();
          sample.camera = await page.evaluate(async selector => {
            const api = window.__v2Test;
            await api.settled({ timeout: 60000 });
            api.editTrace.enable();
            api.editTrace.arm(selector);
            return api.camera3d();
          }, apply);
          assert(sample.camera.pitch > 0, 'Camera tilted before click');
          await page.locator(apply).click();
          await page.waitForFunction(() => window.__v2Test.editTrace.status(), undefined, { timeout: 10000 });
          await page.waitForFunction(() => window.__v2Test.editTrace.status() !== 'running', undefined, { timeout, polling: 80 });
          sample.trace = await page.evaluate(() => window.__v2Test.editTrace.report().run);
          const { trace } = sample;
          assert.equal(trace.status, 'done', trace.error);
          assert(trace.click?.trusted && trace.click.view.pitch > 0, 'Trusted Apply click in the tilted view');
          sample.frame = await page.evaluate(async timeout => {
            const api = window.__v2Test,
              state = await api.settled({ timeout });
            api.editTrace.enable(false);
            return { request: state.frame?.request, pitch: state.frame?.view.pitch, presenter: state.frame?.presenter, complete: state.visibleComplete, backend: api.stageReport().backend };
          }, timeout);
          assert(sample.frame.complete && sample.frame.pitch > 0 && sample.frame.request === trace.request, 'The same edited request finished in 3D');
          const { firstUsefulFrame, visibleComplete } = trace.durationsMs;
          assert(firstUsefulFrame >= 0 && visibleComplete >= firstUsefulFrame, 'Both render milestones belong to the click');
          sample.after = await page.evaluate(evidence, { gesture, point });
          assert(sample.after, 'Edited building still present');
          assert.notDeepEqual(sample.after, sample.before, 'Edited property actually changed');
          const { redraw, occupation, retainedNativeHouses, nativeHouses } = trace.counters;
          return JSON.stringify({ firstUsefulFrame, visibleComplete, redraw, occupation, retainedNativeHouses, nativeHouses, visits: trace.work['volumes.meshBuildingVisits'] ?? 0, uploadBytes: trace.work['volumes.meshUploadBytes'] ?? 0 });
        },
        { slow: timeout },
      );
      await page.evaluate(() => window.__v2Test.editTrace.enable(false));
      await writeFile(resolve(out, 'samples.json'), JSON.stringify(samples, null, 2));
    }
});
await writeFile(resolve(out, 'summary.json'), JSON.stringify({ url, recipe, pitch, result, samples }, null, 2));
if (result.failures || samples.length !== repeats * gestures.length) process.exitCode = 1;
