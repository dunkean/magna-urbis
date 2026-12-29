/** Compose, edit and embed a building in a real project with the workshop worker. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { capturePage, captureProfile, launchV2Chrome, openV2, settleV2, V2_BASE } from './v2_browser_driver.mjs';

const browser = await launchV2Chrome({ profileWorker: 'atelier-flow', freshProfile: true, viewport: { width: 1540, height: 960 } });
const page = await capturePage(browser);
const output = 'out/atelier/flow/';
const snap = name => page.screenshot({ path: output + name + '.png' });
const read = async () => {
  await settleV2(page);
  return page.evaluate(() => window.__v2Test.atelier());
};
const click = name => page.getByRole('button', { name, exact: true }).click();
const errors = [];
page.on('pageerror', e => {
  errors.push(e.message);
  console.error(e.message);
});
page.on('dialog', d => d.accept());
page.setDefaultTimeout(16000);
try {
  await mkdir(output, { recursive: true });
  console.log(captureProfile(browser).renderer);
  await page.goto(V2_BASE + '/v2.html?atelier=1&lang=fr&test=1');
  await page.waitForFunction(() => window.__v2Test?.atelier);
  await read();
  await snap('atelier');
  await page.locator('header .compose').click();
  const dialog = page.locator('.atelier-create');
  const choose = (name, value) => dialog.getByRole('combobox', { name, exact: true }).selectOption(value);
  const number = async (name, value) => {
    const field = dialog.getByRole('spinbutton', { name, exact: true });
    await field.fill(String(value));
    await field.press('Tab');
  };
  await choose('Fonction', 'civic.academy');
  await choose('Culture', 'european-organic');
  await choose('Variante', 'campus.dormitories');
  await choose('Univers', 'fantasy');
  await number('Niveaux hors sol', 3);
  await number('Caves', 1);
  const cards = dialog.locator('.create-cards[aria-busy="false"] .create-card[data-proposal]');
  await cards.nth(5).waitFor();
  const before = await cards.first().innerHTML();
  await click('Nouveau tirage');
  await cards.nth(5).waitFor();
  assert.notEqual(await cards.first().innerHTML(), before);
  await snap('composer');
  await cards.first().click();
  await dialog.waitFor({ state: 'hidden' });
  const campus = await read();
  assert.equal(campus.design.basements, 1);
  assert.equal(campus.design.levels.length, 4);
  assert.equal(campus.active, 1);
  assert.equal(campus.design.setting, 'fantasy');
  assert.equal(campus.plan.storeys[0].windows.length, 0);
  assert(campus.plan.storeys[1].doors.some(d => d.front));
  console.log(
    'campus',
    campus.design.role,
    campus.design.seed,
    campus.warning,
    campus.plan.storeys.map(s => [s.rooms.length, s.furniture?.length, s.stairs.length]),
  );
  const purposes = campus.plan.storeys.flatMap(s => s.rooms.map(r => r.purpose ?? r.kind));
  console.log('programme', Object.fromEntries([...new Set(purposes)].map(k => [k, purposes.filter(x => x === k).length])));
  assert(purposes.includes('dormitory') && purposes.includes('classroom'));
  await writeFile(output + 'academie.mub.json', JSON.stringify(campus.design));
  await snap('campus');
  await click('Cave 1');
  assert.equal((await read()).active, 0);
  await snap('cave');
  await click('RDC');
  await click('Intérieur');
  await click('Accès');
  await read();
  await snap('access');
  const index = campus.plan.storeys[2].rooms.findIndex(r => r.kind !== 'passage' && r.area > 10);
  assert(index >= 0);
  await page
    .locator('aside select:has(optgroup)')
    .first()
    .selectOption('2/' + index);
  assert.equal((await read()).selectedRoom, index);
  await page.locator('.chosen-room select').first().selectOption('study');
  const edited = await read();
  assert.equal(edited.design.levels[2].fixed.rooms[index].purpose, 'study');
  await snap('study');
  await click('Relancer les plans');
  const changed = await read();
  assert.deepEqual(changed.design.levels[2].fixed, edited.design.levels[2].fixed);
  await page.locator('header .to-map').click();
  await page.waitForFunction(() => !!localStorage.getItem('mu-atelier:placement'));
  const source = await page.evaluate(() => localStorage.getItem('mu-atelier:placement'));
  assert.equal(JSON.parse(source).levels[2].fixed.rooms[index].purpose, 'study');
  console.log('transfer', source.length);
  await page.locator('header .compose').click();
  await click('Feuille vierge');
  await dialog.waitFor({ state: 'hidden' });
  await read();
  await snap('blank');
  await click('Cour fermée');
  const court = await read();
  assert.equal(court.design.levels.length, 3);
  assert.equal(court.design.levels[0].parts.length, 4);
  await click('Étage 2');
  await click('+3 étages');
  assert.equal((await read()).design.levels.length, 6);
  await click('RDC');
  await click('Cave sous cette aile');
  const built = await read();
  assert.equal(built.design.levels.length, 7);
  assert.equal(built.design.levels[0].parts.length, 1);
  console.log('scratch', built.warning);
  await click('Volumes');
  await click('RDC');
  await read();
  await snap('scratch');
  await page.reload();
  await page.waitForFunction(() => window.__v2Test?.atelier);
  assert.equal((await read()).active, 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await click('3D');
  await read();
  await snap('phone');
  await page.locator('header .compose').click();
  await cards.first().waitFor();
  await snap('phone-create');
  await page.setViewportSize({ width: 1540, height: 960 });
  await openV2(page, V2_BASE, { profile: 'web', lang: 'fr' });
  const extent = 4000,
    population = 1000,
    culture = 'european-organic';
  const recipe = {
    extent,
    options: { population, culture, seed: 'parcel-merge', mapSize: extent },
    terrain: { relief: 'flat' },
    region: { autoBuildPopulation: 0, placement: { mode: 'list', list: [{ key: 'main', name: '', population, culture, siteType: 'auto', sitePrefs: {} }] }, demography: { isolatedCount: 0 } },
    places: 'main',
  };
  await page.evaluate(async recipe => {
    const api = window.__v2Test;
    const settings = api.settings();
    settings.urban ??= { backend: 'rust' };
    settings.urban.layout = { ...settings.urban.layout, fortification: 'none' };
    await api.loadSettings(settings);
    await api.runRegion(recipe);
  }, recipe);
  await page.locator('#family-tab-map').click();
  const tool = page.locator('#building-window-tool');
  const open = async () => {
    if ((await tool.getAttribute('aria-pressed')) !== 'true') await tool.click();
    await page.locator('#building-window [data-mode=generate]').click();
  };
  await open();
  await page.locator('#building-window-transfer').click();
  await page.locator('#building-window-workshop').waitFor();
  await page.evaluate(() => window.__v2Test.setView({ cx: 650, cy: 650, scale: 1, pitch: 0, yaw: 0 }));
  await settleV2(page);
  await snap('preview');
  await page.locator('.building-window-place-run').click();
  const map = page.locator('#map');
  const bounds = await map.boundingBox();
  await page.mouse.move(bounds.x + bounds.width * 0.3, bounds.y + bounds.height * 0.55);
  await page.keyboard.press('r');
  await page.mouse.click(bounds.x + bounds.width * 0.3, bounds.y + bounds.height * 0.55);
  await page.waitForFunction(() => window.__v2Test.settings().standaloneBuildings?.length);
  await settleV2(page);
  const placed = () => page.evaluate(() => window.__v2Test.settings().standaloneBuildings[0]);
  const b = await placed();
  assert.equal(b.atelier.source, source);
  console.log('placed', b.angle, b.storeys, b.rings.length);
  await snap('placed');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__v2Test.projectRoundTrip());
  assert.equal((await placed()).atelier.source, source);
  await open();
  await page.locator('[data-placed=inspect]').click();
  await page.locator('.building-window-inside').click();
  const interior = page.locator('#interior-dialog');
  await interior.waitFor();
  await page.waitForFunction(() => document.querySelector('#interior-dialog').interior?.plan()?.storeys?.length);
  const restored = await interior.evaluate(e => e.interior.plan());
  assert.equal(restored.ground, 1);
  assert.equal(restored.storeys[2].rooms[index].purpose, 'study');
  await snap('restored');
  await page.keyboard.press('Escape');
  const promise = page.waitForEvent('popup');
  await page.locator('#building-window-workshop').click();
  const popup = await promise;
  await popup.waitForURL(/atelier=1/);
  console.log('project copy reopened', popup.url());
  await popup.waitForFunction(() => window.__v2Test?.atelier);
  await settleV2(popup);
  const reopened = await popup.evaluate(() => window.__v2Test.atelier());
  assert.equal(reopened.design.basements, 1);
  assert.deepEqual(reopened.design.levels[2].fixed, changed.design.levels[2].fixed);
  assert.deepEqual(reopened.plan.storeys, changed.plan.storeys);
  await popup.close();
  assert.deepEqual(errors, []);
} catch (e) {
  await snap('failed').catch(() => {});
  console.log((await page.locator('body').innerText()).slice(-720));
  throw e;
} finally {
  await browser.close();
}
