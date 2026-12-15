// Exercise the compiled sketch without loading weights or requesting a GPU.
import { readFile } from 'node:fs/promises';
import { strict as assert } from 'node:assert';
import { initSync, sketch_json } from '../../rust/pkg/neural-web/magna_urbis_neural_wasm.js';

const wasm = new URL('../../rust/pkg/neural-web/magna_urbis_neural_wasm_bg.wasm', import.meta.url);
initSync({ module: await readFile(wasm) });
const shores = new Set();
for (let seed = 0; seed < 24; seed++) {
  const params = JSON.stringify({ seed: String(seed), coasts: 255, islands: 'peninsula', relief: 'hills', extent: 40000 });
  const result = sketch_json(params);
  assert(sketch_json(params) === result, 'Non-deterministic sketch for seed ' + seed);
  const { resolution: n, heights } = JSON.parse(result);
  assert.equal(heights.length, n * n);
  assert(heights.every(Number.isFinite));
  const edges = [i => i, i => i * n + n - 1, i => n * (n - 1) + i, i => i * n];
  const touches = edges.map(index => Array.from({ length: n }, (_, i) => heights[index(i)]).some(z => z > 0));
  assert.equal(touches.filter(Boolean).length, 1, 'Expected one mainland edge for seed ' + seed);
  // The old fixed-shape WASM also touched one edge, but placed seed 0 on the west.
  if (seed === 0) assert(touches[1], 'The shared ridge should attach seed 0 to the east');
  shores.add(touches.indexOf(true));
}
assert.equal(shores.size, 4, 'Expected peninsulas on all four shores');
