import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { launchV2Chrome, capturePage, captureProfile, settleV2 } from './v2_browser_driver.mjs';

const base = process.env.V2_BASE ?? 'http://127.0.0.1:5303';
const dir = 'out/atelier/pilot-v4/';
await mkdir(dir, { recursive: true });
const browser = await launchV2Chrome({ profileWorker: 'atelier-sheets', backend: 'default', freshProfile: true, viewport: { width: 1540, height: 1040 } });
try {
  const page = await capturePage(browser);
  console.log(captureProfile(browser).renderer);
  const errors = [];
  page.on('pageerror', e => {
    errors.push(String(e));
    console.error(e.stack);
  });
  page.setDefaultTimeout(15000);
  const target = base + '/v2.html?atelier=1&plans=1&lang=fr&test=1&planches=1';
  const picture = page.locator('.picture');
  const menus = page.locator('header select');
  async function check(n, label) {
    await page.waitForFunction(count => document.querySelectorAll('article').length === count && !document.querySelector('.loading'), n, { timeout: 85000 });
    const result = await page.evaluate(() => ({
      line: document.querySelector('.summary').textContent,
      failures: [...document.querySelectorAll('.failed')].map(e => [e.dataset.role, e.dataset.seed, e.innerText]),
      error: document.querySelector('.sheet-error').textContent,
      seeds: [...document.querySelectorAll('article')].map(e => e.dataset.seed),
      variants: new Set([...document.querySelectorAll('.picture:enabled canvas')].map(c => c.toDataURL())).size,
      blank: [...document.querySelectorAll('.picture:enabled canvas')].some(
        c =>
          !c
            .getContext('2d')
            .getImageData(0, 0, c.width, c.height)
            .data.some(n => n > 0),
      ),
    }));
    console.log(label, JSON.stringify(result));
    await page.screenshot({ path: dir + label + '.png', fullPage: true });
    assert.equal(result.error, '');
    assert.equal(result.blank, false);
    assert(result.variants >= 3);
    assert.deepEqual(result.seeds.slice(0, 5), ['631', '1763', '3251', '4789', '7919']);
  }
  await page.goto(target);
  await check(15, 'planches9');
  await page.pdf({ path: dir + 'planches9.pdf', format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true });
  // No resampling. A rejected plan must show the exact exterior, the
  // diagnostic and a way to flag the issue, never a false approval.
  for (const tile of await page.locator('.failed').all()) {
    assert(await tile.locator('.message').innerText());
    assert(await tile.locator('footer button').first().isDisabled());
    assert(await tile.locator('footer button').last().isEnabled());
    assert(
      await tile.locator('canvas').evaluate(c =>
        c
          .getContext('2d')
          .getImageData(0, 0, c.width, c.height)
          .data.some(n => n > 0),
      ),
    );
  }
  // Print the same three roles with the exact same seeds before test votes.
  if (process.env.ATELIER_SHEET_SAMPLES === '1') {
    for (const culture of ['medina', 'hanseatic', 'barbarian-norse', 'persian']) {
      await menus.nth(0).selectOption(culture);
      await check(15, 'planches9-' + culture + '-55');
      await page.pdf({ path: dir + 'planches9-' + culture + '-55.pdf', format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true });
    }
    await menus.nth(0).selectOption('european-organic');
    await check(15, 'planches9-replay');
  }
  const first = page.locator('article').first();
  await first.locator('footer button').last().click();
  await first.locator('input').fill('Entrée');
  await page.locator('aside button').first().click();
  assert.equal(await page.locator('[data-status="ok"]').count(), 4);
  const download = page.waitForEvent('download');
  await page.getByText('Exporter les avis').click();
  const path = dir + 'avis9.json';
  await (await download).saveAs(path);
  const saved = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(saved.reviews.length, 5);
  assert.equal(saved.reviews.find(r => r.status === 'fix').comment, 'Entrée');
  await menus.nth(2).selectOption('fix');
  await check(5, 'planches9-fix');
  await page.reload();
  await check(5, 'planches9-reload');
  assert.equal(await first.locator('input').inputValue(), 'Entrée');
  await menus.nth(3).selectOption('cut');
  await check(5, 'planches9-cut');
  await menus.nth(2).selectOption('all');
  await page.locator('input[type=search]').fill('commerce.caravanserai');
  await menus.nth(0).selectOption('medina');
  await menus.nth(1).selectOption('85');
  await menus.nth(3).selectOption('outside');
  await check(5, 'planches9-medina');
  assert.equal(await page.locator('[data-status="fix"]').count(), 0);
  await page.locator('input[type=search]').fill('');
  await page.locator('nav button').last().click();
  await check(15, 'planches9-page2');
  await page.locator('input[type=search]').fill('commerce.caravanserai');
  await check(5, 'planches9-open');
  const pending = page.waitForEvent('popup');
  await picture.first().click();
  const popup = await pending;
  await page.close();
  await popup.waitForFunction(() => window.__v2Test?.atelier);
  await settleV2(popup);
  const { design } = await popup.evaluate(() => window.__v2Test.atelier());
  assert.equal(design.role, 'commerce.caravanserai');
  assert.equal(design.culture, 'medina');
  assert.equal(design.lot.wealth, 0.85);
  assert.equal(design.seed, 631);
  assert(design.levels[0].layout.rooms.length);
  assert.deepEqual(errors, []);
  await popup.screenshot({ path: dir + 'planches9-editor.png' });
  console.log('Sheets OK');
} finally {
  await browser.close();
}
