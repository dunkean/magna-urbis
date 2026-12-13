/** V2 browser regression for changing a town's architecture and rebuilding a local area with a new culture.
 * Uses the running V2 preview (MAGNA_V2_URL, default :5174) with the Rust WASM procedural recipe.
 * Use --software to run without the hardware renderer. */
import assert from 'node:assert/strict';
import { capturePage, launchV2Chrome, openV2, require4090, settleV2 } from './v2_browser_driver.mjs';

const base = process.env.MAGNA_V2_URL ?? 'http://127.0.0.1:5174';
const gpu = !process.argv.includes('--software');
const extent = 4000;
const population = 1000;
const culture = 'european-organic';
const architectureCulture = 'medina';
const rebuildCulture = 'bastide';
const recipe = {
  extent,
  options: { population, culture, seed: 'parcel-merge', mapSize: extent },
  terrain: { relief: 'flat' },
  region: { autoBuildPopulation: 0, placement: { mode: 'list', list: [{ key: 'main', name: '', population, culture, siteType: 'auto', sitePrefs: {} }] }, demography: { isolatedCount: 0 } },
  places: 'main',
};

function products() {
  const api = window.__v2Test;
  const world = api.world();
  const town = world.settlements.find(place => place.main);
  const city = world.debug.v2RustCities[town.key];
  const layout = city.layouts[0];
  const partition = city.partitions[0];
  const urban = town.urban ?? world.urban;
  return {
    stage: city.stage,
    population: town.population,
    culture: town.culture,
    streets: layout.streets.map(({ path, widths, rank, role }) => ({ path, widths, rank, role })),
    roads: world.roads?.map(({ path, width, kind }) => ({ path, width, kind })),
    quarters: layout.quarters.map(quarter => quarter.shape),
    blocks: layout.blocks.map(({ shape, quarter, kind }) => ({ shape, quarter, kind })),
    parcels: Object.fromEntries(partition.parcels.map(({ id, shape, block, use }) => [id, { shape, block, use }])),
    allocation: Object.fromEntries((partition.programme?.allocations ?? []).map(({ parcelId, function: fn, role }) => [parcelId, { fn, role }])),
    buildings: Object.fromEntries((city.scene?.buildings ?? []).map(building => [building.id, {
      parcel: building.parcel_id,
      culture: building.culture.culture,
      footprint: building.footprint,
      entrance: building.entrance,
      style: { recipe: building.recipe_id, variant: building.variant_id, volumes: building.volumes, massing: building.programme?.massing },
    }])),
    projected: urban.buildings.length,
    settings: api.settings().urban?.local?.[town.key],
  };
}

/** Use a real region containing built lots and a building with a ground point inside its footprint. */
function targets() {
  const { world } = window.__v2Test;
  const current = world();
  const main = current.settlements.find(place => place.main);
  const snapshot = current.debug.v2RustCities[main.key];
  const layout = snapshot.layouts[0];
  const parcels = new Map(snapshot.partitions[0].parcels.map(parcel => [parcel.id, parcel]));
  const inside = (ring, point) => {
    let contained = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) contained = !contained;
    }
    return contained;
  };
  const centre = (outer, holes = []) => {
    const mean = outer.reduce((sum, p) => ({ x: sum.x + p.x / outer.length, y: sum.y + p.y / outer.length }), { x: 0, y: 0 });
    const candidates = [mean, ...outer.map((p, index) => {
      const q = outer[(index + 1) % outer.length];
      return { x: 0.4 * (p.x + q.x) + 0.2 * mean.x, y: 0.4 * (p.y + q.y) + 0.2 * mean.y };
    })];
    return candidates.find(p => inside(outer, p) && !holes.some(hole => inside(hole, p)));
  };
  const houses = (main.urban ?? current.urban).buildings.flatMap(building => {
    const lot = parcels.get(building.nativeParcelId);
    const block = lot && layout.blocks[lot.block];
    const point = centre(building.poly, building.courtyards);
    if (!point || !block || !building.nativeRequestId || !building.kind.includes('domestic')) return [];
    return [{ request: building.nativeRequestId, point, block: lot.block, quarter: block.quarter }];
  });
  for (const [level, areas] of [['quarter', layout.quarters], ['block', layout.blocks]]) {
    for (const item of houses) {
      if (!houses.some(other => other[level] !== item[level])) continue;
      const area = areas[item[level]];
      const point = area && centre(area.shape.outer, area.shape.holes);
      if (point) return { house: item, area: { level, index: item[level], point } };
    }
  }
}

async function pick(page, level, point) {
  const picker = page.locator('#inspect-target');
  if (!(await picker.isVisible())) await page.locator('[data-editor-open=city]').click();
  await picker.selectOption(level);
  await page.evaluate(({ x, y }) => window.__v2Test.setView({ cx: x, cy: y, scale: 2, pitch: 0, yaw: 0 }), point);
  await settleV2(page);
  const box = await page.locator('#map').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.locator('#culture-scope-edit').waitFor({ state: 'visible' });
}

