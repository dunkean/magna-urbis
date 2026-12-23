/** Run against a V2 preview (MAGNA_V2_URL, default :5174) with the Rust WASM city-volume renderer. */
import assert from 'node:assert/strict';
import { capturePage, launchV2Chrome, openV2, requireCaptureGpu, settleV2 } from './v2_browser_driver.mjs';
import { editFailure, openEditingCategory } from './v2_editing_qa_helpers.mjs';

const extent = 4000;
const population = 1000;
const culture = 'european-organic';
const recipe = {
  extent,
  options: { population, culture, seed: 'parcel-merge', mapSize: extent },
  terrain: { relief: 'flat' },
  region: { autoBuildPopulation: 0, placement: { mode: 'list', list: [{ key: 'main', name: '', population, culture, siteType: 'auto', sitePrefs: {} }] }, demography: { isolatedCount: 0 } },
  places: 'main',
};
const roofChoice = 'RF-FLAT';
const cultureChoice = 'medina';
const applySelector = '#house-native-apply';
const cultureSelector = '[data-culture-mode="architecture"]';
const coordinateTolerance = 0.0001; // metres

// These are the retained Rust massing pieces used to draw silhouettes. The architectural-plan `volumes` array is empty.
const bodies = massing => (massing ?? []).flatMap(piece => (piece.volumes ?? [piece]).filter(volume => !volume.minor));

function products() {
  const world = window.__v2Test.world();
  const town = world.settlements.find(place => place.main);
  const city = world.debug.v2RustCities[town.key];
  const urban = town.urban ?? world.urban;
  return {
    town: town.key,
    native: Object.fromEntries(
      city.scene.buildings.map(building => [building.id, { recipe: building.recipe_id, culture: building.culture.culture, footprint: building.footprint, entrance: building.entrance, access: building.access_id, massing: building.programme?.massing, volumes: building.volumes }]),
    ),
    houses: urban.buildings.map(({ nativeId, nativeRequestId, poly, courtyards, kind }) => ({ nativeId, nativeRequestId, poly, courtyards, kind })),
  };
}

function inside(ring, point) {
  let contained = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) contained = !contained;
  }
  return contained;
}

function pickTarget(before) {
  for (const house of before.houses) {
    const native = before.native[house.nativeId];
    if (!house.nativeRequestId || !house.kind.includes('domestic') || native?.recipe !== 'silhouette' || !native.entrance) continue;
    const volumes = bodies(native.massing);
    if (!volumes.length || !volumes.some(volume => volume.roof !== 'flat')) continue;
    if (volumes.some(volume => !Number.isFinite(volume.eave_m) || !Number.isInteger(volume.floors) || volume.floors < 1 || volume.floors >= 5)) continue;
    const { poly, courtyards = [] } = house;
    const centre = poly.reduce((sum, p) => ({ x: sum.x + p.x / poly.length, y: sum.y + p.y / poly.length }), { x: 0, y: 0 });
    const candidates = [
      centre,
      ...poly.map((p, index) => {
        const q = poly[(index + 1) % poly.length];
        return { x: 0.4 * (p.x + q.x) + 0.2 * centre.x, y: 0.4 * (p.y + q.y) + 0.2 * centre.y };
      }),
    ];
    const point = candidates.find(p => inside(poly, p) && !courtyards.some(hole => inside(hole, p)));
    if (point) return { house, point, floors: Math.max(...volumes.map(volume => volume.floors)) + 1 };
  }
}

async function showField(page, path) {
  const field = page.locator(`#house-native-controls [data-setting-path="${path}"]`);
  await field.waitFor({ state: 'attached' });
  if (!(await field.isVisible())) await page.locator('#house-native-controls details.urban-advanced > summary').click();
  await field.waitFor({ state: 'visible' });
  return field;
}

async function triggerEdit(page, request, selector) {
  const controls = page.locator('#house-native-controls');
  assert.equal(await controls.getAttribute('data-request-id'), request, 'The edit belongs to the selected house');
  await page.evaluate(selector => {
    const trace = window.__v2Test.editTrace;
    trace.enable();
    trace.arm(selector);
  }, selector);
  await page.locator(selector).click();
  await page.waitForFunction(
    () => {
      const status = window.__v2Test.editTrace.status();
      return status && status !== 'running';
    },
    undefined,
    { timeout: 60_000 },
  );
  const run = await page.evaluate(() => window.__v2Test.editTrace.report().run);
  assert(run.click?.trusted, `The engine run came from the visible ${selector} command`);
  return run;
}

