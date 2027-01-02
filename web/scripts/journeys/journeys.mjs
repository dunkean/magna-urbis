/** The journeys of the new interface: `first` (an empty page up to a built map), `culture` (the culture chosen under Generate), one per card
 * and per tool (every control used once, then undone), and `chain` (actions of a person in a random order, the same for one seed). */

export const CARDS = ['House', 'Lot', 'Block', 'Quarter', 'Town', 'Wall', 'Street', 'Road', 'River', 'Field', 'Ground'];
export const TOOLS = ['ground', 'water', 'land', 'road', 'wall', 'town', 'building', 'name'];

/** Presses a step of the Generate panel by its words. */
async function generate({ page, tool, wait }, label) {
  if (
    !(await page
      .locator('.bt-step-run')
      .first()
      .isVisible()
      .catch(() => false))
  )
    await tool('new');
  await wait(300);
  const step = page.locator('.bt-pane button', { hasText: new RegExp(`^${label}$`) }).first();
  await step.scrollIntoViewIfNeeded();
  if (!(await step.isEnabled())) return `${label} (off)`;
  await step.click();
  await wait(500);
  await page.evaluate(() => document.querySelector('dialog[open] button.primary')?.click());
  return label;
}
async function chooseCulture({ page, tool, wait }, culture) {
  await tool('new');
  await page
    .locator('.bt-pane select:visible')
    .filter({ has: page.locator('option[value="chinese"]') })
    .first()
    .selectOption(culture);
  await wait(300);
}
/** Draws a road over the screen points and finishes it. */
async function drawRoad(journey, points) {
  const { page, tool, wait, controls, control, idle } = journey;
  await tool('road');
  await page
    .locator('.bt-side button', { hasText: /^Draw a road$/ })
    .first()
    .click({ timeout: 2500 });
  await wait(300);
  for (const [x, y] of points.slice(0, -1)) {
    await page.mouse.move(x, y, { steps: 4 });
    await page.mouse.click(x, y);
    await wait(350);
  }
  await page.mouse.move(...points.at(-1), { steps: 4 });
  await page.mouse.dblclick(...points.at(-1));
  await wait(500);
  await idle();
  // The route is worked out first: its buttons wait for it.
  let finish;
  for (let tries = 0; !finish && tries < 60; tries++) {
    finish = (await controls('.bt-side button, .v2-road-session button')).find(({ name, off }) => !off && /^Finish Editing$/i.test(name));
    if (!finish && (await page.evaluate(() => window.__said.some(text => /No road route/.test(text))))) return 'no way between these points';
    if (!finish) await wait(250);
  }
  if (!finish) throw new Error('no Finish button');
  await control(finish.mark).click({ timeout: 2500 });
  await wait(500);
  await page.evaluate(() => [...document.querySelectorAll('dialog[open] button.primary')].at(-1)?.click());
}

export async function first(journey) {
  const { page, step, facts } = journey,
    has =
      test =>
      async ({ notes }) => {
        const now = await facts();
        if (!test(now)) notes.push('NOT THERE ' + JSON.stringify(now));
      };
  await step('relief', () => generate(journey, 'Generate the relief'), { judge: has(now => now.size > 0) });
  await step('places', () => generate(journey, 'Place the settlements'), { judge: has(now => now.places > 0) });
  await step(
    'road',
    () =>
      drawRoad(journey, [
        [1060, 300],
        [1100, 420],
      ]),
    { judge: has(now => now.roads > 0) },
  );
  await step(
    'smaller land',
    async () => {
      await journey.tool('new');
      await page.locator('#terrain-width-slider').evaluate(slider => {
        slider.value = slider.min;
        for (const type of ['input', 'change']) slider.dispatchEvent(new Event(type, { bubbles: true }));
      });
      return generate(journey, 'Generate the relief');
    },
    { judge: has(now => now.size > 0) },
  );
  await step('places again', () => generate(journey, 'Place the settlements'), { judge: has(now => now.places > 0) });
  await step('towns', () => generate(journey, 'Build the towns'), { judge: has(now => now.built > 0 && now.houses > 0) });
}

export async function landscape({ page, step, tool }) {
  for (const width of [740, 640, 844]) {
    await step(`Undo beside the panel at ${width}px`, async () => {
      await page.setViewportSize({ width, height: 360 });
      await tool('new');
      const panel = page.locator('.bt-side:visible').first();
      await panel.waitFor();
      const undo = await page.locator('.bt-top .bt-undo').boundingBox();
      if (!undo || undo.x < 0 || undo.x + undo.width > (await panel.boundingBox()).x) throw Error('Undo covered by the side panel');
      return `${undo.width}px`;
    });
  }
}

