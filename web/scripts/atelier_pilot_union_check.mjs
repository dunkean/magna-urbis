import { samples } from './atelier_pilot_patterns.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { launchV2Chrome, capturePage, captureProfile, settleV2 } from './v2_browser_driver.mjs';

const base = process.env.V2_BASE ?? 'http://127.0.0.1:5301';
const dir = 'out/atelier/pilot-v4/';
await mkdir(dir, { recursive: true });
const browser = await launchV2Chrome({ profileWorker: 'atelier-union', backend: 'default', freshProfile: true, viewport: { width: 1680, height: 1040 } });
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
  const draw = async (from, to, op = 'Union') => {
    await click('Rectangle');
    await click(op);
    move = await map(await click('Cadrer'));
    await move(from);
    await page.mouse.down();
    await move(to);
    await page.mouse.up();
    return read();
  };
  const undo = async () => {
    await page.keyboard.press('Control+z');
    return read();
  };

  // Independent of the editor's own validator. Do not use any other floor.
  const check = (data, original) => {
    const s = data.plan.storeys[0],
      old = original.plan.storeys[0];
    assert(s.rooms.length > old.rooms.length);
    assert.deepEqual(data.plan.storeys.slice(1), original.plan.storeys.slice(1));
    assert.deepEqual(s.stairs, old.stairs);
    assert.equal(s.furniture?.length ?? 0, 0);
    assert.equal(s.doors.filter(d => d.front).length, 1);
    assert(!s.doors.some(d => d.rooms[1] !== null && (d.pilotCourt || d.front)));
    const publicRooms = new Set(['hall', 'passage', 'landing', 'gallery', 'shop', 'porch', 'gateway', 'court']);
    const reached = new Set(s.doors.filter(d => d.rooms[1] === null && (d.front || d.pilotCourt)).map(d => d.rooms[0]));
    for (const n of reached) {
      if (!publicRooms.has(s.rooms[n].kind)) continue;
      for (const {
        rooms: [a, b],
      } of s.doors)
        if (b !== null) {
          if (a === n) reached.add(b);
          if (b === n) reached.add(a);
        }
    }
    for (const [j, r] of s.rooms.entries()) {
      if (['passage', 'landing', 'hall', 'privy', 'stable', 'kitchen', 'shop'].includes(r.kind)) assert(reached.has(j), r.kind + ' ' + j);
      if (j >= old.rooms.length)
        assert(
          s.doors.some(d => d.rooms.includes(j)),
          'no door on added room',
        );
    }
    const privy = s.rooms.findIndex(r => r.kind === 'privy');
    const wcDoors = s.doors.filter(d => d.rooms.includes(privy));
    assert.equal(wcDoors.length, 1);
    for (const d of wcDoors) for (const n of d.rooms) if (n !== privy && n !== null) assert(publicRooms.has(s.rooms[n].kind), 'private shortcut via ' + s.rooms[n].kind);
    return s;
  };
  for (const [i, args] of samples.entries()) {
    const data = await draw(...args);
    const s = check(data, initial);
    if (i < 8)
      assert.deepEqual(
        s.doors.find(d => d.front),
        initial.plan.storeys[0].doors.find(d => d.front),
      );
    console.log(
      i,
      'new:',
      s.rooms
        .slice(14)
        .map(r => r.kind)
        .join(','),
      'notes:',
      data.warning,
    );
    if (i === 3) {
      assert.equal(await button('Voir le trajet').count(), 1);
      await shot('joined-thresholds');
      await click('Intérieur');
      await shot('joined');
      await click('Accès');
      const privy = s.rooms.findIndex(r => r.kind === 'privy');
      await page.getByRole('combobox', { name: /pièces/ }).selectOption('0/' + privy);
      await read();
      await click('Cadrer');
      const path = await page.locator('.access-note').innerText();
      console.log(await page.locator('.access-note p').innerText());
      assert.match(path, /Couloir → Latrines/);
      await shot('joined-route');
      const hall = s.rooms.findIndex(r => r.kind === 'hall');
      await page.getByRole('combobox', { name: 'Depuis', exact: true }).selectOption('0/' + hall);
      await read();
      assert.match(await page.locator('.access-note p').innerText(), /Salle commune → Couloir → Latrines/);
      await shot('hall-to-privy');
      await click('Effacer');
      const at = s.doors.find(d => d.rooms.includes(privy)).at;
      const locate = await map(data);
      await locate([at.x, at.y]);
      await page.mouse.down();
      await page.mouse.up();
      const isolated = await read();
      assert.equal(isolated.plan.storeys[0].doors.length, s.doors.length - 1);
      await click('Porte');
      await locate([at.x, at.y]);
      await shot('door-hover');
      await page.mouse.down();
      await page.mouse.up();
      const manual = await read();
      assert.equal(manual.plan.storeys[0].doors.length, s.doors.length);
      assert(manual.plan.storeys[0].doors.at(-1).rooms.includes(privy));
      assert.deepEqual((await undo()).design, isolated.design);
      await page.getByRole('group', { name: 'Intérieur', exact: true }).getByRole('button', { name: 'Sélection', exact: true }).click();
      await read();
      const repaired = await click('Relier les pièces');
      assert(repaired.plan.storeys[0].doors.some(d => d.rooms.includes(privy)));
      assert.deepEqual(repaired.plan.storeys[0].rooms, s.rooms);
      assert.deepEqual((await undo()).design, isolated.design);
      assert.deepEqual((await undo()).design, data.design);
      assert.deepEqual((await undo()).design, initial.design);
      await page.keyboard.press('Control+y');
      assert.deepEqual((await read()).design, data.design);
    }
    assert.deepEqual((await undo()).design, initial.design);
  }

  // The repeated drawing regression must check the actual shared seams,
  // not just that each new room has some (possibly exterior) way in.
  const checkWing = (before, after) => {
    const s = after.plan.storeys[0],
      k = before.plan.storeys[0].rooms.length;
    assert(s.rooms.length > k, after.warning);
    assert(
      s.doors.some(({ rooms: [a, b] }) => b !== null && a < k !== b < k),
      'no interior link across addition',
    );
    assert(!s.doors.some(({ rooms: [a, b] }) => (b !== null && ['chamber', 'host'].includes(s.rooms[a].kind) && s.rooms[b].kind === 'store') || (b !== null && s.rooms[a].kind === 'store' && ['chamber', 'host'].includes(s.rooms[b].kind))), 'bedroom-storage door');
    for (const storey of after.plan.storeys)
      for (const [j, r] of storey.rooms.entries()) {
        if (r.kind === 'chamber') assert(storey.windows.filter(w => w.room === j).length <= 1, 'too many windows in bedroom');
      }
    return s;
  };
  await click('Plan');
  const firstWing = await draw([-17, -7], [-11.5, -2], 'Ajouter');
  checkWing(initial, firstWing);
  const secondWing = await draw([-29, -7], [-17, 5], 'Ajouter');
  const chained = checkWing(firstWing, secondWing);
  const seen = new Set(chained.rooms.flatMap((r, i) => (i < initial.plan.storeys[0].rooms.length && ['hall', 'shop', 'passage'].includes(r.kind) ? [i] : [])));
  for (const i of seen) {
    const r = chained.rooms[i];
    if (!['hall', 'shop', 'passage', 'gallery'].includes(r.kind) && r.purpose !== 'guestLounge') continue;
    for (const door of chained.doors) if (door.rooms.includes(i)) for (const j of door.rooms) if (j !== null) seen.add(j);
  }
  const guest = chained.rooms.findIndex((r, i) => i >= firstWing.plan.storeys[0].rooms.length && r.kind === 'chamber');
  assert(guest >= 0 && seen.has(guest), 'guest room needs an internal route');
  await click('Cadrer');
  await shot('rear-left');
  await save('rear-left');
  const redraw = await click('Relancer le tirage');
  assert.notEqual(redraw.design.seed, 2, await page.locator('.plans-pilot-status').innerText());
  assert.deepEqual(
    redraw.design.levels.map(l => l.parts),
    secondWing.design.levels.map(l => l.parts),
  );
  assert.notDeepEqual(redraw.plan.storeys[0].rooms, secondWing.plan.storeys[0].rooms);
  await shot('rear-left-reroll');
  await save('rear-left-reroll');
  await undo();
  await undo();
  assert.deepEqual((await undo()).design, initial.design);
  const right = await draw([11.5, -2], [21.5, 10], 'Ajouter');
  const east = checkWing(initial, right);
  // From the courtyard to the new bedrooms, exclude the stable, tack
  // room and any service exit on the opposite side of the property.
  const court = new Set(east.doors.filter(d => d.rooms[1] === null && d.at.x === 6.5 && east.rooms[d.rooms[0]].kind === 'passage').map(d => d.rooms[0]));
  for (const i of court)
    if (east.rooms[i].kind === 'passage') {
      for (const d of east.doors) if (d.rooms.includes(i)) for (const j of d.rooms) if (j !== null) court.add(j);
    }
  assert.equal(east.rooms.filter((r, i) => r.kind === 'chamber' && court.has(i)).length, 2, 'no courtyard route to both bedrooms');
  assert(
    east.rooms.some(r => r.kind === 'stable' && r.area >= 27),
    'stable became too small',
  );
  await click('Cadrer');
  await shot('right-wing');
  await save('right-wing');
  assert.deepEqual((await undo()).design, initial.design);
  const broad = await draw([-23, -8], [-11, 12], 'Ajouter');
  const large = checkWing(initial, broad);
  assert(
    large.rooms.some(r => r.kind === 'dormitory'),
    'large lodging bay lacks sleeping quarters',
  );
  const textureArea = large.rooms.reduce(
    (sum, r) =>
      sum +
      ['x', 'y'].reduce((cost, axis) => {
        const coords = r.outline.map(p => p[axis]);
        return cost + (Math.max(...coords) - Math.min(...coords)) ** 2;
      }, 0),
    0,
  );
  assert(textureArea >= 1500, 'test must exceed texture budget, got ' + textureArea);
  await click('Cadrer');
  await shot('large-materials');
  await save('large-materials');
  assert.deepEqual((await undo()).design, initial.design);
  await click('Double');
  console.log('Attached wings, independent internal paths, room windows and reroll OK');
  const grown = await draw(...samples[3]);
  const exported = await save('relais');
  assert.equal(exported.atelierPilot.id, 'khan');
  assert.equal(exported.atelierPilot.engine, 'pilot');
  // Cutting an unrelated corner should not move the street door.
  const cut = await draw([-12, -8], [-10, -4], 'Retrait');
  assert.notDeepEqual(cut.design, grown.design);
  assert.deepEqual(
    cut.plan.storeys[0].doors.find(d => d.front),
    grown.plan.storeys[0].doors.find(d => d.front),
  );
  assert.deepEqual((await undo()).design, grown.design);
  const severed = await draw([-7, -1], [1, 2], 'Retrait');
  assert.deepEqual(severed.design, grown.design);
  assert.match(await page.locator('.access-note').innerText(), /Découpe en attente/);
  await shot('cut-pending');
  await click('Abandonner');
  const exposed = await draw([0, -4], [3, 2], 'Retrait');
  assert.notDeepEqual(exposed.design, grown.design);
  assert.deepEqual(
    exposed.plan.storeys[0].doors.find(d => d.front),
    grown.plan.storeys[0].doors.find(d => d.front),
  );
  assert.deepEqual((await undo()).design, grown.design);
  // A second addition must not unprotect a floor or destroy furniture.
  await click('Meuble');
  await click('Cadrer');
  move = await map(grown);
  await move([-9, 2]);
  await page.mouse.down();
  await page.mouse.up();
  const decorated = await read();
  assert(decorated.design.levels[0].fixed.furniture.some(f => f.pinned));
  const next = await draw([-7, 6], [-4, 9]);
  assert(next.plan.storeys[0].rooms.length > grown.plan.storeys[0].rooms.length);
  assert.deepEqual(next.design.levels[0].fixed.furniture, decorated.design.levels[0].fixed.furniture);
  const locked = await click('Relancer le tirage');
  assert.equal(locked.design.seed, 3);
  assert.deepEqual(locked.design.levels[0], next.design.levels[0]);
  await shot('two-additions');
  await save('deux-ailes');
  assert.deepEqual((await undo()).design, next.design);
  assert.deepEqual((await undo()).design, decorated.design);
  assert.deepEqual((await undo()).design, grown.design);
  const rolled = await click('Relancer le tirage');
  assert.equal(rolled.design.seed, 3);
  assert.deepEqual(
    rolled.design.levels.map(l => l.parts),
    grown.design.levels.map(l => l.parts),
  );
  assert.notDeepEqual(rolled.plan.storeys[0].rooms, grown.plan.storeys[0].rooms);
  const repeat = await click('Rétablir la graine');
  assert.deepEqual(repeat.plan.storeys[0].rooms, grown.plan.storeys[0].rooms);
  await page.reload();
  await page.waitForFunction(() => window.__v2Test?.atelier);
  assert.deepEqual((await read()).design, JSON.parse(JSON.stringify(repeat.design)));
  await page.getByRole('combobox', { name: 'Cas', exact: true }).selectOption('storey');
  await read();
  await click('Plan');
  await click('Étage 1');
  const upper = await click('Cadrer');
  move = await map(upper);
  const blocked = await draw([-4, 6], [1, 10]);
  assert.deepEqual(blocked.design, upper.design);
  assert.equal(await button('Garder et corriger').count(), 1);
  await shot('blocked');
  await click('Abandonner');
  assert.deepEqual((await read()).design, upper.design);
  await draw([-4, 6], [1, 10]);
  const override = await click('Garder et corriger');
  assert.notDeepEqual(override.design, upper.design);
  assert.match(await page.locator('.access-note').innerText(), /corriger/);
  assert.deepEqual((await undo()).design, upper.design);
  await page.locator('input[type=file]').setInputFiles(dir + 'deux-ailes.mub.json');
  await page.waitForFunction(() => {
    const state = window.__v2Test.atelier();
    return !!state.plan && state.design.role === 'commerce.caravanserai' && state.design.seed === 3;
  });
  const restored = await read();
  assert.deepEqual(JSON.parse(JSON.stringify(restored.design)), JSON.parse(JSON.stringify(locked.design)));
  assert.equal(await page.getByRole('combobox', { name: 'Cas', exact: true }).inputValue(), 'khan');
  const resumed = await click('Relancer le tirage');
  assert.equal(resumed.design.seed, 4);
  assert.deepEqual(resumed.design.levels[0], restored.design.levels[0]);
  // The graph alone would accept seed 11. Thickening the walls blocks
  // the stairs. An explicit seed never substitutes a different draw.
  const thick = structuredClone(exported);
  thick.levels[0].wallThickness = 0.9;
  thick.levels[0].partitionThickness = 0.5;
  await page.locator('input[type=file]').setInputFiles({ name: 'thick.mub.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(thick)) });
  await page.waitForFunction(() => window.__v2Test.atelier().design.levels[0].partitionThickness === 0.5);
  const previous = await read();
  await page.locator('.plans-pilot input').fill('11');
  const rejected = await click('Appliquer la graine');
  assert.deepEqual(rejected.design, previous.design);
  assert.match(await page.locator('.plans-pilot-status').innerText(), /Graine 11 refusée.*graine 12/);
  await shot('rejected-draw');
  const retry = await click('Relancer le tirage');
  assert.equal(retry.design.seed, 12);
  assert.equal(retry.design.levels[0].partitionThickness, 0.5);
  assert.deepEqual((await undo()).design, previous.design);
  assert.deepEqual(errors, []);
  console.log('Union checks passed');
} finally {
  await browser.close();
}
