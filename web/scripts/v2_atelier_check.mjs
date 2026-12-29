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
  const reveal = async () => {
    if (!(await page.locator('.generator').isVisible())) await page.locator('.generator-toggle').click();
  };
  const click = async label => {
    if (['Générer le bâtiment', 'Garder les volumes', 'Modèles'].includes(label)) await reveal();
    await page.getByRole('button', { name: label, exact: true }).click();
  };
  const choose = async (label, value) => {
    if (['Fonction', 'Architecture', 'Variante'].includes(label)) await reveal();
    return page.getByRole('combobox', { name: label, exact: true }).selectOption(value);
  };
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
  await reveal();
  const widths = await page.locator('.generator > label select').evaluateAll(nodes => nodes.map(n => n.clientWidth));
  assert.equal(widths.length, 3);
  assert(
    widths.every(w => w >= 140),
    'Generation controls must remain legible',
  );
  assert.equal(initial.plan.storeys.length, 2);
  assert(!/simplifi/.test(initial.warning));
  assert(initial.plan.storeys[0].rooms.length > 1 && initial.plan.storeys[0].windows.length);
  assert(initial.plan.storeys[0].stairs.length);
  await click('Toits');
  assert.equal((await read()).active, 1);
  const pictures = new Set();
  for (const kind of ['flat', 'gable', 'cone', 'dome', 'hip', 'none', 'barrel', 'shed', 'tent', 'pyramid', 'ring']) {
    await page.locator('[data-roof="' + kind + '"]').click();
    const snapshot = await read();
    assert.equal(snapshot.design.levels[1].parts[0].roof, kind);
    assert.deepEqual(snapshot.design.levels[0], initial.design.levels[0]);
    const image = await page.locator('.model canvas').screenshot();
    pictures.add(image.toString('base64'));
    assert.equal(
      await page
        .locator('.notice')
        .textContent()
        .then(s => !s || s.includes('visible')),
      true,
    );
  }
  assert.equal(pictures.size, 11);
  await show('profiles');
  await choose('Bibliothèque locale', 'inn');
  await read();
  const baseline = (await read()).design;
  const grip = await page.locator('.lift').boundingBox();
  await page.mouse.move(grip.x + 12, grip.y + 10);
  await page.mouse.down();
  await page.mouse.move(grip.x + 12, grip.y - 35, { steps: 4 });
  await page.mouse.up();
  assert((await read()).design.levels[0].height > initial.design.levels[0].height);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await read()).design, baseline);
  assert.deepEqual((await read()).plan.storeys, initial.plan.storeys);
  await click('Étage supérieur');
  assert.equal((await read()).ghostAbove, false);
  await click('Étage supérieur');
  await click('Intérieur');
  await show('cut');
  const model = await page.locator('.model canvas').boundingBox();
  const cx = model.x + model.width / 2,
    cy = model.y + model.height / 2;
  await page.mouse.click(cx, cy);
  const from3d = (await read()).selectedRoom;
  assert.notEqual(from3d, undefined);
  await page.mouse.down();
  await page.mouse.move(cx + 95, cy + 40, { steps: 8 });
  await page.mouse.up();
  assert.equal((await read()).selectedRoom, from3d);
  await click('Recentrer la vue 3D');
  await drag(0.34, 0.43, 0.34, 0.43);
  const picked = await read();
  assert.notEqual(picked.selectedRoom, undefined);
  await show('selected');
  await choose('Appliquer les textures', 'all');
  await choose('Parois intérieures', 'brick');
  await read();
  await choose('Façade', 'stone');
  await read();
  const thickness = page.getByRole('spinbutton', { name: 'Murs (cm)', exact: true });
  await thickness.fill('55');
  await thickness.press('Enter');
  const decorated = await read();
  assert.equal(decorated.plan.storeys[0].wall, 0.55);
  assert(decorated.design.levels.every(l => l.innerMaterial === 'brick' && l.wallMaterial === 'stone'));
  assert.deepEqual(decorated.plan.storeys[0].furniture, initial.plan.storeys[0].furniture);
  await show('thick');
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
  await drag(0.7, 0.47, 0.91, 0.61);
  const expanded = await read();
  assert.equal(expanded.design.levels[0].parts.length, 2);
  assert.deepEqual(expanded.design.levels[0].parts[0], rectangle.design.levels[0].parts[0]);
  assert(expanded.plan.storeys[0].rooms.length >= rectangle.plan.storeys[0].rooms.length);
  assert.deepEqual(expanded.plan.storeys[0].furniture?.slice(0, rectangle.plan.storeys[0].furniture?.length), rectangle.plan.storeys[0].furniture);
  await show('extension');
  await page.keyboard.press('Control+z');
  assert.deepEqual((await read()).plan.storeys, rectangle.plan.storeys);
  await click('Superposer');
  await drag(0.7, 0.47, 0.91, 0.61);
  assert.equal((await read()).design.levels[0].parts.length, 2);
  await click('Toits');
  await choose('Couverture de la sélection', 'slate');
  const covers = (await read()).design.levels[0].parts.map(p => p.coverMaterial);
  assert.equal(covers.filter(x => x === 'slate').length, 1);
  await page.keyboard.press('Control+z');
  await read();
  await click('Tout sélectionner');
  await click('Fusionner les toits');
  const merged = await read();
  assert(merged.design.levels[0].parts[0].roofGroup);
  assert.equal(merged.design.levels[0].parts[0].roofGroup, merged.design.levels[0].parts[1].roofGroup);
  await show('roofs');
  await click('Séparer');
  assert(!(await read()).design.levels[0].parts[0].roofGroup);
  for (let n = 0; n < 3; n++) {
    await page.keyboard.press('Control+z');
    await read();
  }
  await click('Volumes');
  await click('Rectangle');
  for (const role of ['worship.parish', 'civic.theatre', 'open.common', 'commerce.inn']) {
    await choose('Fonction', role);
    await click('Garder les volumes');
    const changed = await read();
    console.log(role, changed.plan.recipe, summary(changed), changed.warning);
    assert(changed.plan.storeys[0].rooms.length);
    if (role === 'open.common') assert.equal(changed.plan.storeys[0].wall, 0);
  }
  await click('Retrait');
  await drag(0.41, 0.44, 0.59, 0.56);
  const court = await read();
  console.log('courtyard', summary(court), court.warning);
  assert.equal(court.design.levels[0].parts[0].holes.length, 1);
  await page.keyboard.press('Control+z');
  assert.equal((await read()).design.levels[0].parts[0].holes.length, 0);
  await page.keyboard.press('Control+y');
  await click('+ Étage');
  await show('courtyard');
  assert.equal((await read()).design.levels[1].parts[0].holes.length, 1);
  await choose('Architecture', 'japanese-jokamachi');
  await choose('Fonction', 'defence.tower');
  await click('Générer le bâtiment');
  const tower = await read();
  console.log('tower', summary(tower), tower.warning);
  assert(tower.design.entrance);
  await show('tower');
  await choose('Bibliothèque locale', 'blank');
  await click('Cercle');
  await drag(0.5, 0.5, 0.75, 0.5);
  assert((await read()).design.levels[0].parts[0].outer.length >= 16);
  await click('Intérieur');
  await drag(0.5, 0.5, 0.5, 0.5);
  assert.notEqual((await read()).selectedRoom, undefined);
  await choose('Pièce', 'workshop');
  const workshop = (await read()).plan.storeys[0];
  const bench = workshop.furniture.findIndex(i => i.kind === 'workbench');
  assert(bench >= 0);
  await choose('Objet', String(bench));
  await click('Épingler');
  await read();
  await click('Remeubler');
  assert((await read()).plan.storeys[0].furniture.some(i => i.pinned && i.kind === 'workbench'));
  await click('Vider');
  assert.deepEqual((await read()).plan.storeys[0].furniture, [{ ...workshop.furniture[bench], pinned: true }]);
  await click('Remeubler');
  await read();
  await choose('Sol', 'tiles');
  const edited = await read();
  assert(edited.design.levels[0].fixed.rooms.some(r => r.kind === 'workshop'));
  assert(edited.design.levels[0].fixed.rooms.some(r => r.floor === 'tiles'));
  await show('round');
  await click('Déverrouiller');
  assert.deepEqual((await read()).plan.storeys, edited.plan.storeys);
  await click('Tracer un mur');
  await drag(0.4, 0.43, 0.57, 0.43);
  const walled = await read();
  assert(walled.design.levels[0].looseWalls?.length, await page.locator('.notice').textContent());
  await show('wall');
  await page.keyboard.press('Control+z');
  await read();
  await click('Sélection');
  await choose('Bibliothèque locale', 'inn');
  const current = await read();
  await choose('Fonction', 'defence.fort');
  assert.deepEqual((await read()).design, current.design);
  await choose('Variante', 'defence.castle.european');
  await click('Générer le bâtiment');
  const castle = await read();
  console.log('castle', castle.design.role, summary(castle), castle.warning, await page.locator('.notice').textContent());
  assert.equal(castle.design.role, 'defence.castle.european');
  assert(castle.design.levels.length > 2);
  assert(castle.design.levels[0].parts.some(p => p.program === 'rampart'));
  await show('castle');
  await click('Intérieur');
  await show('castle-cut');
  await click('Volumes');
  await page.keyboard.press('Control+z');
  assert.deepEqual((await read()).design, current.design);
  await click('Modèles');
  await page.locator('.models [data-role="worship.cathedral"]:enabled').waitFor();
  await page.locator('.models [data-role="defence.tower"]:enabled').waitFor();
  await show('models');
  await page.locator('.models [data-role="worship.cathedral"]').first().click();
  const church = await read();
  console.log('church', church.design.role, summary(church), church.warning, await page.locator('.notice').textContent());
  assert.equal(church.design.role, 'worship.cathedral');
  assert(church.plan.storeys[0].rooms.length > 0);
  await show('cathedral');
  await choose('Bibliothèque locale', 'culture');
  const custom = 'mu-atelier:item:' + church.design.name;
  await reveal();
  const localVariant = page.getByRole('combobox', { name: 'Variante', exact: true });
  assert(await localVariant.evaluate((node, value) => Array.from(node.options).some(o => o.value === value), custom));
  await choose('Architecture', 'japanese-jokamachi');
  assert(!(await localVariant.evaluate((node, value) => Array.from(node.options).some(o => o.value === value), custom)));
  page.once('dialog', d => d.accept());
  await choose('Bibliothèque locale', 'all');
  await choose('Variante', custom);
  await click('Générer le bâtiment');
  const clone = await read();
  assert.equal(clone.design.culture, 'japanese-jokamachi');
  assert.deepEqual(clone.plan.storeys, church.plan.storeys);
  await page.reload();
  await page.waitForFunction(() => window.__v2Test?.atelier);
  assert.deepEqual((await read()).plan.storeys, clone.plan.storeys);
  // Exercise the real worker and document validator without drawing 1,000 WebGL scenes.
  if (process.env.MU_ATELIER_SERIES) {
    const n = Number(process.env.MU_ATELIER_SERIES);
    for (const [role, variant] of [
      ['civic.academy', 'campus.dormitories'],
      ['worship.parish', 'church.rectory'],
      ['elite.palace', 'palace.courts'],
      ['defence.fort', 'fort.bailey'],
      ['funerary.mausoleum', 'tomb.galleries'],
    ]) {
      const start = Date.now();
      const result = await page.evaluate(
        async ({ role, variant, n }) => {
          const failures = [],
            patterns = new Set(),
            totals = {};
          const add = (name, yes) => {
            if (yes) totals[name] = (totals[name] ?? 0) + 1;
          };
          for (let seed = 1; seed <= n; seed++) {
            try {
              const { uses, furniture, parts, warnings, access } = await window.__v2Test.atelierProbe(role, variant, true, seed);
              if (variant === 'campus.dormitories') {
                const broken = access.findIndex(f => !f.passages || f.disconnected || f.privateStairs || f.indirect);
                if (broken !== -1) throw Error('Public circulation on floor ' + broken + ' ' + JSON.stringify(access[broken]));
                add('publicAccess', true);
              }
              if (!uses.length) throw Error('Empty plan');
              patterns.add(parts.join('/'));
              add(
                'access',
                warnings.some(w => /sans accès|aucune entrée|escalier|palier/.test(w)),
              );
              add(
                'missingFitting',
                warnings.some(w => w.includes('mobilier requis')),
              );
              add(
                'compact',
                warnings.some(w => w.includes('Programme réduit')),
              );
              add('multipleKitchens', uses.filter(x => x === 'kitchen').length > 1);
              add('oneAltar', furniture.filter(x => x === 'altar').length === 1);
              add('equipped', furniture.length > 0);
              add('residential', furniture.includes('bed') && uses.includes('kitchen'));
              add('school', ['classroom', 'library', 'refectory', 'dormitory', 'kitchen'].every(x => uses.includes(x)) && furniture.includes('bed'));
            } catch (e) {
              failures.push([seed, String(e)]);
            }
          }
          return { patterns: patterns.size, totals, failures };
        },
        { role, variant, n },
      );
      console.log('series', variant, n, (Date.now() - start) / 1000, JSON.stringify(result));
      assert.deepEqual(result.failures, []);
      assert.equal(result.totals.equipped, n);
    }
  }
  if (process.env.MU_ATELIER_CATALOGUE) {
    const catalogue = await page.evaluate(async () => {
      const roles = Array.from(document.querySelector('.generator label select').options, o => o.value);
      const failures = [],
        notes = [];
      for (const role of roles) {
        try {
          const r = await window.__v2Test.atelierProbe(role, 'auto', true);
          if (!r.rooms.length || r.rooms.some(count => !count)) throw Error('empty');
          if (r.note) notes.push([role, r.note]);
        } catch (e) {
          failures.push([role, String(e)]);
        }
      }
      return { total: roles.length, failures, notes };
    });
    console.log('catalogue', catalogue.total, catalogue.notes.length, catalogue.failures);
    const { writeFile } = await import('node:fs/promises');
    await writeFile('out/atelier/catalogue.json', JSON.stringify(catalogue, null, 2));
    assert.deepEqual(catalogue.failures, []);
  }
  const item = k => ({
    id: 'standalone-' + k,
    center: { x: 50, y: 50 },
    angle: 0,
    lot: [24, 18],
    role: 'commerce.inn',
    seed: 'workshop',
    culture: 'european-organic',
    ruin: false,
    rings: [
      [
        { x: 0, y: 0 },
        { x: 12, y: 0 },
        { x: 12, y: 8 },
        { x: 0, y: 8 },
      ],
    ],
    storeys: 2,
  });
  await page.locator('input[type=file]').setInputFiles({ name: 'standalone.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ standaloneBuildings: [item(1), item(2)] })) });
  await page.locator('.picker .model-list button').last().click();
  assert((await read()).design.name.includes('standalone-2'));
  await page.setViewportSize({ width: 390, height: 844 });
  await show('mobile');
  assert(await page.locator('.atelier > header').evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1480, height: 920 });
  await page.goto(V2_BASE + '/v2.html?test=1&lang=fr');
  await page.waitForFunction(() => window.__v2Test && !window.__v2Test.atelier);
  assert.equal(await page.locator('.atelier').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Atelier OK');
} finally {
  await browser.close();
}