/** Leave a contact sheet's worth of frames for checking ground, forest and road transitions. */
export async function zoom({ page, step, out, wait, tool }) {
  await step(
    '900 people on 20 km',
    async () => {
      await page.evaluate(async () => {
        const main = { key: 'main', name: '', population: 900, culture: 'european-organic', siteType: 'auto', sitePrefs: {} };
        await window.__v2Test.runRegion({ extent: 20000, options: { population: 900, culture: main.culture, seed: 'pal', mapSize: 20000 }, region: { autoBuildPopulation: 0, placement: { mode: 'list', list: [main] } }, places: 'main' });
        await window.__v2Test.settled({ timeout: 90000 });
      });
    },
    { slow: 120000 },
  );
  const centre = await page.evaluate(() => window.__v2Test.world()?.settlements?.find(place => place.key === 'main' && place.urban)?.center);
  if (!centre) throw Error('No built town');
  await page.keyboard.press('Escape');
  await tool('hand');
  await page.locator('#beta-card').waitFor({ state: 'hidden' });
  const scales = [0.04, 0.08, 0.16, 0.32, 0.64, 1.28, 2.56, 5.12];
  for (const [direction, stops] of [
    ['in', scales],
    ['out', scales.slice().reverse()],
  ]) {
    if (direction === 'out') await wait(2000);
    for (const scale of stops) {
      await step(`zoom ${direction} ${scale}`, async () => {
        await page.evaluate(
          async ({ centre, scale }) => {
            const api = window.__v2Test;
            api.setView({ cx: centre.x, cy: centre.y, scale });
            await api.settled({ timeout: 30000 });
            if (api.display().live !== 'compositor') throw Error('Missing compositor');
          },
          { centre, scale },
        );
        await page.locator('#map').screenshot({ path: `${out}/zoom-${direction}-${scale}.png` });
      });
    }
  }
}

async function buildTown(page, population, culture, extent, walls) {
  return page.evaluate(
    async ({ population, culture, extent, walls }) => {
      const main = { key: 'main', name: '', population, culture, siteType: 'auto', sitePrefs: {} };
      const api = window.__v2Test;
      if (walls === 'single') {
        // Use the curtain planner. A forced footprint trace only accepts gate changes.
        const settings = api.settings();
        const layout = settings.urban?.layout;
        settings.urban = { ...settings.urban, layout: { ...layout, fortification: 'wall', footprint: { ...layout?.footprint, mechanism: 'accessibility' } } };
        await api.loadSettings(settings);
      }
      await api.runRegion({ extent, options: { population, culture, seed: 'pal', mapSize: extent, walls }, region: { autoBuildPopulation: 0, placement: { mode: 'list', list: [main] } }, places: 'main' });
      await api.settled({ timeout: 90000 });
      const town = api.world().settlements.find(t => t.key === 'main');
      if (!town?.urban?.buildings?.length || town.population !== population || (town.urban.config?.culture ?? town.culture) !== culture) throw Error('Wrong or missing town');
      return JSON.stringify(api.stageReport('main').timings);
    },
    { population, culture, extent, walls },
  );
}

export async function large({ page, step, town, look }) {
  await step('60,000 people on 8 km', () => buildTown(page, 60000, 'bastide', 8000, 'none'), { slow: 300000 });
  await step('check requested terrain backend', () =>
    page.evaluate(() => {
      const api = window.__v2Test,
        { terrain, runtime } = api.settings(),
        { backend } = api.stageReport('main');
      if (!runtime.autoBackend && runtime.compute === 'gpu' && terrain.compute === 'gpu-f32' && backend.terrain !== 'rust-webgpu') throw Error('WebGPU sampling lost');
      if (terrain.generationCompute === 'gpu-erosion' && backend.generation !== 'gpu-erosion-f32') throw Error('GPU erosion lost');
      return JSON.stringify(backend);
    }),
  );
  const centre = await town((world, t) => t.center);
  await step(
    'approach in 3D',
    async () => {
      await look(centre, 1.2, 700, 450, 0.8);
      await page.evaluate(async () => {
        const api = window.__v2Test;
        await api.settled({ timeout: 60000 });
        const style = api.style();
        if (api.display().live !== 'compositor' || style.presenter !== 'composed' || style.camera !== 'tilted') throw Error('3D view lost');
      });
    },
    { slow: 90000 },
  );
  for (const preset of ['atlas', 'cadastre', 'painted-map']) {
    await step(
      preset,
      () =>
        page.evaluate(async preset => {
          const api = window.__v2Test;
          await api.setShotAppearance(preset, 0.5);
          await api.settled({ timeout: 45000 });
          const report = api.style();
          if (report.requested?.preset !== preset || report.presenter !== 'composed' || report.materialPending || !report.layers.length) throw Error('Style did not settle');
          return report.presentedVariant;
        }, preset),
      { slow: 60000 },
    );
  }
}