async function applyCulture(page, mode, choice) {
  const cultures = page.locator('#culture-scope-culture');
  const available = await cultures.locator('option:not(:disabled)').evaluateAll(options => options.map(option => option.value).filter(Boolean));
  assert(available.includes(choice), `Culture ${choice} is absent from the editable catalogue: ${available.join(', ')}`);
  await cultures.selectOption(choice);
  await page.locator(`[data-culture-mode="${mode}"]`).click();
  const toast = page.locator('#toast:not([hidden])');
  const message = mode === 'architecture' ? 'Architecture applied.' : 'Area rebuilt with the new culture.';
  const finished = toast.filter({ hasText: message }).waitFor({ timeout: 180_000 });
  await Promise.race([finished, page.locator('#toast[data-error="true"]:not([hidden])').waitFor({ timeout: 180_000 }).then(async () => {
    throw new Error(await toast.textContent());
  })]);
  await settleV2(page);
}

const json = JSON.stringify;
const within = (snapshot, parcelId, { level, index }) => {
  const lot = snapshot.parcels[parcelId];
  if (!lot) return false;
  return level === 'quarter' ? snapshot.blocks[lot.block]?.quarter === index : lot.block === index;
};

let browser;
try {
  browser = await launchV2Chrome({ gpu, viewport: { width: 1500, height: 1000 } });
  const page = await capturePage(browser);
  if (gpu) await require4090(page);
  page.setDefaultTimeout(30_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await openV2(page, base, { profile: 'web' });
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
  const chosen = await page.evaluate(targets);
  assert(chosen && before.projected, 'The fixture has a selectable house and an area with neighbours');
  await page.locator('#family-tab-map').click();
  await pick(page, 'house', chosen.house.point);
  assert.equal(await page.locator('#house-native-controls').getAttribute('data-request-id'), chosen.house.request, 'The map click opened the expected house');
  await page.locator('#culture-scope-target').selectOption({ label: 'The whole town' });
  await applyCulture(page, 'architecture', architectureCulture);

  const styled = await page.evaluate(products);
  for (const field of ['population', 'culture', 'roads', 'streets', 'quarters', 'blocks', 'parcels', 'allocation']) {
    assert.deepEqual(styled[field], before[field], `Architecture alone preserves ${field}`);
  }
  const changedStyles = Object.entries(styled.buildings).filter(([id, building]) => {
    const previous = before.buildings[id];
    return previous && previous.culture !== building.culture && json(previous.style) !== json(building.style);
  });
  assert(changedStyles.length > 0, 'At least one retained building site has a new cultural architecture and changed rendered massing or materials');

  await pick(page, chosen.area.level, chosen.area.point);
  const ownScope = chosen.area.level === 'quarter' ? 'This quarter' : 'This block';
  await page.locator('#culture-scope-target').selectOption({ label: ownScope });
  await applyCulture(page, 'rebuild', rebuildCulture);

  const rebuilt = await page.evaluate(products);
  const foreign = Object.entries(styled.buildings).filter(([, building]) => !within(styled, building.parcel, chosen.area));
  assert(foreign.length > 0, 'The fixture has buildings outside the edited area');
  for (const [id, building] of foreign) assert.deepEqual(rebuilt.buildings[id], building, `Preserved outside building ${id}`);
  assert.equal(rebuilt.stage, 'buildings', 'The rebuilt town still displays its complete buildings stage');
  assert(rebuilt.projected > 0, 'The rebuilt buildings are present in the map projection');
  const overrides = chosen.area.level === 'quarter' ? rebuilt.settings?.layout?.overrides?.quarters : rebuilt.settings?.parcels?.overrides?.blocks;
  assert(Object.values(overrides ?? {}).some(edit => edit.culture === rebuildCulture), 'The selected area records the new culture in the recipe');
  const localProducts = snapshot => ({
    parcels: Object.fromEntries(Object.entries(snapshot.parcels).filter(([id]) => within(snapshot, id, chosen.area))),
    buildings: Object.fromEntries(Object.entries(snapshot.buildings).filter(([, building]) => within(snapshot, building.parcel, chosen.area))),
  });
  const rebuiltArea = localProducts(rebuilt);
  assert(Object.keys(rebuiltArea.buildings).length > 0, 'The rebuilt area contains buildings');
  assert.notDeepEqual(rebuiltArea, localProducts(styled), 'The selected area was regenerated');
  const roundTrip = await page.evaluate(() => window.__v2Test.projectRoundTrip());
  assert(roundTrip.bytes > 0);
  const reopened = await page.evaluate(products);
  const savedForm = snapshot => JSON.parse(json(snapshot));
  assert.deepEqual(savedForm(reopened), savedForm(rebuilt), 'The saved recipe and resulting geometry persist through Save and Open');
  assert.deepEqual(errors, [], 'The browser reported no uncaught errors');
  console.log(`Culture scope check passed: ${changedStyles.length} styles changed and ${foreign.length} buildings outside the ${chosen.area.level} were retained.`);
} finally {
  await browser?.close();
}
