/** Exercise the standalone workshop in the built V2, with its real planner worker. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launchV2Chrome, capturePage, captureProfile, settleV2, V2_BASE } from './v2_browser_driver.mjs';

const browser = await launchV2Chrome({ profileWorker: 'atelier', backend: 'default', freshProfile: true, viewport: { width: 1480, height: 920 } });
try {
  const page = await capturePage(browser),
    errors = [];
  page.on('pageerror', e => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on('console', m => {
    if (m.type() === 'error') console.error(m.text().slice(0, 350));
  });
  const show = async file => {
    await settleV2(page);
    await page.screenshot({ path: 'out/atelier/' + file + '.png' });
  };
  const read = async () => {
    await settleV2(page);
    return page.evaluate(() => window.__v2Test.atelier());
  };
  const click = label => page.getByRole('button', { name: label, exact: true }).click();
  const choose = (label, value) => page.getByRole('combobox', { name: label, exact: true }).selectOption(value);
  const drag = async (x, y, x1, y1) => {
    const b = await page.locator('.drawing canvas').boundingBox();
    await page.mouse.move(b.x + b.width * x, b.y + b.height * y);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * x1, b.y + b.height * y1, { steps: 10 });
    await page.mouse.up();
  };
  await mkdir('out/atelier', { recursive: true });
  console.log(captureProfile(browser).renderer);
  await page.goto(V2_BASE + '/v2.html?atelier=1&lang=fr&test=1');
  await page.waitForFunction(() => window.__v2Test?.atelier);
  await show('inn');
  const initial = await read();
  const summary = s => s.plan.storeys.map(x => [x.rooms.length, x.windows.length, x.doors.length, x.furniture?.length, x.stairs.length]);
  console.log('inn', summary(initial), initial.warning);
  assert(initial.scene);
  assert.equal(initial.plan.storeys.length, 2);
  assert(!/simplifi/.test(initial.warning));
  assert(initial.plan.storeys[0].rooms.length > 1 && initial.plan.storeys[0].windows.length);
  assert(initial.plan.storeys[0].stairs.length);
  const grip = await page.locator('.lift').boundingBox();
  await page.mouse.move(grip.x + 12, grip.y + 10);
  await page.mouse.down();
  await page.mouse.move(grip.x + 12, grip.y - 35, { steps: 4 });
  await page.mouse.up();
  assert((await read()).design.levels[0].height > initial.design.levels[0].height);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await read()).design, initial.design);
  await click('Intérieur');
  await show('cut');
  await click('Verrouiller');
  const locked = await read();
  assert(locked.design.levels[0].fixed);
  await click('Relancer les plans');
  assert.deepEqual((await read()).plan.storeys[0], locked.plan.storeys[0]);
  await page.reload();
  await page.waitForFunction(() => window.__v2Test?.atelier);
  assert.deepEqual((await read()).plan.storeys[0], locked.plan.storeys[0]);
  await choose('Bibliothèque locale', 'blank');
  await click('Rectangle');
  await drag(0.18, 0.31, 0.82, 0.69);
  const rectangle = await read();
  assert.equal(rectangle.design.levels[0].parts.length, 1);
  for (const role of ['worship.parish', 'civic.theatre', 'open.common', 'commerce.inn']) {
    await choose('Fonction', role);
    const changed = await read();
    console.log(role, changed.plan.recipe, summary(changed), changed.warning);
    assert(changed.plan.storeys[0].rooms.length);
    if (role === 'open.common') assert.equal(changed.plan.storeys[0].wall, 0);
  }
  await choose('Tracé', 'difference');
  await drag(0.41, 0.44, 0.59, 0.56);
  const court = await read();
  console.log('courtyard', summary(court), court.warning);
  assert.equal(court.design.levels[0].parts[0].holes.length, 1);
  await page.keyboard.press('Control+z');
  assert.equal((await read()).design.levels[0].parts[0].holes.length, 0);
  await page.keyboard.press('Control+y');
  await click('+ Dupliquer');
  await show('courtyard');
  assert.equal((await read()).design.levels[1].parts[0].holes.length, 1);
  await choose('Architecture', 'japanese-jokamachi');
  await choose('Fonction', 'defence.tower');
  await click('Proposer des volumes');
  const tower = await read();
  console.log('tower', summary(tower), tower.warning);
  assert(tower.design.entrance);
  await show('tower');
  await choose('Bibliothèque locale', 'blank');
  await click('Cercle');
  await drag(0.5, 0.5, 0.75, 0.5);
  assert((await read()).design.levels[0].parts[0].outer.length >= 16);
  await click('Intérieur');
  await choose('Pièce', 'workshop');
  await drag(0.5, 0.5, 0.5, 0.5);
  const edited = await read();
  assert(edited.design.levels[0].fixed.rooms.some(r => r.kind === 'workshop'));
  await show('round');
  await page.setViewportSize({ width: 390, height: 844 });
  await show('mobile');
  assert(await page.locator('header').evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1480, height: 920 });
  await page.goto(V2_BASE + '/v2.html?test=1&lang=fr');
  await page.waitForFunction(() => window.__v2Test && !window.__v2Test.atelier);
  assert.equal(await page.locator('.atelier').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Atelier OK');
} finally {
  await browser.close();
}