/** Use the actual wall grips and the delayed whole-town command. A changed overlay alone is insufficient. */
export async function redrawWall({ page, step, town, tool, look }) {
  await step('fortified town', () => buildTown(page, 1200, 'khmer', 3000, 'single'), { slow: 120000 });
  const wall = () => town((w, t, u) => u.walls?.find(w => w.role === 'town' && w.path.length > 3)?.path);
  const before = await wall();
  const gates = () => town((w, t, u) => u.walls?.find(w => w.role === 'town')?.gates?.length);
  const count = await gates();
  if (!before) throw Error('No town wall');
  const regenerate = page.getByRole('button', { name: 'Redraw this town', exact: true });
  const pending = await step(
    'draw a bend in the wall',
    async () => {
      const side = before
        .slice(1)
        .map((b, i) => ({ x: (before[i].x + b.x) / 2, y: (before[i].y + b.y) / 2, dx: b.x - before[i].x, dy: b.y - before[i].y, length: Math.hypot(b.x - before[i].x, b.y - before[i].y) }))
        .sort((a, b) => b.length - a.length)[0];
      await tool('select');
      await page.locator('.bt-levels button[data-level=""]').click();
      await look(side, 3);
      await page.mouse.click(330, 420);
      // A dense curtain only reveals grips near the pointer after selection.
      await page.mouse.move(332, 421);
      await page.mouse.move(330, 420);
      // On a long curtain both vertices can be off screen. Insert at the visible midpoint.
      const points = page.locator('.handle.middle[data-shape^="wall:"]');
      await points
        .first()
        .waitFor({ state: 'attached' })
        .catch(async () => {
          const keys = await town((w, t) => w.debug.v2RustCities[t.key].layouts[0].enclosures.map(e => e.edit_key));
          throw Error('No curtain grips on ' + keys.join(', '));
        });
      const grip = await points.evaluateAll(
        nodes =>
          nodes
            .map(n => n.getBoundingClientRect())
            .map(b => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }))
            .filter(p => p.x > 110 && p.x < 870 && p.y > 110 && p.y < 800)
            .sort((a, b) => Math.hypot(a.x - 330, a.y - 420) - Math.hypot(b.x - 330, b.y - 420))[0],
      );
      if (!grip) throw Error('No visible wall point');
      await page.mouse.move(grip.x, grip.y);
      await page.mouse.down();
      try {
        await page.mouse.move(grip.x - (16 * side.dy) / side.length, grip.y + (16 * side.dx) / side.length, { steps: 6 });
      } finally {
        await page.mouse.up();
      }
      await regenerate.waitFor();
      if (JSON.stringify(await wall()) !== JSON.stringify(before)) throw Error('Wall committed before confirmation');
    },
    { slow: 45000 },
  );
  if (!pending && !(await regenerate.isVisible())) return;
  await step(
    'Redraw this town',
    async () => {
      await regenerate.click();
      await regenerate.waitFor({ state: 'hidden', timeout: 60000 });
      await page.evaluate(() => window.__v2Test.settled({ timeout: 60000 }));
      const after = await wall();
      if (!after || JSON.stringify(after) === JSON.stringify(before) || !(await town((w, t, u) => u.buildings?.length))) throw Error('No new town with edited wall');
      const remaining = await gates();
      if (count && !remaining) throw Error('All gates lost');
      return JSON.stringify({ before: count, after: remaining, overrides: await page.evaluate(() => Object.values(window.__v2Test.settings().urban?.local?.main?.layout?.overrides?.walls ?? {}).map(w => ({ path: w.path?.length, gates: w.gates?.length }))) });
    },
    { slow: 90000 },
  );
}

export async function culture(journey) {
  const { step, facts } = journey;
  await step('everything', () => generate(journey, 'Generate everything'), { slow: 40000 });
  for (const wanted of ['chinese', 'medina'])
    await step(
      `${wanted}, then Build the towns`,
      async () => {
        await chooseCulture(journey, wanted);
        return generate(journey, 'Build the towns');
      },
      {
        slow: 30000,
        judge: async ({ notes }) => {
          const { cultures } = await facts();
          if (cultures.join() !== wanted) notes.push(`CULTURE STAYS ${cultures}`);
        },
      },
    );
}

/** Where to click for a card, and the zoom: read in the page from the map, its first town and the plan of the town. */
const CARD_KIND = { Town: 'settlement', Quarter: 'quarter', Block: 'block', Lot: 'parcel', House: 'building' };
const PLACES = {
  House: [5, houseNearCentre],
  Lot: [5, houseNearCentre],
  Block: [3, houseNearCentre],
  Quarter: [1.6, houseNearCentre],
  Town: [0.8, houseNearCentre],
  Wall: [
    3,
    (world, town, urban) => {
      const ring = (function find(value) {
        if (Array.isArray(value) && value.length > 5 && typeof value[0]?.x === 'number') return value;
        if (value && typeof value === 'object')
          for (const inner of Object.values(value)) {
            const found = find(inner);
            if (found) return found;
          }
      })(urban.walls);
      const sides = (ring ?? []).slice(1).map((b, i) => ({ x: (b.x + ring[i].x) / 2, y: (b.y + ring[i].y) / 2, long: Math.hypot(b.x - ring[i].x, b.y - ring[i].y) }));
      return sides.sort((a, b) => b.long - a.long)[0];
    },
  ],
  Street: [
    5,
    (world, town, urban) => {
      const line = [...(urban.roads ?? urban.streets ?? [])].map(street => street.path ?? []).sort((a, b) => b.length - a.length)[0];
      return line?.[line.length >> 1];
    },
  ],
  Road: [
    1.5,
    (world, town) => {
      const from = town.core ?? town.center,
        far = point => Math.hypot(point.x - from.x, point.y - from.y),
        inside = value => value > 60 && value < world.mapSize - 60;
      return (world.roads ?? [])
        .flatMap(road => road.path ?? [])
        .filter(point => inside(point.x) && inside(point.y) && far(point) > (town.radius ?? 200) * 1.3)
        .sort((a, b) => far(a) - far(b))[0];
    },
  ],
  River: [
    1.5,
    world => {
      const line = (world.terrain.rivers ?? []).map(river => river.path ?? []).sort((a, b) => b.length - a.length)[0];
      return line?.[line.length >> 1];
    },
  ],
  Field: [
    1.2,
    (world, town) => {
      const from = town.core ?? town.center;
      return { x: from.x + (town.radius ?? 200) * 1.4, y: from.y };
    },
  ],
  Ground: [1, (world, town) => ({ x: (town.core ?? town.center).x > world.mapSize / 2 ? 400 : world.mapSize - 400, y: world.mapSize / 2 })],
};
export function houseNearCentre(world, town, urban) {
  const from = town.core ?? town.center;
  return urban.buildings
    .filter(house => (house.role ?? house.kind) === 'domestic')
    .map(({ poly }) => ({ x: poly.reduce((sum, p) => sum + p.x / poly.length, 0), y: poly.reduce((sum, p) => sum + p.y / poly.length, 0) }))
    .sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y))[0];
}

