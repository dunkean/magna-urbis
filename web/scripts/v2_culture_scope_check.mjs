/** V2 browser regression for changing a town's architecture and rebuilding a local area with a new culture.
 * Uses the running V2 preview (MAGNA_V2_URL, default :5174) with the Rust WASM procedural recipe.
 * Use --software to run without the hardware renderer. */
import assert from 'node:assert/strict';
import { capturePage, launchV2Chrome, openV2, requireCaptureGpu, settleV2 } from './v2_browser_driver.mjs';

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
  const programme = city.programmePartitions?.[0]?.programme ?? partition.programme;
  const urban = town.urban ?? world.urban;
  return {
    stage: city.stage,
    population: town.population,
    culture: town.culture,
    streets: layout.streets.map(({ path, widths, rank, role }) => ({ path, widths, rank, role })),
    roads: world.roads?.map(({ path, width, kind }) => ({ path, width, kind })),
    quarters: layout.quarters.map(quarter => quarter.shape),
    blocks: layout.blocks.map(({ shape, quarter, kind }) => ({ shape, quarter, kind })),
    parcels: Object.fromEntries(partition.parcels.map(({ id, shape, block, use, family }) => [id, { shape, block, use, family }])),
    allocation: Object.fromEntries((programme?.allocations ?? []).map(({ parcelId, function: fn, role }) => [parcelId, { fn, role }])),
    buildings: Object.fromEntries(
      (city.scene?.buildings ?? []).map(building => [
        building.id,
        {
          parcel: building.parcel_id,
          function: building.function,
          role: building.programme?.role,
          culture: building.culture.culture,
          footprint: building.footprint,
          entrance: building.entrance,
          style: { recipe: building.recipe_id, variant: building.variant_id, volumes: building.volumes, massing: building.programme?.massing },
        },
      ]),
    ),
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
      const a = ring[i],
        b = ring[j];
      if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) contained = !contained;
    }
    return contained;
  };
  const average = ring => ring.reduce((sum, p) => ({ x: sum.x + p.x / ring.length, y: sum.y + p.y / ring.length }), { x: 0, y: 0 });
  const inShape = (shape, point) => shape && inside(shape.outer, point) && !shape.holes.some(hole => inside(hole, point));
  const centre = (outer, holes = []) => {
    const mean = average(outer);
    const candidates = [
      mean,
      ...outer.map((p, index) => {
        const q = outer[(index + 1) % outer.length];
        return { x: 0.4 * (p.x + q.x) + 0.2 * mean.x, y: 0.4 * (p.y + q.y) + 0.2 * mean.y };
      }),
    ];
    return candidates.find(p => inShape({ outer, holes }, p));
  };
  const houses = (main.urban ?? current.urban).buildings.flatMap(building => {
    const lot = parcels.get(building.nativeParcelId);
    const block = lot && layout.blocks[lot.block];
    const point = centre(building.poly, building.courtyards);
    if (!point || !block || !building.nativeRequestId || !building.kind.includes('domestic')) return [];
    // The inspector resolves parents at the mean of the selected building ring.
    const anchor = average(building.poly);
    if (![lot.shape, block.shape, layout.quarters[block.quarter]?.shape].every(shape => inShape(shape, anchor))) return [];
    return [{ request: building.nativeRequestId, point, block: lot.block, quarter: block.quarter }];
  });
  for (const [level, areas] of [
    ['quarter', layout.quarters],
    ['block', layout.blocks],
  ]) {
    for (const item of houses) {
      if (!houses.some(other => other[level] !== item[level])) continue;
      const area = areas[item[level]];
      const point = area && centre(area.shape.outer, area.shape.holes);
      if (point) return { town: main.key, house: item, area: { level, index: item[level], point } };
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
  assert(box, 'The map has a visible area');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  if (level === 'any') {
    const sheet = page.locator('#entity-sheet');
    await sheet.getByRole('button', { name: 'Edit', exact: true }).click();
    await sheet.waitFor({ state: 'hidden' });
  }
  await page.locator('#culture-scope-edit').waitFor({ state: 'visible' });
}

async function checkParents(page, town) {
  const inspector = page.locator('#inspector');
  const nav = inspector.locator('.selection-parents');
  const parents = [
    { level: 'settlement', scope: 'This town' },
    { level: 'quarter', scope: 'This quarter' },
    { level: 'block', scope: 'This block' },
    { level: 'parcel', scope: 'This parcel' },
  ];
  while (parents.length) {
    await nav.locator('[aria-current="location"]').waitFor();
    const links = await nav.locator('button').evaluateAll(buttons => buttons.map(button => button.dataset.parentLevel));
    assert.deepEqual(
      links,
      parents.map(parent => parent.level),
      'The current inspector lists its parents from town to nearest',
    );
    const { level, scope } = parents.pop();
    await nav.locator(`[data-parent-level="${level}"]`).click();
    await page.locator(`#inspector[data-scope="${level}"] #culture-scope-target`).waitFor();
    assert(await inspector.isVisible(), `The same inspector opens the ${level}`);
    assert.equal(await page.locator('#inspect-target').inputValue(), level, `The ${level} parent updates the map selection level`);
    assert.equal(await inspector.locator('#culture-scope-target option:checked').textContent(), scope, `The action targets the open ${level}`);
    if (level !== 'settlement') {
      await inspector.locator(`[data-subdivision-kind="${level}"][data-subdivision-key="${town}"]`).waitFor();
    }
  }
  await inspector.locator('#local-population').waitFor();
  assert.equal(await inspector.locator('#local-population').inputValue(), String(population), 'The parent chain ends in the fixture town');
  assert.equal(await nav.count(), 0, 'The town has no further urban parents');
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
  await Promise.race([
    finished,
    page
      .locator('#toast[data-error="true"]:not([hidden])')
      .waitFor({ timeout: 180_000 })
      .then(async () => {
        throw new Error(await toast.textContent());
      }),
  ]);
  await settleV2(page);
}

const json = JSON.stringify;
const within = (snapshot, parcelId, { level, index }) => {
  const lot = snapshot.parcels[parcelId];
  if (!lot) return false;
  return level === 'quarter' ? snapshot.blocks[lot.block]?.quarter === index : lot.block === index;
};

function architectureCoverage(before, styled) {
  const groups = {};
  const missed = [];
  for (const [id, previous] of Object.entries(before.buildings)) {
    const fn = before.allocation[previous.parcel]?.fn ?? previous.function;
    const housing = (fn === 'domestic' || fn === 'mixed') && previous.function !== 'open_space';
    // Shanty lots use a dedicated generator that returns before applying the town house mix.
    const eligible = housing && before.parcels[previous.parcel]?.family !== 'shanty';
    const group = eligible ? `housing/${fn}` : housing ? 'housing/shanty' : previous.function === 'open_space' ? 'open space' : `functional/${fn}`;
    const counts = (groups[group] ??= { total: 0, cultureChanged: 0, styleChanged: 0, missing: 0, outOfUse: 0 });
    counts.total++;
    const building = styled.buildings[id];
    if (building) {
      if (building.culture !== previous.culture) counts.cultureChanged++;
      if (json(building.style) !== json(previous.style)) counts.styleChanged++;
      if (building.function === 'open_space' && previous.function !== 'open_space') counts.outOfUse++;
    } else counts.missing++;
    if (eligible && (building?.culture !== architectureCulture || building.function === 'open_space')) {
      missed.push(`${id} (${previous.role ?? fn}, ${building?.culture ?? 'missing'}${building?.function === 'open_space' ? ', open space' : ''})`);
    }
  }
  console.log('Town architecture coverage', groups);
  assert(
    Object.keys(groups).some(group => group.startsWith('housing/') && group !== 'housing/shanty'),
    'The fixture has housing eligible for the town culture',
  );
  assert.equal(missed.length, 0, `${missed.length} eligible houses did not become ${architectureCulture}: ${missed.slice(0, 8).join(', ')}`);
}

let browser;
try {
  browser = await launchV2Chrome({ gpu, viewport: { width: 1500, height: 1000 } });
  const page = await capturePage(browser);
  if (gpu) await requireCaptureGpu(page);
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
  const generationTargets = () => page.locator('[data-city-select]:checked').evaluateAll(inputs => inputs.map(input => input.dataset.citySelect));
  const generationBefore = await generationTargets();
  await pick(page, 'house', chosen.house.point);
  assert.equal(await page.locator('#house-native-controls').getAttribute('data-request-id'), chosen.house.request, 'The map click opened the expected house');
  await checkParents(page, chosen.town);
  assert.deepEqual(await generationTargets(), generationBefore, 'Inspecting a house and its parents keeps the generation targets');
  await pick(page, 'any', chosen.house.point);
  assert.equal(await page.locator('#house-native-controls').getAttribute('data-request-id'), chosen.house.request, 'The map card opens the same house inspector');
  await page.locator('#culture-scope-target').selectOption({ label: 'The whole town' });
  await applyCulture(page, 'architecture', architectureCulture);

  const styled = await page.evaluate(products);
  for (const field of ['population', 'culture', 'roads', 'streets', 'quarters', 'blocks', 'parcels', 'allocation']) {
    assert.deepEqual(styled[field], before[field], `Architecture alone preserves ${field}`);
  }
  architectureCoverage(before, styled);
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
  assert(
    Object.values(overrides ?? {}).some(edit => edit.culture === rebuildCulture),
    'The selected area records the new culture in the recipe',
  );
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
