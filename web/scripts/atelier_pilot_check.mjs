/** Browser check of the isolated build served by atelier_pilot.ps1 -Preview. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launchV2Chrome, capturePage, captureProfile, settleV2 } from './v2_browser_driver.mjs';

const base = process.env.V2_BASE ?? 'http://127.0.0.1:5301';
const browser = await launchV2Chrome({ profileWorker: 'atelier-pilot', backend: 'default', freshProfile: true, viewport: { width: 1680, height: 1040 } });
try {
  const page = await capturePage(browser);
  console.log(captureProfile(browser).renderer);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.setDefaultTimeout(10000);
  const read = async () => {
    await settleV2(page);
    const status = await page.locator('.plans-pilot-status').textContent();
    assert(!status.startsWith('Échec'), status);
    return page.evaluate(() => window.__v2Test.atelier());
  };
  const button = name => page.getByRole('button', { name, exact: true });
  const click = async name => {
    await button(name).click();
    return read();
  };
  const shot = async label => {
    await page.screenshot({ path: 'out/atelier/pilot-v4/' + label + '.png' });
  };
  const inspect = async name => {
    const a = await read();
    console.log(
      name,
      a.design.name,
      a.plan?.storeys.map(s => s.rooms.length),
      a.warning,
      await page
        .locator('aside label')
        .allTextContents()
        .then(ls => ls.find(l => l.includes('pièces'))?.slice(0, 40)),
    );
    assert(a.plan.storeys.every(s => !s.furniture?.length));
    assert(a.scene);
    await shot(name);
    return a;
  };
  await mkdir('out/atelier/pilot-v4', { recursive: true });
  await page.goto(base + '/v2.html?atelier=1&plans=1&compare=1&lang=fr&test=1');
  await page.waitForFunction(() => window.__v2Test?.atelier);
  const khan = await inspect('khan');
  for (const name of ['Relancer les plans', 'Autre plan', 'Redistribuer les fonctions']) {
    assert.equal(await button(name).count(), 0);
  }
  assert.equal(khan.design.role, 'commerce.caravanserai');
  assert.equal(khan.plan.storeys.length, 3);
  assert.equal(khan.design.seed, 2);
  assert(khan.plan.storeys[0].rooms.some(r => r.kind === 'stable' && r.area >= 27));
  assert(khan.plan.storeys[0].rooms.some(r => r.purpose === 'pantry'));
  await click('Étage 1');
  await inspect('gallery');
  await click('Étage 2');
  await inspect('top');
  await click('RDC');
  await click('Témoin MU nu');
  const old = await inspect('baseline');
  assert.notDeepEqual(old.plan, khan.plan);
  assert.deepEqual(
    old.design.levels.map(l => l.parts.map(p => p.outer)),
    khan.design.levels.map(l => l.parts.map(p => p.outer)),
  );
  await page.keyboard.press('Control+z');
  assert.deepEqual((await read()).plan, khan.plan);
  assert.equal(await button('Nouveau plan nu').getAttribute('aria-pressed'), 'true');
  const other = await click('Relancer le tirage');
  assert.equal(other.design.seed, 3);
  assert.notDeepEqual(other.plan, khan.plan);
  await shot('khan3');
  const fourth = await click('Relancer le tirage');
  await shot('khan4');
  for (const kind of ['hall', 'workshop']) {
    const position = a => {
      const r = a.plan.storeys[0].rooms.find(r => r.kind === kind);
      return [r.body, ...['x', 'y'].map(axis => r.outline.reduce((n, p) => n + p[axis], 0) / r.outline.length)];
    };
    const points = [khan, other, fourth].map(position);
    console.log(kind, points);
    for (let i = 1; i < points.length; i++) {
      const [a, x, y] = points[i - 1],
        [b, u, v] = points[i];
      assert(a !== b || Math.hypot(u - x, v - y) > 3, kind + ' did not move');
    }
  }
  assert.deepEqual((await click('Rétablir la graine')).plan, khan.plan);
  const change = async (name, value) => {
    const input = page.getByLabel(name, { exact: true });
    await input.fill(value);
    await input.press('Tab');
    return read();
  };
  await change('Nom du bâtiment', 'Le relais des Dunes');
  await change('Murs (cm)', '39');
  await page.getByRole('combobox', { name: 'Appliquer les textures', exact: true }).selectOption('all');
  await page.getByRole('combobox', { name: 'Façade', exact: true }).selectOption({ index: 1 });
  await read();
  await page.getByRole('combobox', { name: 'Fenêtres du niveau', exact: true }).selectOption('none');
  await read();
  const index = khan.plan.storeys[1].rooms.findIndex(r => r.kind === 'chamber');
  await page
    .locator('aside select')
    .filter({ has: page.locator('option[value="1/' + index + '"]') })
    .selectOption('1/' + index);
  await page.getByRole('combobox', { name: 'Sol', exact: true }).selectOption({ index: 1 });
  const edited = await read();
  assert(edited.design.levels[1].fixed.rooms[index].floor);
  const rerolled = await click('Relancer le tirage');
  assert.equal(rerolled.design.name, 'Le relais des Dunes');
  assert.equal(rerolled.design.levels[0].wallThickness, 0.39);
  assert(edited.design.levels[0].wallMaterial);
  assert(rerolled.design.levels.every(l => l.wallMaterial === edited.design.levels[0].wallMaterial));
  assert.equal(rerolled.plan.storeys[0].windows.length, 0);
  assert.deepEqual(
    rerolled.design.levels.map(l => l.parts),
    edited.design.levels.map(l => l.parts),
  );
  assert.deepEqual(rerolled.design.levels[1], edited.design.levels[1]);
  assert.notDeepEqual(rerolled.plan.storeys[0].rooms, edited.plan.storeys[0].rooms);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await read()).design, edited.design);
  await click('Relancer le tirage');
  await page.reload();
  await page.waitForFunction(() => window.__v2Test?.atelier);
  await read();
  const again = await click('Relancer le tirage');
  assert.equal(again.design.seed, 4);
  // Session storage is JSON. A direction component of -0 reopens as 0.
  assert.deepEqual(again.design.levels[1], JSON.parse(JSON.stringify(edited.design.levels[1])));
  await click('Étage 1 ◆');
  assert(!(await click('Déverrouiller')).design.levels[1].fixed);
  console.log('Room edit, name, walls, windows, volume IDs, locked stairs, undo and reload OK');
  for (const id of ['small', 'home', 'family', 'storey', 'shop']) {
    await page.getByRole('combobox', { name: 'Cas', exact: true }).selectOption(id);
    const a = await inspect(id);
    assert(a.plan.storeys[0].rooms.some(r => r.kind === 'privy'));
    await click('Témoin MU nu');
    assert.deepEqual((await click('Nouveau plan nu')).plan, a.plan);
    if (id === 'home') {
      await click('Volumes');
      await change('Hauteur (m)', '4.2');
      const enlarged = await click('+ 10 %');
      assert.notDeepEqual(enlarged.design.levels[0].parts, a.design.levels[0].parts);
      const fresh = await click('Relancer le tirage');
      assert.deepEqual(fresh.design.levels[0].parts, enlarged.design.levels[0].parts);
      assert.equal(fresh.design.levels[0].height, 4.2);
      await click('Verrouiller');
      await button('Relancer le tirage').click();
      await settleV2(page);
      assert.match(await page.locator('.plans-pilot-status').textContent(), /protégés/);
      assert.deepEqual((await page.evaluate(() => window.__v2Test.atelier())).plan, fresh.plan);
      await click('Déverrouiller');
      console.log('Resized body, height and all-locked refusal OK');
    }
  }
  // Check real landings, independently of the editor's route badges.
  function inside({ x, y }, ring) {
    let hit = false;
    for (const [i, p] of ring.entries()) {
      const q = ring[(i + 1) % ring.length];
      if (p.y > y !== q.y > y && x < p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y)) hit = !hit;
    }
    return hit;
  }
  const checkLevels = (a, label) => {
    const floors = a.plan.storeys;
    const ground = a.design.basements ?? 0;
    console.log(label, a.design.seed, ground, floors.map(f => f.rooms.map(r => r.kind).join(',')).join(' / '), a.warning);
    assert(!a.warning.includes('sans accès'), a.warning);
    assert(!a.warning.includes('test de marche'), a.warning);
    for (const [i, s] of floors.entries()) {
      assert(!s.furniture?.length);
      if (i < ground) {
        assert(!s.windows.length);
        assert(
          s.rooms.some(r => r.kind === 'store' || r.kind === 'buttery'),
          label + ' missing storage',
        );
      }
      if (i !== ground) assert(s.doors.every(d => d.rooms[1] !== null));
      if (i > 0)
        assert(
          s.stairs.some(t => floors[i - 1].stairs.some(u => JSON.stringify(u) === JSON.stringify(t))),
          label + ' missing flight ' + i,
        );
      if (i > 0 && i <= ground) {
        for (const t of s.stairs.filter(t => floors[i - 1].stairs.some(u => JSON.stringify(u) === JSON.stringify(t)))) {
          const room = s.rooms.find(r => inside(t.head, r.outline));
          assert(room && !['host', 'chamber', 'servants', 'dormitory', 'cell'].includes(room.kind), label + ' cellar stair in sleeping quarters');
        }
      }
      for (const [j, r] of s.rooms.entries())
        if (r.kind === 'chamber') {
          assert(s.windows.filter(w => w.room === j).length <= 1, label + ' bedroom window allowance');
        }
      if (i > ground) {
        assert.notDeepEqual(s.rooms, floors[ground].rooms);
        assert(
          s.rooms.some(r => ['chamber', 'dormitory', 'hall', 'host'].includes(r.kind)),
          label + ' only circulation upstairs',
        );
      }
    }
  };
  for (const id of ['khanCellar', 'houseCellar', 'home', 'small']) {
    await page.getByRole('combobox', { name: 'Cas', exact: true }).selectOption(id);
    const before = await read();
    if (id.endsWith('Cellar')) checkLevels(before, id);
    const raised = await click('+ Étage');
    assert.equal(raised.design.levels.length, before.design.levels.length + 1);
    checkLevels(raised, id + ' upstairs');
    await shot(id + '-upper');
    const dug = await click('+ Cave');
    assert.equal(dug.design.basements, (before.design.basements ?? 0) + 1);
    checkLevels(dug, id + ' downstairs');
    const changed = await click('Relancer le tirage');
    assert.equal(changed.design.seed, dug.design.seed + 1);
    assert.deepEqual(
      changed.design.levels.map(l => l.parts),
      dug.design.levels.map(l => l.parts),
    );
    checkLevels(changed, id + ' rerolled');
    await shot(id + '-cellar');
    await page.keyboard.press('Control+z');
    // The generation fallback counter is transient. Compare all stored levels.
    assert.deepEqual((await read()).design, dug.design);
    if (id === 'khanCellar') {
      const locked = await click('Verrouiller');
      const around = await click('Relancer le tirage');
      assert.deepEqual(around.design.levels[0], locked.design.levels[0]);
      checkLevels(around, 'locked cellar');
      await click('Déverrouiller');
      await click('Étage 3');
      const extra = await click('+ Étage');
      checkLevels(extra, 'tower extension');
      assert.equal(extra.design.levels.at(-1).parts.length, 2);
      checkLevels(await click('Relancer le tirage'), 'tower rerolled');
    }
  }
  await page.getByRole('spinbutton', { name: 'Graine', exact: true }).fill('71');
  const b = await click('Appliquer la graine');
  assert.equal(b.design.seed, 71);
  await page.reload();
  await page.waitForFunction(() => window.__v2Test?.atelier);
  assert.deepEqual((await read()).plan, JSON.parse(JSON.stringify(b.plan)));
  await page.getByRole('combobox', { name: 'Cas', exact: true }).selectOption('khan');
  await read();
  await click('Volumes');
  const underWing = await click('Cave sous cette aile');
  assert.equal(underWing.design.levels[0].parts.length, 1);
  assert.equal(underWing.design.levels[1].parts.length, 5);
  checkLevels(underWing, 'cellar under one wing');
  const wingReroll = await click('Relancer le tirage');
  assert.deepEqual(wingReroll.design.levels[0].parts, underWing.design.levels[0].parts);
  checkLevels(wingReroll, 'partial cellar rerolled');
  await shot('wing-cellar');
  assert.equal(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('mu-atelier:')).length), 0);
  await button('Retour à l’atelier').click();
  await page.waitForURL(url => !url.searchParams.has('plans'));
  await page.waitForFunction(() => window.__v2Test?.atelier);
  await settleV2(page);
  assert.equal(await page.locator('.plans-pilot').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Pilot comparison, seeds, undo and draft isolation OK');
} finally {
  await browser.close();
}