// Compare the occupied ground per quarter, independently of regenerated IDs
// and the order in which the planner returned the blocks.
function blockOutlines(world, town) {
  const layout = world.debug.v2RustCities[town.key].layouts[0];
  const byQuarter = layout.quarters.map(() => []);
  for (const block of layout.blocks) byQuarter[block.quarter].push(JSON.stringify(block.shape.outer.map(p => [Math.round(p.x * 1000), Math.round(p.y * 1000)])));
  return byQuarter.map(rings => rings.sort().join('|'));
}

/** Every control of a card, used once; what changed the map is undone and must give it back. */
export const card = level => async journey => {
  const { page, step, wait, idle, town, look, tool, keep, controls, control, undo, closeDialogs, timeLeft } = journey,
    [scale, read] = PLACES[level],
    at = await town(read);
  if (!at) throw Error('No ' + level + ' on the test map');
  const inCard = '#beta-card button, #beta-card select, #beta-card input, #beta-card summary, #beta-card [role="switch"]',
    text = () =>
      page.evaluate(() => {
        const card = document.querySelector('#beta-card');
        return card && !card.hidden ? card.innerText + [...card.querySelectorAll('input, select')].map(field => (field.type === 'checkbox' ? field.checked : field.value)).join() : '';
      }),
    around = () =>
      page.evaluate(() =>
        JSON.stringify([
          window.__v2Test.getView(),
          document.querySelector('[data-beta-tool][aria-pressed="true"]')?.dataset.betaTool,
          [...document.querySelectorAll('.bt-side, .bt-tray, .bt-pane, dialog[open]')].filter(node => node.getClientRects().length).map(node => node.innerText.length),
        ]),
      );
  const select = async () => {
    await closeDialogs();
    await page.keyboard.press('Escape');
    await tool('select');
    const pick = page.locator('.bt-levels button', { hasText: new RegExp(`^${level}$`) }).first();
    if (await pick.isVisible().catch(() => false)) await pick.click();
    await look(at, scale);
    // The level of the full interface, left on another one, must not answer in place of this one.
    await page.evaluate(() => (document.querySelector('#inspect-target').value = 'parcel'));
    await page.mouse.move(327, 418);
    await page.mouse.click(330, 420);
    await wait(500);
    await idle();
  };
  const taken = CARD_KIND[level];
  await step('card', select, {
    judge: async ({ notes }) => {
      if (!(await text())) return void notes.push('NO CARD');
      const kind = await page.evaluate(() => document.querySelector('#beta-card').dataset.kind);
      if (taken && kind !== taken) notes.push(`TOOK A ${kind}`);
    },
  });
  await keep('start');
  const list = (await controls(inCard)).filter(({ name, off }) => !off && !/^(Close|×|Map|Reduce|Fold)$/i.test(name));
  for (let i = journey.start ?? 0; i < list.length; i++) {
    const { name, tag, type } = list[i];
    if (timeLeft() < 20000) return journey.resumeAt(i);
    // The slider and the numeric input have the same visible label.
    const find = async () => (await controls(inCard)).find(entry => entry.name === name && entry.tag === tag && entry.type === type);
    if (!(await find())) await select();
    const found = await find();
    if (!found || found.off) continue;
    const before = [await text(), await around()];
    const blocks = level === 'Quarter' && name === 'Orthogonal grid' ? await town(blockOutlines) : undefined;
    let changed = [];
    await step(
      name,
      async () => {
        const how = await use(control(found.mark), found);
        await wait(350);
        await idle();
        const apply = page.locator('#beta-card .bt-card-foot button').first();
        if (!(await apply.isVisible().catch(() => false)) || !(await apply.isEnabled())) return how;
        await apply.click();
        return `${how} + apply`;
      },
      {
        judge: async ({ notes, said, dialogs }) => {
          changed = await keep('now', 'start');
          if (blocks) {
            const after = await town(blockOutlines);
            if (blocks.length !== after.length || blocks.filter((shape, i) => shape !== after[i]).length !== 1) notes.push('GRID MUST REDRAW ONE QUARTER');
          }
          if (name !== 'Edit in workshop' && !changed.length && !said.length && !dialogs.length && before[0] === (await text()) && before[1] === (await around())) notes.push('NO EFFECT');
          if (!changed.length) return;
          await closeDialogs();
          await undo();
          const left = await keep('undone', 'start');
          if (!left.length) return;
          notes.push('UNDO LEAVES ' + left.slice(0, 8));
          await keep('start');
        },
      },
    );
    if (changed.length || before[1] !== (await around())) await select();
  }
};
/** Uses one control as a person would, and says how. */
export async function use(control, { tag, type, name }) {
  await control.scrollIntoViewIfNeeded({ timeout: 2000 });
  if (tag === 'SELECT') {
    const value = await control.evaluate(list => {
      const others = [...list.options].filter(option => !option.disabled && option.value !== list.value);
      return others[Math.min(1, others.length - 1)]?.value;
    });
    if (value === undefined) return 'one choice only';
    await control.selectOption(value);
    return `→ ${value}`;
  }
  if (type === 'range' || type === 'number')
    return control.evaluate(
      (field, people) => {
        const low = +(field.min || 0),
          high = +(field.max || 100),
          step = +field.step || 1;
        const aim = people ? 2600 : low + (high - low) * (Math.abs(+field.value - low) > (high - low) / 2 ? 0.3 : 0.7);
        field.value = String(Math.round((aim - low) / step) * step + low);
        for (const event of ['input', 'change']) field.dispatchEvent(new Event(event, { bubbles: true }));
        return `→ ${field.value}`;
      },
      /popul|people/i.test(name),
    );
  if (type === 'text' || type === 'search') {
    await control.fill('Testname');
    await control.press('Enter');
    return '→ Testname';
  }
  if (type === 'color' || type === 'file') return 'left alone';
  if (name === 'Edit in workshop') {
    const map = control.page();
    // The first popup is about:blank. Only the loaded editor can confirm that the plan arrived.
    const [editor] = await Promise.all([map.waitForEvent('popup', { timeout: 8000 }), control.click({ timeout: 2500 })]);
    try {
      await editor.waitForURL(url => url.searchParams.get('atelier') === '1', { waitUntil: 'domcontentloaded', timeout: 30000 });
      await editor.waitForFunction(() => window.__v2Test?.atelier instanceof Function, null, { timeout: 30000 });
      await editor.evaluate(() => window.__v2Test.settled());
    } finally {
      await editor.close();
      await map.bringToFront();
      await map.waitForFunction(() => document.visibilityState === 'visible');
    }
    return 'plan loaded, back to map';
  }
  await control.click({ timeout: 2500 });
  return '';
}

