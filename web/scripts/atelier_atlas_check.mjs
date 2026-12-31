// Single-page V2 QA. Probe frame stalls and render every isolated row when --all is passed.
import assert from 'node:assert/strict';
import { launchV2Chrome, capturePage, captureProfile } from './v2_browser_driver.mjs';
const b = await launchV2Chrome({ profileWorker: 'atelier-sheets', backend: 'default', freshProfile: true, viewport: { width: 1540, height: 990 } });
const base = (process.env.V2_BASE ?? 'http://127.0.0.1:5305') + '/v2.html?atelier=1&plans=1&test=1&lang=fr&planches=1';
const dir = 'out/atelier/pilot-v4/';
const probe = process.argv.includes('--probe');
let p;
try {
  p = await capturePage(b);
  p.setDefaultTimeout(24000);
  const errors = [];
  p.on('pageerror', e => {
    errors.push(String(e));
    console.log('error', String(e));
  });
  p.on('crash', () => console.log('page crash'));
  p.on('console', m => {
    if (m.type() === 'error') console.log(m.text().slice(0, 160));
  });
  console.log(captureProfile(b).renderer);
  await p.addInitScript(() => {
    window.maxPause = 0;
    new PerformanceObserver(list => {
      for (const t of list.getEntries()) window.maxPause = Math.max(window.maxPause, t.duration);
    }).observe({ type: 'longtask', buffered: true });
  });
  const shot = name => p.screenshot({ path: dir + 'v17-' + name + '.png' });
  const jump = async i => {
    const row = p.locator('.sheet-row').nth(i - 1);
    const role = await row.getAttribute('data-role');
    const t = Date.now();
    await p.locator('.jump').selectOption(role);
    await row.locator('.picture:enabled').nth(4).waitFor();
    console.log(i, role, Date.now() - t, 'ms, longest task', await p.evaluate(() => window.maxPause));
  };
  if (process.argv.includes('--sites')) {
    const capture = async (id, folder) => {
      await p.locator('.jump').selectOption(id);
      const row = p.locator('.sheet-row[data-role="' + id + '"]');
      await row.locator('.picture:enabled').nth(4).waitFor();
      await row.screenshot({ path: dir + folder + '-' + id + '.png' });
      console.log(id, await row.locator('h2').textContent());
    };
    await p.goto(base);
    await p.locator('.picture:enabled').first().waitFor();
    const total = await p.locator('.sheet-row').count();
    const filter = p.locator('header select').filter({ has: p.locator('option[value="grounds"]') });
    await filter.selectOption('grounds');
    await p.locator('.sheet-row[data-role=charcoal]').waitFor({ state: 'attached' });
    const sites = await p.locator('.sheet-row').count();
    assert(sites > 100 && sites < total);
    for (const id of ['charcoal', 'charcoal_clamp', 'chinampa', 'open.cemetery', 'garden', 'funerary.mausoleum.ruin', 'open.common', 'open.garden', 'civic.arena']) await capture(id, 'after18');
    await filter.selectOption('buildings');
    await p.locator('.sheet-row[data-role=boat_gristmill]').waitFor({ state: 'attached' });
    assert.equal(await p.locator('.sheet-row').count(), total - sites);
    for (const id of ['boat_gristmill', 'funerary.mausoleum', 'monastic_dormitory', 'public_latrine', 'rural.watermill', 'civic.townhall', 'worship.monastery']) await capture(id, 'after18');
    await p.goto(base + '&culture=elven&q=dwelling');
    await capture('dwelling', 'elf18');
    await p.goto(base + '&view=cut&scope=buildings&q=boat_gristmill');
    await capture('boat_gristmill', 'cut18');
    assert.equal(await p.locator('.sheet-row').count(), 1);
    console.log('filters', sites, total - sites);
    assert.deepEqual(errors, []);
  } else if (process.argv.includes('--editor')) {
    await p.goto(base.replace('&planches=1', ''));
    await p.waitForFunction(() => window.__v2Test?.atelier?.()?.design?.levels?.length);
    const settled = () => p.evaluate(() => window.__v2Test.settled());
    const doc = () => p.evaluate(() => window.__v2Test.atelier().design);
    const btn = name => p.getByRole('button', { name, exact: true });
    const menus = p.locator('.generator > label select');
    const selectRole = async role => {
      const menu = menus.nth(0);
      if (!(await menu.locator('option[value="' + role + '"]').count())) {
        await menu.selectOption('@more');
        await p.keyboard.press('Escape');
      }
      await menu.selectOption(role);
    };
    const draw = async () => {
      await btn('Nouveau bâtiment').click();
      await settled();
      const d = await doc();
      console.log(d.role, d.culture, d.variant, d.levels.length, d.basements, await p.evaluate(() => window.__v2Test.atelier().warning));
      return d;
    };
    await settled();
    const state = p.locator('.exterior-state select');
    const before = await doc();
    for (const condition of ['new', 'maintained', 'weathered', 'neglected', 'ruin']) {
      await state.selectOption(condition);
      await p.waitForTimeout(300);
      const current = await doc();
      assert.equal(current.condition, condition);
      assert.deepEqual(current.levels, before.levels);
      console.log(condition, await p.evaluate(() => window.__v2Test.atelier().warning));
      await shot(condition);
    }
    await p.keyboard.press('Control+z');
    await settled();
    assert.equal((await doc()).condition, 'neglected');
    await state.selectOption('maintained');
    const detail = p.locator('.exterior-detail select');
    assert.equal(await detail.inputValue(), 'crafted');
    for (const mode of ['minimal', 'flat', 'v2', 'ultra', 'editing', 'crafted']) {
      await detail.selectOption(mode);
      await settled();
      assert.equal(await p.evaluate(() => window.__v2Test.atelier().detail), mode);
    }
    assert.deepEqual((await doc()).levels, before.levels);
    await btn('+ Cave').click();
    await settled();
    const cellar = await doc();
    assert(cellar.basements);
    await selectRole('commerce.skyscraper');
    await menus.nth(1).selectOption('european-organic');
    const first = await draw();
    assert.equal(first.role, 'commerce.skyscraper');
    assert(!first.basements);
    assert(!first.condition);
    await p.keyboard.press('Control+z');
    await settled();
    assert.deepEqual((await doc()).levels, cellar.levels);
    await p.keyboard.press('Control+y');
    await settled();
    assert.equal((await doc()).role, first.role);
    await menus.nth(1).selectOption('cyberpunk');
    const cyber = await draw();
    assert.equal(cyber.culture, 'cyberpunk');
    assert(cyber.levels.length > 20);
    assert(cyber.levels.every(l => l.layout.rooms.some(r => r.kind === 'privy')));
    await shot('tower');
    await menus.nth(2).selectOption('sky.twist');
    assert.equal((await draw()).variant, 'sky.twist');
    await shot('twist');
    await state.selectOption('neglected');
    await p.waitForTimeout(250);
    await shot('twist-worn');
    await selectRole('commerce.inn');
    await menus.nth(1).selectOption('european-organic');
    await draw();
    await p.waitForTimeout(300);
    await shot('inn-extra');
    await state.selectOption('neglected');
    await p.waitForTimeout(200);
    await shot('inn-worn');
    await state.selectOption('ruin');
    await p.waitForTimeout(200);
    await shot('inn-ruin');
    await p.goto(base + '&q=commerce.skyscraper&culture=cyberpunk');
    await p.locator('.picture:enabled').nth(4).waitFor();
    await shot('towers');
    assert.deepEqual(errors, []);
  } else {
    await p.goto(base + '&isolated=1&culture=european-organic');
    await p.locator('.picture:enabled').first().waitFor();
    assert.equal(await p.locator('.sheet-row').count(), 93);
    for (const i of [1, 15, 16, 17, 18, 19, 21, 35, 59, 93]) await jump(i);
    await shot(probe ? 'baseline' : 'last');
    if (!probe) {
      if (process.argv.includes('--all')) {
        for (let i = 1; i <= 93; i++) await jump(i);
      }
      await p.goto(base + '&culture=medina&lodging=1');
      await p.locator('.picture:enabled').nth(14).waitFor();
      await shot('medina');
      await p.goto(base + '&culture=european-organic');
      await p.locator('.picture:enabled').nth(9).waitFor();
      const total = await p.locator('.sheet-row').count();
      console.log('catalogue', total);
      assert(total > 500);
      await shot('catalogue');
      await jump(8);
      await p.locator('header select').first().selectOption('medina');
      await p.locator('.sheet-row').nth(7).locator('.picture:enabled').nth(4).waitFor();
      await shot('switched');
      assert(
        await p
          .locator('.sheet-row')
          .nth(7)
          .evaluate(row => row.offsetTop - row.parentElement.scrollTop < 100),
      );
      await p.locator('header select').last().selectOption('large');
      await shot('large');
      await jump(total);
      await shot('end');
    }
    assert.deepEqual(errors, []);
  }
} catch (e) {
  await p.screenshot({ path: dir + 'v17-error.png' }).catch(() => {});
  throw e;
} finally {
  await b.close();
}
