// Network edit round trip on the V2 page, through its visible controls (run from web/, V2 server up):
//   MAGNA_V2_URL=http://127.0.0.1:5174 node scripts/v2_network_roundtrip_check.mjs
// Draws a river point by point, finishes it, reopens it with "Edit drawn course" and drags a point; draws a road from the
// Paths toolbar and drags one of its vertices; then saves and reopens the project (the page's own .muproj path) and checks
// both geometries and the surrounding features (other rivers, roads, lakes, places, names) on the world itself.
// The editing fixture has no retained hydrology for river editing. Generate the same one-town Rust WASM
// region as v2_culture_scope_check.mjs (MAGNA_ROUNDTRIP_EXTENT and MAGNA_ROUNDTRIP_SEED override it).
import assert from 'node:assert/strict';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { capturePage, captureProfile, launchV2Chrome, openV2, requireCaptureGpu, settleV2 } from './v2_browser_driver.mjs';
import { editFailure, openEditingCategory } from './v2_editing_qa_helpers.mjs';

const out = 'out/v2-network-roundtrip';
const extent = Number(process.env.MAGNA_ROUNDTRIP_EXTENT ?? 4000);
const seed = process.env.MAGNA_ROUNDTRIP_SEED ?? 'parcel-merge';
const population = 1000;
const culture = 'european-organic';
const recipe = {
  extent,
  options: { population, culture, seed, mapSize: extent },
  terrain: { relief: 'flat' },
  region: { autoBuildPopulation: 0, placement: { mode: 'list', list: [{ key: 'main', name: '', population, culture, siteType: 'auto', sitePrefs: {} }] }, demography: { isolatedCount: 0 } },
  places: 'main',
};
const SHORT = 6000;
const EDIT = 30000;
const GENERATION = 60000;
await mkdir(out, { recursive: true });

const log = (...args) => console.log('[roundtrip]', ...args);
const browser = await launchV2Chrome({ freshProfile: true, acceptDownloads: true, viewport: { width: 1500, height: 1000 } });
const page = await capturePage(browser);
page.setDefaultTimeout(SHORT);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => message.type() === 'error' && log('console error:', message.text()));

