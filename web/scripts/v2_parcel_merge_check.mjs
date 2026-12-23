/** Parcel merge in the real V2 editor, through the visible flow: the Anything target, a click on lot A, its entity
 * sheet (up to the parcel) and Edit; Shift+click C (refused: it does not touch A), Shift+click B linking them (three
 * outlines, one Merge 3); remove B and add it back with "Add to selection" and a plain click (the touch path); the
 * project settings stay unchanged while staging. Merge 3 makes one lot (union outline, A's id); history Undo brings
 * the three lots and the town's settings back. Without a suitable triple, the same flow runs on a pair.
 * Uses the running V2 preview (MAGNA_V2_URL, default :5174). Use --profile=local with the native engine
 * (MAGNA_LOCAL_SERVER, default :8791). The default web profile uses Rust WASM. */
import { capturePage, launchV2Chrome, openV2, requireCaptureGpu, settleV2 } from './v2_browser_driver.mjs';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../out/parcel-merge/', import.meta.url));
await mkdir(out, { recursive: true });
const base = process.env.MAGNA_V2_URL ?? 'http://127.0.0.1:5174';
const server = process.env.MAGNA_LOCAL_SERVER ?? 'http://127.0.0.1:8791';
const profile = process.argv.find(arg => arg.startsWith('--profile='))?.slice('--profile='.length) ?? 'web';
assert(['web', 'local'].includes(profile), 'Select --profile=web or --profile=local');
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
const deadline = setTimeout(() => {
  console.error('Parcel merge check: 8 minute limit reached');
  process.exit(2);
}, 8 * 60_000);
let browser;
try {
  browser = await launchV2Chrome({ gpu: true, viewport: { width: 1500, height: 1000 } });
  const page = await capturePage(browser);
  await requireCaptureGpu(page);
  const screenshot = async name => {
    await settleV2(page);
    await page.screenshot({ path: `${out}/${name}.png` });
  };
  page.setDefaultTimeout(180_000);
  const errors = [];
  page.on('pageerror', error => {
    errors.push(error.message);
    console.error(error.message);
  });
  await openV2(page, base, { profile, localServer: server });
  const generated = await page.evaluate(async recipe => {
    const api = window.__v2Test,
      settings = api.settings();
    settings.urban ??= { backend: 'rust' };
    settings.urban.layout = { ...settings.urban.layout, fortification: 'none' };
    await api.loadSettings(settings);
    await api.runRegion(recipe);
    return api.stageReport('main');
  }, recipe);
  assert.equal(generated.backend.urban, profile === 'local' ? 'rust-native-cpu' : 'rust-wasm-cpu', 'the requested Rust engine generated the cadastre');
  assert(generated.counts.parcels > 0, 'the procedural city has parcels to merge');
  await page.locator('#family-tab-map').click();
  await page.locator('[data-editor-open=city]').click();
  await page.locator('#inspect-target').selectOption('any');
  const view = await page.evaluate(() => window.__v2Test.view('2d-core'));
  await settleV2(page);
  const box = await page.locator('#map').boundingBox();
  const toScreen = p => ({ x: box.x + box.width / 2 + (p.x - view.cx) * view.scale, y: box.y + box.height / 2 + (p.y - view.cy) * view.scale });
  // Plots of one block, well inside the viewport: A and C each share a side with B, A and C do not touch.
  const lots = await page.evaluate(
    ({ view, box }) => {
      const visible = p => {
        const x = box.x + box.width / 2 + (p.x - view.cx) * view.scale,
          y = box.y + box.height / 2 + (p.y - view.cy) * view.scale;
        return x > box.x + 80 && x < box.x + box.width * 0.6 && y > box.y + 120 && y < box.y + box.height - 160;
      };
      const w = window.__v2Test.world(),
        key = w.settlements[0].key,
        parcels = w.debug.v2RustCities[key].partitions[0].parcels;
      const inside = (ring, p) => {
        let c = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const a = ring[i],
            b = ring[j];
          if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
        }
        return c;
      };
      const area = ring =>
        Math.abs(
          ring.reduce((s, p, i) => {
            const q = ring[(i + 1) % ring.length];
            return s + p.x * q.y - q.x * p.y;
          }, 0),
        ) / 2;
      const centre = ring => {
        const c = { x: ring.reduce((s, p) => s + p.x, 0) / ring.length, y: ring.reduce((s, p) => s + p.y, 0) / ring.length };
        return inside(ring, c) ? c : undefined;
      };
      const shared = (a, b) => a.shape.outer.filter(p => b.shape.outer.some(q => Math.hypot(p.x - q.x, p.y - q.y) < 0.05)).length;
      const near = (a, b) => a.shape.outer.some(p => b.shape.outer.some(q => Math.hypot(p.x - q.x, p.y - q.y) < 1));
      const lot = p => ({ id: p.id, at: centre(p.shape.outer), area: area(p.shape.outer) });
      const plots = parcels.filter(p => p.use === 'plot' && area(p.shape.outer) > 60 && centre(p.shape.outer) && visible(centre(p.shape.outer)));
      let pair;
      for (const b of plots)
        for (const a of plots) {
          if (a === b || a.block !== b.block || shared(a, b) < 2) continue;
          pair ??= { key, a: lot(a), b: lot(b) };
          const c = plots.find(c => c !== a && c !== b && c.block === b.block && shared(c, b) >= 2 && !near(c, a));
          if (c) return { key, a: lot(a), b: lot(b), c: lot(c) };
        }
      return pair;
    },
    { view, box },
  );
  assert(lots, 'adjacent plots of one block exist');
  const ids = [lots.a, lots.b, lots.c].filter(Boolean);
  console.log('Merging', ids.map(x => x.id).join(' + '), lots.c ? '' : '(no triple: pair flow)');
  // The town's local edits and the building edits (sorted: an undo may re-add keys in another order).
  const urbanOf = key =>
    page.evaluate(key => {
      const urban = window.__v2Test.settings().urban;
      return JSON.stringify({ local: urban?.local?.[key] ?? null, buildings: Object.entries(urban?.buildings ?? {}).sort(([x], [y]) => x.localeCompare(y)) });
    }, key);
  const before = await urbanOf(lots.key);
  // The user's path: inspection on, the Anything target.
  assert(await page.locator('#inspect-mode').isChecked());
  assert.equal(await page.locator('#inspect-target').inputValue(), 'any');
  const a = toScreen(lots.a.at),
    b = toScreen(lots.b.at),
    c = lots.c && toScreen(lots.c.at);
  await page.mouse.click(a.x, a.y);
  await page.waitForSelector('#entity-sheet:not([hidden])', { timeout: 20000 });
  // The click may name the house: climb the sheet's address to the parcel, then Edit.
  for (let i = 0; i < 3; i++) {
    const type = (await page.locator('#entity-sheet .eyebrow').textContent()) ?? '';
    if (/parcel|plot|lot/i.test(type)) break;
    await page.locator('#entity-sheet .entity-sheet-parents button').last().click();
  }
  await page.locator('#entity-sheet .entity-sheet-actions button', { hasText: 'Edit' }).click();
  const opened = await page.waitForSelector('#building-inspector [data-subdivision-kind="parcel"] #selection-add', { timeout: 20000 }).then(
    () => true,
    () => false,
  );
  if (!opened) {
    await screenshot('no-inspector');
    console.log(JSON.stringify(await page.evaluate(() => ({ sheet: document.querySelector('#entity-sheet')?.textContent?.slice(0, 300), text: document.querySelector('#building-inspector')?.textContent?.slice(0, 300), toast: document.querySelector('#toast')?.textContent }))));
    throw new Error('the parcel inspector did not open from the entity sheet');
  }
  assert(
    await page.evaluate(() => {
      const more = document.querySelector('#building-inspector details.urban-advanced');
      return !!more && !more.open && !!more.querySelector('[data-field-path="houseConfig.pack"]') && !!document.querySelector('#building-inspector [data-field-path="enclosure"]');
    }),
    'the parcel shows its fence and a collapsed Advanced section',
  );
  const count = () => page.evaluate(() => Number(document.querySelector('#building-inspector [data-selection-count]')?.dataset.selectionCount ?? 0));
  const shiftClick = async p => {
    await page.keyboard.down('Shift');
    await page.mouse.click(p.x, p.y);
    await page.keyboard.up('Shift');
  };
  if (c) {
    await shiftClick(c);
    assert.equal(await count(), 2, 'Shift+click from Anything adds C');
    assert(await page.locator('#selection-merge').isDisabled(), 'A and C alone are refused');
    assert.match(await page.locator('#selection-status').textContent(), /do not touch/, 'the refusal says why');
    assert.equal(await page.locator(`[data-selection-item="${lots.c.id}"]`).getAttribute('data-selection-role'), 'detached');
  }
  await shiftClick(b);
  assert.equal(await count(), ids.length, 'Shift+click adds B');
  assert(!(await page.locator('#selection-merge').isDisabled()), 'the staged lots can merge');
  assert.match(await page.locator('#selection-merge').textContent(), new RegExp(`Merge ${ids.length}`));
  assert.equal(await page.locator(`[data-selection-item="${lots.a.id}"]`).getAttribute('data-selection-role'), 'kept');
  assert.match(await page.locator('#selection-preview').textContent(), /Nothing changes until you confirm/);
  // Remove B, then add it back the touch way: Add to selection, then a plain click.
  await page.locator(`[data-selection-remove="${lots.b.id}"]`).click();
  assert.equal(await count(), ids.length - 1, 'B leaves the staging');
  await page.locator('#selection-add').click();
  assert.equal(await page.locator('#selection-add').getAttribute('aria-pressed'), 'true');
  await page.mouse.click(b.x, b.y);
  assert.equal(await count(), ids.length, 'a plain click while adding brings B back');
  assert.equal(await urbanOf(lots.key), before, 'staging writes nothing to the project settings');
  await screenshot('staged');
  await page.locator('#selection-clear').click();
  await page.locator('#selection-merge').waitFor({ state: 'hidden' });
  assert.equal(await urbanOf(lots.key), before, 'cancelling the draft leaves project settings alone');
  await shiftClick(b);
  if (c) await shiftClick(c);
  assert.equal(await count(), ids.length, 'the same lots can be staged again');
  await page.locator('#selection-merge').click();
  await page.waitForFunction(() => document.querySelector('#app')?.getAttribute('aria-busy') === 'false' && document.querySelector('#history-undo:enabled'));
  const lotState = () =>
    page.evaluate(
      ({ key, ids }) => {
        const w = window.__v2Test.world(),
          parcels = w.debug.v2RustCities[key].partitions[0].parcels;
        const area = ring =>
          Math.abs(
            ring.reduce((s, p, i) => {
              const q = ring[(i + 1) % ring.length];
              return s + p.x * q.y - q.x * p.y;
            }, 0),
          ) / 2;
        const kept = parcels.find(p => p.id === ids[0]);
        return {
          kept: kept && area(kept.shape.outer),
          present: ids.map(id => parcels.some(p => p.id === id)),
          drawn: ids.map(id => w.urban.parcels.some(p => p.nativeId === id)),
          warnings: w.debug.v2RustCities[key].partitions[0].warnings ?? [],
          toast: document.querySelector('#toast')?.textContent,
        };
      },
      { key: lots.key, ids: ids.map(x => x.id) },
    );
  const merged = await lotState();
  console.log(JSON.stringify(merged));
  await screenshot('merged');
  const total = ids.reduce((s, x) => s + x.area, 0);
  assert.deepEqual(
    merged.present.slice(1),
    ids.slice(1).map(() => false),
    'the absorbed lots leave the cadastre',
  );
  assert.deepEqual(
    merged.drawn.slice(1),
    ids.slice(1).map(() => false),
    'the absorbed lots leave the drawn and picked world',
  );
  assert(Math.abs(merged.kept - total) < 0.05 * total, `the merged lot covers all: ${merged.kept} vs ${total}`);
  await page.locator('#history-undo').click();
  await page.waitForFunction(
    ({ key, ids }) => {
      if (document.querySelector('#app')?.getAttribute('aria-busy') !== 'false' || !document.querySelector('#history-redo:enabled')) return false;
      const parcels = window.__v2Test.world()?.debug?.v2RustCities?.[key]?.partitions?.[0]?.parcels;
      return ids.every(id => parcels?.some(parcel => parcel.id === id));
    },
    { key: lots.key, ids: ids.map(lot => lot.id) },
  );
  const undone = await lotState();
  console.log(JSON.stringify(undone));
  assert.deepEqual(
    undone.present,
    ids.map(() => true),
    'History Undo brings every lot back',
  );
  assert.deepEqual(
    undone.drawn,
    ids.map(() => true),
    'History Undo restores all lots to the displayed world',
  );
  assert.equal(await urbanOf(lots.key), before, 'History Undo restores the town settings');
  await screenshot('undone');
  assert.deepEqual(errors, []);
  console.log('Parcel merge check passed');
} finally {
  clearTimeout(deadline);
  await browser?.close();
}
