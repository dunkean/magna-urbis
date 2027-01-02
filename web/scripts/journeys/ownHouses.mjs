/** The houses drawn from a documented type or a plan of their own, changed by hand: they keep their street front and their shape.
 *   own:<culture> */
import { writeFileSync } from 'node:fs';
import { houseNearCentre } from './journeys.mjs';

/** What the map holds of the house nearest the centre: its walls, its front and its plan. */
const shown = (page, at) =>
  page.evaluate(({ x, y }) => {
    const world = window.__v2Test.world(),
      buildings = window.__v2Test.shownBuildings(world.settlements[0].key);
    const far = b => Math.hypot(...['x', 'y'].map(axis => b.footprint[0].outer.reduce((sum, p) => sum + p[axis] / b.footprint[0].outer.length, 0) - { x, y }[axis]));
    const house = [...buildings].sort((a, b) => far(a) - far(b))[0],
      pieces = house.programme?.massing ?? [],
      ring = house.footprint[0].outer;
    return {
      id: house.id,
      at: { x: ring.reduce((sum, p) => sum + p.x / ring.length, 0), y: ring.reduce((sum, p) => sum + p.y / ring.length, 0) },
      ring: ring.map(({ x, y }) => [x, y]),
      // The body its front belongs to.
      wall: (
        house.footprint[
          Math.max(
            0,
            pieces.findIndex(p => p.front),
          )
        ]?.outer ?? ring
      ).map(({ x, y }) => [x, y]),
      front: pieces.map(p => p.front).find(Boolean),
      plan: pieces
        .flatMap(p => p.volumes ?? [])
        .map(v => v.plan)
        .find(Boolean),
      eave: pieces[0]?.eave_m,
      floors: pieces[0]?.floors,
    };
  }, at);

