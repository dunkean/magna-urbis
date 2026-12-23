// From web, against a running V2 server (V2_BASE)
// node --import ./scripts/shaderModuleStubs.mjs --import tsx scripts/v2_kullervola_check.mjs
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { capturePage, launchV2Chrome, requireCaptureGpu, settleV2, V2_BASE } from './v2_browser_driver.mjs';
import { dist, distToPolyline, lerp } from '../src/gen/core/geom.ts';
import { segHit } from '../src/gen/core/pline.ts';
import { cityRegionalNetwork } from '../src/render/cityBridges.ts';
import { enclosureSightLines } from '../src/render/curtainPlan.ts';
import { ringContains } from '../src/render/ringRows.ts';

const city = JSON.parse(await readFile(new URL('./fixtures/kullervola.json', import.meta.url), 'utf8'));
const url = new URL('/v2.html?lang=en&test=1', V2_BASE);
url.hash = 'city=' + encodeURIComponent(JSON.stringify(city)) + '&previewMode=compact&previewStyle=satellite&previewQuality=full';
const out = 'out/kullervola-fix';
const context = await launchV2Chrome({ freshProfile: true, viewport: { width: 1850, height: 1370 } });
try {
  const page = await capturePage(context);
  console.log(await requireCaptureGpu(page));
  if (process.argv.includes('--warm')) {
    // Prime the exact studio link, then check the world on the same origin
    // and in the same profile. No storage reset between visits.
    const studio = new URL(url);
    studio.searchParams.delete('test');
    const validators = new Map();
    context.on('response', r => {
      if (r.request().method() === 'HEAD' && r.headers()['content-type']?.startsWith('application/wasm')) {
        validators.set(new URL(r.url()).pathname, r.headers().etag);
      }
    });
    await page.goto(studio.href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => ['road', 'trail'].every(k => document.querySelector('.fmg-' + k + '-line')?.getAttribute('d')?.length > 10), undefined, { timeout: 180000 });
    console.log('Studio WASM validators', Object.fromEntries(validators));
    for (const dir of ['wasm', 'wasm-threads']) {
      assert.ok([...validators].some(([path, tag]) => path.endsWith('/' + dir + '/magna_urbis_wasm_bg.wasm') && tag));
    }
  }
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__v2Test?.world()?.settlements?.length, undefined, { timeout: 180000 });
  await settleV2(page);
  const { layouts, roads, bridges, buildings, raster, ink } = await page.evaluate(async () => {
    const t = window.__v2Test;
    const { key, layouts, raster } = await t.cityProbe({ raster: true });
    const { roads, bridges, settlements, urban } = t.world();
    const buildings = (settlements.find(s => s.key === key)?.urban ?? urban).buildings.map(b => b.poly);
    const ink = ['road', 'trail'].map(kind => document.querySelector('.fmg-' + kind + '-line')?.getAttribute('d'));
    return { layouts, roads: roads.filter(r => !r.urban), bridges, buildings, raster: raster.geometry.water, ink };
  });
  const shown = cityRegionalNetwork(roads, bridges, layouts);
  const { streets, enclosures } = layouts[0];
  const walls = enclosures.map(enclosureSightLines);
  await mkdir(out, { recursive: true });
  if (process.argv.includes('--capture')) {
    for (const [file, data] of Object.entries({ world: { layouts, roads, bridges, buildings, raster }, shown: { ...shown, walls }, ink })) {
      await writeFile(out + '/' + file + '.json', JSON.stringify(data));
    }
    for (const [name, x, y, scale] of [
      ['center', 4000, 4000, 0.72],
      ['south', 4460, 4670, 3.8],
      ['north', 3960, 3650, 2.4],
      ['river', 4120, 4150, 3.2],
      ['far', 4900, 4790, 3],
      ['up', 3670, 3160, 3],
    ]) {
      await page.evaluate(camera => window.__v2Test.setCamera3d({ ...window.__v2Test.camera3d(), ...camera }), { x, y, scale });
      await settleV2(page);
      await page.screenshot({ path: out + '/' + name + '.png' });
    }
  }

  const segments = path => path.slice(1).map((b, i) => [path[i], b]);
  const solid = walls.flatMap(w => w.pieces.flatMap(p => segments(p.closed ? [...p.points, p.points[0]] : p.points)));
  const crosses = ([a, b]) => solid.some(([c, d]) => segHit(a, b, c, d));
  const land = [...streets.filter(s => s.role !== 'bridge'), ...shown.roads];
  const routes = land.map(s => s.path);
  const decks = [...streets.filter(s => s.role === 'bridge').map(s => s.path), ...shown.bridges.map(b => [b.a, b.b])];
  const misses = routes.flatMap(segments).filter(crosses);
  // An isolated ramp would satisfy a nearest-street check. Follow its component
  // until it touches an ordinary street, including T junctions in either direction.
  const reachesStreet = (p, target = s => s.role !== 'approach') => {
    const seen = new Set(land.filter(s => distToPolyline(p, s.path) < 0.1));
    for (const s of seen) {
      if (target(s)) return true;
      const arm = segments(s.path);
      for (const t of land) {
        if (seen.has(t)) continue;
        if (s.path.some(q => distToPolyline(q, t.path) < 0.1) || t.path.some(q => distToPolyline(q, s.path) < 0.1) || arm.some(([a, b]) => t.path.some((q, i) => i && segHit(a, b, t.path[i - 1], q)))) seen.add(t);
      }
    }
    return false;
  };
  const loose = decks.flatMap(d => [d[0], d.at(-1)]).filter(p => !reachesStreet(p));
  const gates = enclosures.flatMap(e => e.gates);
  const reported = [
    [3882, 4734],
    [3774, 4716],
    [3422, 4326],
    [3283, 4057],
    [3246, 3820],
    [3216, 3775],
  ];
  const retired = [[4296, 4258], [4110, 3828], [3843, 3371], [3891, 3552], [4056, 4091], ...reported];
  for (const [x, y] of reported) {
    assert.ok(
      walls[0].gates.every(pair => distToPolyline({ x, y }, pair) > 15),
      'Wall opening at ' + [x, y],
    );
  }
  const stale = gates.filter(g => retired.some(([x, y]) => dist(g, { x, y }) < 8));
  const unused = walls.flatMap(w => w.gates).filter(([a, b]) => !routes.some(r => segments(r).some(([p, q]) => segHit(p, q, a, b))));
  console.log({ streets: streets.length, gates: gates.length, decks: decks.length, misses, loose, stale, unused });
  assert.ok(enclosures.some(e => e.purpose === 'urban-castle' && e.gates.length));
  assert.ok(
    gates.some(g => g.x < 3500 && g.y < 3800),
    'The northwest route lost its gate',
  );
  // The old southwest gate ended 8.5 m past the wall. Require the homes to
  // reach another entrance, instead of requiring a breach at that very spot.
  const town = enclosures[0];
  const southwest = { x: 3416.5, y: 4331.2 };
  assert.ok(
    town.gates.every(g => dist(g, southwest) > 25),
    'The southwest stub still has its own gate',
  );
  assert.ok(
    reachesStreet(southwest, s => town.gates.some(g => distToPolyline(g, s.path) < 2)),
    'Southwest access lost',
  );
  for (const [i, a] of town.gates.entries()) {
    for (const b of town.gates.slice(i + 1)) assert.ok(dist(a, b) > 100, 'Two neighbouring gates ' + JSON.stringify([a, b]));
  }
  assert.ok(decks.length >= 5);
  assert.deepEqual({ misses, loose, stale, unused }, { misses: [], loose: [], stale: [], unused: [] });

  // Inspect the actual SVG, including the stroke along the relocated southeast bridge.
  assert.ok(ink.every(Boolean));
  const strokes = ink.flatMap(d =>
    d
      .split('M')
      .slice(1)
      .map(run =>
        run.split('L').map(pair => {
          const [x, y] = pair.split(',').map(Number);
          return { x, y };
        }),
      ),
  );
  const wet = ({ x, y }) => raster.some(group => group.reduce((inside, ring) => inside !== ringContains(ring, x, y), false));
  for (const [a, b] of strokes.flatMap(segments)) {
    assert.ok(!crosses([a, b]), 'FMG crosses masonry at ' + JSON.stringify(a));
    const n = Math.ceil(dist(a, b));
    for (let i = 0; i < n; i++) {
      const p = lerp(a, b, (i + 0.5) / n);
      if (wet(p))
        assert.ok(
          decks.some(d => distToPolyline(p, d) < 0.02),
          'FMG crosses open water at ' + JSON.stringify(p),
        );
    }
  }
  // A new street plan can move the two landings along the river. Identify
  // the crossing in the SE district, then follow a single continuous FMG
  // stroke over the entire deck, including the space between vertices.
  const southeast = decks.filter(d => distToPolyline({ x: 4975, y: 4880 }, d) < 100);
  assert.equal(southeast.length, 1, 'Expected one southeast crossing');
  const deck = southeast[0];
  assert.ok(deck.some(wet) || segments(deck).some(([a, b]) => wet(lerp(a, b, 0.5))), 'The southeast deck no longer spans water');
  const follows = path =>
    segments(deck).every(([a, b]) => {
      const n = Math.max(1, Math.ceil(dist(a, b)));
      for (let i = 0; i <= n; i++) if (distToPolyline(lerp(a, b, i / n), path) >= 0.02) return false;
      return true;
    });
  assert.ok(strokes.some(follows), 'The southeast deck lost its continuous route');
  console.log('Southeast deck, both landings on one stroke', deck[0], deck.at(-1));
} finally {
  await context.close();
}
