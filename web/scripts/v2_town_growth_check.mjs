// From web/, with a running V2 and the local city decor. Set V2_BASE to use a built preview.
// node scripts/v2_town_growth_check.mjs
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { capturePage, launchV2Chrome, openV2, requireCaptureGpu, settleV2, V2_BASE } from './v2_browser_driver.mjs';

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
  console.log(await requireCaptureGpu(page));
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
      const dock = page.locator('.town-timeline');
      const apply = page.locator('#town-history-apply');
      const active = page.locator('#town-history-current');
      assert.equal(await slider.inputValue(), '6400');
      assert.equal(await slider.getAttribute('min'), '500');
      assert.equal(await dock.locator('nav button').count(), 3);
      assert.equal(await page.locator('dialog[open]').count(), 0);
      const preview = page.locator('#town-history-preview');
      const togglePreview = dock.locator('[aria-controls=town-history-preview]');
      const scrub = async (n, kind) => {
        await slider.fill(String(n));
        await page.waitForFunction(
          ([pop, type]) => {
            const canvas = document.querySelector('#town-history-preview');
            return canvas?.dataset.population === String(pop) && canvas.dataset.kind === type;
          },
          [n, kind],
          { timeout: 5000 },
        );
        return preview.evaluate(canvas => canvas.toDataURL());
      };
      assert.ok(await preview.isVisible());
      const villageImage = await scrub(500, 'plan');
      const estimated = await scrub(1650, 'estimate');
      assert.ok(villageImage !== estimated, 'The estimate must change the plan');
      await scrub(3200, 'plan');
      await scrub(4800, 'estimate');
      const finalImage = await scrub(6400, 'plan');
      assert.ok(finalImage !== estimated);
      await togglePreview.click();
      assert.ok(await preview.isHidden());
      await togglePreview.click();
      assert.ok(await preview.isVisible());
      const after = await read();
      assert.equal(after.population, target);
      assert.deepEqual(after.calls, town.calls);
      const change = async n => {
        await slider.fill(String(n));
        await apply.click();
        await page.waitForFunction(() => document.querySelector('#app').getAttribute('aria-busy') === 'false', undefined, { timeout: 150000 });
        await settleV2(page);
        assert.ok(await slider.isEnabled(), 'The slider must be usable again after applying a stage');
        assert.doesNotMatch(await page.locator('#footer-status').innerText(), /Nouveaux réglages|New settings ready/i);
        const shown = await read();
        assert.equal(shown.population, n);
        assert.equal(shown.layout.programme.population, n);
        assert.equal((await active.textContent()).replace(/\D/g, ''), String(n));
        assert.equal(await dock.locator('nav [aria-current="step"]').getAttribute('data-population'), String(n));
        return shown;
      };
      const walled = await change(3200);
      assert.ok(await preview.isHidden());
      assert.ok(walled.layout.enclosures.some(e => e.gates.length));
      const initialScale = await page.evaluate(() => window.__v2Test.camera3d().scale);
      await page.locator('#zoom-in').click();
      await page.waitForFunction(scale => window.__v2Test.camera3d().scale > scale, initialScale);
      await page.locator('#view3d').click();
      await page.waitForFunction(() => window.__v2Test.camera3d().pitch > 0.4);
      await settleV2(page);
      await page.locator('#view3d').click();
      await page.waitForFunction(() => window.__v2Test.camera3d().pitch === 0);
      const intermediate = await change(4800);
      await dock.locator('header button').last().click();
      await dock.waitFor({ state: 'detached' });
      await page.evaluate(() => window.__v2Test.projectRoundTrip());
      await settleV2(page);
      assert.equal((await read()).population, 4800);
      assert.deepEqual((await read()).layout.enclosures, intermediate.layout.enclosures);
      await page.locator('#family-tab-cities').click();
      await page.locator('#settlement-list [data-town-timeline=main]').click();
      assert.equal(await slider.inputValue(), '4800');
      assert.equal(await slider.getAttribute('max'), '6400');
      assert.equal(await slider.getAttribute('min'), '500');
      // The upper plan is still available after saving an intermediate population.
      await scrub(6400, 'plan');
      await scrub(5500, 'estimate');
      assert.equal((await read()).population, 4800);
      const origin = await change(500);
      assert.deepEqual(origin.layout.enclosures, village.layout.enclosures);
      assert.deepEqual(origin.layout.streets, village.layout.streets);
      const restored = await change(6400);
      assert.deepEqual(restored.layout.enclosures, town.layout.enclosures);
      assert.deepEqual(restored.layout.streets, town.layout.streets);
      await dock.locator('header button').last().click();
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