export const ownHouses = culture => async journey => {
  const { page, step, wait, look, tool, idle, out, town } = journey;
  await step(
    'town',
    () =>
      page.evaluate(async culture => {
        const main = { key: 'main', name: '', population: 500, culture, siteType: 'auto', sitePrefs: {} };
        await window.__v2Test.runRegion({ extent: 3000, options: { population: 500, culture, seed: 'pal', mapSize: 3000 }, region: { autoBuildPopulation: 0, placement: { mode: 'list', list: [main] } }, places: 'main' });
        await window.__v2Test.settled({ timeout: 90000 });
      }, culture),
    { slow: 90000 },
  );
  await page.evaluate(() => window.__v2Test.buildingDetail('ultra'));
  await page.keyboard.press('Escape');
  const home = await town(houseNearCentre),
    first = await shown(page, home);
  const say = h => JSON.stringify({ front: h.front && [h.front.type, h.front.floors, h.front.edge.map(v => +v.toFixed(1))], plan: h.plan && [h.plan.kind, h.plan.place, h.plan.size], floors: h.floors, eave: h.eave });
  const picture = async (name, at) => {
    await page.evaluate(({ x, y }) => window.__v2Test.setCamera3d({ x, y, scale: 16, pitch: 0.95, yaw: 0.5 }), at);
    await journey.settled();
    await page.keyboard.press('Escape');
    const hide = await page.addStyleTag({ content: 'body > *:not(:has(#map)), .bt-side, .bt-tray, .bt-pane, #beta-card, [class^="bt-"] { visibility: hidden !important } #map, #map * { visibility: visible !important }' });
    await page.screenshot({ path: `${out}/own-${culture}-${name}.png` });
    await hide.evaluate(node => node.remove());
    await page.evaluate(() => window.__v2Test.setCamera3d({ pitch: 0, yaw: 0 }));
  };
  await step('as built', async () => (await picture('0', first.at), say(first)), { slow: 30000 });
  const select = async at => {
    await page.keyboard.press('Escape');
    await tool('select');
    const pick = page.locator('.bt-levels button', { hasText: /^House$/ }).first();
    if (await pick.isVisible().catch(() => false)) await pick.click();
    await look(at, 8);
    await page.mouse.click(330, 420);
    await wait(500);
    await idle();
  };
  // A model the workshop cannot read is replaced by a plain one: said in the console only.
  const plain = [];
  page.on('console', line => /Using (the plan with cultural finishes|levels without the map model)/.test(line.text()) && plain.push(line.text()));
  const ROOM = 0.6;
  /** How far the front stands from the nearest wall of the house (m). */
  const off = h => {
    if (!h.front) return 0;
    const [x0, y0, x1, y1] = h.front.edge,
      mid = [(x0 + x1) / 2, (y0 + y1) / 2];
    return Math.min(
      ...h.wall.map(([ax, ay], i) => {
        const [bx, by] = h.wall[(i + 1) % h.wall.length],
          long = (bx - ax) ** 2 + (by - ay) ** 2 || 1,
          t = Math.max(0, Math.min(1, ((mid[0] - ax) * (bx - ax) + (mid[1] - ay) * (by - ay)) / long));
        return Math.hypot(ax + t * (bx - ax) - mid[0], ay + t * (by - ay) - mid[1]);
      }),
    );
  };
  let last = first;
  const keeps = async ({ notes }) => {
    last = await shown(page, last.at);
    if (!!first.front !== !!last.front) notes.push('FRONT LOST');
    if (!!first.plan !== !!last.plan) notes.push('SHAPE LOST');
    if (off(last) > ROOM) notes.push(`FRONT ${off(last).toFixed(1)} m AWAY`);
    if (plain.length) notes.push(plain.splice(0).join(' ').slice(0, 400));
    console.log('       ', say(last));
  };
  const apply = async () => {
    const button = page.getByRole('button', { name: 'Redraw this building', exact: true }).first();
    try {
      await button.click({ timeout: 5000 });
    } catch {
      await page.screenshot({ path: `${out}/own-${culture}-no-apply.png` });
      throw Error('No Apply to press');
    }
  };
  const drag = async (from, by) => {
    const [x, y] = [330 + (from.x - last.at.x) * 8, 420 + (from.y - last.at.y) * 8];
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let k = 1; k <= 6; k++) await page.mouse.move(x + (by.x * 8 * k) / 6, y + (by.y * 8 * k) / 6);
    await page.mouse.up();
    await wait(300);
  };
  await step(
    'move it',
    async () => {
      // A house may stand against a limit of its lot: it goes the other way.
      const ways = [1, -1].flatMap(x => [1, -1].map(y => ({ x: 1.2 * x, y: 0.8 * y })));
      for (const way of ways) {
        await select(last.at);
        await drag(last.at, way);
        await page.screenshot({ path: `${out}/own-${culture}-moved-2d.png` });
        if (await page.getByRole('button', { name: 'Redraw this building', exact: true }).first().isEnabled()) return apply();
        await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
        await idle();
      }
      console.log('        no room to move');
    },
    // Every side is tried in turn when the neighbours stand against the house.
    { judge: keeps, slow: 30000 },
  );
  await picture('1-moved', last.at);
  await step(
    'make it smaller',
    async () => {
      await select(last.at);
      const { ring, at } = last;
      for (const k of ring.keys()) {
        const [a, b] = [ring[k], ring[(k + 1) % ring.length]],
          mid = { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 },
          long = Math.hypot(at.x - mid.x, at.y - mid.y);
        await drag(mid, { x: ((at.x - mid.x) / long) * 1.5, y: ((at.y - mid.y) / long) * 1.5 });
        const button = page.getByRole('button', { name: 'Redraw this building', exact: true }).first();
        if (await button.isEnabled({ timeout: 2000 }).catch(() => false)) return apply();
        if (k > 6) break;
        await page
          .getByRole('button', { name: 'Cancel', exact: true })
          .first()
          .click({ timeout: 2000 })
          .catch(() => undefined);
        await select(at);
      }
      console.log('        no side to pull in');
    },
    // Every side is tried in turn when the neighbours stand against the house.
    { judge: keeps, slow: 30000 },
  );
  await picture('2-smaller', last.at);
  await step(
    'one storey more',
    async () => {
      await select(last.at);
      const floors = page
        .locator('#beta-card .bt-segments')
        .getByRole('button', { name: String(last.floors + 1), exact: true })
        .first();
      await floors.scrollIntoViewIfNeeded();
      await floors.click();
      const button = page.locator('#beta-card .bt-card-foot button').first();
      if (await button.isEnabled().catch(() => false)) await button.click();
    },
    { judge: keeps },
  );
  await picture('3-storey', last.at);
  let editor;
  await step(
    'one storey more in the workshop',
    async () => {
      await select(last.at);
      const open = page.locator('#beta-card button', { hasText: /^Edit in workshop$/ }).first();
      await open.scrollIntoViewIfNeeded();
      [editor] = await Promise.all([page.waitForEvent('popup'), open.click()]);
      await editor.waitForFunction(() => window.__v2Test?.atelier instanceof Function, null, { timeout: 30000 });
      await editor.evaluate(() => window.__v2Test.settled());
      const detail = editor.locator('select', { has: editor.locator('option[value="ultra"]') }).first();
      await detail.selectOption('ultra');
      await editor.evaluate(() => window.__v2Test.settled());
      await editor.screenshot({ path: `${out}/own-${culture}-workshop.png` });
      // The document and its lot, to replay a refusal out of the browser.
      writeFileSync(`${out}/own-${culture}.json`, JSON.stringify(await editor.evaluate(() => ({ doc: window.__v2Test.atelier(), session: { ...sessionStorage } }))));
      await editor.getByRole('button', { name: '+ Floor', exact: true }).click();
      await editor.evaluate(() => window.__v2Test.settled());
      await editor.screenshot({ path: `${out}/own-${culture}-workshop-taller.png` });
      // The words of the workshop go after a few seconds: every one is kept.
      await editor.evaluate(() => {
        window.__said = [];
        const node = document.querySelector('.notice');
        new MutationObserver(() => node.textContent && window.__said.push(node.textContent)).observe(node, { childList: true, characterData: true, subtree: true });
      });
      await editor.getByRole('button', { name: 'Apply to map', exact: true }).click();
      const applied = await page.waitForFunction(() => Object.keys(window.__v2Test.settings().workshopBuildings ?? {}).length, null, { timeout: 20000, polling: 200 }).catch(() => undefined);
      if (!applied) {
        await editor.screenshot({ path: `${out}/own-${culture}-refused.png` });
        throw Error('The map did not take it: ' + (await editor.evaluate(() => window.__said.join(' | '))));
      }
      await editor.close();
      await page.bringToFront();
    },
    { judge: keeps, slow: 40000 },
  );
  await picture('4-workshop', last.at);
};
