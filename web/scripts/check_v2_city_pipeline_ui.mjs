import { chooseWorkshopPreference } from './workbench_test_helpers.mjs';
/** Real workers: separate placement, batch urban stops, subset preservation and bilingual scope UI. */
import { capturePage, launchV2Chrome, startV2DevServer } from './v2_browser_driver.mjs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const web = fileURLToPath(new URL('..', import.meta.url));
const out = resolve(web, 'out/city-pipeline');
await mkdir(out, { recursive: true });
// An external dev server (MAGNA_V2_URL) when given, otherwise a private one on a free port.
const dev = process.env.MAGNA_V2_URL ? { base: process.env.MAGNA_V2_URL } : await startV2DevServer();
const browser = await launchV2Chrome({ backend: 'default', args: ['--enable-unsafe-webgpu', '--no-proxy-server'], viewport: { width: 1480, height: 1000 }, acceptDownloads: true });
const errors = [];
try {
  const page = await capturePage(browser);
  page.setDefaultTimeout(120000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${dev.base}/v2.html?ui=full&empty&lang=fr&threads=off`);
  await page.locator('#expert-open').click();
  const settings = JSON.parse(await page.locator('#expert-json').inputValue());
  settings.generation = 'procedural';
  settings.extent = 4000;
  settings.settlementCount = 3;
  settings.runtime = { backend: 'typescript', source: 'procedural', compute: 'cpu' };
  settings.terrain = undefined;
  settings.urban = { backend: 'rust', through: 'layout' };
  Object.assign(settings.options, { seed: 'city-pipeline-ui', population: 80, size: 'hamlet', relief: 'flat', coast: 'none', river: 'none', walls: 'none', castle: 'no' });
  // Explicit places come from the region placement list.
  settings.region = {
    autoBuildPopulation: 0,
    placement: {
      mode: 'list',
      list: [
        { key: 'main', population: 80, position: { x: 2000, y: 2000 } },
        { key: 'east', population: 80, position: { x: 3300, y: 2000 } },
        { key: 'west', population: 80, position: { x: 700, y: 2000 } },
      ],
    },
  };
  await page.locator('#expert-json').fill(JSON.stringify(settings));
  await page.locator('#expert-apply').click();
  assert.equal(await page.locator('#expert-error').textContent(), '');
  const job = async selector => {
    const before = await page.locator('#job-log').textContent();
    await page.locator(selector).click();
    await page.waitForFunction(() => document.querySelector('#app')?.getAttribute('aria-busy') === 'false');
    const log = (await page.locator('#job-log').textContent()).slice(before.length);
    assert(!log.includes('Échec'), log);
    assert.match(await page.locator('#footer-status').textContent(), /Carte prête/);
  };
  // Settlements and Cities keep their stage rows in the family's Advanced popover; the footer runs the selected family.
  // While a city is inspected the Cities tab shows its local settings and hides the Advanced button, so open the popover directly.
  const stageJob = async (family, stage) => {
    const panel = page.locator(`#family-${family} > .workbench-advanced`);
    await panel.evaluate(el => el.matches(':popover-open') || el.showPopover());
    await job(`#row-${stage} .stage-run`);
    await panel.evaluate(el => el.hidePopover());
  };
  const project = async label => {
    await page.locator('#export-open').click();
    await page.locator('#export-format').selectOption('project');
    const pending = page.waitForEvent('download');
    await page.locator('#export-go').click();
    const download = await pending,
      path = resolve(out, `${label}.json`);
    await download.saveAs(path);
    await page.locator('#export-dialog').waitFor({ state: 'hidden' });
    return JSON.parse(await readFile(path, 'utf8'));
  };
  assert.deepEqual(await page.locator('.chain-family-tab').evaluateAll(tabs => tabs.map(tab => tab.id)), ['family-tab-region', 'family-tab-settlements', 'family-tab-cities', 'family-tab-map']);
  await job('#generate-region');
  await page.locator('#family-tab-settlements').click();
  assert.equal(await page.locator('#family-settlements .stage-row').count(), 3);
  await job('#generate-region');
  let data = await project('01-placed');
  assert.equal(data.world.settlements.length, 3);
  assert(!data.world.urban);
  assert(data.world.settlements.every(place => !place.urban));
  const terrain = JSON.stringify(data.world.terrain.height),
    roads = JSON.stringify(data.world.roads);
  await page.locator('#family-tab-cities').click();
  assert.match(await page.locator('#city-scope-count').textContent(), /3 \/ 3 villes/);
  await job('#generate-region');
  data = await project('02-all-layout');
  assert(Object.values(data.world.debug.v2RustCities).every(city => city.stage === 'layout'));
  assert(data.world.settlements.every(place => place.urban.quarters.length > 0 && place.urban.parcels.length === 0));
  assert.equal(await page.locator('#row-city-quarters').getAttribute('data-led'), 'valid');
  assert.equal(await page.locator('#row-city-parcels').getAttribute('data-led'), 'pending');
  const west = JSON.stringify(data.world.settlements.find(place => place.key === 'west').urban);
  const westNative = JSON.stringify(data.world.debug.v2RustCities.west);
  // The Places list selects one city (radio); its neighbours keep their layout.
  await page.locator('[data-city-select="main"]').check();
  assert.equal(await page.locator('#city-scope').inputValue(), 'selection');
  assert.match(await page.locator('#city-scope-count').textContent(), /1 \/ 3 villes/);
  assert.match(await page.locator('#generate-label').textContent(), /Générer la ville sélectionnée/);
  const east = JSON.stringify(data.world.settlements.find(place => place.key === 'east').urban);
  await stageJob('cities', 'city-parcels');
  data = await project('03-subset-parcels');
  assert.equal(data.world.debug.v2RustCities.main.stage, 'parcels');
  assert.equal(data.world.debug.v2RustCities.east.stage, 'layout');
  assert.equal(JSON.stringify(data.world.settlements.find(place => place.key === 'east').urban), east);
  assert.equal(JSON.stringify(data.world.settlements.find(place => place.key === 'west').urban), west);
  assert.equal(JSON.stringify(data.world.debug.v2RustCities.west), westNative);
  assert.equal(JSON.stringify(data.world.terrain.height), terrain);
  assert.equal(JSON.stringify(data.world.roads), roads);
  assert.equal(await page.locator('#row-city-parcels').getAttribute('data-led'), 'valid');
  await stageJob('cities', 'city-houses');
  data = await project('04-subset-houses');
  assert.equal(data.world.debug.v2RustCities.main.stage, 'buildings');
  assert(data.world.debug.v2RustCities.main.scene.buildings.length > 0);
  assert.equal(JSON.stringify(data.world.settlements.find(place => place.key === 'west').urban), west);
  assert.equal(await page.locator('#row-city-houses').getAttribute('data-led'), 'valid');
  // An earlier stop clears the displayed downstream result for this subset only.
  await stageJob('cities', 'city-parcels');
  data = await project('05-subset-back-to-parcels');
  assert.equal(data.world.settlements.find(place => place.key === 'main').urban.buildings.length, 0);
  assert.equal(JSON.stringify(data.world.debug.v2RustCities.west), westNative);
  assert.equal(await page.locator('#row-city-houses').getAttribute('data-led'), 'pending');
  assert.match(await page.locator('[data-town="main"] .settlement-stage').textContent(), /parcelles/);
  assert.match(await page.locator('[data-town="west"] .settlement-stage').textContent(), /routes et quartiers/);
  await page.screenshot({ path: resolve(out, 'cities-fr.png'), fullPage: true });
  await chooseWorkshopPreference(page, 'language', 'en');
  assert.match(await page.locator('#city-scope-count').textContent(), /1 \/ 3 cities/);
  assert.match(await page.locator('#family-tab-cities').textContent(), /Cities/);
  // One explicit scope: an empty selection is not offered; it falls back to All cities, so the runs stay enabled.
  await page.locator('#city-scope').selectOption('all');
  assert.equal(await page.locator('#city-scope').inputValue(), 'all');
  assert.match(await page.locator('#city-scope-count').textContent(), /3 \/ 3 cities/);
  assert.match(await page.locator('#generate-label').textContent(), /Generate all cities/);
  assert(await page.locator('#generate-region').isEnabled());
  assert(await page.locator('#towns-only').isEnabled());
  // Back to "Selected city": it takes the city still open in the inspector.
  await page.locator('#city-scope').selectOption('selection');
  assert.match(await page.locator('#city-scope-count').textContent(), /1 \/ 3 cities/);
  // With nothing selected, "Selected city" cannot leave an empty target set.
  await page.locator('#cities-select-all').click();
  await page.locator('#city-scope').selectOption('selection');
  assert.equal(await page.locator('#city-scope').inputValue(), 'all', 'no empty selection');
  assert(await page.locator('#generate-region').isEnabled());
  assert.deepEqual(errors, []);
  await writeFile(
    resolve(out, 'report.json'),
    JSON.stringify({ separatePlacement: true, allCitiesLayout: true, selectedCityParcels: true, selectedCityHouses: true, earlierStop: true, untouchedNeighbours: true, retainedTerrainAndRegionalRoads: true, bilingual: true, emptySelectionFallsBackToAll: true, errors }, null, 2),
  );
  console.log('Cities pipeline UI: separate placement, all/subset stages, preserved neighbours, bilingual scope and All-cities fallback passed.');
} finally {
  await browser.close();
  await dev.server?.close();
}