async function apply(page, request, selector = applySelector) {
  const run = await triggerEdit(page, request, selector);
  assert.equal(run.status, 'done', run.error ?? 'The engine completed the edit');
  await settleV2(page);
  const controls = page.locator('#house-native-controls');
  await controls.waitFor({ state: 'visible' });
  assert.equal(await controls.getAttribute('data-request-id'), request, 'Applying an edit retains the selected house');
  return page.evaluate(products);
}

async function chooseCulture(page, culture) {
  await page.locator('#culture-scope-target').selectOption({ label: 'This building' });
  await page.locator('#culture-scope-culture').selectOption(culture);
}

async function setFloors(page, value) {
  const field = await showField(page, 'overrides.floors');
  await field.fill(String(value));
  await field.press('Tab');
}

function checkPoint(actual, expected, label) {
  assert(actual && expected, `${label} exists before and after the edit`);
  const difference = Math.hypot(actual.x - expected.x, actual.y - expected.y);
  assert(difference <= coordinateTolerance, `${label} moved by ${difference} m. Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}.`);
}

function checkSurface(actual, expected, label) {
  assert.equal(actual.length, expected.length, `${label} preserves the number of pieces`);
  for (const [piece, shape] of expected.entries()) {
    assert.equal(actual[piece].holes.length, shape.holes.length, `${label} piece ${piece} preserves the number of holes`);
    const rings = [actual[piece].outer, ...actual[piece].holes];
    for (const [ring, vertices] of [shape.outer, ...shape.holes].entries()) {
      const location = `${label} piece ${piece}, ring ${ring}`;
      assert.equal(rings[ring].length, vertices.length, `${location} preserves the vertex count`);
      vertices.forEach((point, index) => checkPoint(rings[ring][index], point, `${location}, vertex ${index}`));
    }
  }
}

function checkRetained(before, after, target, label) {
  const id = target.house.nativeId;
  assert.deepEqual(Object.keys(after.native).sort(), Object.keys(before.native).sort(), `${label} keeps the same buildings`);
  assert(Object.keys(before.native).length > 1, 'The fixture includes neighbouring buildings');
  for (const [otherId, building] of Object.entries(before.native)) {
    if (otherId !== id) assert.deepEqual(after.native[otherId], building, `${label} preserves building ${otherId}`);
  }
  const outlines = snapshot => snapshot.houses.filter(item => item.nativeId === id).map(({ poly, courtyards }) => ({ outer: poly, holes: courtyards ?? [] }));
  const displayed = outlines(after);
  assert(displayed.length, `${label} keeps the house in the map projection`);
  checkSurface(displayed, outlines(before), `${label} visible footprint and courtyards`);
  checkSurface(after.native[id].footprint, before.native[id].footprint, `${label} native footprint`);
  checkPoint(after.native[id].entrance, before.native[id].entrance, `${label} entrance`);
  assert.equal(after.native[id].access, before.native[id].access, `${label} preserves the access`);
  assert.equal(after.native[id].recipe, 'silhouette', `${label} uses the city volumes`);
  return bodies(after.native[id].massing);
}

