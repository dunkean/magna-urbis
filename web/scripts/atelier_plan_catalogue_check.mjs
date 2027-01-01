import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { launchV2Chrome, capturePage, captureProfile, settleV2 } from './v2_browser_driver.mjs';

const base = process.env.V2_BASE ?? 'http://127.0.0.1:5303';
const dir = 'out/atelier/';
await mkdir(dir, { recursive: true });
const browser = await launchV2Chrome({ profileWorker: 'atelier-catalogue', backend: 'default', freshProfile: true, viewport: { width: 1680, height: 1040 } });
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
  await page.goto(base + '/v2.html?atelier=1&lang=fr&test=1');
  await page.waitForFunction(() => window.__v2Test?.atelier);
  await read();
  const bar = page.locator('.generator');
  await bar.locator('select').nth(0).selectOption('commerce.caravanserai');
  const initial = await click('Nouveau bâtiment');
  assert.equal(initial.design.role, 'commerce.caravanserai');
  const outline = d => d.design.levels.map(l => l.parts.map(p => p.outer));
  assert.equal(await page.getByText('Comparaison des plans').count(), 0);
  let before = initial;
  await shot('depart8');
  const wc = d => d.plan.storeys[d.design.basements ?? 0].rooms.some(r => r.kind === 'privy');
  const ultra = await click('Ultra');
  assert(ultra.scene && ultra.ultra && !ultra.cut);
  assert.equal(await button('Ultra').getAttribute('aria-pressed'), 'true');
  assert(wc(initial), 'missing caravanserai ground-floor toilets');
  await click('Étage 1');
  const redraw = await click('Refaire les pièces');
  assert.equal(redraw.active, 1);
  assert(redraw.cut && redraw.ultra);
  assert(!redraw.plan.storeys[1].rooms.some(r => r.kind === 'privy'));
  assert.notEqual(redraw.design.seed, initial.design.seed);
  assert(wc(redraw));
  const arrangement = (d, i) => {
    const { rooms, doors } = d.plan.storeys[i];
    return [rooms, doors];
  };
  assert.notDeepEqual(arrangement(redraw, 1), arrangement(initial, 1), 'upper floor unchanged');
  assert.deepEqual(outline(redraw), outline(initial));
  const furnished = await click('Meubler les pièces vides');
  assert(furnished.design.levels[1].fixed);
  assert(furnished.plan.storeys[1].furniture?.length);
  assert.deepEqual(arrangement(furnished, 1), arrangement(redraw, 1));
  assert.deepEqual(furnished.design.levels[0], redraw.design.levels[0]);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await read()).design, redraw.design);
  await click('RDC');
  const toggled = await click('Étage supérieur');
  if (!toggled.ghostAbove) await click('Étage supérieur');
  const ghost = await click('Refaire les pièces');
  assert(ghost.ghostAbove && wc(ghost));
  assert.notEqual(ghost.design.seed, redraw.design.seed);
  await click('Étage 1');
  before = ghost;
  console.log('Floor and ghost OK', redraw.design.seed, ghost.design.seed);
  for (let i = 1; i <= 4; i++) {
    const next = await click('Nouveau bâtiment');
    console.log(
      'Draw',
      i,
      next.design.seed,
      next.design.levels.map(l => l.parts.length),
      next.warning,
    );
    assert(wc(next), 'missing caravanserai privy on draw ' + i);
    assert.notDeepEqual(outline(next), outline(before));
    assert.deepEqual(next.design.lot, initial.design.lot);
    assert.equal(next.design.role, initial.design.role);
    assert.equal(next.design.culture, initial.design.culture);
    for (const level of next.design.levels) for (const part of level.parts) if (['gable', 'hip'].includes(part.roof)) assert(part.pitch > 0, 'Pitched roof with zero rise');
    assert.equal(next.active, next.design.basements ?? 0);
    assert.equal(next.cut, false);
    assert(next.ultra);
    assert.equal(next.plan.storeys.length, next.design.levels.length);
    assert(!next.plan.storeys.slice(next.active + 1).some(l => l.rooms.some(r => r.kind === 'privy')));
    if (await button('Voir le toit').isVisible()) await click('Voir le toit');
    assert(await button('Coupe').isVisible());
    await shot('tirage8-' + i);
    await save('tirage8-' + i);
    before = next;
  }
  if (before.design.levels.length > 1) await click('Étage 1');
  const rooms = await click('Refaire les pièces');
  assert(wc(rooms));
  if (before.design.levels.length > 1) assert.equal(rooms.active, 1);
  await click('RDC');
  assert.deepEqual(outline(before), outline(rooms));
  assert.equal(rooms.design.massingSeed, before.design.massingSeed);
  assert.notDeepEqual(
    rooms.plan.storeys.map(s => s.rooms),
    before.plan.storeys.map(s => s.rooms),
  );
  assert(await button('Voir le toit').isVisible());
  await shot('pieces8');
  await save('pieces8');
  if (process.argv.includes('--rerolls')) {
    assert.deepEqual(errors, []);
    console.log('Ultra, room furnishing, undo and upper-floor redraws OK');
  } else await fullCatalogue();
  async function fullCatalogue() {
    async function generate(role, culture, wealth, seed, name, variant = 'auto') {
      assert(await bar.isVisible());
      const menus = bar.locator('select');
      await menus.nth(1).selectOption(culture);
      await menus.nth(0).selectOption(role);
      await menus.nth(2).selectOption(variant);
      await bar.locator('summary').click();
      for (const [index, value] of [
        [2, wealth],
        [3, seed],
      ]) {
        const input = bar.locator('input').nth(index);
        await input.fill(String(value));
        await input.blur();
      }
      const result = await click('Nouveau bâtiment');
      console.log(name, result.design.role, result.design.lot, result.warning?.slice(0, 200));
      await shot(name);
      assert.equal(result.design.role, role);
      assert.equal(result.design.culture, culture);
      assert.equal(result.design.lot.wealth, wealth / 100);
      assert.equal(result.design.seed, seed);
      await save(name);
      return result;
    }
    const first = await generate('dwelling', 'hanseatic', 20, 1, 'rue');
    const second = await click('Refaire les pièces');
    assert.deepEqual(outline(first), outline(second));
    assert.notEqual(first.design.seed, second.design.seed);
    const third = await click('Nouveau bâtiment');
    assert.notDeepEqual(outline(second), outline(third));
    await page.keyboard.press('Control+z');
    assert.deepEqual(outline(await read()), outline(second));
    const library = page.getByRole('combobox', { name: 'Bibliothèque locale', exact: true });
    await library.selectOption('culture');
    const copy = await generate('dwelling', 'hanseatic', 20, 5, 'collection', 'collection');
    assert.deepEqual(outline(copy), outline(second));
    const rich = await generate('dwelling', 'hanseatic', 85, 1, 'rue-riche');
    const courtyard = await generate('dwelling', 'medina', 85, 1, 'maison-medina');
    assert.notDeepEqual(outline(rich), outline(first));
    assert.notDeepEqual(outline(rich), outline(courtyard));
    await generate('dwelling.farm', 'european-organic', 85, 1, 'ferme');
    await generate('commerce.inn', 'medina', 85, 1, 'auberge');
    await generate('civic.academy', 'medina', 85, 1, 'academie');
    await generate('defence.castle.european', 'european-organic', 85, 1, 'chateau');
    assert(await button('Coupe').isVisible());
    await shot('chateau-toits');
    const caravan = await generate('commerce.caravanserai', 'european-organic', 85, 1, 'relais7');
    const ground = caravan.plan.storeys[0];
    for (const kind of ['privy', 'stable', 'kitchen', 'hall'])
      assert(
        ground.rooms.some(r => r.kind === kind),
        kind,
      );
    assert(
      ground.doors.some(d => d.courtDoor && ['passage', 'hall'].includes(ground.rooms[d.rooms[0]].kind)),
      'missing shortcut to yard',
    );
    const changed = await click('Refaire les pièces');
    assert.deepEqual(outline(changed), outline(caravan));
    assert.notEqual(changed.design.seed, caravan.design.seed);
    const reopened = await click('Nouveau bâtiment');
    assert.notDeepEqual(outline(reopened), outline(caravan));
    await shot('relais-variante');
    await save('relais-variante');
    const north = await generate('commerce.caravanserai', 'hanseatic', 55, 9, 'hansa-wings');
    assert(wc(north));
    assert(
      north.plan.storeys[1].doors.some(d => d.rooms.every(i => i !== null) && d.rooms.some(i => north.plan.storeys[1].rooms[i].body === 2)),
      'upper wing cut off by stair',
    );
    const stable = await generate('commerce.stable', 'medina', 55, 631, 'ecurie-autonome');
    const stalls = stable.plan.storeys[0];
    assert(
      stalls.doors.some(d => d.front && stalls.rooms[d.rooms[0]].kind === 'stable'),
      'horses need direct outdoor access',
    );
    assert(
      stalls.rooms.some(r => r.kind === 'tack'),
      'missing tack room',
    );
    assert(
      stalls.doors.some(d => d.courtDoor && ['passage', 'hall'].includes(stalls.rooms[d.rooms[0]].kind)),
      'missing independent service entrance',
    );
    await button('Modèles').click();
    await button('Études historiques').click();
    await page.locator('.model-option button').nth(3).waitFor();
    await shot('etudes');
    await page.getByRole('button', { name: /Chambord/ }).click();
    const model = await read();
    assert.match(model.design.name, /Chambord/);
    await shot('chambord');
    await save('chambord');
    await library.selectOption('blank');
    assert.equal((await read()).design.levels[0].parts.length, 0);
    assert.deepEqual(errors, []);
    for (const width of [1366, 1024, 640]) {
      await page.setViewportSize({ width, height: 900 });
      await read();
      for (const action of ['Nouveau bâtiment', 'Refaire les pièces']) {
        const box = await button(action).boundingBox();
        assert(box && box.x >= 0 && box.x + box.width <= width + 1 && box.y < 260, action + ' outside viewport at ' + width);
      }
    }
    console.log('Catalogue OK');
  }
} finally {
  await browser.close();
}
