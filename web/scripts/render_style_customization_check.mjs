import { chooseWorkshopPreference } from './workbench_test_helpers.mjs';
/** Preset stars track actual overrides, including restoration and V2 recipe settings. */
import { capturePage, launchV2Chrome } from './v2_browser_driver.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const v2 = process.env.V2_CHECK_URL ?? 'http://127.0.0.1:5187/v2.html';
const output = resolve('out/render-style-customization');
await mkdir(output, { recursive: true });
const browser = await launchV2Chrome({ backend: 'default', viewport: { width: 1440, height: 1000 } });
const page = await capturePage(browser);
page.setDefaultTimeout(30000);
const report = { checks: [], errors: [] };
page.on('pageerror', error => report.errors.push(error.message));
await page.addInitScript(() => {
  window.__styleGenerationJobs = [];
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (...args) {
    if (['all', 'terrain', 'region', 'roads', 'town', 'towns'].includes(args[0]?.action)) window.__styleGenerationJobs.push(args[0].action);
    return post.apply(this, args);
  };
});
const reveal = selector =>
  page.locator(selector).evaluate(element => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) if (parent instanceof HTMLDetailsElement) parent.open = true;
  });
const star = async (selector, expected) => {
  await page.waitForFunction(
    ({ selector, expected }) => {
      const select = document.querySelector(selector);
      return select.options[select.selectedIndex]?.label.endsWith(' *') === expected;
    },
    { selector, expected },
    { timeout: 5000 },
  );
  const selected = await page.locator(selector).evaluate(select => ({ value: select.value, text: select.options[select.selectedIndex].text, label: select.options[select.selectedIndex].label }));
  assert.equal(selected.text.endsWith('*'), false);
  assert(!selected.value.includes('*'));
};
try {
  await page.goto(`${v2}?ui=full&empty&lang=en`);
  await page.locator('#render-settings').waitFor();
  await star('#map-style', false);
  await page.locator('#map-style').selectOption('atlas');
  await star('#map-style', false);
  const azimuth = '[data-setting-path="appearance.composition.effects.lighting.azimuth"]';
  await reveal(azimuth);
  await page.locator(azimuth).fill('90');
  await star('#map-style', true);
  await star('[data-setting-path="appearance.terrainStyle"]', true);
  await star('#export-style', true);
  await chooseWorkshopPreference(page, 'language', 'fr');
  await star('#map-style', true);
  await page.locator('#map-style').selectOption('parchment');
  await star('#map-style', true);
  await reveal(azimuth);
  await page.locator(azimuth).fill('315');
  await page.locator(azimuth).blur();
  await star('#map-style', false);
  const road = '[data-render-color="road"]';
  await reveal(road);
  await page.locator(road).fill('#ab1234');
  await star('#map-style', true);
  await page.locator('[data-color-key="road"] button').click();
  await star('#map-style', false);
  const water = '[data-setting-path="appearance.terrainLayers.water"]';
  await reveal(water);
  await page.locator(water).uncheck();
  await star('#map-style', true);
  await page.screenshot({ path: resolve(output, 'v2-customized.png') });
  await page.locator(water).check();
  await star('#map-style', false);
  assert.deepEqual(await page.evaluate(() => window.__styleGenerationJobs), []);
  report.checks.push('V2: preset unchanged, lighting/colour/layer stars, exact reset, language and style changes, raw ids retained');

  console.log('V2 settings checks passed');
} finally {
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