const BRUSHES = { ground: /^(Raise|Lower|Dig|Smooth|Level|Roughen|Original ground)/, water: /^(Dry land|Sea|Lake)$/, land: /^(Field|Meadow|Pasture|Forest|Orchard|Garden|Marsh|Commons|Clear)$/ },
  /** Nothing to change where they are tried: dry land on dry land, the ground nobody touched. */
  IDLE_BRUSHES = /^(Dry land|Original ground)/,
  IN_TRAY = '.bt-tray button, .bt-side button';

/** A square of the plan turned into housing carries houses, and undo gives the square back. */
export async function square(journey) {
  const { page, step, town, look, tool, idle, wait, undo } = journey,
    at = await town((world, town) => {
      const layout = world.debug.v2RustCities[town.key].layouts[0],
        reserved = new Set(layout.programme?.reservations?.map(r => r.block)),
        area = ring => Math.abs(ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - p.y * ring[(i + 1) % ring.length].x, 0)),
        ring = layout.blocks
          .filter((block, i) => block.kind === 'place' && !reserved.has(i))
          .map(b => b.shape.outer)
          .sort((a, b) => area(b) - area(a))[0];
      return ring && { ring, x: ring.reduce((sum, p) => sum + p.x / ring.length, 0), y: ring.reduce((sum, p) => sum + p.y / ring.length, 0) };
    });
  if (!at) throw Error('No editable square on the test map');
  const squares = () => town((world, town) => world.debug?.v2RustCities?.[town.key]?.layouts?.[0]?.blocks.filter(block => block.kind === 'place').length),
    before = await squares();
  await step(
    'a square becomes housing',
    async () => {
      await tool('select');
      await page
        .locator('.bt-levels button', { hasText: /^Block$/ })
        .first()
        .click({ timeout: 2500 });
      await look(at, 3);
      await page.mouse.move(327, 418);
      await page.mouse.click(330, 420);
      await wait(500);
      await idle();
      await page
        .locator('#beta-card button', { hasText: /^Housing$/ })
        .first()
        .click({ timeout: 4000 });
      const redraw = page.locator('#beta-card .bt-card-foot .bt-redraw');
      if (await redraw.isVisible()) await redraw.click();
    },
    {
      judge: async ({ notes }) => {
        const after = await squares();
        if (after !== before - 1) return notes.push('THE SQUARE STAYS ' + before + ' -> ' + after);
        const built = await page.evaluate(ring => {
          const world = window.__v2Test.world();
          return (world.settlements[0].urban ?? world.urban).buildings.some(({ poly }) => {
            const x = poly.reduce((sum, p) => sum + p.x / poly.length, 0);
            const y = poly.reduce((sum, p) => sum + p.y / poly.length, 0);
            let inside = false;
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
              const a = ring[i],
                b = ring[j];
              if (a.y > y !== b.y > y && x < a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)) inside = !inside;
            }
            return inside;
          });
        }, at.ring);
        if (!built) notes.push('NO HOUSE ON FORMER SQUARE');
        await undo();
        const restored = await squares();
        if (restored !== before) notes.push('UNDO DOES NOT GIVE THE SQUARE BACK ' + restored);
      },
    },
  );
}

