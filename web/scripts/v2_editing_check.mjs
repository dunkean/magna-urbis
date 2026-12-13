import { chooseWorkshopPreference } from './workbench_test_helpers.mjs';
import { capturePage, captureProfile, launchV2Chrome, openV2, settleV2 } from './v2_browser_driver.mjs';
import { editFailure, editScreenshot, generateEditingFixture, openEditingCategory } from './v2_editing_qa_helpers.mjs';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

const out = 'out/v2-editing';
const fixture = generateEditingFixture(`${out}/fixture.json`);
const browser = await launchV2Chrome({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
const page = await capturePage(browser);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const reveal = selector =>
  page.locator(selector).evaluate(element => {
    for (let p = element.parentElement; p; p = p.parentElement) {
      if (p.tagName === 'DETAILS') p.open = true;
      if (p.classList.contains('stage-body') && p.hidden) document.querySelector(`[aria-controls="${p.id}"]`)?.click();
    }
  });
try {
  await openV2(page, process.env.MAGNA_V2_URL ?? 'http://127.0.0.1:5174');
  await page.evaluate(() => window.__v2Test.editTrace.enable());
  await page.locator('#labels-open').waitFor({ state: 'attached' });
  await reveal('#import-open');
  await page.locator('#import-open').click();
  await page.locator('#project-file').setInputFiles(fixture);
  await page.locator('#import-dialog').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('#app').getAttribute('aria-busy') === 'false');
  await settleV2(page);
  await page.locator('#family-tab-map').click();
  const map = await page.locator('#map').boundingBox();
  const { cx, cy, scale } = await page.evaluate(() => window.__v2Test.getView());
  const point = (x, y) => ({ x: map.x + map.width / 2 + (x - cx) * scale, y: map.y + map.height / 2 + (y - cy) * scale });
  await openEditingCategory(page, 'water');
  assert(await page.locator('[data-network-tool=riverDraw]').isVisible(), 'The free trace command is visible in Water');
  assert(await page.locator('[data-network-tool=addRiver]').isVisible(), 'The source command is visible in Water');
  await page.locator('[data-network-tool=rivers]').click();
  await page.mouse.click(point(500, 400).x, point(500, 400).y);
  const metricsBeforeDeletion = await page.locator('#map-metrics').textContent();
  await page.getByRole('button', { name: 'Delete river and tributaries', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#map-metrics').textContent.startsWith('1 '));
  await page.getByRole('button', { name: 'Undo river edit', exact: true }).click();
  await page.waitForFunction(expected => document.querySelector('#map-metrics').textContent === expected, metricsBeforeDeletion);
  await page.getByRole('button', { name: 'Redo river edit', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#map-metrics').textContent.startsWith('1 '));
  await page.locator('#family-tab-map').click();
  await openEditingCategory(page, 'paths');
  await page.locator('[data-network-quick=roads]').click();
  await page.mouse.click(point(300, 600).x, point(300, 600).y);
  await page.getByRole('button', { name: 'Delete road', exact: true }).click();
  await page.waitForTimeout(350);
  await page.locator('[data-network-quick=draw]').click();
  // The road session bar covers the lower-left corner of the map: draw clear of it.
  await page.mouse.click(point(350, 700).x, point(350, 700).y);
  await page.mouse.click(point(750, 700).x, point(750, 700).y);
  await page.getByRole('button', { name: 'Finish road', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.v2-network-overlay:not([hidden]) [data-role=vertex]').length >= 2, null, { timeout: 90000 });
  const handle = page.locator('.v2-network-overlay:not([hidden]) [data-role=vertex]').first();
  const h = await handle.boundingBox();
  assert(h);
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + h.width / 2 + 25, h.y + h.height / 2 - 35, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(350);
  await editScreenshot(page, `${out}/roads.png`);
  await page.locator('#labels-open').click();
  const labels = page.locator('.map-label-editor');
  // A new label is placed by one click on the map, then typed in place.
  await labels.getByRole('button', { name: '+ Add a label', exact: true }).click();
  await page.mouse.click(point(320, 270).x, point(320, 270).y);
  const text = labels.getByRole('textbox', { name: 'Label text', exact: true });
  await text.fill('North watch');
  await text.dispatchEvent('change');
  await page.waitForTimeout(350);
  const style = labels.locator('.map-label-card .map-label-style');
  await style.locator('summary').click();
  await style.getByRole('checkbox', { name: 'Custom colour' }).check();
  const color = style.locator('input[type=color]');
  await color.fill('#aa3322');
  await color.dispatchEvent('change');
  await page.waitForTimeout(350);
  assert((await page.locator('.map-label-marker:not([hidden])').count()) === 1, 'the selected label is marked on the map');
  const visibility = labels.getByRole('group', { name: 'Name visibility', exact: true });
  for (const name of ['Hide', 'Always show', 'Auto']) {
    const option = visibility.getByRole('button', { name, exact: true });
    await option.click();
    assert.equal(await option.getAttribute('aria-pressed'), 'true', `The label reports ${name} after the click`);
    await settleV2(page);
  }
  await reveal('#expert-open');
  await page.locator('#expert-open').click();
  const settings = JSON.parse(await page.locator('#expert-json').inputValue());
  const entry = Object.values(settings.naming.labels).find(e => e.text === 'North watch');
  assert(entry);
  assert(Math.hypot(entry.anchor.x - 320, entry.anchor.y - 270) < 3, 'placed where clicked');
  assert.equal(entry.style.color, '#aa3322');
  await page.locator('[data-close="expert-dialog"]').first().click();
  await reveal('#export-open');
  await page.locator('#export-open').click();
  await page.locator('#export-format').selectOption('project');
  const downloaded = page.waitForEvent('download');
  await page.locator('#export-go').click();
  const download = await downloaded;
  const saved = JSON.parse(await readFile(await download.path(), 'utf8'));
  assert.deepEqual(
    saved.world.terrain.rivers.map(r => r.id),
    [3],
  );
  assert.equal(saved.world.roads.length, 1);
  assert.equal(saved.world.names.town, 'Editor fixture');
  assert(saved.world.names.entries.some(e => e.text === 'North watch'));
  if (await page.locator('#export-dialog').isVisible()) await page.locator('[data-close="export-dialog"]').first().click();
  await chooseWorkshopPreference(page, 'language', 'fr');
  assert.equal((await page.locator('#labels-open').innerText()).trim(), 'Noms et repères');
  assert.equal((await page.locator('#editor-title').innerText()).trim(), 'Noms et étiquettes');
  await editScreenshot(page, `${out}/labels.png`);
  assert.deepEqual(errors, []);
  await writeFile(`${out}/report.json`, JSON.stringify({ labels: true, browser: captureProfile(browser), errors }, null, 2));
  console.log('V2 editing browser check passed');
} catch (error) {
  console.error('Editing diagnostics:', await editFailure(page).catch(() => null), errors);
  await editScreenshot(page, `${out}/failure.png`, 5000).catch(() => {});
  throw error;
} finally {
  await browser.close();
}
