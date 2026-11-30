/** V2 panel: real inputs, persistence, disabled tokens and responsive bounds. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const v2 = process.env.V2_CHECK_URL ?? 'http://127.0.0.1:5187/v2.html';
const output = resolve('out/render-settings-panel');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const report = { checks: [], errors: [] };
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.setDefaultTimeout(30000);
page.on('pageerror', error => report.errors.push(error.message));
await page.addInitScript(() => {
  window.__renderJobs = [];
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (...args) {
    if (args[0]?.action) window.__renderJobs.push(args[0].action);
    return post.apply(this, args);
  };
});
const reveal = async selector =>
  page.locator(selector).evaluate(element => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) if (parent instanceof HTMLDetailsElement) parent.open = true;
  });
const color = key => `[data-render-color="${key}"]`;
try {
  await page.goto(`${v2}?empty&lang=fr`);
  await page.locator('#render-settings').waitFor();
  assert.deepEqual(await page.locator('#render-settings [data-render-section]').evaluateAll(elements => elements.map(element => element.dataset.renderSection)), [
    'ground',
    'relief',
    'diagnostics',
    'vegetation',
    'landuse',
    'water',
    'roads',
    'buildings',
    'ambience',
    'text',
    'general',
  ]);
  await reveal(color('road'));
  await page.locator(color('road')).fill('#ca1256');
  await page.locator('[data-setting-path="appearance.terrainStyle"]').selectOption('render-v2');
  await page.waitForTimeout(300);
  assert.equal(await page.locator(color('groundLow')).isDisabled(), true);
  assert.equal(await page.locator(color('waterDeep')).isDisabled(), true);
  assert.equal(await page.locator(color('contour')).isDisabled(), false);
  await page.locator('[data-setting-path="appearance.terrainStyle"]').selectOption('atlas');
  assert.equal(await page.locator(color('road')).inputValue(), '#ca1256');
  await reveal(color('road'));
  await page.screenshot({ path: resolve(output, 'v2-desktop.png') });
  await page.locator('[data-color-key="road"] button').click();
  assert.equal(await page.locator('[data-color-key="road"] button').isDisabled(), true);
  await page.setViewportSize({ width: 390, height: 844 });
  await reveal(color('contour'));
  const bounds = await page.locator('.render-settings-popup').boundingBox();
  assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y + bounds.height <= 844, JSON.stringify(bounds));
  await page.screenshot({ path: resolve(output, 'v2-mobile.png') });
  assert.deepEqual(await page.evaluate(() => window.__renderJobs), []);
  report.checks.push('V2: eleven sections, retained colours, material compatibility, reset, mobile bounds, no generation');

  await page.setViewportSize({ width: 1440, height: 1000 });
  console.log("V2 settings checks passed");
} finally {
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
