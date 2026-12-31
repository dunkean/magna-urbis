// From web, after atelier_pilot.ps1. Run the actual Rust/WASM pilot and
// the editor's TS commands without a browser. Does not use the GPU.
import { samples } from './atelier_pilot_patterns.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import * as wasm from '../out/atelier/pilot-v4/package/magna_urbis_interiors_wasm.js';

const dir = 'out/atelier/pilot-v4/';
wasm.initSync({ module: readFileSync(dir + 'package/magna_urbis_interiors_wasm_bg.wasm') });
process.env.VITE_ATELIER_PILOT = '1';
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null, ws: false, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true }, cacheDir: dir + 'matrix-cache' });
const load = name => server.ssrLoadModule('/src/v2/atelier/' + name + '.ts');
try {
  const { pilotBuilding, pilotDesign, pilotCases, walkEdited, UnsuitableDraw } = await load('pilot');
  const { validateDesign, rectangle, polygon, circle } = await load('geometry');
  const { drawSurface } = await load('surfaces');
  const { duplicateFloor } = await load('volumes');
  const { addBasement } = await load('basement');
  const { prepareLayouts } = await load('preserve');
  const { propose } = await load('propose');
  const { footprint, fits } = await load('planFootprint');
  const { roomSides } = await load('editGeometry');
  const { reviewJoin, journey } = await load('pilotReview');
  const { displayRoutes } = await load('accessGraph');
  const { wallsOf } = await server.ssrLoadModule('/src/v2/interiors/walls.ts');
  const draw = (id, seed, before) => pilotDesign(id, seed, 'pilot', before, seed, async () => wasm);
  const rect = ([x, y, a, b]) => rectangle({ x, y }, { x: a, y: b });
  const summary = {},
    pending = [],
    errors = [],
    walk = [];
  const physical = plan => JSON.parse(wasm.pilot_walk_json(JSON.stringify(plan.storeys), plan.ground ?? 0));
  if (process.argv.includes('--sites')) {
    const geometry = d => d.levels.map(l => l.parts.map(p => [p.outer, p.holes, p.annexUse]));
    const outcomes = [];
    for (const id of Object.keys(pilotCases)) {
      let built = 0,
        rolled = 0;
      const footprints = new Set();
      for (let seed = 3; seed <= 14; seed++) {
        let d;
        try {
          d = await pilotBuilding(id, seed, async () => wasm);
        } catch (e) {
          if (!(e instanceof UnsuitableDraw)) throw e;
          continue;
        }
        built++;
        assert.equal(d.massingSeed, seed);
        const outlines = geometry(d);
        footprints.add(JSON.stringify(outlines));
        assert.deepEqual(geometry(await pilotBuilding(id, seed, async () => wasm)), outlines);
        const plan = (await propose(d, true)).plan;
        assert.deepEqual(walkEdited(plan, wasm, d.levels), []);
        const imported = validateDesign(JSON.parse(JSON.stringify(d)));
        for (let i = 1; i <= 6; i++) {
          let next;
          try {
            next = await draw(id, seed + i, imported);
          } catch (e) {
            if (e instanceof UnsuitableDraw) continue;
            throw e;
          }
          assert.deepEqual(geometry(next), outlines);
          assert.equal(next.massingSeed, seed);
          rolled++;
          break;
        }
      }
      outcomes.push({ id, built, rolled, unique: footprints.size });
      assert(built >= 6 && rolled === built && footprints.size === built, id);
    }
    console.table(outcomes);
  } else {
    const reroll = process.argv.includes('--reroll');
    const stairs = process.argv.includes('--stairs');
    assert(!(reroll && stairs), 'Choose one suite');
    const seeds = process.argv
      .slice(2)
      .filter(s => !['--reroll', '--stairs'].includes(s))
      .map(Number);
    assert(
      seeds.every(n => Number.isSafeInteger(n) && n >= 0 && n <= 0xffffffff),
      'Expected a list of seeds',
    );
    const reportPath = dir + (seeds.length ? 'interfaces-' + seeds[0] + '-' + seeds.at(-1) + '.json' : 'interfaces.json');
    if (!seeds.length) seeds.push(2, 3, 4, 5, 6, 9, 13, 22);
    if (stairs && process.argv.length === 3) seeds.push(7, 109);
    const routes = new Set(['porch', 'court', 'hall', 'shop', 'passage', 'landing', 'gallery', 'gateway']);
    const privates = new Set(['privy', 'chamber', 'stable', 'store', 'kitchen', 'tack', 'buttery']);
    const stats = key => (summary[key] ??= { attempts: 0, connected: 0, manual: 0 });
    const source = l => l.fixed ?? l.layout;
    const saved = value => JSON.stringify(value);
    function verify(plan, old, report, index, ground) {
      const s = plan.storeys[index];
      const original = old.storeys[index];
      assert.deepEqual(s.furniture ?? [], original.furniture ?? [], 'changed furniture');
      assert.deepEqual(s.stairs, original.stairs, 'moved stairs');
      for (const [i, level] of plan.storeys.entries()) if (i !== index) assert.equal(saved(level), saved(old.storeys[i]), 'modified another level');
      assert.equal(s.doors.filter(d => d.front).length, Number(index === ground), 'entrance count');
      const walls = wallsOf(s);
      for (const d of s.doors) {
        const wall = walls.find(w => w.openings.some(o => o.door === d));
        assert(wall, 'door removed from walls');
        assert.equal(wall.outer, d.rooms[1] === null, 'door on wrong face');
        if (!wall.outer) assert(!d.pilotCourt && !d.front, 'stale exterior tag');
        if (!report.doors.includes(d)) continue;
        const slot = wall.openings.find(o => o.door === d);
        assert(slot.to - slot.from >= d.width - 0.001, 'truncated new door');
        assert(!wall.openings.some(o => o !== slot && Math.min(o.to, slot.to) - Math.max(o.from, slot.from) > 0.001), 'overlapping openings');
        const [a, b] = roomSides(s.rooms, wall, (slot.from + slot.to) / 2);
        assert(d.rooms.includes(a) && d.rooms.includes(b < 0 ? null : b), 'wrong door owners');
        if (d.rooms.some(i => i !== null && s.rooms[i].kind === 'privy')) assert(!d.rooms.some(i => i !== null && s.rooms[i].kind !== 'privy' && privates.has(s.rooms[i].kind)), 'service shortcut');
      }
      const graph = displayRoutes(plan, ground);
      for (const n of report.cut ? [] : graph.floors[index].slice(original.rooms.length)) {
        assert(!graph.review.has(n), 'inaccessible new room');
        assert(n.edges.size || n.exits?.size || n.entry, 'missing opening');
      }
      if (index !== ground) return;
      const hall = graph.floors[index].find(n => n.room.kind === 'hall');
      if (!hall) return;
      for (const toilet of graph.floors[index].filter(n => n.room.kind === 'privy')) {
        const path = journey(plan, toilet, hall);
        assert(path.rooms.length, 'no suitable hall-to-toilet route');
        for (const n of path.rooms.slice(1, -1)) assert(n.level === ground && routes.has(n.room.kind), 'inappropriate through room');
      }
    }

    for (const id of Object.keys(pilotCases).filter(id => (reroll ? id !== 'houseCellar' : !id.endsWith('Cellar')))) {
      if (stairs && !['small', 'home', 'family'].includes(id)) continue;
      for (const seed of reroll ? [2] : seeds) {
        let before = await draw(id, seed);
        if (stairs) {
          const upper = duplicateFloor(before.levels[0]);
          delete upper.layout;
          before.levels.push(upper);
          for (const level of ['upper', 'cellar']) {
            if (level === 'cellar') addBasement(before);
            const group = stats(level);
            group.attempts++;
            const { plan } = await propose(before, true);
            const message = JSON.stringify({ id, seed, level });
            assert(
              plan.storeys.every(s => s.stairs.length),
              message,
            );
            assert.deepEqual(walkEdited(plan, wasm, before.levels), [], message);
            before.levels.forEach((l, i) => (l.layout = plan.storeys[i]));
            group.connected++;
          }
          continue;
        }
        const ground = before.basements ?? 0;
        let { plan: old } = await propose(before, true);
        let existing = physical(old);
        displayRoutes(old, ground, walkEdited(old, wasm));
        async function test(key, index, shape, op = 'union', required = false) {
          const handle = { id, seed, key, index, op, shape: shape.outer };
          try {
            const d = structuredClone(before);
            const drawn = drawSurface(d.levels[index].parts, shape, op);
            if (!drawn) return;
            d.levels[index].parts = drawn.parts;
            const next = validateDesign(d);
            const cuts = new Map();
            prepareLayouts(before, next, cuts);
            const added = next.levels[index].extend;
            if (!added && !cuts.has(index)) return;
            const group = stats(key);
            group.attempts++;
            const { plan } = await propose(next, true);
            displayRoutes(plan, ground, walkEdited(plan, wasm));
            const report = reviewJoin(old, plan, index, added ?? [], cuts.get(index));
            assert(fits(plan.storeys[index], footprint(next.levels[index]).land), 'incorrect coverage');
            if (report.cut) assert.deepEqual(plan.storeys[ground].doors.find(d => d.front)?.at, old.storeys[ground].doors.find(d => d.front)?.at, 'displaced unrelated entrance');
            if (report.blocked.length || report.missingFront || report.affectedLevel !== undefined) {
              assert(!required, 'unexpected refusal');
              group.manual++;
              pending.push({ ...handle, blocked: report.blocked, missingFront: report.missingFront, affectedLevel: report.affectedLevel, walker: report.walkBlocked });
              return;
            }
            verify(plan, old, report, index, ground);
            const newFaults = physical(plan).filter(([level, room]) => !existing.some(([k, n]) => k === level && n === (level === index && report.cut ? cuts.get(index).sources[room] : room)));
            if (newFaults.length) walk.push({ ...handle, newFaults });
            group.connected++;
            for (const [i, l] of next.levels.entries()) {
              l.layout = plan.storeys[i];
              delete l.extend;
            }
            return validateDesign(next);
          } catch (e) {
            errors.push({ ...handle, error: e.message.slice(0, 200) });
          }
        }
        if (reroll) {
          const points = old.storeys[ground].rooms.flatMap(r => r.outline);
          const x = Math.min(...points.map(p => p.x)),
            y = Math.min(...points.map(p => p.y));
          const boxes = id === 'khan' ? samples.map(p => p.flat()) : id === 'khanCellar' ? [samples[3].flat()] : [[x - 4, y + 1, x + 1, y + 5]];
          for (const box of boxes) {
            const enlarged = await test('baseline', ground, rect(box), 'union', true);
            assert(enlarged, JSON.stringify({ id, box, errors }));
            for (const thick of [false, true])
              for (const nextSeed of [2, 3, 4, 5, 6, 9, 13, 22, 71, 128]) {
                const current = structuredClone(enlarged);
                current.name = 'Mon relais';
                const floor = current.levels[ground];
                floor.wallThickness = thick ? 0.9 : 0.38;
                if (thick) floor.partitionThickness = 0.5;
                const locked = current.levels.length > 1 && [9, 22].includes(nextSeed);
                if (locked) {
                  floor.fixed = floor.layout;
                  delete floor.layout;
                }
                const snapshot = structuredClone(current);
                const group = stats(thick ? 'thick' : 'standard');
                group.attempts++;
                let result;
                try {
                  result = await pilotDesign(id, nextSeed, 'pilot', current, locked ? seed : nextSeed, async () => wasm);
                } catch (error) {
                  assert.deepEqual(current, snapshot);
                  if (!thick || !(error instanceof UnsuitableDraw)) throw error;
                  group.manual++;
                  continue;
                }
                assert.deepEqual(current, snapshot);
                assert.equal(result.name, current.name);
                assert.equal(result.seed, nextSeed);
                assert.equal(result.levels[ground].wallThickness, floor.wallThickness);
                assert.deepEqual(
                  result.levels.map(l => l.parts),
                  current.levels.map(l => l.parts),
                );
                if (locked) assert.deepEqual(result.levels[ground].fixed, validateDesign(current).levels[ground].fixed);
                assert(result.levels.every(l => !l.extend && fits(source(l), footprint(l).land)));
                if (nextSeed === seed && !thick) {
                  const layout = l => source(l).rooms.map(r => [r.outline, r.kind]);
                  assert.deepEqual(layout(result.levels[ground]), layout(floor));
                }
                const { plan } = await propose(result, true);
                const faults = walkEdited(plan, wasm, result.levels);
                assert(Array.isArray(faults), 'Missing walk result');
                if (faults.length) {
                  // The second series deliberately increases thickness on an
                  // already locked floor. Its previous defects must stay local.
                  assert(thick && locked && faults.every(([k]) => k === ground));
                  const prior = (await propose(current, true)).plan;
                  assert.deepEqual(faults, walkEdited(prior, wasm, current.levels));
                  group.preexistingLocked = (group.preexistingLocked ?? 0) + 1;
                }
                group.connected++;
              }
          }
          continue;
        }
        for (const d of source(before.levels[ground]).doors.filter(d => d.rooms[1] === null)) {
          const x = Math.round(d.at.x * 2) / 2,
            y = Math.round(d.at.y * 2) / 2;
          for (const [w, h] of [
            [1.5, 2],
            [3, 3],
            [4, 2.5],
          ])
            await test('facades', ground, rect([x - w, y - h, x + w, y + h]), 'union', true);
        }
        if (id === 'khan') {
          for (const [from, to] of samples) await test('courtyard', ground, rect([...from, ...to]), 'union', true);
          for (const p of [
            [-8, 3, -4, 7],
            [-2, -3, 3, 2],
            [2, 8, 7, 13],
            [-14, -3, -9, 2],
            [-7, -3, 1, 3],
            [-1, 8, 3, 13],
            [-7, 1, -1, 4],
            [4, -3, 8, 4],
          ]) {
            await test('upper', ground + 1, rect(p));
            await test('corners', ground, rect(p));
          }
          const irregular = [
            rect([-7, -3, 6, 6]),
            rect([-8, 0, 9, 10]),
            rect([-7, -3, 7, 12]),
            rect([-7, 3, 7, 8]),
            circle({ x: -2, y: 2 }, 5),
            circle({ x: 4, y: 3 }, 5),
            circle({ x: 6.5, y: 5 }, 5),
            polygon([
              { x: -7, y: -3 },
              { x: -1, y: -3 },
              { x: -1, y: 0 },
              { x: 3, y: 0 },
              { x: 3, y: 4 },
              { x: -7, y: 4 },
            ]),
            polygon([
              { x: -5, y: -3 },
              { x: 6, y: 1 },
              { x: -1, y: 6 },
              { x: -7, y: 1 },
            ]),
          ];
          for (const shape of irregular) for (const op of ['union', 'add', 'overlay']) await test('complex', ground, shape, op);
        }
        for (const i of [ground, ground + 1]) {
          if (!before.levels[i]) continue;
          const points = before.levels[i].parts.flatMap(p => p.outer);
          const x = Math.min(...points.map(q => q.x)),
            top = Math.min(...points.map(q => q.y)),
            bottom = Math.max(...points.map(q => q.y));
          for (const f of [0.15, 0.5, 0.8]) {
            const y = top + (bottom - top) * f;
            await test(i === ground ? 'sides' : 'upper', i, rect([x - 4, y - 2, x + 1, y + 2]));
          }
        }
        if (id === 'khan') {
          const cuts = [
            [-12, -8, -10, -4],
            [-8, -3, -5, 2],
            [-7, -1, 1, 2],
            [-8, -4, 4, 0],
            [0, -4, 3, 2],
            [-3, 9, 3, 14],
            [-7, 6, -5, 12],
            [-4, -2, 0, 2],
            [-2, 11, 0, 17],
            [-12, 0, -8, 4],
          ];
          for (const box of cuts) await test('cuts', ground, rect(box), 'difference');
          before = await test('repeat', ground, rect(samples[3].flat()), 'union', true);
          assert(before, 'missing first extension');
          old = (await propose(before, true)).plan;
          existing = physical(old);
          displayRoutes(old, ground, walkEdited(old, wasm));
          for (const box of cuts) await test('afterUnion', ground, rect(box), 'difference');
        }
      }
    }
    writeFileSync(reroll ? dir + 'roll-verification.json' : stairs ? dir + 'stairs-verification.json' : reportPath, JSON.stringify({ seeds: reroll ? [2] : seeds, summary, errors, pending, walk }, null, 2));
    console.table(summary);
    console.log('Additional physical walk failures:', walk.length);
    assert.equal(walk.length, 0, 'accepted plan introduces a physical obstruction');
    if (errors.length) {
      console.table(errors.slice(0, 8).map(({ shape, ...r }) => r));
      throw Error(errors.length + ' invalid edits, see ' + reportPath);
    }
  }
} finally {
  await server.close();
}
