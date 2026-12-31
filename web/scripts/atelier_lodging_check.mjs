// Run on a local workshop pilot with one live capture at a time.
import assert from 'node:assert/strict';
import { launchV2Chrome, capturePage, settleV2, captureProfile } from './v2_browser_driver.mjs';
const b = await launchV2Chrome({ profileWorker: 'atelier-lodging', backend: 'default', freshProfile: true, viewport: { width: 1540, height: 990 } });
const base = (process.env.V2_BASE ?? 'http://127.0.0.1:5304') + '/v2.html?atelier=1&plans=1&test=1&lang=fr&planches=1';
const dir = 'out/atelier/pilot-v4/';
try {
  let p = await capturePage(b);
  const errors = [];
  function watch() {
    p.on('pageerror', e => errors.push(String(e)));
    p.setDefaultTimeout(25000);
  }
  watch();
  console.log(captureProfile(b).renderer);
  const shot = name => p.screenshot({ path: dir + 'v16-' + name + '.png' });
  const open = async target => {
    const next = p.waitForEvent('popup');
    await target.click();
    const tab = await next;
    await tab.waitForURL(/v2.html/);
    await p.close();
    p = tab;
    watch();
    await p.waitForFunction(() => window.__v2Test?.atelier?.()?.design?.levels?.length);
    await settleV2(p);
  };
  const doc = () => p.evaluate(() => window.__v2Test.atelier().design);
  const btn = name => p.getByRole('button', { name, exact: true });
  await p.goto(base + '&isolated=1&culture=european-organic');
  await p.locator('[data-role=isolated-farm] .picture:enabled').first().click();
  await open(p.locator('.site-zoom').getByRole('button', { name: 'Ouvrir dans l’atelier' }));
  const farm = await doc();
  assert.equal(farm.isolated.template, 'isolated-farm');
  assert(farm.isolated.bodies.length > 1);
  await shot('farm');
  console.log(
    'Isolated farm',
    farm.isolated.bodies.map(r => r.form),
  );
  await p.goto(base + '&isolated=1&culture=european-organic&q=forest_sawmill');
  const sawmill = p.locator('[data-role=forest_sawmill] .picture:enabled');
  await sawmill.nth(4).waitFor({ timeout: 60000 });
  await sawmill.nth(4).click();
  assert(await p.locator('.site-zoom').evaluate(d => d.scrollWidth <= d.clientWidth + 1), 'clipped preview');
  await shot('sawmill');
  await open(p.locator('.site-zoom').getByRole('button', { name: 'Ouvrir dans l’atelier' }));
  const mill = await doc();
  assert.equal(mill.isolated.template, 'forest_sawmill');
  console.log(
    'Opened sawmill 7919',
    mill.isolated.bodies.map(r => r.form),
  );
  for (const [culture, view] of [
    ['european-organic', 'outside'],
    ['medina', 'outside'],
    ['medina', 'cut'],
  ]) {
    await p.goto(base + '&lodging=1&culture=' + culture + '&view=' + view);
    await p.locator('.picture:enabled').nth(14).waitFor({ timeout: 60000 });
    assert.equal(await p.locator('.sheet-row').count(), 4);
    await shot(culture + '-' + view);
    console.log(culture, view, await p.locator('.shell-only,.failed').count(), 'warnings');
  }
  await open(p.locator('.sheet-row[data-role="commerce.inn/mu.city"] .picture:enabled').first());
  const before = await doc();
  assert.equal(before.role, 'commerce.inn');
  await btn('Intérieur').click();
  await settleV2(p);
  await shot('floor');
  await btn('Refaire cet étage').click();
  await p.waitForFunction(seed => window.__v2Test.atelier().design.levels[0].seed !== seed, before.levels[0].seed, { timeout: 10000 }).catch(() => {});
  await settleV2(p);
  const after = await doc();
  assert.deepEqual(after.levels.slice(1), before.levels.slice(1));
  assert.deepEqual(after.levels[0].parts, before.levels[0].parts);
  assert.notDeepEqual(after.levels[0].layout.rooms, before.levels[0].layout.rooms);
  assert.deepEqual(after.levels[0].layout.stairs, before.levels[0].layout.stairs);
  console.log('Local draw', before.levels[0].seed, after.levels[0].seed);
  await shot('reroll');
  assert.notEqual(after.levels[0].seed, before.levels[0].seed);
  await p.keyboard.press('Control+z');
  await p.waitForFunction(seed => window.__v2Test.atelier().design.levels[0].seed === seed, before.levels[0].seed);
  assert.deepEqual((await doc()).levels, before.levels);
  console.log('Undo restored all storeys');
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
