// Run against the built V2 preview with V2_BASE set.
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
  await page.goto(V2_BASE + '/embed.html?lang=en&seed=12340007&name=Brackenford&cultureBase=English&coast=0&river=0&populationFrom=200&populationTarget=6000&population=1500', { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/v2\.html/);
  await page.waitForFunction(() => window.__v2Test?.ready, undefined, { timeout: 100000 });
  console.log(await require4090(page));
  await page.waitForFunction(() => window.__v2Test.world()?.urban && document.querySelector('#app')?.getAttribute('aria-busy') === 'false', undefined, { timeout: 180000 });
  await settleV2(page);
  const record = () =>
    page.evaluate(() => {
      const api = window.__v2Test,
        world = api.world(),
        snapshot = world.debug.v2RustCities.main,
        l = snapshot.layouts[0];
      const hash = obj => {
        let h = 1;
        for (const c of JSON.stringify(obj)) h = (31 * h + c.charCodeAt(0)) | 0;
        return h;
      };
      return {
        population: world.settlements.find(s => s.key === 'main').population,
        programme: l.programme.population,
        origin: snapshot.growthSource.digest,
        culture: world.settlements.find(s => s.key === 'main').culture,
        phases: [...new Set(l.phases.map(p => p.culture))],
        streets: hash(l.streets),
        roofs: hash(world.urban.buildings.map(b => b.poly)),
        walls: l.enclosures?.length ?? 0,
        counts: snapshot.declineCounts,
        leg: api.settings().urban.local.main.growth.leg ?? 0,
      };
    });
  async function open() {
    await page.locator('#family-tab-cities').click();
    await page.locator('[data-town=main]').first().click();
    await page.locator('#inspector [data-town-timeline=main]').click();
  }
  async function panel() {
    const details = page.locator('.history-editor');
    if (!(await details.evaluate(el => el.open))) await details.locator('summary').click();
    return details;
  }
  async function apply(b, n, leg) {
    await b.click();
    await page.waitForFunction(() => document.querySelector('#app')?.getAttribute('aria-busy') === 'false' && !document.querySelector('#town-history-slider')?.disabled, undefined, { timeout: 180000 });
    await settleV2(page);
    const r = await record();
    console.log(JSON.stringify(r));
    assert.equal(r.population, n);
    assert.equal(r.programme, n);
    assert.equal(r.leg, leg);
    return r;
  }
  async function visit(leg, n) {
    if (await page.locator('#town-history-leg').isVisible()) await page.locator('#town-history-leg').selectOption(String(leg));
    await page.locator('#town-history-value').fill(String(n));
    return apply(page.locator('#town-history-apply'), n, leg);
  }
  async function append(leg, n) {
    await panel();
    await page.locator('#town-history-next').fill(String(n));
    return apply(page.locator('#town-history-append'), n, leg);
  }
  const first = await record();
  await open();
  const choices = await panel();
  const target = await page.locator('#town-history-culture option').evaluateAll(options => options.find(o => o.value.includes('medina'))?.value);
  assert.ok(target);
  await page.locator('#town-history-culture').selectOption(target);
  const event = await apply(choices.getByRole('button', { name: 'Change culture' }), 1500, 0);
  assert.equal(event.culture, target);
  assert.equal(event.streets, first.streets);
  assert.equal(event.roofs, first.roofs);
  const peak = await visit(0, 6000);
  assert.ok(peak.phases.includes(target));
  assert.ok(peak.phases.includes(first.culture));
  const recent = await append(1, 1500);
  assert.equal(recent.streets, peak.streets);
  assert.equal(recent.roofs, peak.roofs);
  assert.ok(recent.counts.vacant > 0);
  assert.equal(recent.counts.ruined, 0);
  await panel();
  await page.locator('#town-history-weather').fill('100');
  const aged = await apply(choices.getByRole('button', { name: 'Age vacant buildings' }), 1500, 1);
  assert.ok(aged.counts.ruined + aged.counts['partial-ruin'] > 0);
  assert.notEqual(aged.roofs, peak.roofs);
  console.log(await page.evaluate(() => window.__v2Test.projectRoundTrip()));
  await settleV2(page);
  assert.deepEqual(await record(), aged);
  await open();
  const past = await visit(0, 1400);
  assert.equal(past.culture, first.culture);
  assert.ok(!past.counts);
  assert.deepEqual(await visit(1, 1500), aged);
  const recovery = await append(2, 4500);
  assert.ok(recovery.counts.occupied + recovery.counts.underoccupied > aged.counts.occupied + aged.counts.underoccupied);
  const revisit = await visit(0, 6000);
  assert.deepEqual(revisit, peak);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
