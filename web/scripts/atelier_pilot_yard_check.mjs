import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { launchV2Chrome, capturePage, captureProfile, settleV2 } from './v2_browser_driver.mjs';

const base = process.env.V2_BASE ?? 'http://127.0.0.1:5303';
const dir = 'out/atelier/pilot-v4/';
await mkdir(dir, { recursive: true });
const browser = await launchV2Chrome({ profileWorker: 'atelier-yard', backend: 'default', freshProfile: true, viewport: { width: 1680, height: 1040 } });
try {
  const page = await capturePage(browser);
  console.log(captureProfile(browser).renderer);
  const errors = [];
  page.on('pageerror', e => {
    errors.push(String(e));
    console.error(e.stack);
  });
  page.setDefaultTimeout(10000);
  const read = async () => {
    try {
      await settleV2(page);
    } catch (e) {
      console.error(
        'Editor state',
        await page
          .locator('body')
          .innerText()
          .then(s => s.slice(-600)),
      );
      await page.screenshot({ path: dir + 'qa-failure.png' });
      throw e;
    }
    return page.evaluate(() => window.__v2Test.atelier());
  };
  const button = name => page.getByRole('button', { name, exact: true });
  const click = async name => {
    await button(name).click();
    return read();
  };
  const shot = async label => {
    await settleV2(page);
    await page.screenshot({ path: dir + label + '.png' });
  };
  const save = async name => {
    const waiting = page.waitForEvent('download');
    await button('Enregistrer').click();
    const file = await waiting;
    const path = dir + name + '.mub.json';
    await file.saveAs(path);
    return JSON.parse(await readFile(path, 'utf8'));
  };
  await page.goto(base + '/v2.html?atelier=1&plans=1&compare=1&lang=fr&test=1');
  await page.waitForFunction(() => window.__v2Test?.atelier);
  const initial = await read();
  const map = async data => {
    const box = await page.locator('.drawing canvas').boundingBox();
    const points = data.design.levels.flatMap(l => l.parts.flatMap(p => p.outer)).concat(data.design.entrance);
    const extent = key => [Math.min(...points.map(p => p[key])), Math.max(...points.map(p => p[key]))];
    const [x0, x1] = extent('x'),
      [y0, y1] = extent('y');
    const scale = Math.min((box.width - 128) / (x1 - x0), (box.height - 128) / (y1 - y0));
    return ([x, y]) => page.mouse.move(box.x + box.width / 2 + (x - (x0 + x1) / 2) * scale, box.y + box.height / 2 + (y - (y0 + y1) / 2) * scale, { steps: 5 });
  };
  let move = await map(initial);
  const undo = async () => {
    await page.keyboard.press('Control+z');
    return read();
  };

  await click('Plan');
  const annex = async (kind, a, b) => {
    await click('Dépendance');
    await shot('annex-controls');
    await page.getByRole('combobox', { name: 'Prochaine dépendance', exact: true }).selectOption(kind);
    move = await map(await click('Cadrer'));
    await move(a);
    await page.mouse.down();
    await move(b);
    await page.mouse.up();
    const data = await read();
    const s = data.plan.storeys[0];
    assert.equal(s.rooms.at(-1).kind, kind, await page.locator('aside').innerText());
    assert.match(await page.locator('.access-note').innerText(), /extérieur/);
    const doors = s.doors.filter(d => d.rooms.includes(s.rooms.length - 1));
    assert.equal(doors.length, 1);
    assert(doors[0].pilotCourt && !doors[0].front && doors[0].rooms[1] === null);
    return data;
  };
  await annex('workshop', [-20, -2], [-15, 2]);
  const usage = page.getByRole('combobox', { name: 'Usage de cette dépendance', exact: true });
  await usage.selectOption('store');
  assert.equal((await read()).plan.storeys[0].rooms.at(-1).kind, 'store');
  assert.equal((await undo()).plan.storeys[0].rooms.at(-1).kind, 'workshop');
  const yard = await annex('privy', [1, 6], [3, 8]);
  assert(Math.abs(yard.plan.storeys[0].rooms.at(-1).area - 1.21) < 0.001);
  const library = page.getByRole('combobox', { name: 'Bibliothèque locale', exact: true });
  await library.selectOption('culture');
  const outline = d => d.design.levels.map(l => l.parts.map(p => p.outer));
  await click('Cadrer');
  await shot('yard');
  await save('yard');
  await click('Voir le trajet');
  const source = page.getByRole('combobox', { name: 'Depuis', exact: true });
  await source.selectOption('0/14');
  await read();
  const route = await page.locator('.access-note').innerText();
  console.log(route.slice(-130));
  assert.match(route, /Atelier → Cour → Latrines/);
  await shot('outside-route');
  const rerolled = await click('Relancer le tirage');
  assert.deepEqual(outline(rerolled), outline(yard));
  assert.notEqual(rerolled.design.seed, yard.design.seed);
  assert.deepEqual(
    rerolled.plan.storeys[0].rooms.slice(-2).map(r => r.kind),
    ['workshop', 'privy'],
  );
  await undo();
  await undo();
  assert.deepEqual((await undo()).design, initial.design);
  let before = initial;
  for (let n = 0; n < 4; n++) {
    const site = await click('Autre bâtiment');
    assert(site.design.massingSeed, await page.locator('.plans-pilot-status').innerText());
    assert.notDeepEqual(outline(site), outline(before));
    await click('Cadrer');
    await shot('site-' + n);
    await save('site-' + n);
    before = site;
  }
  await page.locator('input[type=file]').setInputFiles(dir + 'site-0.mub.json');
  await page.waitForFunction(() => window.__v2Test.atelier().design.massingSeed === 3);
  const loaded = await read();
  const rolled = await click('Relancer le tirage');
  assert.notEqual(rolled.design.seed, loaded.design.seed);
  assert.deepEqual(outline(rolled), outline(loaded));
  await library.selectOption('mu-atelier:item:' + yard.design.name);
  await page.waitForFunction(() => window.__v2Test.atelier().design.seed === 2);
  assert.deepEqual(JSON.parse(JSON.stringify((await read()).design)), JSON.parse(JSON.stringify(yard.design)));
  assert.equal((await click('Relancer le tirage')).design.seed, 3);
  await page.locator('input[type=file]').setInputFiles(dir + 'yard.mub.json');
  await page.waitForFunction(() => window.__v2Test.atelier().design.seed === 2);
  assert.deepEqual(JSON.parse(JSON.stringify((await read()).design)), JSON.parse(JSON.stringify(yard.design)));
  assert.deepEqual(errors, []);
  console.log('Outbuildings, yard routes, four new sites, independent room draws, undo and import OK');
} finally {
  await browser.close();
}
