// From web/, point V2_BASE at a built preview and run node scripts/v2_fmg_growth_check.mjs.
// Start below the destination without a saved final plan. Use both input methods.
import assert from 'node:assert/strict';
import { capturePage, launchV2Chrome, openV2, require4090, settleV2, V2_BASE } from './v2_browser_driver.mjs';

const browser = await launchV2Chrome({ gpu: true, backend: 'd3d11', freshProfile: true, viewport: { width: 1600, height: 1000 } });
try {
  const page = await capturePage(browser);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await openV2(page, V2_BASE, { profile: 'web', lang: 'en' });
  console.log(await require4090(page));
  await page.addInitScript(() => {
    if (!location.pathname.endsWith('/v2.html')) return;
    const url = new URL(location.href);
    url.searchParams.set('test', '1');
    url.searchParams.set('profile', 'web');
    history.replaceState(null, '', url);
  });
  await page.goto(V2_BASE + '/embed.html?lang=en&seed=12340007&name=Brackenford&cultureBase=English&coast=0&river=0&populationFrom=200&populationTarget=20000&population=2000', { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/v2\.html/);
  await page.waitForFunction(() => window.__v2Test?.ready, undefined, { timeout: 100000 });
  console.log(await require4090(page));
  await page.waitForFunction(() => window.__v2Test.world()?.urban && document.querySelector('#app')?.getAttribute('aria-busy') === 'false', undefined, { timeout: 180000 });
  await settleV2(page);
  const read = () =>
    page.evaluate(() => {
      const world = window.__v2Test.world();
      const { growthSource, layouts } = world.debug.v2RustCities.main;
      return {
        population: world.settlements.find(s => s.key === 'main').population,
        programme: layouts[0].programme.population,
        streets: layouts[0].streets.length,
        origin: growthSource.from,
        digest: growthSource.digest,
      };
    });
  const initial = await read();
  assert.equal(initial.population, 2000);
  assert.equal(initial.origin, 200);
  assert.ok(initial.digest);
  await page.locator('#family-tab-cities').click();
  await page.locator('[data-town=main]').first().click();
  await page.locator('#inspector [data-town-timeline=main]').click();
  const slider = page.locator('#town-history-slider');
  await slider.fill('20000');
  await page.locator('#town-history-preview[data-population="20000"][data-kind="plan"]').waitFor({ timeout: 90000 });
  assert.deepEqual(await read(), initial, 'Preparing the final preview must leave the applied town untouched');
  let previous = initial;
  for (const n of [17000, 6000, 2000]) {
    await (n === 2000 ? page.locator('#town-history-value') : slider).fill(String(n));
    await page.locator('#town-history-preview').waitFor({ state: 'visible' });
    await page.locator('#town-history-apply').click();
    await page.waitForFunction(() => document.querySelector('#app')?.getAttribute('aria-busy') === 'false' && !document.querySelector('#town-history-slider')?.disabled, undefined, { timeout: 180000 });
    await settleV2(page);
    const current = await read();
    console.log(n, current.streets, 'streets');
    assert.equal(current.population, n);
    assert.equal(current.programme, n);
    assert.equal(current.digest, initial.digest);
    assert.notEqual(current.streets, previous.streets);
    assert.equal(await slider.getAttribute('max'), '20000');
    assert.equal(await page.locator('.town-timeline [aria-current=step]').getAttribute('data-population'), String(n));
    assert.equal((await page.locator('#town-history-current').innerText()).replace(/\D/g, ''), String(n));
    previous = current;
  }
  assert.deepEqual(previous, initial);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
