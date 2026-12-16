// From web/, with a running V2 and the local city decor. Set V2_BASE to use a built preview.
// node scripts/v2_town_growth_check.mjs
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { capturePage, launchV2Chrome, openV2, require4090, settleV2, V2_BASE } from './v2_browser_driver.mjs';

const decor = 'city-temperate-river-s';
const fixture = fileURLToPath(new URL('../decors/' + decor + '.decor', import.meta.url));
const browser = await launchV2Chrome({ gpu: true, backend: 'd3d11', freshProfile: true, viewport: { width: 1680, height: 1040 } });

// JSON may move the last bit of a coordinate. Compare every vertex, including holes.
const close = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-8;
function samePath(a, b) {
  assert.equal(a.length, b.length);
  assert.ok(a.every((p, i) => close(p, b[i])));
}

function retained(before, after) {
  const { layout: a } = before,
    { layout: b } = after;
  samePath([a.center], [b.center]);
  for (const layer of ['quarters', 'blocks']) {
    for (const [i, { shape }] of a[layer].entries()) {
      const next = b[layer][i].shape;
      samePath(shape.outer, next.outer);
      assert.equal(shape.holes.length, next.holes.length);
      shape.holes.forEach((hole, j) => samePath(hole, next.holes[j]));
    }
  }
  for (const [i, street] of a.streets.entries()) {
    // A new intersection can subdivide a segment. The old points must stay in order.
    let j = 0;
    for (const point of b.streets[i].path) if (j < street.path.length && close(street.path[j], point)) j++;
    assert.equal(j, street.path.length);
  }
  for (const [i, wall] of a.enclosures.entries()) {
    samePath(wall.path, b.enclosures[i].path);
    samePath(wall.gates, b.enclosures[i].gates);
  }
  const selected = b.structure.growth.denseBlocks;
  const lots = plan => plan.blocks.filter(i => selected.includes(i)).length;
  assert.ok(lots(after) > lots(before), 'Expected more parcels in the selected blocks on this fixture');
}