function deadline(task, ms, description) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${description} exceeded ${ms} ms`)), ms);
  });
  return Promise.race([task, limit]).finally(() => clearTimeout(timer));
}

async function settleLatest(timeout = EDIT) {
  const expires = Date.now() + timeout;
  for (;;) {
    try {
      return await settleV2(page, Math.min(5000, Math.max(1, expires - Date.now())));
    } catch (error) {
      // A newer request can supersede the request captured by settled(). A fresh call follows the latest one.
      if (Date.now() >= expires || !String(error.message).includes('settled() timed out')) throw error;
      if (String(error.message).includes('last frame belongs to render request')) log('waiting for the newer render request');
    }
  }
}

async function screenshot(path, timeout = EDIT) {
  await settleLatest(timeout);
  await page.screenshot({ path, timeout: SHORT });
}

const overlay = '.v2-network-overlay:not([hidden])';
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function segDist(p, a, b) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l = dx * dx + dy * dy,
    t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
function pathDist(p, path) {
  if (!path?.length) return Infinity;
  if (path.length === 1) return dist(p, path[0]);
  let best = Infinity;
  for (let i = 1; i < path.length; i++) best = Math.min(best, segDist(p, path[i - 1], path[i]));
  return best;
}
function samePath(a, b, tol = 0.05) {
  return a.length === b.length && a.every((p, i) => Math.abs(p.x - b[i].x) <= tol && Math.abs(p.y - b[i].y) <= tol);
}

/** Match each saved path exactly once. Reassign an earlier match when several paths fit within the tolerance. */
function assertPathMultiset(before, after, label) {
  assert.equal(after.length, before.length, `${label}: same number of paths after reopening`);
  const candidates = before.map(path => after.flatMap((other, index) => (samePath(path, other) ? [index] : [])));
  const matched = new Map();
  function match(index, visited) {
    for (const candidate of candidates[index]) {
      if (visited.has(candidate)) continue;
      visited.add(candidate);
      const previous = matched.get(candidate);
      if (previous !== undefined && !match(previous, visited)) continue;
      matched.set(candidate, index);
      return true;
    }
    return false;
  }
  const summary = path => ({ points: path.length, start: path[0], end: path.at(-1) });
  for (const [index, path] of before.entries()) {
    if (match(index, new Set())) continue;
    const reopened = candidates[index].length ? candidates[index].map(i => after[i]) : after.filter(other => other.length === path.length);
    const nearby = reopened.length ? reopened : after;
    assert.fail(`${label}: saved path ${index + 1}/${before.length} has no distinct match within 0.05 m per coordinate after reopening. Saved ${JSON.stringify(summary(path))}; reopened candidates ${JSON.stringify(nearby.slice(0, 5).map(summary))} (${nearby.length} total).`);
  }
}

/** The physical state the checks compare: geometries on the world, not UI state. */
const snapshot = () =>
  page.evaluate(() => {
    const w = window.__v2Test.world();
    if (!w) return undefined;
    const pt = p => ({ x: p.x, y: p.y });
    const place = s => {
      const p = s.position ?? s.center ?? s.site ?? s;
      return Number.isFinite(p?.x) && Number.isFinite(p?.y) ? pt(p) : undefined;
    };
    const water = w.terrain.v2NativeTerrain?.water;
    return {
      mapSize: w.mapSize,
      cell: w.terrain.height?.cell ?? 10,
      native: !!w.terrain.v2NativeTerrain,
      packedHydrology: !!w.terrain.v2NativeTerrain?.hydrology,
      vectorRivers: !!water?.rivers,
      rivers: w.terrain.rivers.map(r => ({ id: r.id, path: r.path.map(pt) })),
      roads: (w.roads ?? []).map(r => ({ kind: r.kind, path: r.path.map(pt) })),
      lakes: w.terrain.lakes?.length ?? 0,
      waterCells: w.terrain.water ? Array.from(w.terrain.water).reduce((n, v) => n + (v ? 1 : 0), 0) : 0,
      places: (w.settlements ?? []).map(place).filter(Boolean),
      names: (w.names?.entries ?? []).map(e => `${e.kind}:${e.text}`).sort(),
    };
  });

async function topView() {
  const view = await page.evaluate(async () => {
    const t = window.__v2Test;
    const map = document.querySelector('#map');
    const extent = t.world().mapSize;
    t.setView({ ...t.getView(), cx: extent / 2, cy: extent / 2, scale: (0.9 * Math.min(map.clientWidth, map.clientHeight)) / extent, pitch: 0, yaw: 0 });
    return t.getView();
  });
  assert(!view.pitch && !view.yaw, 'the map is in the top view for network editing');
  await settleLatest();
}

/** Screen <-> world on the flat 2D map. */
async function projector() {
  const box = await page.locator('#map').boundingBox();
  assert(box, '#map has a box');
  const { cx, cy, scale } = await page.evaluate(() => window.__v2Test.getView());
  return { box, scale, toScreen: p => ({ x: box.x + box.width / 2 + (p.x - cx) * scale, y: box.y + box.height / 2 + (p.y - cy) * scale }), toWorld: s => ({ x: cx + (s.x - box.x - box.width / 2) / scale, y: cy + (s.y - box.y - box.height / 2) / scale }) };
}

/** Screen points that hit the bare map (no panel over them), far from every road, river, place and avoided polyline. */
async function clearSpots(proj, state, avoid, clearancePx) {
  const candidates = [];
  for (let fy = 0.2; fy <= 0.72; fy += 0.04) for (let fx = 0.22; fx <= 0.8; fx += 0.03) candidates.push({ x: proj.box.x + proj.box.width * fx, y: proj.box.y + proj.box.height * fy });
  const onMap = await page.evaluate(
    points => {
      const terrain = window.__v2Test.world().terrain;
      const { w, h, cell } = terrain.height;
      return points.map(({ screen, world }) => {
        const x = Math.floor(world.x / cell),
          y = Math.floor(world.y / cell);
        return x >= 0 && x < w && y >= 0 && y < h && !terrain.water[y * w + x] && !!document.elementFromPoint(screen.x, screen.y)?.closest('#map');
      });
    },
    candidates.map(screen => ({ screen, world: proj.toWorld(screen) })),
  );
  const lines = [...state.roads.map(r => r.path), ...state.rivers.map(r => r.path), ...avoid].map(path => path.map(proj.toScreen));
  const places = state.places.map(proj.toScreen);
  return candidates.filter((s, i) => onMap[i] && lines.every(l => pathDist(s, l) > clearancePx) && places.every(p => dist(p, s) > clearancePx * 1.5));
}

/** A polyline of `offsets` (px) from a clear start whose every point is also clear. */
async function clearTrace(proj, state, avoid, offsets, label) {
  for (const clearance of [70, 45, 30]) {
    const spots = await clearSpots(proj, state, avoid, clearance);
    const ok = s => spots.some(c => dist(c, s) < 25);
    for (const start of spots) {
      const trace = offsets.map(o => ({ x: start.x + o.x, y: start.y + o.y }));
      if (trace.every(ok)) {
        log(`${label}: clear trace at ${clearance}px clearance`, trace.map(p => `(${p.x.toFixed(0)},${p.y.toFixed(0)})`).join(' '));
        return trace;
      }
    }
  }
  throw new Error(`${label}: no clear place on the visible map for the trace`);
}

async function dragHandle(handle, dx, dy) {
  await handle.waitFor({ state: 'visible', timeout: EDIT });
  // Pointer movement rebuilds the SVG overlay. Read the centre in one browser call before sending any mouse event.
  const { x, y, width, height } = await handle.evaluate(
    element => {
      const box = element.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height };
    },
    undefined,
    { timeout: EDIT },
  );
  assert(width > 0 && height > 0, 'the handle has a visible screen position before dragging');
  const from = { x, y };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 });
  await page.mouse.up();
  return { from, to: { x: from.x + dx, y: from.y + dy } };
}

const finishButton = name => page.getByRole('button', { name, exact: true }).first();

async function applyRoadEdits() {
  const session = page.locator('[data-road-session]');
  assert.equal(await session.getAttribute('data-pending'), 'true', 'the road edits are pending before validation');
  await session.locator('[data-road-validate]').click();
  const prompt = page.locator('#road-rebuild-plan-dialog[open], #road-towns-dialog[open]').first();
  for (;;) {
    const needsChoice = await Promise.race([session.waitFor({ state: 'hidden', timeout: EDIT }).then(() => false), prompt.waitFor({ state: 'visible', timeout: EDIT }).then(() => true)]);
    if (!needsChoice) break;
    const id = await prompt.getAttribute('id');
    const dialog = page.locator(`#${id}`);
    await dialog.getByRole('button', { name: id === 'road-towns-dialog' ? 'Update accesses only' : 'Validate and rebuild', exact: true }).click();
    await dialog.waitFor({ state: 'hidden', timeout: EDIT });
  }
  await settleLatest();
  assert.equal(await session.getAttribute('data-pending'), 'false', 'the road session was committed');
}

