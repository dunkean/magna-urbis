// Run from web with node scripts/atelier_plan_catalogue.mjs --performance.
// Timed regions exclude input copying and structural checks. Use the same binary and corpus for both runs.
import { strict as assert } from 'node:assert';

export async function auditPerformance(load, solver) {
  const { catalogueExterior } = await load('catalogueExterior');
  const { recommendedLot } = await load('variants');
  const { drawPlans } = await load('planDraw');
  const { example } = await load('document');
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
          return await drawPlans(seed, shell, solver);
        } catch (e) {
          if (e.name !== 'UnsuitableDraw') throw e;
          if (i >= 0) rejected.push([role, seed, e.message]);
        }
      });
      if (d) assert.equal(d.levels.length, shell.levels.length);
    }
  }
  for (const [name, values] of series) {
    values.sort((a, b) => a - b);
    console.log(name, values.length, 'draws, median/p95 ms', ...[0.5, 0.95].map(q => values[Math.ceil(q * values.length) - 1].toFixed(2)));
  }
  console.log('rejected', rejected.length, rejected.slice(0, 4));
  if (rejected.length) throw Error('Rejected catalogue plans included in timings');
}
