// Run against the built V2 preview with V2_BASE set.
import assert from 'node:assert/strict';
import { capturePage, launchV2Chrome, openV2, requireCaptureGpu, settleV2, V2_BASE } from './v2_browser_driver.mjs';

function census(later, world = 123) {
  const points = [
    [25, 25],
    [75, 25],
    [25, 75],
    [75, 75],
  ];
  const options = { lore: { name: 'Two Towns' }, units: { distance: { unit: 'km', scale: 0.1 }, height: { exponent: 2 }, population: { scale: 1000, urbanization: { rate: 1 } } } };
  const cultures = [
    { i: 1, name: 'English', base: 'English' },
    { i: 2, name: 'Arabic', base: 'Arabic' },
  ];
  const burgs = [
    { i: 2, x: 25, y: 35, name: 'West', population: later ? 0.6 : 1.5, culture: 1 },
    { i: 7, x: 75, y: 65, name: 'East', population: later ? 2.4 : 0.8, culture: later ? 2 : 1 },
  ];
  return Buffer.from(
    [
      '1.154.0|File can be loaded in azgaar.github.io/Fantasy-Map-Generator|2026-10-10|400|100|100|' + world,
      JSON.stringify(options),
      '{}',
      '[]',
      '[]',
      '<svg id="map"></svg>',
      JSON.stringify({ spacing: 50, cellsX: 2, cellsY: 2, points, boundary: [], features: [] }),
      later ? '55,40,50,45' : '30,30,30,30',
      '0,0,0,0',
      '0,0,0,0',
      '0,0,0,0',
      '0,0,0,0',
      '[]',
      JSON.stringify(cultures),
      '[]',
      JSON.stringify([0, ...(later ? burgs.reverse() : burgs)]),
    ].join('\r\n'),
  );
}

const browser = await launchV2Chrome({ gpu: true, backend: 'd3d11', freshProfile: true, viewport: { width: 1600, height: 1000 } });
try {
  const page = await capturePage(browser);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await openV2(page, V2_BASE, { profile: 'web', lang: 'en' });
  console.log(await requireCaptureGpu(page));
  const select = async buffer => {
    await page.locator('#fmg-map-file').setInputFiles({ name: 'census.map', mimeType: 'application/octet-stream', buffer });
    await page.locator('#fmg-map-selection').waitFor({ state: 'visible' });
    await page.locator('#fmg-map-file:enabled').waitFor();
  };
  const submit = async id => {
    await page.locator(id).click();
    await page.waitForFunction(() => !document.querySelector('#fmg-dialog').open || document.querySelector('#fmg-map-error').textContent.trim(), undefined, { timeout: 180000 });
    assert.equal(await page.locator('#fmg-map-error').textContent(), '');
    await settleV2(page);
  };
  const read = () =>
    page.evaluate(() => {
      const api = window.__v2Test,
        w = api.world(),
        settings = api.settings();
      const hash = obj => {
        let h = 1;
        for (const c of JSON.stringify(obj)) h = (31 * h + c.charCodeAt(0)) | 0;
        return h;
      };
      return {
        seed: settings.options.seed,
        roads: hash(w.roads?.filter(r => !r.urban).map(r => r.path) ?? []),
        terrain: hash(settings.terrain?.sketch?.heights),
        towns: settings.region.fmgSource.burgs.map(({ key, id }) => {
          const s = w.settlements.find(s => s.key === key),
            snap = w.debug.v2RustCities?.[key],
            layout = snap?.layouts[0];
          return { key, id, center: s.center, n: s.population, culture: s.culture, streets: hash(layout?.streets ?? []), origin: snap?.growthSource?.from, recipe: settings.urban?.local?.[key]?.growth };
        }),
      };
    });
  const reopen = async () => {
    console.log(await page.evaluate(() => window.__v2Test.projectRoundTrip()));
    await settleV2(page);
  };
  await page.locator('#city-code-open').click();
  await select(census(false));
  await submit('#fmg-map-generate');
  const before = await read();
  console.log('initial', JSON.stringify(before));
  assert.deepEqual(
    before.towns.map(t => [t.id, t.n]),
    [
      [2, 1500],
      [7, 800],
    ],
  );
  await reopen();
  assert.deepEqual(await read(), before);
  await page.locator('#city-code-open').click();
  await select(census(true, 456));
  assert.ok(await page.locator('#fmg-map-continue').isDisabled());
  await select(census(true));
  console.log(await page.locator('#fmg-map-update-summary').textContent());
  assert.ok(await page.locator('#fmg-map-continue').isEnabled());
  await submit('#fmg-map-continue');
  const after = await read();
  console.log('updated', JSON.stringify(after));
  assert.deepEqual(
    after.towns.map(t => [t.key, t.id, t.n, t.origin]),
    [
      ['main', 2, 600, 1500],
      ['fmg:7', 7, 2400, 800],
    ],
  );
  assert.notEqual(after.towns[1].culture, before.towns[1].culture);
  assert.deepEqual(
    after.towns.map(t => t.center),
    before.towns.map(t => t.center),
  );
  assert.equal(after.roads, before.roads);
  assert.equal(after.terrain, before.terrain);
  assert.equal(after.seed, before.seed);
  await reopen();
  assert.deepEqual(await read(), after);
  await page.locator('#city-code-open').click();
  await select(census(true));
  assert.ok(await page.locator('#fmg-map-continue').isDisabled());
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