try {
  // GPU gate first, before any generation or drawing.
  log('renderer', await requireCaptureGpu(page));
  await openV2(page, process.env.MAGNA_V2_URL ?? 'http://127.0.0.1:5174', { profile: 'web' });
  await page.evaluate(() => window.__v2Test.editTrace.enable());

  log(`generating a Rust WASM region: extent ${extent} m, seed ${seed}`);
  const stage = await deadline(
    (async () => {
      const report = await page.evaluate(async recipe => {
        const api = window.__v2Test;
        const settings = api.settings();
        settings.urban ??= { backend: 'rust' };
        settings.urban.architecture = 'silhouette';
        settings.urban.layout = { ...settings.urban.layout, fortification: 'none' };
        await api.loadSettings(settings);
        await api.runRegion(recipe);
        return api.stageReport('main');
      }, recipe);
      log('generated', report.backend);
      await topView();
      return report;
    })(),
    GENERATION,
    'Rust WASM generation and initial display',
  );
  assert.equal(stage.backend.urban, 'rust-wasm-cpu', 'the web profile uses the Rust WASM urban engine');

  const base = await snapshot();
  assert(base?.native, 'the region has a native terrain');
  log('baseline', { rivers: base.rivers.length, roads: base.roads.length, lakes: base.lakes, places: base.places.length, names: base.names.length, vectorRivers: base.vectorRivers, packedHydrology: base.packedHydrology });
  assert(!base.packedHydrology, 'river drawing needs vector or grid hydrology (packed hydrology refuses it)');
  await screenshot(`${out}/0-baseline.png`);

  // ---- 1. Draw a river point by point from the Water category.
  await page.locator('#family-tab-map').click();
  await openEditingCategory(page, 'water');
  const riverDraw = page.locator('[data-network-tool="riverDraw"]');
  await riverDraw.click();
  assert.equal(await riverDraw.getAttribute('aria-pressed'), 'true', 'Draw a river is the active tool');
  let proj = await projector();
  const riverScreen = await clearTrace(
    proj,
    base,
    [],
    [
      { x: 0, y: 0 },
      { x: 70, y: 60 },
      { x: 150, y: 110 },
    ],
    'river',
  );
  const riverWorld = riverScreen.map(proj.toWorld);
  for (const s of riverScreen) await page.mouse.click(s.x, s.y);
  await page.locator(`${overlay} [data-river-point]`).nth(2).waitFor({ state: 'attached' });
  assert.equal(await page.locator(`${overlay} [data-river-point]`).count(), 3, 'three placed river points');
  await finishButton('Finish river').click();
  const knownIds = base.rivers.map(r => r.id);
  const drawnId = await page.waitForFunction(ids => window.__v2Test.world()?.terrain.rivers.find(r => !ids.includes(r.id))?.id, knownIds, { timeout: EDIT }).then(h => h.jsonValue());
  await settleLatest();
  const afterRiver = await snapshot();
  const drawn = afterRiver.rivers.find(r => r.id === drawnId);
  const riverTol = Math.max(afterRiver.cell, 6 / proj.scale);
  for (const p of riverWorld) assert(pathDist(p, drawn.path) <= riverTol, `the drawn river passes through ${JSON.stringify(p)} (${pathDist(p, drawn.path).toFixed(1)} m)`);
  for (const r of base.rivers)
    assert(
      afterRiver.rivers.some(n => n.id === r.id),
      `river ${r.id} survives drawing a new river`,
    );
  assert.equal(afterRiver.roads.length, base.roads.length, 'drawing a river leaves the roads');
  log('river drawn', { id: drawnId, points: drawn.path.length });
  await screenshot(`${out}/1-river-drawn.png`);

  // ---- 2. Reopen it from the Rivers tool and move its middle point.
  await page.locator('[data-network-tool="rivers"]').click();
  proj = await projector();
  const riverMid = proj.toScreen(drawn.path[Math.floor(drawn.path.length / 2)]);
  await page.mouse.click(riverMid.x, riverMid.y);
  await finishButton('Edit drawn course').click();
  const riverHandles = page.locator(`${overlay} [data-river-point]`);
  await riverHandles.nth(2).waitFor({ state: 'visible', timeout: EDIT });
  assert.equal(await riverHandles.count(), 3, 'the drawn river reopens with its own three points');
  const riverMove = await dragHandle(page.locator(`${overlay} [data-river-point="1"]`), 45, -55);
  const movedRiverPoint = proj.toWorld(riverMove.to);
  await finishButton('Finish river').click();
  await page.waitForFunction(
    ([id, old]) => {
      const r = window.__v2Test.world()?.terrain.rivers.find(r => r.id === id);
      return r && (r.path.length !== old.length || r.path.some((p, i) => Math.abs(p.x - old[i].x) > 0.01 || Math.abs(p.y - old[i].y) > 0.01));
    },
    [drawnId, drawn.path],
    { timeout: EDIT },
  );
  await settleLatest();
  const afterReshape = await snapshot();
  const reshaped = afterReshape.rivers.find(r => r.id === drawnId);
  assert(reshaped, 'the reshaped river keeps its id');
  assert.equal(afterReshape.rivers.filter(r => r.id === drawnId).length, 1, 'reshaping replaces the river, it does not duplicate it');
  assert(pathDist(movedRiverPoint, reshaped.path) <= riverTol, `the reshaped river passes through the moved point (${pathDist(movedRiverPoint, reshaped.path).toFixed(1)} m)`);
  assert(pathDist(riverWorld[1], reshaped.path) > pathDist(riverWorld[1], drawn.path) + riverTol, 'the old middle point is no longer on the course');
  for (const end of [riverWorld[0], riverWorld[2]]) assert(pathDist(end, reshaped.path) <= riverTol, 'the unmoved points stay on the course');
  for (const r of base.rivers)
    assert(
      afterReshape.rivers.some(n => n.id === r.id),
      `river ${r.id} survives the reshape`,
    );
  log('river reshaped', { id: drawnId, points: reshaped.path.length });
  await screenshot(`${out}/2-river-reshaped.png`);

  // ---- 3. Draw a road from the Paths toolbar and move one of its vertices.
  await page.locator('#family-tab-map').click();
  await openEditingCategory(page, 'paths');
  const drawRoad = page.locator('[data-network-quick="draw"]');
  await drawRoad.click();
  assert.equal(await drawRoad.getAttribute('aria-pressed'), 'true', 'Draw road is the active tool');
  proj = await projector();
  const roadScreen = await clearTrace(
    proj,
    afterReshape,
    [],
    [
      { x: 0, y: 0 },
      { x: 90, y: 15 },
      { x: 180, y: 0 },
    ],
    'road',
  );
  const roadWorld = roadScreen.map(proj.toWorld);
  for (const s of roadScreen) await page.mouse.click(s.x, s.y);
  await finishButton('Finish road').click();
  const roadTol = Math.max(afterReshape.cell * 2, 10 / proj.scale);
  const findRoad = (state, a, b) => state.roads.map((r, i) => ({ i, path: r.path, d: Math.max(pathDist(a, r.path), pathDist(b, r.path)) })).sort((x, y) => x.d - y.d)[0];
  await page.waitForFunction(n => (window.__v2Test.world()?.roads?.length ?? 0) > n, afterReshape.roads.length, { timeout: EDIT });
  await page.locator(`${overlay} [data-role=vertex]`).nth(1).waitFor({ state: 'visible', timeout: EDIT });
  await settleLatest();
  const afterRoad = await snapshot();
  const road = findRoad(afterRoad, roadWorld[0], roadWorld[2]);
  assert(road && road.d <= roadTol, `the new road joins both clicked ends (${road?.d.toFixed(1)} m)`);
  assert(pathDist(roadWorld[1], road.path) <= roadTol * 2, 'the new road follows the middle waypoint');
  assert(
    afterRoad.rivers.some(r => r.id === drawnId && samePath(r.path, reshaped.path)),
    'drawing a road keeps the reshaped river',
  );
  log('road drawn', { index: road.i, points: road.path.length, roads: afterRoad.roads.length });

  const vertices = page.locator(`${overlay} [data-role=vertex]`);
  const boxes = await vertices.evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect()).map(r => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })));
  log('road vertex handles', boxes.length);
  const pick = boxes.map((b, i) => ({ i, d: dist(b, roadScreen[1]) })).sort((a, b) => a.d - b.d)[0];
  const roadMove = await dragHandle(vertices.nth(pick.i), 30, -45);
  const movedRoadPoint = proj.toWorld(roadMove.to);
  await page.waitForFunction(
    ([old, a, b]) => {
      const near = (p, path) => {
        let best = Infinity;
        for (let i = 1; i < path.length; i++) {
          const s = path[i - 1],
            e = path[i],
            dx = e.x - s.x,
            dy = e.y - s.y,
            l = dx * dx + dy * dy,
            t = l ? Math.max(0, Math.min(1, ((p.x - s.x) * dx + (p.y - s.y) * dy) / l)) : 0;
          best = Math.min(best, Math.hypot(p.x - s.x - t * dx, p.y - s.y - t * dy));
        }
        return best;
      };
      const roads = window.__v2Test.world()?.roads ?? [];
      const r = roads.map(r => r.path).sort((x, y) => Math.max(near(a, x), near(b, x)) - Math.max(near(a, y), near(b, y)))[0];
      return r && (r.length !== old.length || r.some((p, i) => Math.abs(p.x - old[i].x) > 0.01 || Math.abs(p.y - old[i].y) > 0.01));
    },
    [road.path, roadWorld[0], roadWorld[2]],
    { timeout: EDIT },
  );
  await applyRoadEdits();
  const afterRoadEdit = await snapshot();
  const edited = findRoad(afterRoadEdit, roadWorld[0], roadWorld[2]);
  assert(edited.d <= roadTol, 'the edited road keeps both ends');
  assert(pathDist(movedRoadPoint, edited.path) < pathDist(movedRoadPoint, road.path) - roadTol / 2, `the edited road moved towards the dragged vertex (${pathDist(movedRoadPoint, edited.path).toFixed(1)} m vs ${pathDist(movedRoadPoint, road.path).toFixed(1)} m)`);
  assert.equal(afterRoadEdit.roads.length, afterRoad.roads.length, 'moving a vertex neither adds nor loses roads');
  assert(
    afterRoadEdit.rivers.some(r => r.id === drawnId && samePath(r.path, reshaped.path)),
    'editing a road keeps the reshaped river',
  );
  log('road edited', { points: edited.path.length });
  await screenshot(`${out}/3-road-edited.png`);
  const done = page.locator('#edit-done');
  if (await done.isVisible()) await done.click();

  // ---- 4. Download the project from Save map and reopen that file through the import dialog.
  const before = await snapshot();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: EDIT }), page.locator('#save-map').click()]);
  assert.match(download.suggestedFilename(), /\.muproj$/);
  const file = `${out}/edited-network.muproj`;
  await download.saveAs(file);
  const { size: bytes } = await stat(file);
  log('project round trip', { bytes });
  await page.locator('#import-open').click();
  await page.locator('#project-file').setInputFiles(file);
  await page.locator('#import-dialog').waitFor({ state: 'hidden', timeout: EDIT });
  await topView();
  const after = await snapshot();
  const river2 = after.rivers.find(r => r.id === drawnId);
  assert(river2, 'the drawn river survives save and reopen');
  assert(samePath(river2.path, reshaped.path), 'the reopened river keeps its reshaped course');
  const road2 = findRoad(after, roadWorld[0], roadWorld[2]);
  assert(road2 && samePath(road2.path, edited.path), 'the reopened road keeps its edited course');
  assert.deepEqual(
    after.rivers.map(r => r.id).sort((a, b) => a - b),
    before.rivers.map(r => r.id).sort((a, b) => a - b),
    'the same rivers after reopening',
  );
  for (const id of new Set(before.rivers.map(r => r.id))) {
    const paths = state => state.rivers.filter(r => r.id === id).map(r => r.path);
    assertPathMultiset(paths(before), paths(after), `River ${id}`);
  }
  assertPathMultiset(
    before.roads.map(r => r.path),
    after.roads.map(r => r.path),
    'Road network',
  );
  assert.equal(after.lakes, before.lakes, 'lakes after reopening');
  assert.equal(after.waterCells, before.waterCells, 'water cells after reopening');
  assert.deepEqual(after.places, before.places, 'places after reopening');
  assert.deepEqual(after.names, before.names, 'names after reopening');
  for (const r of base.rivers)
    assert(
      after.rivers.some(n => n.id === r.id),
      `generated river ${r.id} is still there at the end`,
    );
  assert(after.places.length >= base.places.length, 'no place lost during the edits');

  // The reopened drawn river is still a drawn river: it reopens with its points in the draw tool.
  await page.locator('#family-tab-map').click();
  await openEditingCategory(page, 'water');
  await page.locator('[data-network-tool="rivers"]').click();
  proj = await projector();
  const mid2 = proj.toScreen(river2.path[Math.floor(river2.path.length / 2)]);
  await page.mouse.click(mid2.x, mid2.y);
  await finishButton('Edit drawn course').click();
  await page.locator(`${overlay} [data-river-point]`).nth(2).waitFor({ state: 'attached' });
  assert.equal(await page.locator(`${overlay} [data-river-point]`).count(), 3, 'the reopened river is still editable point by point');
  await page.locator('#edit-rivers .v2-network-detail').getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.locator(`${overlay} [data-river-point]`).first().waitFor({ state: 'hidden' });
  await screenshot(`${out}/4-reopened.png`);

  assert.deepEqual(errors, []);
  await writeFile(`${out}/report.json`, JSON.stringify({ ok: true, browser: captureProfile(browser), drawnId, bytes, river: reshaped.path.length, road: edited.path.length }, null, 2));
  console.log('V2 network round trip passed: river drawn, reopened and reshaped; road drawn and edited; both kept with their surroundings after save and reopen.');
} catch (error) {
  const diag = await deadline(
    Promise.all([editFailure(page), page.evaluate(() => ({ progress: document.querySelector('#progress-label')?.textContent, elapsed: document.querySelector('#progress-time')?.textContent, log: document.querySelector('#job-log')?.textContent?.split('\n').slice(-14) }))]),
    SHORT,
    'failure diagnostics',
  ).catch(() => null);
  console.error('Round-trip diagnostics:', JSON.stringify(diag), errors);
  await screenshot(`${out}/failure.png`, SHORT).catch(() => {});
  await writeFile(`${out}/report.json`, JSON.stringify({ ok: false, error: String(error?.stack ?? error), errors, diagnostics: diag }, null, 2)).catch(() => {});
  throw error;
} finally {
  await browser.close();
}