const gpu = !process.argv.includes('--software');
const browser = await launchV2Chrome({ gpu, viewport: { width: 1500, height: 1000 } });
const page = await capturePage(browser);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(15_000);
let target;
let entry;
try {
  if (gpu) await requireCaptureGpu(page);
  await openV2(page, process.env.MAGNA_V2_URL, { profile: 'web' });
  const report = await page.evaluate(async recipe => {
    const api = window.__v2Test;
    const settings = api.settings();
    settings.urban ??= { backend: 'rust' };
    settings.urban.architecture = 'silhouette';
    settings.urban.layout = { ...settings.urban.layout, fortification: 'none' };
    await api.loadSettings(settings);
    await api.runRegion(recipe);
    return api.stageReport('main');
  }, recipe);
  assert.equal(report.backend.urban, 'rust-wasm-cpu');
  const before = await page.evaluate(products);
  target = pickTarget(before);
  assert(target, 'The fixture has a selectable house with pitched city volumes');
  const { nativeRequestId, nativeId } = target.house;
  const original = bodies(before.native[nativeId].massing);

  await page.locator('#family-tab-map').click();
  await openEditingCategory(page, 'city');
  await page.locator('#inspect-target').selectOption('house');
  await page.evaluate(({ x, y }) => window.__v2Test.setView({ cx: x, cy: y, scale: 2, pitch: 0, yaw: 0 }), target.point);
  await settleV2(page);
  const box = await page.locator('#map').boundingBox();
  assert(box, 'The map is visible');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.locator('#house-native-controls').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#house-native-controls').getAttribute('data-request-id'), nativeRequestId, 'The visible house was picked on the map');

  entry = { field: 'overrides.roof', value: roofChoice };
  await (await showField(page, entry.field)).selectOption(entry.value);
  const roofEdit = await apply(page, nativeRequestId);
  const reRoofed = checkRetained(before, roofEdit, target, 'Roof edit');
  assert.equal(reRoofed.length, original.length, 'The roof edit preserves the number of main volumes');
  assert(
    reRoofed.every(volume => volume.roof === 'flat' && volume.rise_m === 0),
    'The generated main volumes have flat roofs',
  );
  assert.deepEqual(
    reRoofed.map(volume => volume.floors),
    original.map(volume => volume.floors),
    'Changing the roof alone preserves the number of storeys',
  );

  entry = { field: 'overrides.floors', value: target.floors };
  await setFloors(page, entry.value);
  const floorsEdit = await apply(page, nativeRequestId);
  const raised = checkRetained(roofEdit, floorsEdit, target, 'Storey edit');
  assert.equal(raised.length, reRoofed.length, 'The storey edit preserves the number of main volumes');
  assert(
    raised.every((volume, index) => volume.floors === target.floors && volume.eave_m > reRoofed[index].eave_m && volume.roof === 'flat'),
    'The generated main volumes gained the requested storeys and kept the new roof',
  );

  entry = { field: 'culture', value: 'bastide' };
  const houseSettings = () => page.evaluate(key => window.__v2Test.settings().urban?.buildings?.[key], `${before.town}/${nativeRequestId}`);
  const beforeBastide = await houseSettings();
  await chooseCulture(page, entry.value);
  const bastide = await triggerEdit(page, nativeRequestId, cultureSelector);
  if (bastide.status === 'done') {
    await settleV2(page);
    const result = await page.evaluate(products);
    const house = result.houses.find(item => item.nativeRequestId === nativeRequestId);
    assert.equal(result.native[house?.nativeId]?.culture, 'bastide', 'An accepted bastide edit uses that culture');
  } else {
    assert.equal(bastide.status, 'refused', 'An incompatible culture is refused');
    assert.equal(bastide.error, 'Missing native procedural bodies', 'The refusal explains that the culture cannot build a body on this parcel');
    await page.locator('#toast:not([hidden])').filter({ hasText: 'The previous settings are restored.' }).waitFor({ state: 'visible' });
    assert.deepEqual(await houseSettings(), beforeBastide, 'The refused culture restores the house settings');
    assert.deepEqual(await page.evaluate(products), floorsEdit, 'The refused culture leaves the original buildings intact');
  }

  entry = { field: 'culture', value: cultureChoice };
  await chooseCulture(page, entry.value);
  const cultured = await apply(page, nativeRequestId, cultureSelector);
  const culturedHouse = cultured.houses.find(house => house.nativeRequestId === nativeRequestId);
  assert(culturedHouse, 'The architecture change keeps the selected building request');
  const restyled = cultured.native[culturedHouse.nativeId];
  assert.equal(restyled.culture, cultureChoice, 'The selected house uses the new culture');
  assert.equal(restyled.recipe, 'silhouette', 'The restyled house still uses city volumes');
  const culturedBodies = bodies(restyled.massing);
  assert(culturedBodies.length > 0, 'The restyled house has main volumes');
  target.house = culturedHouse;
  target.floors = Math.max(...culturedBodies.map(volume => volume.floors)) + 1;

  entry = { field: 'overrides.floors', value: target.floors };
  await setFloors(page, entry.value);
  const afterCulture = await apply(page, nativeRequestId);
  const raisedAgain = checkRetained(cultured, afterCulture, target, 'Storey edit after changing culture');
  assert.equal(afterCulture.native[culturedHouse.nativeId].culture, cultureChoice, 'The storey edit keeps the new culture');
  assert.equal(raisedAgain.length, culturedBodies.length, 'The restyled house keeps its main volume count');
  assert(
    raisedAgain.every((volume, index) => volume.floors === target.floors && volume.eave_m > culturedBodies[index].eave_m && volume.roof === culturedBodies[index].roof),
    'The restyled house gained the requested storeys and kept its roof shape',
  );

  assert.deepEqual(errors, [], 'No uncaught browser errors');
  console.log(`V2 roof and storey edits passed for ${before.town}/${nativeRequestId}, including the storey edit after a culture change.`);
} catch (error) {
  const details = await editFailure(page).catch(() => undefined);
  const run = await page
    .evaluate(() => {
      const latest = window.__v2Test?.editTrace.report().run;
      return latest && { status: latest.status, error: latest.error, click: latest.click?.target };
    })
    .catch(() => undefined);
  console.error('Roof/storey check failed', { request: target?.house.nativeRequestId, nativeId: target?.house.nativeId, point: target?.point, entry, run, details, errors });
  throw error;
} finally {
  await browser.close();
}
