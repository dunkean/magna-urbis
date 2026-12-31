import { launchV2Chrome, capturePage, settleV2, captureProfile } from './v2_browser_driver.mjs';
import assert from 'node:assert/strict';
const b = await launchV2Chrome({ profileWorker: 'atelier-sheets', backend: 'default', freshProfile: true, viewport: { width: 1460, height: 910 } });
try {
  const p = await capturePage(b);
  const errors = [];
  p.on('pageerror', e => errors.push(String(e)));
  p.setDefaultTimeout(16000);
  console.log(captureProfile(b).renderer);
  const base = process.env.V2_BASE ?? 'http://127.0.0.1:5303';
  await p.goto(base + '/v2.html?atelier=1&plans=1&test=1&lang=fr&planches=1&isolated=1&culture=european-organic');
  await p.locator('.picture:enabled').nth(14).waitFor({ timeout: 45000 });
  assert.equal(await p.locator('.sheet-row').count(), 93);
  await p.screenshot({ path: 'out/atelier/pilot-v4/sheet15-isolated.png' });
  await p.locator('.picture:enabled').first().click();
  await p.locator('.site-zoom').waitFor();
  await p.keyboard.press('Escape');
  await p.locator('.jump').selectOption('windmill_site');
  await p.locator('[data-role=windmill_site] .picture:enabled').nth(4).waitFor();
  await p.screenshot({ path: 'out/atelier/pilot-v4/sheet15-mills.png' });
  await p.goto(base + '/v2.html?atelier=1&plans=1&test=1&lang=fr&planches=1&culture=medina&role=rural.windmill&q=rural.windmill');
  await p.locator('.picture:enabled').nth(4).waitFor();
  await p.screenshot({ path: 'out/atelier/pilot-v4/sheet14-windmill.png' });
  const popup = p.waitForEvent('popup');
  await p.locator('.picture').first().click();
  const q = await popup;
  await q.waitForURL(/v2.html/, { timeout: 16000 });
  await p.close();
  q.on('pageerror', e => errors.push(String(e)));
  await q.waitForFunction(() => window.__v2Test?.atelier);
  await settleV2(q);
  const shot = async n => q.screenshot({ path: 'out/atelier/pilot-v4/editor14-' + n + '.png' });
  const read = async () => {
    await settleV2(q);
    return (await q.evaluate(() => window.__v2Test.atelier())).design;
  };
  const click = async n => q.getByRole('button', { name: n, exact: true }).click();
  const picker = q.locator('.volume-picker'),
    all = picker.locator('.candidates button');
  const wait = async n => {
    await q.waitForFunction(n => {
      const cards = [...document.querySelectorAll('.candidates button')];
      return cards.length === 5 && Number(cards[0].dataset.seed) === n && cards.every(b => b.title);
    }, n);
  };
  const open = async () => {
    await click('5 silhouettes');
    await wait(631);
  };
  const enter = async i => {
    const c = all.nth(i);
    const seed = Number(await c.getAttribute('data-seed'));
    await c.click();
    await picker.waitFor({ state: 'hidden' });
    const d = await read();
    assert.equal(d.seed, seed);
    return d;
  };
  const initial = await read();
  assert.equal(initial.role, 'rural.windmill');
  await open();
  await shot('moulins');
  await click('5 autres');
  await wait(8550);
  await click('Graines des planches');
  await wait(631);
  await click('Fermer');
  assert.deepEqual((await read()).levels, initial.levels);
  await open();
  const second = await enter(2);
  assert.equal(second.seed, 3251);
  await shot('moulin');
  await q.keyboard.press('Control+z');
  assert.deepEqual((await read()).levels, initial.levels);
  const fields = q.locator('.generator select');
  const uses = fields.nth(0),
    count = await uses.locator('option').count();
  assert(count < 230);
  assert.equal(await fields.nth(2).locator('option[value="mu.city"]').count(), 0);
  await uses.selectOption('@more');
  assert.equal(await uses.inputValue(), 'rural.windmill');
  assert.equal(await uses.locator('option').count(), 617);
  await uses.selectOption('@more');
  assert.equal(await uses.locator('option').count(), count);
  assert.deepEqual((await read()).levels, initial.levels);
  for (const culture of ['myconid-colony', 'giant-hold', 'elven']) {
    await fields.nth(1).selectOption(culture);
    await fields.nth(0).selectOption('dwelling');
    await fields.nth(2).selectOption('mu.city');
    await open();
    await shot(culture);
    if (culture === 'myconid-colony') assert.equal(await picker.locator('.draft-choice').count(), 0);
    const index = await all.evaluateAll((cards, culture) => cards.findIndex(b => !b.disabled && !b.classList.contains('draft-choice') && (culture !== 'elven' || b.dataset.seed === '3251')), culture);
    assert(index >= 0);
    const d = await enter(index);
    console.log(d.role, d.culture, d.seed, d.variant, d.levels[0].coverMaterial);
    assert.equal(d.culture, culture);
    assert.equal(d.variant, 'mu.city');
    assert(d.city?.building?.pieces?.length);
    const map = q.getByRole('button', { name: 'Vue MU', exact: true });
    assert.equal(await map.getAttribute('aria-pressed'), 'true');
    await shot(culture + '-chosen');
    await map.click();
    await settleV2(q);
    assert.equal(await map.getAttribute('aria-pressed'), 'false');
    await shot(culture + '-levels');
    await map.click();
    await settleV2(q);
    assert.equal(await map.getAttribute('aria-pressed'), 'true');
    await click('Coupe');
    await settleV2(q);
    assert.equal(await map.getAttribute('aria-pressed'), 'false');
    await click('Voir le toit');
    await settleV2(q);
    assert.equal(await map.getAttribute('aria-pressed'), 'true');
  }
  for (const w of [1024, 640]) {
    await q.setViewportSize({ width: w, height: 910 });
    await settleV2(q);
    const box = await q.locator('.compare-volumes').boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= w + 1 && box.y < 260);
    await shot('bar-' + w);
  }
  await q.setViewportSize({ width: 1460, height: 910 });
  await fields.nth(0).selectOption('commerce.inn');
  await fields.nth(2).selectOption('mu.city');
  await open();
  const draft = await all.evaluateAll(cards => cards.findIndex(b => b.classList.contains('draft-choice')));
  if (draft >= 0) {
    const preview = await enter(draft);
    assert.match(preview.generationNote, /Brouillon/);
    await shot('draft');
  } else {
    assert.equal(await picker.locator('.candidates button:enabled').count(), 5);
    await click('Fermer');
  }
  await fields.nth(1).selectOption('giant-hold');
  await fields.nth(0).selectOption('dwelling');
  await fields.nth(2).selectOption('mu.city');
  await q.locator('.generator .lot summary').click();
  await click('Taille conseillée');
  await open();
  assert.match(await picker.locator('h2').innerText(), /32 × 42/);
  await shot('giant-estate');
  await click('Fermer');
  for (const [culture, role] of [
    ['wizard-city', 'dwelling'],
    ['stilt-town', 'dwelling'],
    ['native-iroquoian', 'dwelling'],
    ['european-organic', 'worship.cathedral'],
    ['indian-temple', 'elite.palace'],
    ['medina', 'commerce.caravanserai'],
  ]) {
    if (
      !(await fields
        .nth(1)
        .locator('option[value="' + culture + '"]')
        .count())
    )
      continue;
    await fields.nth(1).selectOption(culture);
    await fields.nth(0).selectOption(role);
    if (!(await fields.nth(2).locator('option[value="mu.city"]').count())) continue;
    await fields.nth(2).selectOption('mu.city');
    await q.locator('.generator .lot summary').click();
    await click('Taille conseillée');
    await open();
    await shot(culture + '-' + role);
    assert((await picker.locator('button[data-seed]:enabled').count()) > 0);
    await click('Fermer');
    console.log(culture, role, 'checked');
  }
  await fields.nth(1).selectOption('european-organic');
  await fields.nth(0).selectOption('defence.castle.european');
  await fields.nth(2).selectOption('auto');
  await open();
  await enter(0);
  await shot('castle');
  await click('Vue MU');
  await settleV2(q);
  await shot('castle-projected');
  assert.equal(await q.getByRole('button', { name: 'Vue MU', exact: true }).getAttribute('aria-pressed'), 'true');
  assert.deepEqual(errors, []);
  console.log('Picker OK');
} finally {
  await b.close();
}
