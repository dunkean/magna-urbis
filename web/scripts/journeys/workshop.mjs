/** A house drawn again in the workshop keeps its drawing whatever follows: another edit of the town, undo, a save, a code. */
import { houseNearCentre, use } from './journeys.mjs';

/** A dwelling away from the one `houseNearCentre` gives: its edit runs the town again. */
function anotherHouse(world, town, urban) {
  const from = town.core ?? town.center,
    far = ({ x, y }) => Math.hypot(x - from.x, y - from.y);
  return urban.buildings
    .filter(house => (house.role ?? house.kind) === 'domestic')
    .map(({ poly }) => ({ x: poly.reduce((sum, p) => sum + p.x / poly.length, 0), y: poly.reduce((sum, p) => sum + p.y / poly.length, 0) }))
    .filter(house => far(house) > 90)
    .sort((a, b) => far(a) - far(b))[0];
}

/** The workshop buildings of the first town: as the settings keep them, and as the map draws them. */
const drawings = page =>
  page.evaluate(() => {
    const world = window.__v2Test.world(),
      key = world.settlements[0].key,
      kept = Object.values(window.__v2Test.settings().workshopBuildings ?? {}),
      drawn = world.debug.v2RustCities[key].scene.buildings.filter(building => building.programme?.workshop);
    return { kept: kept.map(edit => JSON.parse(edit.source).levels.length), drawn: drawn.map(({ id, volumes }) => JSON.stringify([id, volumes])) };
  });

export async function workshop({ page, step, town, look, tool, wait, idle, undo, controls, control, out }) {
  const home = await town(houseNearCentre),
    other = await town(anotherHouse);
  let editor, floors, drawing;
  const select = async at => {
    await page.keyboard.press('Escape');
    await tool('select');
    const pick = page.locator('.bt-levels button', { hasText: /^House$/ }).first();
    if (await pick.isVisible().catch(() => false)) await pick.click();
    await look(at, 5);
    await page.mouse.click(330, 420);
    await wait(500);
    await idle();
  };
  /** The same drawing, once in the settings and once on the map. */
  const same = async ({ notes }) => {
    const now = await drawings(page);
    if (now.kept.length !== 1 || now.kept[0] !== floors) notes.push('DRAWING NOT KEPT ' + JSON.stringify(now.kept));
    if (now.drawn.length !== 1 || now.drawn[0] !== drawing) notes.push('DRAWING NOT ON THE MAP ' + now.drawn.length);
  };
  const none = async ({ notes }) => {
    const { kept, drawn } = await drawings(page);
    if (kept.length || drawn.length) notes.push(`DRAWING LEFT ${kept.length} ${drawn.length}`);
  };

  await step('open a house', async () => {
    await select(home);
    const open = page.locator('#beta-card button', { hasText: /^Edit in workshop$/ }).first();
    await open.scrollIntoViewIfNeeded();
    [editor] = await Promise.all([page.waitForEvent('popup'), open.click()]);
    await editor.waitForFunction(() => window.__v2Test?.atelier instanceof Function, null, { timeout: 30000 });
    await editor.evaluate(() => window.__v2Test.settled());
  });
  if (!editor) return;
  await step(
    'add a floor and apply',
    async () => {
      const before = await editor.evaluate(() => window.__v2Test.atelier().design.levels.length);
      await editor.getByRole('button', { name: '+ Floor', exact: true }).click();
      await editor.evaluate(() => window.__v2Test.settled());
      floors = await editor.evaluate(() => window.__v2Test.atelier().design.levels.length);
      await editor.getByRole('button', { name: 'Apply to map', exact: true }).click();
      const applied = await page.waitForFunction(() => Object.keys(window.__v2Test.settings().workshopBuildings ?? {}).length, null, { timeout: 20000, polling: 200 }).catch(() => undefined);
      if (!applied) {
        await editor.screenshot({ path: `${out}/workshop-editor.png` });
        throw Error('The map did not take it: ' + (await editor.evaluate(() => document.querySelector('.notice')?.textContent)));
      }
      await editor.close();
      await page.bringToFront();
      return `${before} → ${floors} floors`;
    },
    {
      judge: async view => {
        [drawing] = (await drawings(page)).drawn;
        await same(view);
      },
    },
  );
  await step('undo', undo, { judge: none });
  await step(
    'redo',
    async () => {
      await page.keyboard.press('Control+y');
      await wait(400);
    },
    { judge: same },
  );
  // Run again by the engine, with the edit of another building.
  await step(
    'another house drawn again',
    async () => {
      await select(other);
      const field = (await controls('#beta-card select, #beta-card input')).find(({ off, type, tag }) => !off && (tag === 'SELECT' || type === 'range'));
      const how = await use(control(field.mark), field);
      await page.locator('#beta-card .bt-card-foot button').first().click();
      return `${field.name} ${how}`;
    },
    { judge: same },
  );
  const file = `${out}/workshop.muproj`;
  await step(
    'save and open again',
    async () => {
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.evaluate(() => document.querySelector('#save-map').click())]);
      await download.saveAs(file);
      await idle();
      await page.locator('#project-file').setInputFiles(file);
      await wait(500);
    },
    { judge: same, slow: 30000 },
  );
  await step('the code says it is not enough', async () => '', {
    judge: async ({ notes }) => {
      if (!(await page.evaluate(() => [...document.querySelectorAll('[data-state="broken"]')].some(node => node.getClientRects().length)))) notes.push('CODE OFFERED WITHOUT A WORD');
    },
  });
}