/** Every control of a tool with a gesture on the map, undone after; the tool must stay in hand. */
export const tool =
  (id, pitch = 0) =>
  async journey => {
    const { page, step, town, look, facts, keep, controls, control, undo, idle, wait, closeDialogs, timeLeft } = journey,
      at = await town((world, town) => ({ x: world.mapSize * ((town.core ?? town.center).x > world.mapSize / 2 ? 0.27 : 0.73), y: world.mapSize / 2 })),
      open = async () => {
        await closeDialogs();
        await look(at, 0.8, 700, 400, pitch);
        await journey.tool(id);
        // A source puts the brushes away and the tool pressed once more folds its tray: press it until they are there.
        for (let again = 0; BRUSHES[id] && again < 2 && !(await controls(IN_TRAY)).some(({ name }) => BRUSHES[id].test(name)); again++) {
          await page.locator(`[data-beta-tool="${id}"]`).click({ timeout: 2500 });
          await wait(300);
        }
        // The card of a name takes the place of the list.
        const list = page.getByRole('button', { name: 'Select another name', exact: true });
        if (id === 'name' && (await list.isVisible())) await list.click({ timeout: 2500 });
        await idle();
      },
      press = async name => {
        const found = (await controls(IN_TRAY)).find(entry => entry.name === name && !entry.off);
        if (!found) return false;
        await control(found.mark).click({ timeout: 2500 });
        await wait(250);
        return true;
      };
    await open();
    await keep('start');
    const attempt = async (label, act, { changes = false, stays = true, expectedAnswer } = {}) => {
      if (timeLeft() < 15000) throw Error('Tool time exhausted before ' + label);
      await step(label, act, {
        expectedAnswer,
        judge: async ({ notes, said }) => {
          const changed = await keep('now', 'start'),
            kept = (await facts()).tool;
          if (expectedAnswer && said.includes(expectedAnswer) && changed.length) notes.push('REFUSED SOURCE CHANGED THE MAP');
          if (changes && !changed.length && !said.length) notes.push('NO CHANGE');
          if (stays && changed.length && kept !== id) notes.push(`TOOL BECOMES ${kept}`);
          if (!changed.length) return;
          await undo();
          const left = await keep('undone', 'start'),
            after = (await facts()).tool;
          if (stays && after !== id) notes.push(`UNDO DROPS THE TOOL, ${after}`);
          if (!left.length) return;
          notes.push('UNDO LEAVES ' + left.slice(0, 8));
          await keep('start');
        },
      });
      await open();
    };
    const click = () => page.mouse.click(700, 400),
      brush = BRUSHES[id],
      names = (await controls(IN_TRAY)).filter(({ off, name }) => !off && !/^(Close|Fold the panel|Reduce|How it works|\?.*)$/i.test(name)).map(({ name }) => name);
    // The options of a new town leave the tray with its mode.
    if (names.includes('Change a town')) names.sort((a, b) => Number(a === 'Change a town') - Number(b === 'Change a town'));
    // Starting a road makes regional regeneration unavailable. Painting
    // similarly hides the shape editor. Exercise both before changing mode.
    const early = id === 'road' ? 'Make the roads again' : id === 'land' ? 'Draw a shape' : undefined;
    if (early && names.includes(early)) {
      await attempt(
        early,
        async () => {
          if (!(await press(early))) throw Error('Missing ' + early);
          if (id === 'land') {
            await click();
            await page.keyboard.press('Escape');
          }
        },
        { stays: false },
      );
    }
    if (id === 'road')
      await attempt(
        'Draw a road',
        () =>
          drawRoad(journey, [
            [560, 330],
            [700, 380],
            [820, 440],
          ]),
        { changes: true },
      );
    if (id === 'road')
      await attempt(
        'a road through turning points',
        async () => {
          const paths = () => page.evaluate(() => window.__v2Test.world().roads.map(road => road.path)),
            old = new Set((await paths()).map(path => JSON.stringify(path)));
          const said = await drawRoad(journey, [
            [480, 260],
            [860, 320],
            [500, 430],
          ]);
          const side = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
          for (const path of (await paths()).filter(path => !old.has(JSON.stringify(path))))
            for (let i = 1; i < path.length; i++)
              for (let j = i + 2; j < path.length; j++) if (side(path[i - 1], path[i], path[j - 1]) * side(path[i - 1], path[i], path[j]) < 0 && side(path[j - 1], path[j], path[i - 1]) * side(path[j - 1], path[j], path[i]) < 0) throw new Error('the road crosses itself');
          return said;
        },
        { changes: true },
      );
    if (['town', 'building', 'name'].includes(id)) await attempt('click on the map', click);
    for (const name of [...new Set(names)]) {
      if (name === early) continue;
      const paints = brush?.test(name);
      if (id === 'water' && name === 'Place a source') {
        // On pal the centre can drain through an existing channel. A rejected
        // course must leave the entire map intact. Try a second location too.
        await attempt(
          'source near a channel',
          async () => {
            if (!(await press(name))) throw Error('Missing source tool');
            await click();
          },
          { changes: true, stays: false, expectedAnswer: '!! The traced bed would intersect an existing channel' },
        );
        await attempt(
          name,
          async () => {
            if (!(await press(name))) throw Error('Missing source tool');
            await page.mouse.click(460, 270);
          },
          { changes: true, stays: false },
        );
        continue;
      }
      // Plan tools and pointers of the tray take the hand by design; a brush keeps it.
      await attempt(
        name,
        async () => {
          if (!(await press(name))) throw Error('Missing tool control: ' + name);
          if (!paints) return id === 'road' || id === 'wall' ? '' : click();
          await page.mouse.move(660, 400);
          await page.mouse.down();
          await page.mouse.move(700, 425, { steps: 6 });
          await page.mouse.move(745, 400, { steps: 6 });
          await wait(80);
          await page.mouse.up();
        },
        { changes: paints && !IDLE_BRUSHES.test(name), stays: paints || id === 'road' },
      );
    }
  };

