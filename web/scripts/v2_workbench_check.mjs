/** Real workshop controls: direct scene persistence, editing exclusivity, engine evidence and responsive chrome. */
import { capturePage, captureProfile, launchV2Chrome, openV2 } from './v2_browser_driver.mjs';
import { editFailure, editScreenshot, openEditingCategory } from './v2_editing_qa_helpers.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chooseWorkshopPreference } from './workbench_test_helpers.mjs';
const base = process.env.MAGNA_V2_URL ?? 'http://127.0.0.1:5174';
const out = new URL('../out/workbench/', import.meta.url);
await mkdir(out, { recursive: true });
const browser = await launchV2Chrome({ backend: 'default', viewport: { width: 1440, height: 960 }, acceptDownloads: true });
const errors = [];
let page;
try {
  page = await capturePage(browser);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => sessionStorage.setItem('magna-browser-advice-closed', '1'));
  await openV2(page, base, { lang: 'fr' });
  await page.evaluate(() => window.__v2Test.editTrace.enable());
  await page.locator('#boot-splash').waitFor({ state: 'hidden' });
  const input = async (selector, value) => {
    const control = page.locator(selector);
    if ((await control.getAttribute('type')) === 'range') {
      await control.evaluate((element, next) => {
        element.value = next;
        element.dispatchEvent(new Event('input', { bubbles: true }));
      }, value);
    } else await control.fill(value);
    await control.dispatchEvent('change');
  };
  const exported = async (format = 'recipe') => {
    await page.locator('#export-open').click();
    await page.locator('#export-format').selectOption(format);
    const pending = page.waitForEvent('download');
    await page.locator('#export-go').click();
    const download = await pending;
    return JSON.parse(await readFile(await download.path(), 'utf8'));
  };
  const imported = async recipe => {
    await page.locator('#import-open').click();
    // A saved project can exceed Playwright's 50 MB in-memory buffer limit: go through a file.
    const file = fileURLToPath(new URL('workbench.recipe.json', out));
    await writeFile(file, JSON.stringify(recipe));
    await page.locator('#project-file').setInputFiles(file);
    await page.locator('#import-dialog').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelector('#app').getAttribute('aria-busy') === 'false');
  };
  assert.equal(await page.locator('#scene-season').getAttribute('max'), '11');
  await page.locator('#scene-season').focus();
  await page.keyboard.press('Home');
  for (let step = 0; step < 12; step++) {
    assert.equal(await page.locator('#scene-season').inputValue(), String(step));
    assert.match(await page.locator('#scene-season-value').innerText(), [/Hiver/, /Printemps/, /Été/, /Automne/][Math.floor(step / 3)]);
    if (step < 11) await page.keyboard.press('ArrowRight');
  }
  await page.locator('[data-season="1"]').click();
  await page.locator('#scene-night').click();
  await input('#scene-elevation', '30');
  await input('#scene-strength', '1.5');
  const compass = page.locator('.scene-compass');
  const compassBox = await compass.boundingBox();
  await page.mouse.click(compassBox.x + compassBox.width - 4, compassBox.y + compassBox.height / 2);
  assert.equal(await compass.getAttribute('aria-valuenow'), '90');
  await compass.focus();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowRight');
  assert.equal(await compass.getAttribute('aria-valuenow'), '0');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await compass.getAttribute('aria-valuenow'), '359');
  await page.keyboard.press('Home');
  await page.keyboard.press('PageUp');
  assert.equal(await compass.getAttribute('aria-valuenow'), '15');
  assert.equal(await page.locator('#scene-night').getAttribute('aria-pressed'), 'true');
  await page.locator('#map-style').selectOption('atlas');
  const recipe = await exported();
  assert.equal(recipe.settings.scene, undefined);
  assert.equal(recipe.settings.appearance.composition.effects.season, 0);
  assert.equal(recipe.settings.appearance.composition.effects.ambience, 'night');
  assert.deepEqual(recipe.settings.appearance.composition.effects.lighting, { enabled: true, azimuth: 15, elevation: 30, strength: 1.5, exaggeration: 2 });
  recipe.settings.runtime = { backend: 'typescript', compute: 'cpu', source: 'procedural' };
  recipe.settings.extent = 2400;
  recipe.settings.settlementCount = 2;
  recipe.settings.options.population = 200;
  recipe.settings.options.seed = 'workbench-ui-review';
  recipe.settings.options.relief = 'flat';
  await imported(recipe);
  assert.equal(await page.locator('#scene-season').inputValue(), '1');
  assert.equal(await page.locator('#scene-elevation').inputValue(), '30');
  assert.equal(await page.locator('#scene-strength').inputValue(), '1.5');
  await page.locator('#scene-day').click();
  await page.locator('#run-chain').click();
  // aria-busy is still false right after the click: wait for a generated world, then for idle.
  await page.waitForFunction(() => !!window.__v2Test?.world?.() && document.querySelector('#app').getAttribute('aria-busy') === 'false', null, { timeout: 180000 });
  assert(!/Échec/.test(await page.locator('#job-log').innerText()), await page.locator('#job-log').innerText());
  assert.equal(await page.locator('#labels-open').isEnabled(), true);
  await editScreenshot(page, fileURLToPath(new URL('01-workshop.png', out)));
  // The editor dock lives in the Edit tab (wave 3), which hides "Select on map": City content turns selection on.
  await page.locator('#family-tab-map').click();
  assert.equal(await page.locator('#editor-dock').isVisible(), true);
  await page.locator('[data-editor-open="city"]').click();
  assert.equal(await page.locator('#inspect-mode').isChecked(), true);
  assert.equal(await page.locator('#edit-buildings').isVisible(), true);
  await openEditingCategory(page, 'paths');
  await page.locator('[data-network-quick="roads"]').click();
  assert.equal(await page.locator('#inspect-mode').isChecked(), false);
  assert.equal(await page.locator('#edit-roads').isVisible(), true);
  await openEditingCategory(page, 'water');
  await page.locator('#rivers-open').click();
  assert.equal(await page.locator('[data-network-quick="roads"]').getAttribute('aria-pressed'), 'false');
  assert.equal(await page.locator('#edit-rivers').isVisible(), true);
  await page.locator('#labels-open').click();
  assert.equal(await page.locator('#rivers-open').getAttribute('aria-pressed'), 'false');
  assert.equal(await page.locator('#edit-labels').isVisible(), true);
  await editScreenshot(page, fileURLToPath(new URL('02-editing.png', out)));
  await page.locator('#editor-close').click();
  // The remaining steps (preferences, project round trip) are not phone-specific.
  await page.setViewportSize({ width: 1440, height: 900 });
  // Closing collapses the active category and leaves the expected commands available.
  assert.equal(await page.locator('#edit-labels').isVisible(), false);
  assert.equal(await page.locator('[data-editor-open][aria-expanded="true"]').count(), 0);
  await page.locator('[data-editor-open="city"]').click();
  assert.equal(await page.locator('#inspect-mode').isChecked(), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#inspect-mode').isChecked(), false);
  await page.locator('#hardware-open').click();
  // The web profile offers Automatic / WebGPU / CPU (Rust engine choices are for the local profile).
  await page.locator('#exec-engine').selectOption('cpu');
  await page.waitForFunction(() => document.querySelector('[data-process="Terrain generation"]').textContent.includes('Rust'));
  const relief = await page.locator('[data-process="Terrain generation"]').innerText();
  // Configured route, then the evidence retained from the generated world (the compute that actually ran).
  const [, configured, actual] = relief.split('\t');
  assert.match(configured, /Rust/);
  assert(actual && !/enregistr|recorded|—/i.test(actual), relief);
  await editScreenshot(page, fileURLToPath(new URL('03-engines.png', out)));
  await page.locator('#hardware-dialog [data-close]').first().click();
  // The top-bar Illustrate button was withdrawn from the V2 on 2026-11-17 (illustration.ts): nothing to open here.
  assert.equal(await page.locator('.illustration-trigger').isVisible(), false);
  for (const width of [1024, 768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await editScreenshot(page, fileURLToPath(new URL(`05-width-${width}.png`, out)));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Page overflows at ${width}px`);
    // On phones the scene controls live under the Display button: only the visible ones must fit.
    for (const selector of ['#scene-season', '.scene-compass', '#scene-elevation', '#scene-strength', '#scene-day', '#scene-night', '#import-open', '#export-open', '#hardware-open']) {
      if (width <= 720 && !(await page.locator(selector).isVisible())) continue;
      const box = await page.locator(selector).boundingBox();
      assert(box && box.x >= 0 && box.x + box.width <= width + 1, `${selector} clipped at ${width}px: ${JSON.stringify(box)}`);
    }
  }
  // On phones the Names button is reached through the folded workshop.
  if (!(await page.locator('#labels-open').isVisible())) await page.locator('#mobile-toggle').click();
  await page.locator('#labels-open').click();
  const dock = await page.locator('#editor-dock').boundingBox();
  assert(dock && dock.x >= 0 && dock.x + dock.width <= 391);
  await editScreenshot(page, fileURLToPath(new URL('06-mobile-editing.png', out)));
  await page.locator('#editor-close').click();
  // The remaining steps (preferences, project round trip) are not phone-specific.
  await page.setViewportSize({ width: 1440, height: 900 });
  await chooseWorkshopPreference(page, 'language', 'en');
  await chooseWorkshopPreference(page, 'units', 'ft');
  assert.equal(await page.locator('#units-select').inputValue(), 'ft');
  await chooseWorkshopPreference(page, 'units', 'm');
  assert.equal(await page.locator('#scene-controls label').first().innerText(), 'Season');
  const saved = await exported('project');
  delete saved.settings.scene;
  delete saved.settings.appearance.composition;
  await imported(saved);
  assert.equal(await page.locator('#scene-season').inputValue(), '7');
  assert.equal(await page.locator('#scene-elevation').inputValue(), '45');
  assert.equal(await page.locator('#scene-strength').inputValue(), '1');
  assert.deepEqual(errors, []);
  await writeFile(new URL('report.json', out), JSON.stringify({ ok: true, browser: captureProfile(browser), errors }, null, 2));
  console.log('Workbench verified: 12 seasonal steps, generated icons, day/night, light direction with pointer and keyboard, height, shading, presets, project round trip, generation, exclusive tools, engine evidence, French/English, 1440/1024/768/390px.');
} catch (error) {
  console.error({ errors, editor: page && (await editFailure(page).catch(() => null)) });
  throw error;
} finally {
  await browser.close();
}
