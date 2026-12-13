/** Browser regression for the reorganized workbench; uses no native generation service. */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { capturePage, launchV2Chrome } from './v2_browser_driver.mjs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
execFileSync(process.execPath, ['--import', './scripts/shaderModuleStubs.mjs', '--import', 'tsx', 'scripts/v2_workbench_layout_fixture.ts'], { cwd: new URL('..', import.meta.url), windowsHide: true });
const out = new URL('../out/workbench-layout/', import.meta.url);
await mkdir(out, { recursive: true });
const browser = await launchV2Chrome({ backend: 'default', viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
const errors = [];
try {
  const page = await capturePage(browser);
  page.setDefaultTimeout(60000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${process.env.MAGNA_V2_URL ?? 'http://127.0.0.1:5185'}/v2.html?empty&test=1&lang=fr`);
  await page.locator('#boot-splash').waitFor({ state: 'hidden' });
  await page.screenshot({ path: new URL('region.png', out).pathname.replace(/^\/(\w:)/, '$1') });
  assert.deepEqual(errors, [], 'page initializes without runtime errors');
  await page.locator('#family-tab-settlements').click();
  assert(await page.locator('#settlement-density').isVisible());
  assert.equal(await page.locator('#family-settlements > .chain-spine').count(), 0);
  assert.equal(await page.locator('#family-settlements .stage-row').evaluateAll(rows => rows.every(row => !!row.closest('.workbench-advanced'))), true);
  assert.equal(await page.locator('.toolbar-row').count(), 1);
  assert.equal(await page.locator('.toolbar-scene-row,.toolbar-map-row').count(), 0);
  const toolbar = await page.locator('.workbench-bar').boundingBox();
  assert(toolbar.height <= 60, 'one settings line below the identity line');
  // The regional population panel: one count per class (city … farmstead).
  assert.equal(await page.locator('#family-settlements .regional-counts [data-setting-path^="demography.counts."]').count(), 5);
  // Following the environment lists only the suited cultures; the full list has the five culture groups.
  await page.locator('#culture-environment').uncheck();
  assert.equal(await page.locator('[data-option=culture] optgroup').count(), 5);
  await page.locator('#culture-environment').check();
  // On this small map the settlement floor fixes the class counts; the density shows the regional estimate.
  const density = () => page.locator('#region-density').inputValue().then(Number);
  const before = await page.locator('#region-village').inputValue(),
    temperateDensity = await density();
  await page.locator('#settlement-density').fill('2');
  await page.locator('#settlement-density').dispatchEvent('input');
  const after = await page.locator('#region-village').inputValue();
  assert(Number(after) >= Number(before));
  assert(Math.abs((await density()) / temperateDensity - 2) < 0.01, 'the deployment slider scales the default density');
  // Back to the automatic density, so the climate below drives it.
  await page.locator('[data-demographic-field=density] .regional-reset').click();
  assert.equal(await density(), temperateDensity);
  await page.screenshot({ path: new URL('settlements.png', out).pathname.replace(/^\/(\w:)/, '$1') });
  await page.locator('#family-settlements > .advanced-open').click();
  assert(await page.locator('#family-settlements > .workbench-advanced').evaluate(el => el.matches(':popover-open')));
  assert(await page.locator('[data-setting-path="placement.edgeMargin"]').isVisible());
  await page.screenshot({ path: new URL('advanced.png', out).pathname.replace(/^\/(\w:)/, '$1') });
  await page.keyboard.press('Escape');
  await page.locator('#family-tab-region').click();
  await page.locator('[data-climate=desert]').click();
  await page.locator('[data-relief=mountains]').click();
  await page.locator('#family-tab-settlements').click();
  assert.equal(await page.locator('[data-option=culture]').inputValue(), 'persian');
  assert((await density()) < temperateDensity, 'a desert in the mountains is less densely settled');
  await page.locator('#culture-environment').uncheck();
  await page.locator('[data-option=culture]').selectOption('american-grid');
  await page.locator('#family-tab-region').click();
  await page.locator('[data-climate=temperate]').click();
  await page.locator('#family-tab-settlements').click();
  assert.equal(await page.locator('[data-option=culture]').inputValue(), 'american-grid', 'modern cultures keep the explicit user choice');
  await page.locator('#family-tab-cities').click();
  assert(await page.locator('#places-panel .inspector-mode').isVisible());
  // One scope choice (All cities / Selected city) stays in the Cities tab; the place itself is picked in the list on the right.
  assert(await page.locator('#family-cities > .family-city-scope #city-scope').isVisible());
  assert.equal(await page.locator('.family-place').count(), 0);
  assert.equal(await page.locator('#family-cities .stage-row').evaluateAll(rows => rows.every(row => !!row.closest('.workbench-advanced'))), true);
  assert.equal(await page.locator('#inspect-target option[value=settlement]').count(), 1);
  await page.screenshot({ path: new URL('cities.png', out).pathname.replace(/^\/(\w:)/, '$1') });
  await page.locator('#family-tab-map').click();
  assert.equal(await page.locator('#family-map .family-run').count(), 0);
  // Full generation stays offered from every tab, the editor included.
  assert(await page.locator('#run-chain').isVisible());
  assert(await page.locator('#family-map #header-menu').isVisible());
  assert.equal(await page.locator('#family-tab-map .chain-family-label').innerText(), 'Éditeur');
  await page.locator('#map-advanced-open').click();
  assert(await page.locator('.view-strip > .workbench-advanced').evaluate(el => el.matches(':popover-open')));
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.city-display-options button').count(), 6);
  await page.screenshot({ path: new URL('editor.png', out).pathname.replace(/^\/(\w:)/, '$1') });
  await page.locator('#import-open').click();
  const fixture = JSON.parse(await readFile(new URL('fixture.json', out), 'utf8'));
  const engineUrl = '/@fs/' + fileURLToPath(new URL('../src/v2/engine.ts', import.meta.url)).replaceAll('\\', '/');
  const fixtureText = await page.evaluate(
    async ({ fixture, engineUrl }) => {
      const { terrainCacheKey } = await import(engineUrl);
      fixture.world.stats['v2.terrainKey'] = terrainCacheKey(fixture.settings);
      return JSON.stringify(fixture);
    },
    { fixture, engineUrl },
  );
  await page.locator('#project-file').setInputFiles({ name: 'fixture.json', mimeType: 'application/json', buffer: Buffer.from(fixtureText) });
  await page.locator('#import-dialog').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('#app').getAttribute('aria-busy') === 'false');
  assert.equal(await page.locator('.toolbar-row .city-display-options').count(), 0);
  await page.locator('#map-advanced-open').click();
  assert(await page.locator('[data-render-pass=buildings] > .render-pass-options').isVisible());
  for (const mode of ['footprints', 'simple-volumes', 'detailed-volumes', 'ink', 'color', 'texture']) {
    await page.locator(`[data-city-display="${mode}"]`).click();
    assert.equal(await page.locator(`[data-city-display="${mode}"]`).getAttribute('aria-pressed'), 'true');
  }
  await page.keyboard.press('Escape');
  await page.locator('#family-tab-cities').click();
  assert.equal(await page.locator('[data-town]').count(), 2);
  assert.equal(await page.locator('[data-activity]').count(), 1);
  const listBounds = await page.locator('#places-panel').boundingBox(),
    mapBounds = await page.locator('#map').boundingBox();
  assert(listBounds.x > mapBounds.x + mapBounds.width / 2, 'all settlement choices are on the right');
  const firstChoice = await page.locator('[data-town=main]').boundingBox();
  assert(firstChoice.width > 180 && firstChoice.height < 80, 'settlement rows stay compact and their names remain readable');
  assert((await page.locator('[data-city-select=main]').boundingBox()).width <= 20);
  // The boxes are the generation scope (several places); the names open the one inspector, in the Editor.
  await page.locator('[data-city-select=main]').check();
  await page.locator('[data-city-select=village]').check();
  assert.equal(await page.locator('[data-city-select]:checked').count(), 2);
  assert.equal(await page.locator('#cities-select-all').getAttribute('aria-pressed'), 'false');
  await page.locator('[data-city-select=main]').uncheck();
  assert.equal(await page.locator('[data-city-select]:checked').count(), 1);
  assert(await page.locator('#family-cities > .family-general').isVisible());
  await page.locator('[data-town=main]').click();
  assert(await page.locator('#edit-buildings #local-culture').isVisible(), 'the place opens in the Editor inspector');
  assert.equal(await page.locator('#family-cities #inspector').count(), 0, 'the inspector never moves to the Cities tab');
  await page.locator('#family-tab-cities').click();
  assert.equal(await page.locator('[data-city-select=village]').isChecked(), true, 'opening a place keeps the cities ticked for generation');
  assert.equal(await page.locator('[data-city-select=main]').isChecked(), false);
  await page.locator('#cities-select-all').click();
  assert.equal(await page.locator('#cities-select-all').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('[data-city-select]:checked').count(), 0);
  await page.locator('#family-tab-map').click();
  assert.equal(await page.locator('#inspector').getAttribute('data-scope'), 'settlement', 'the generation scope leaves the inspected place open');
  await page.screenshot({ path: new URL('cities-selected.png', out).pathname.replace(/^\/(\w:)/, '$1') });
  assert.equal(await page.locator('[data-activity]').count(), 1, 'selecting a city does not duplicate isolated buildings');
  await page.locator('[data-editor-open=city]').click();
  await page.evaluate(() => window.__v2Test.setView({ cx: 500, cy: 500, scale: 0.7 }));
  const map = await page.locator('#map').boundingBox();
  const pick = async (target, x, y) => {
    await page.locator('#inspect-target').selectOption(target);
    await page.mouse.click(map.x + map.width / 2 + (x - 500) * 0.7, map.y + map.height / 2 + (y - 500) * 0.7);
  };
  const townCulture = await page.locator('#local-culture').inputValue();
  await pick('house', 275, 275);
  assert.equal(await page.locator('#inspector').getAttribute('data-scope'), 'house');
  // The house opens its building form (requested floors among its overrides).
  assert(await page.locator('#inspector [data-setting-path="overrides.floors"]').isVisible());
  assert.equal(await page.locator('#local-culture').count(), 0, 'a house opens without mounting the settlement form');
  await page.locator('#back-to-city').click();
  assert.equal(await page.locator('#inspector').getAttribute('data-scope'), 'settlement');
  assert(await page.locator('#local-culture').isVisible());
  assert.equal(await page.locator('#local-culture').inputValue(), townCulture);
  await pick('quarter', 220, 220);
  assert.equal(await page.locator('#inspector').getAttribute('data-scope'), 'quarter');
  assert(await page.locator('#subdivision-controls [data-setting-path=density]').isVisible());
  assert(await page.locator('#subdivision-controls [data-setting-path=zone]').isVisible());
  await pick('parcel', 250, 250);
  assert.equal(await page.locator('#inspector').getAttribute('data-scope'), 'parcel');
  assert.equal(await page.locator('#local-culture').count(), 0);
  // The lot's households and house model sit in its collapsed Advanced sections.
  const openAdvanced = () => page.locator('#subdivision-controls details').evaluateAll(sections => sections.forEach(section => (section.open = true)));
  await openAdvanced();
  assert(await page.locator('#subdivision-controls [data-setting-path=households]').isVisible());
  assert(await page.locator('#subdivision-controls [data-setting-path="houseConfig.recipe"]').isVisible());
  await page.screenshot({ path: new URL('parcel.png', out).pathname.replace(/^\/(\w:)/, '$1') });
  await pick('parcel', 350, 260);
  await openAdvanced();
  // Lot scopes do not load the building catalogue (only the city and a building do), so prepare a house model field.
  const floors = page.locator('#subdivision-controls [data-setting-path="houseConfig.overrides.floors"]');
  await floors.fill('3');
  await floors.dispatchEvent('change');
  await page.locator('#family-tab-settlements').click();
  // Moving keeps the built cities (they move with their place), so the tool opens without a reset warning.
  await page.locator('#move-towns').click();
  assert(await page.locator('#town-positions-apply').isVisible());
  const center = { x: map.x + map.width / 2 - 200 * 0.7, y: map.y + map.height / 2 - 200 * 0.7 };
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 50, center.y + 30);
  await page.mouse.up();
  assert.equal(await page.locator('#move-towns').getAttribute('aria-pressed'), 'true');
  await page.locator('#town-positions-cancel').click();
  assert.equal(await page.locator('#move-towns').getAttribute('aria-pressed'), 'false');
  assert.equal(await page.locator('#region-village').inputValue(), '3', 'explicit counts survive import and cancelled edits');
  await page.locator('#view3d').click();
  await page.locator('.toolbar-row > #world-bar').waitFor();
  const bar = await page.locator('#world-bar').boundingBox();
  assert(bar.y >= 38 && bar.y + bar.height <= toolbar.y + toolbar.height, '3D options live in the second header level');
  await page.screenshot({ path: new URL('3d.png', out).pathname.replace(/^\/(\w:)/, '$1') });
  await page.locator('#view3d').click();
  await page.locator('#move-towns').click();
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 50, center.y + 30);
  await page.mouse.up();
  await page.locator('#town-positions-apply').click();
  // Default preference "Ask": the roads prompt, "Don't ask again" unchecked; Yes reroutes the regional roads only.
  const roadsPrompt = page.locator('#town-move-roads-dialog');
  await roadsPrompt.waitFor({ state: 'visible' });
  assert.equal(await roadsPrompt.getByRole('checkbox').isChecked(), false);
  await roadsPrompt.locator('[data-choice="yes"]').click();
  await roadsPrompt.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('#app').getAttribute('aria-busy') === 'false', null, { timeout: 120000 });
  await page.locator('#export-open').click();
  await page.locator('#export-format').selectOption('project');
  const downloaded = page.waitForEvent('download');
  await page.locator('#export-go').click();
  const project = JSON.parse(await readFile(await (await downloaded).path(), 'utf8'));
  assert.equal(project.settings.urban.local.main.parcels.overrides.parcels['parcel-2'].houseConfig.overrides.floors, 3, 'lot house models can be prepared before house materialization');
  assert.equal(project.settings.appearance.textured, true);
  assert.equal(project.settings.appearance.composition.buildings.look, 'detailed-volumes');
  assert(project.world.urban?.buildings?.length > 0, 'moving a place keeps its built city');
  assert(project.world.urban.buildings[0].poly[0].x > 260, 'the built city moves with its place');
  assert.equal(project.world.stats['v2.regionBackend'], 'rust-wasm-cpu', 'UI regression leaves the native generation service alone');
  assert(project.world.roads.length > 0, 'regional streets are regenerated');
  const moved = project.world.settlements.find(place => place.key === 'main');
  assert(moved.center.x > 300 && moved.center.y > 300, 'the new position reaches the retained world');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: new URL('mobile.png', out).pathname.replace(/^\/(\w:)/, '$1') });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  await writeFile(new URL('report.json', out), JSON.stringify({ checks: 'passed', errors }, null, 2));
  console.log('Workbench layout browser checks passed.');
} finally {
  await browser.close();
}