try {
  const page = await capturePage(browser);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/decors/' + decor + '.decor', route => route.fulfill({ path: fixture }));
  await openV2(page, V2_BASE, { profile: 'web', lang: 'fr', threads: process.env.THREADS ?? 'auto' });
  console.log(await require4090(page));
  const read = () =>
    page.evaluate(async () => {
      const t = window.__v2Test;
      const { layouts, partitions } = await t.cityProbe();
      return {
        layout: layouts[0],
        blocks: partitions[0].parcels.map(p => p.block),
        population: t.world().settlements.find(s => s.key === 'main').population,
        calls: Object.fromEntries(
          t
            .captured()
            .filter(e => e.town === 'main')
            .map(e => [e.stage, e.count]),
        ),
        warnings: t.stageReport().warnings,
      };
    });
  await page.evaluate(async decor => {
    const t = window.__v2Test;
    await t.prepare({ decor, culture: 'european-organic', population: 500, seed: 'e35-plaine', autoPosition: true, site: 'plain', options: ['townMainRoad'] });
    await t.run();
    await t.view('2d');
  }, decor);
  await settleV2(page);
  let town = await read();
  assert.equal(town.population, 500);
  const village = town;
  for (const [from, target] of [
    [500, 3200],
    [3200, 6400],
    [600, 1500],
    // Reconstruct the same village from scratch with the same regional site.
    [500, 3200],
  ]) {
    const reuse = from === town.population;
    await page.locator('#family-tab-cities').click();
    await page.locator('[data-town=main]').click();
    const toggle = page.locator('#local-town-history');
    const origin = page.locator('#local-town-population-from');
    const population = page.locator('#local-population');
    await toggle.waitFor({ state: 'visible' });
    if (town.population === 500) {
      assert.equal(await toggle.isChecked(), false);
      assert.equal(await origin.isVisible(), false);
      await toggle.check();
      assert.equal(await origin.inputValue(), '500');
      await population.fill('400');
      await page.locator('[data-town-grow=history]').click();
      assert.equal(await population.evaluate(input => input.validity.customError), true);
    } else {
      assert.equal(await toggle.isChecked(), true);
      assert.equal(await origin.inputValue(), String(town.layout.structure.growth.from));
      assert.equal(await population.inputValue(), String(town.population));
    }
    await origin.fill(String(from));
    await population.fill(String(target));
    await page.evaluate(() => window.__v2Test.captureRequests(true));
    await page.locator('[data-town-grow=history]').click();
    await page.waitForFunction(target => document.querySelector('#app').getAttribute('aria-busy') === 'false' && window.__v2Test.world()?.settlements.some(s => s.key === 'main' && s.population === target), target, { timeout: 120000 });
    await settleV2(page);
    const next = await read();
    console.log({ from, target, calls: next.calls, warnings: next.warnings });
    assert.equal(next.layout.structure.growth.from, from);
    assert.equal(next.layout.programme.population, target);
    assert.equal(next.calls.quarters, reuse ? 1 : 2);
    for (const stage of ['parcels', 'programme', 'buildingSites']) assert.equal(next.calls[stage], 1);
    if (reuse) retained(town, next);
    else if (from === village.population) {
      assert.equal(next.layout.structure.growth.retainedBlocks.length, village.layout.blocks.length);
      retained(village, next);
    }
    if (target === 3200) assert.ok(next.layout.enclosures.some(e => e.gates.length > 0));
    if (target === 6400) {
      const suburbs = next.layout.quarters.slice(town.layout.quarters.length);
      assert.ok(suburbs.length && suburbs.every(q => q.zone === 'faubourg'));
    }
    await page.locator('#family-tab-cities').click();
    await page.evaluate(() => window.__v2Test.projectRoundTrip());
    await settleV2(page);
    town = await read();
    assert.deepEqual(town.layout.structure.growth, next.layout.structure.growth);
    if (target === 6400) {
      await page.locator('#family-tab-cities').click();
      await page.locator('#settlement-list [data-town-timeline=main]').click();
      const slider = page.locator('#town-history-slider');
      const modal = page.locator('dialog.town-timeline');
      assert.equal(await slider.inputValue(), '6400');
      assert.equal(await slider.getAttribute('min'), '500');
      assert.equal(await modal.locator('nav button').count(), 3);
      for (const n of [500, 1650, 3200, 4800, 6400]) {
        await slider.fill(String(n));
        await page.waitForFunction(n => document.querySelector('#town-history-slider')?.getAttribute('aria-valuetext')?.replace(/\D/g, '') === String(n), n);
        assert.equal(await modal.locator('footer span').textContent(), n === 1650 || n === 4800 ? 'Aperçu estimé' : 'Étape générée');
      }
      await modal.locator('nav button').first().click();
      assert.equal(await slider.inputValue(), '500');
      await page.keyboard.press('Escape');
      await modal.waitFor({ state: 'detached' });
      const after = await read();
      assert.equal(after.population, target);
      assert.deepEqual(after.calls, town.calls);
      await page.locator('#settlement-list [data-town-timeline=main]').click();
      for (const n of [3200, 4800, 6400]) {
        await slider.fill(String(n));
        await page.locator('#town-history-map').click();
        await modal.locator('.history-map-tools').waitFor({ state: 'visible', timeout: 150_000 });
        assert.equal(await modal.evaluate(el => getComputedStyle(el, '::backdrop').backdropFilter), 'none');
        const caption = await modal.locator('.history-map-tools strong').textContent();
        assert.ok(caption.replace(/\D/g, '').endsWith(String(n)));
        assert.equal((await read()).population, target, 'Preview must not replace the editor world');
        await page.locator('#town-history-back').click();
        await slider.waitFor({ state: 'visible', timeout: 60_000 });
      }
      await page.keyboard.press('Escape');
      await modal.waitFor({ state: 'detached' });
      assert.deepEqual((await read()).layout, town.layout);
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
