/** Run after atelier_pilot.ps1. Same synthetic corpus as the original 20k measurement.
 * Report failures instead of silently retrying, substituting MU plans or dropping slow calls. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { initSync, pilot_plan_json as plan, pilot_reroll_json as reroll } from '../out/atelier/pilot-v4/package/magna_urbis_interiors_wasm.js';

const samples = JSON.parse(readFileSync(new URL('../../rust/crates/interiors/src/pilot/cases.json', import.meta.url), 'utf8'));
const wasm = readFileSync(new URL('../out/atelier/pilot-v4/package/magna_urbis_interiors_wasm_bg.wasm', import.meta.url));
initSync({ module: wasm });
const cycle = ['small', 'small', 'small', 'home', 'home', 'home', 'family', 'family', 'storey', 'shop'];

function neighbourhood(p) {
  return JSON.stringify(
    p.storeys.map(s => {
      const kinds = s.rooms.map(r => r.kind);
      const links = kinds.map(() => []);
      for (const {
        rooms: [a, b],
        front,
      } of s.doors) {
        links[a].push(b === null ? (front ? 'ENTRY' : 'OUT') : kinds[b]);
        if (b !== null) links[b].push(kinds[a]);
      }
      return links.map((x, i) => kinds[i] + '/' + x.sort().join(',')).sort();
    }),
  );
}
if (isMainThread) {
  for (const [id, { card }] of Object.entries(samples)) {
    const json = JSON.stringify(card);
    const links = new Set(),
      layouts = new Set();
    for (let n = 0; n < 96; n++) {
      const result = plan(json, String(n));
      assert.equal(plan(json, String(n)), result);
      const p = JSON.parse(result);
      if (n < 16 && p.storeys.length > 1) {
        // Exercise the real browser JSON boundary before recombining floors.
        for (const i of p.storeys.keys()) {
          const fixed = JSON.stringify(p.storeys.map((s, k) => (k === i ? s : null)));
          const next = JSON.parse(reroll(json, String(n + 1), String(n), fixed));
          assert.deepEqual(
            next.storeys[i].rooms.map(r => r.kind),
            p.storeys[i].rooms.map(r => r.kind),
          );
        }
      }
      assert.equal(p.storeys.length, Math.max(...card.bodies.map(b => b.floors)));
      assert(p.storeys.every(s => !s.furniture?.length));
      links.add(neighbourhood(p));
      layouts.add(JSON.stringify(p.storeys.map(s => s.rooms.map(r => r.outline))));
    }
    console.log(id, { layouts: layouts.size, neighbourhoods: links.size });
  }
  // Separate single-worker latency on the courtyard case, including the walk check.
  const khan = JSON.stringify(samples.khan.card);
  const times = [];
  for (let n = 0; n < 256; n++) {
    const start = performance.now();
    const result = plan(khan, String(n));
    times.push(performance.now() - start);
    assert(result.length);
  }
  times.sort((a, b) => a - b);
  console.log(
    'khan 256 draws, ms p50/p95/p99/max',
    [0.5, 0.95, 0.99, 1].map(f => times[Math.ceil(f * times.length) - 1].toFixed(3)),
  );
  const pool = Array.from({ length: 5 }, (_, i) => new Worker(new URL(import.meta.url), { workerData: i }));
  try {
    await Promise.all(pool.map(w => once(w, 'message')));
    const rates = [];
    for (let run = 0; run < 3; run++) {
      const ready = Promise.all(pool.map(w => once(w, 'message')));
      const t = performance.now();
      for (const w of pool) w.postMessage(run);
      const results = (await ready).flat();
      const elapsed = (performance.now() - t) / 1000;
      const counted = results.reduce((n, r) => n + r.success, 0);
      const times = results.flatMap(r => r.times).sort((a, b) => a - b);
      const rate = Math.round(counted / elapsed);
      console.log({ run, counted, elapsed, rate, ms: [0.5, 0.95, 0.99, 1].map(f => times[Math.ceil(f * times.length) - 1].toFixed(4)) });
      for (const r of results) if (r.error) console.error(r.error);
      if (counted !== 20000) process.exitCode = 1;
      rates.push(rate);
    }
    console.log('median valid plans/s', rates.sort((a, b) => a - b)[1]);
  } finally {
    await Promise.all(pool.map(w => w.terminate()));
  }
} else {
  const fixtures = cycle.map(id => ({ ...samples[id].card, bodies: samples[id].card.bodies.map(({ outline, floors }) => ({ outline, floors })) }));
  for (const c of fixtures) plan(JSON.stringify(c), 'warmup');
  const cards = Array.from({ length: 4000 }, (_, i) => JSON.stringify({ ...fixtures[i % 10], id: 'town/' + workerData + '/' + i }));
  parentPort.on('message', () => {
    let success = 0,
      error;
    const times = [];
    for (const card of cards) {
      const start = performance.now();
      try {
        if (plan(card, '0').length) success++;
      } catch (e) {
        error ??= { card, reason: String(e) };
      }
      times.push(performance.now() - start);
    }
    parentPort.postMessage({ success, error, times });
  });
  parentPort.postMessage('ready');
}