/** Actions of a person, one after the other in an order drawn from `seed`, until the time is up. */
export const chain = seed => async journey => {
  const { page, step, wait, idle, facts, look, controls, control, timeLeft } = journey;
  let state = seed * 7919 + 13;
  const random = () => (state = (state * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff,
    any = list => list[Math.floor(random() * list.length)],
    land = () => page.evaluate(([x, y]) => ({ x: window.__v2Test.world().mapSize * (0.15 + 0.7 * x), y: window.__v2Test.world().mapSize * (0.15 + 0.7 * y) }), [random(), random()]),
    go = async (at, scale, x = 330, y = 420) => look(at, scale, x, y, (await facts()).tilt),
    house = () =>
      page.evaluate(
        ([a, b]) => {
          const towns = (window.__v2Test.world()?.settlements ?? []).filter(place => place.urban?.buildings.length),
            list = towns[Math.floor(a * towns.length)]?.urban.buildings,
            poly = list?.[Math.floor(b * list.length)].poly;
          return poly && { x: poly.reduce((sum, p) => sum + p.x / poly.length, 0), y: poly.reduce((sum, p) => sum + p.y / poly.length, 0) };
        },
        [random(), random()],
      );
  const openBrush = async id => {
    // The toolbar toggles. Reuse an open tray, but leave the river editor
    // before taking another brush or placing the next source.
    if (id === 'water' && (await facts()).tool === id && !(await page.locator('.bt-tray button', { hasText: 'Place a source' }).first().isVisible())) await journey.tool('select');
    await journey.tool(id);
  };
  const brush = (id, names) => async () => {
    await openBrush(id);
    if (id === 'land')
      await page
        .locator('.bt-tray button', { hasText: /^Paint$/ })
        .first()
        .click({ timeout: 1500 })
        .catch(() => {});
    const name = any(names);
    await page
      .locator('.bt-tray button', { hasText: new RegExp(`^${name}$`) })
      .first()
      .click({ timeout: 2500 });
    await go(await land(), 0.6);
    const x = 480 + 300 * random(),
      y = 260 + 180 * random();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 30, { steps: 5 });
    await page.mouse.move(x + 110, y - 10, { steps: 5 });
    await page.mouse.up();
    return name;
  };
  const change = (level, scale) => async () => {
    const at = await house();
    if (!at) return 'no town';
    await page.keyboard.press('Escape');
    await journey.tool('select');
    await page
      .locator('.bt-levels button', { hasText: new RegExp(`^${level}$`) })
      .first()
      .click({ timeout: 2500 });
    await go(at, scale);
    // look() centres the target in orbit mode. In 2D it offsets the map
    // to put the target clear of the inspector.
    const [x, y] = await page.evaluate(kind => {
      const map = document.querySelector('#map'),
        box = map.getBoundingClientRect();
      const tilted = window.__v2Test.getView().pitch;
      const cx = tilted ? box.left + box.width / 2 : 330,
        cy = tilted ? box.top + box.height / 2 : 420;
      // The centre of a courtyard may be empty. Pick an actual visible
      // surface nearby, then use a real click and check the card it opens.
      for (const r of [0, 12, 30, 60, 100, 150])
        for (const [dx, dy] of [
          [0, 0],
          [0, -1],
          [-1, 0],
          [1, 0],
          [0, 1],
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]) {
          if ((r === 0) !== (dx === 0 && dy === 0)) continue;
          const x = Math.round(cx + r * dx),
            y = Math.round(cy + r * dy);
          const pick = window.__v2Test.pick(x - box.left, y - box.top);
          if (pick?.entities.some(e => e.kind === kind)) return [x, y];
        }
      return [cx, cy];
    }, CARD_KIND[level]);
    await page.mouse.move(x - 3, y - 2);
    await page.mouse.click(x, y);
    await wait(400);
    await idle();
    const kind = await page.locator('#beta-card').getAttribute('data-kind');
    if (kind !== CARD_KIND[level]) throw Error('Expected ' + level + ', got ' + kind);
    const found = any(
      (await controls('#beta-card .bt-card-body button, #beta-card .bt-card-body select, #beta-card .bt-action')).filter(({ name, off }) => !off && !/Close|Floor plans|Building window|Frame a battle|Illustrat|Export|Duplicate|Delete|palette|colou|Advanced|^Map$/i.test(name)),
    );
    if (!found) throw new Error('empty card');
    const how = await use(control(found.mark), found);
    await wait(300);
    const browser = page.locator('dialog.culture-browser[open]');
    if (await browser.isVisible()) await browser.locator('button[data-culture-choice][aria-pressed="false"]').first().click();
    await idle();
    const apply = page.locator('#beta-card .bt-card-foot button').first();
    if ((await apply.isVisible().catch(() => false)) && (await apply.isEnabled())) await apply.click();
    return `${found.name} ${how}`;
  };
  const actions = {
    raise: brush('ground', ['Raise', 'Lower', 'Smooth', 'Level', 'Roughen']),
    water: brush('water', ['Sea', 'Lake', 'Dry land']),
    plant: brush('land', ['Field', 'Meadow', 'Forest', 'Orchard', 'Marsh', 'Clear']),
    house: change('House', 5),
    lot: change('Lot', 5),
    block: change('Block', 3),
    quarter: change('Quarter', 1.6),
    town: change('Town', 0.8),
    tilt: () =>
      page
        .locator('.bt-view button', { hasText: /^(3D|2D)$/ })
        .first()
        .click({ timeout: 2500 }),
    undo: () => page.keyboard.press('Control+z'),
    redo: () => page.keyboard.press('Control+y'),
    road: async () => {
      await go(await land(), 0.4);
      return drawRoad(journey, [
        [560, 330],
        [800, 420],
      ]);
    },
    source: async () => {
      await openBrush('water');
      await page.locator('.bt-tray button', { hasText: 'Place a source' }).first().click({ timeout: 2500 });
      await go(await land(), 0.6);
      await page.mouse.click(700, 380);
    },
    place: async () => {
      const start = Date.now();
      await journey.tool('town');
      await go(await land(), 0.5);
      const framed = Date.now();
      await page.mouse.click(700, 380);
      await wait(400);
      const build = page.locator('.bt-tray button', { hasText: /^Build$/ }).first();
      if (!(await build.isEnabled())) return 'not here';
      const ready = Date.now();
      await build.click();
      return `frame ${framed - start} ms, site ${ready - framed} ms, build and settle in remainder`;
    },
    culture: async () => {
      const wanted = any(['chinese', 'japanese-jokamachi', 'medina', 'european-organic']);
      await chooseCulture(journey, wanted);
      return `${wanted}, ${await generate(journey, 'Build the towns')}`;
    },
    everything: async () => {
      // Another land: without a new seed there is nothing to make. The die makes its relief at once.
      if ((await facts()).size)
        await page
          .locator('.bt-seed button')
          .first()
          .click({ timeout: 2000 })
          .catch(() => {});
      await wait(400);
      await idle();
      return generate(journey, 'Generate everything');
    },
  };
  // The graphics card may still be preparing the ground of a new map.
  const prepared = async () => {
    let now = await facts();
    for (let i = 0; i < 30 && now.display !== 'compositor'; i++, now = await facts()) await wait(250);
    return now;
  };
  const act = async name => {
    // Leave a picker or an uncommitted move before reaching for the next tool.
    if (await page.locator('#move-towns[aria-pressed="true"], dialog[open]').count()) await page.keyboard.press('Escape');
    const settings = page.locator('.bt-settings:visible > button.bt-sq').first();
    if (await settings.isVisible()) await settings.click();
    // Check each history command separately, including the redo of the first
    // town construction. Each key press can show progress only once.
    const times = name === 'undo' ? 1 + Math.floor(random() * 3) : 1;
    for (let i = 0; i < times; i++) {
      const before = await facts();
      const construction = name === 'undo' && before.houses && (await page.locator('#history-undo').getAttribute('title')) === 'Undo: Settlements rebuilt';
      if (construction) await journey.keep('built');
      let rebuild = false;
      await step(name, actions[name], {
        slow: name === 'everything' ? 40000 : 15000,
        runs: name === 'undo' || name === 'redo' ? 1 : 2,
        judge: async ({ notes }) => {
          const now = await prepared();
          if (now.display !== 'compositor') notes.push('DISPLAY ' + now.display);
          if (construction && !now.houses) rebuild = true;
          else if (before.houses && !now.houses && name !== 'everything') notes.push('TOWNS LOST');
        },
      });
      if (rebuild) {
        await step('redo first construction', actions.redo, {
          judge: async ({ notes }) => {
            const left = await journey.keep('rebuilt', 'built');
            if (left.length) notes.push('Rebuilding changed ' + left.join(', '));
            const { display } = await prepared();
            if (display !== 'compositor') notes.push('DISPLAY ' + display);
          },
        });
        break;
      }
    }
  };
  await act('everything');
  const deck = ['house', 'house', 'lot', 'block', 'quarter', 'town', 'raise', 'water', 'water', 'plant', 'tilt', 'tilt', 'undo', 'undo', 'redo', 'road', 'road', 'source', 'place', 'culture', 'everything'];
  while (timeLeft() > 45000) await act(any(deck));
};
