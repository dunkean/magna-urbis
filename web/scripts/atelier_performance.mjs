// Run from web with node scripts/atelier_pilot_catalogue.mjs --performance [native-scene.json].
// Timed regions exclude input copying and structural checks. Use the same binary and corpus for both runs.
import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

export async function auditPerformance(server, load, solver, file) {
  const { catalogueExterior } = await load('catalogueDraw');
  const { recommendedLot } = await load('variants');
  const { pilotDesign } = await load('pilot');
  const { example } = await load('document');
  const { pilotTown } = await load('townPilot');
  const { silhouetteScene } = await server.ssrLoadModule('/src/ui/urbanSilhouettes.ts');
  const series = new Map();
  async function measure(name, run) {
    const start = performance.now();
    const result = await run();
    if (name) {
      if (!series.has(name)) series.set(name, []);
      series.get(name).push(performance.now() - start);
    }
    return result;
  }
  const rejected = [];
  for (const role of ['dwelling.house', 'commerce.caravanserai', 'defence.castle']) {
    const culture = role === 'commerce.caravanserai' ? 'medina' : 'european-organic';
    const [width, depth] = recommendedLot(role, culture, 'auto');
    for (let i = -3; i < 15; i++) {
      const seed = [631, 1763, 3251, 4789, 7919][(i + 5) % 5];
      const input = { ...example(true, true), culture, role, seed: seed - 1, lot: { width, depth, wealth: 0.55 } };
      const shell = await measure(i >= 0 && role + '/exterior', () => catalogueExterior(input, 'auto', true, id => id));
      const d = await measure(i >= 0 && role + '/plan', async () => {
        try {
          return await pilotDesign('catalogue', seed, 'pilot', shell, seed, async () => solver);
        } catch (e) {
          if (e.name !== 'UnsuitableDraw') throw e;
          if (i >= 0) rejected.push([role, seed, e.message]);
        }
      });
      if (d) assert.equal(d.levels.length, shell.levels.length);
    }
  }
  if (file) {
    const fixture = JSON.parse(readFileSync(file, 'utf8'));
    for (let i = -1; i < 5; i++) {
      const city = structuredClone(fixture),
        scene = silhouetteScene(city.sites);
      const settings = { local: {}, options: { seed: 'urban-native-review-v1' }, urban: { buildings: {} } };
      const run = (name, roll) => measure(i >= 0 && name, () => pilotTown(scene, [city], () => true, roll, { settings, town: 'main' }));
      const first = await run('city/initial', 0);
      const second = await run('city/reroll', 1);
      const target = second.buildings.find(b => b.programme?.atelierSeed != null && b.programme.role === 'civic.townhall') ?? second.buildings.find(b => b.programme?.atelierSeed != null);
      assert(target);
      const seeds = new Set([target.programme.atelierSeed]);
      for (let j = 0; j < 4; j++) {
        settings.urban.buildings['main/' + target.id] = { seed: 'variation-' + j };
        const next = await run('city/edit-after-reroll', 1);
        assert.equal(next.buildings.length, scene.buildings.length);
        const changed = next.buildings.find(b => b.id === target.id);
        if (changed?.programme?.atelierSeed != null) seeds.add(changed.programme.atelierSeed);
        for (const [k, b] of next.buildings.entries()) if (b.id !== target.id) assert.deepEqual(b.footprint, second.buildings[k].footprint);
      }
      assert(seeds.size > 1, 'No actual reroll on the target plot');
      if (!i) console.log('city buildings', scene.buildings.length, 'workshop', first.buildings.filter(b => b.programme?.atelierSeed != null).length);
    }
  }
  for (const [name, values] of series) {
    values.sort((a, b) => a - b);
    console.log(name, values.length, 'draws, median/p95 ms', ...[0.5, 0.95].map(q => values[Math.ceil(q * values.length) - 1].toFixed(2)));
  }
  console.log('rejected', rejected.length, rejected.slice(0, 4));
  if (rejected.length) throw Error('Rejected catalogue plans included in timings');
}
