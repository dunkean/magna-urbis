// Run with the V2 server and out/v2-editing/fixture.json from v2_editing_fixture.ts.
import assert from 'node:assert/strict';
import { capturePage, launchV2Chrome, requireCaptureGpu } from './v2_browser_driver.mjs';

const browser = await launchV2Chrome({ freshProfile: true, viewport: { width: 1440, height: 900 } });
const page = await capturePage(browser);
const errors = [];
page.on('pageerror', error => errors.push(error.message));

try {
  await requireCaptureGpu(page);
  await page.goto(`${process.env.MAGNA_V2_URL ?? 'http://127.0.0.1:4174'}/v2.html?empty&test=1&lang=en`);
  const editorTab = page.locator('#family-tab-map');
  const category = key => page.locator(`[data-editor-open="${key}"]`);
  const drawRoad = page.locator('[data-network-quick="draw"]');
  const editRoad = page.locator('[data-network-quick="roads"]');
  const editRiver = page.locator('#rivers-open');
  const access = page.locator('#editor-network-access');
  const recover = page.locator('#editor-network-recover');
  await editorTab.click();
  await access.getByText('Create or open a map to edit roads and rivers.').waitFor();
  assert(await drawRoad.isDisabled());
  for (const key of ['selection', 'city', 'paths', 'water', 'walls', 'zones', 'names']) {
    const button = category(key);
    assert(await button.isVisible(), key);
    assert((await button.innerText()).trim(), key);
    assert(await button.getAttribute('data-editor-icon'), key);
  }

  await page.locator('#import-open').click();
  await page.locator('#project-file').setInputFiles('out/v2-editing/fixture.json');
  await page.locator('#import-dialog').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => window.__v2Test?.world()?.roads?.length === 1 && document.querySelector('#app')?.getAttribute('aria-busy') === 'false');
  await editorTab.click();
  await category('paths').press('Enter');
  assert.equal(await category('paths').getAttribute('aria-expanded'), 'true');
  await drawRoad.click();
  assert.equal(await drawRoad.getAttribute('aria-pressed'), 'true');
  assert.equal(await editRoad.getAttribute('aria-pressed'), 'false');
  const map = await page.locator('#map').boundingBox();
  assert(map);
  await page.mouse.click(map.x + map.width * 0.4, map.y + map.height * 0.5);
  await page.mouse.click(map.x + map.width * 0.55, map.y + map.height * 0.5);
  await editRiver.press('Enter');
  assert.equal(await drawRoad.getAttribute('aria-pressed'), 'false');
  assert.equal(await editRiver.getAttribute('aria-pressed'), 'true');
  assert.equal(await category('water').getAttribute('aria-expanded'), 'true');
  assert.equal(await page.locator('#inspect-mode').isChecked(), false);
  assert.equal(await page.locator('.v2-network-overlay:not([hidden])').count(), 1);
  assert(await page.locator('[data-network-tool="riverDraw"]').isVisible());
  assert(await page.locator('[data-network-tool="addRiver"]').isVisible());
  assert.equal(await page.evaluate(() => window.__v2Test.world().roads.length), 1, 'switching tools discards an unfinished trace');
  await page.locator('#edit-done').click();
  assert.equal(await page.locator('.v2-network-overlay:not([hidden])').count(), 0);

  const tilted = await page.evaluate(async () => {
    const test = window.__v2Test;
    test.setView({ ...test.getView(), pitch: 0.65, yaw: 0.2 });
    await test.settled();
    return test.getView();
  });
  assert(tilted.pitch > 0, 'test map supports the tilted view');
  // The tilted view keeps the tools: starting one brings the camera down over the same spot.
  assert(await access.isHidden());
  assert(await editRoad.isEnabled());
  await editRoad.click();
  await page.waitForFunction(() => !window.__v2Test.getView().pitch && !window.__v2Test.getView().yaw);
  assert.equal(await editRoad.getAttribute('aria-pressed'), 'true');
  const flat = await page.evaluate(() => window.__v2Test.getView());
  assert.deepEqual([flat.cx, flat.cy, flat.scale], [tilted.cx, tilted.cy, tilted.scale]);
  await page.locator('#edit-done').click();

  await page.evaluate(() => window.__v2Test.runStage('relief-source'));
  await access.getByText('Close the terrain preview to edit roads or rivers.').waitFor();
  assert(await editRiver.isDisabled());
  await recover.click();
  await access.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.__v2Test.world().roads.length), 1, 'closing the preview restores the imported map');
  assert(await editRiver.isEnabled());

  await page.setViewportSize({ width: 390, height: 844 });
  const workshop = page.locator('#mobile-toggle');
  if ((await workshop.getAttribute('aria-expanded')) !== 'true') await workshop.click();
  assert.equal(await workshop.getAttribute('aria-expanded'), 'true');
  if ((await editorTab.getAttribute('aria-selected')) !== 'true') await editorTab.click();
  await category('water').click();
  const source = page.locator('[data-network-tool="addRiver"]');
  const bounds = await source.boundingBox();
  assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 391);
  await editRiver.click();
  await page.locator('#workshop-close').click();
  await page.locator('#editor-network-exit').click();
  assert.equal(await page.locator('.v2-network-overlay:not([hidden])').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Network tools verified in the V2 editor: accessible categories, exclusive map modes, preview recovery, tools from the tilted view, phone controls.');
} finally {
  await browser.close();
}
