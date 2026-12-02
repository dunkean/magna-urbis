/**
 * cavern.rs Vault::new on the CPU: the section roof of the Underdark, from distance sweeps over the whole cave mask. It is a
 * once-per-world (and roof) field with a map-wide neighbourhood, so it is no per-pixel shader work; the GPU samples it
 * bilinearly (cavernWall.glsl). Values are stored as f32 at every step, like the Rust Vec<f32>. About 0.7 s for a
 * 2048² grid in V8, so the page builds it in a worker (vaultTexture); the family shows stand-ins until it arrives.
 */
import type { MaterialRaster } from '../../../../v2/display/materialTileProtocol';

const f = Math.fround;
const SQRT_2 = f(Math.SQRT2);
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max(f(f(x - a) / f(b - a)), 0), 1);
  return f(f(t * t) * f(3 - f(2 * t)));
};

// cavern.rs sweep over NEIGHBORS [(-1, 0, 1), (0, -1, 1), (-1, -1, √2), (1, -1, √2)], negated on the backward sweep, in
// that order per cell. Unrolled with plain index arithmetic: the closure form took about 4 s on a 2048² grid.

/** One chamfer pass of cavern.rs distance: relax each cell through its four swept neighbours. */
function distanceSweep(side: number, distances: Float32Array, nearest: Int32Array, backwards: boolean): void {
  const s = backwards ? -1 : 1,
    size = side * side;
  const relax = (i: number, j: number, step: number): void => {
    const through = f(distances[j] + step);
    if (through < distances[i]) {
      distances[i] = through;
      nearest[i] = nearest[j];
    }
  };
  for (let k = 0; k < size; k++) {
    const i = backwards ? size - 1 - k : k,
      x = i % side,
      y = (i - x) / side,
      xl = x - s,
      xr = x + s,
      yu = y - s;
    const okL = xl >= 0 && xl < side,
      okR = xr >= 0 && xr < side,
      okU = yu >= 0 && yu < side;
    if (okL) relax(i, i - s, 1);
    if (okU) relax(i, i - s * side, 1);
    if (okL && okU) relax(i, i - s * side - s, SQRT_2);
    if (okR && okU) relax(i, i - s * side + s, SQRT_2);
  }
}

/** One pass of the chamber growth: chamber[i] = max(chamber[i], chamber[j] - step / 2). */
function chamberSweep(side: number, chamber: Float32Array, backwards: boolean): void {
  const s = backwards ? -1 : 1,
    size = side * side,
    diagonal = f(0.5 * SQRT_2);
  for (let k = 0; k < size; k++) {
    const i = backwards ? size - 1 - k : k,
      x = i % side,
      y = (i - x) / side,
      xl = x - s,
      xr = x + s,
      yu = y - s;
    const okL = xl >= 0 && xl < side,
      okR = xr >= 0 && xr < side,
      okU = yu >= 0 && yu < side;
    if (okL) chamber[i] = Math.max(chamber[i], f(chamber[i - s] - 0.5));
    if (okU) chamber[i] = Math.max(chamber[i], f(chamber[i - s * side] - 0.5));
    if (okL && okU) chamber[i] = Math.max(chamber[i], f(chamber[i - s * side - s] - diagonal));
    if (okR && okU) chamber[i] = Math.max(chamber[i], f(chamber[i - s * side + s] - diagonal));
  }
}

/** cavern.rs distance: chamfer distance (cells) to the nearest seed and that seed's index (-1 when none). */
function distance(side: number, seeds: (i: number) => boolean): [Float32Array, Int32Array] {
  const nearest = new Int32Array(side * side),
    distances = new Float32Array(side * side);
  for (let i = 0; i < side * side; i++) {
    const seed = seeds(i);
    nearest[i] = seed ? i : -1;
    distances[i] = seed ? 0 : Infinity;
  }
  distanceSweep(side, distances, nearest, false);
  distanceSweep(side, distances, nearest, true);
  return [distances, nearest];
}

// relief.rs sample_level(world, 0).height: the cubic B-spline over the height controls.
function heightLevel0(height: MaterialRaster<Float32Array>, x: number, y: number): number {
  const n = height.n,
    cell = f(height.width / n),
    last = n - 1;
  const weights = (g: number): [number, number[]] => {
    const fl = Math.floor(g),
      t = f(g - fl),
      t2 = f(t * t),
      t3 = f(t2 * t),
      u = f(1 - t);
    return [fl - 1, [f(f(f(u * u) * u) / 6), f(f(f(f(3 * t3) - f(6 * t2)) + 4) / 6), f(f(f(f(f(-3 * t3) + f(3 * t2)) + f(3 * t)) + 1) / 6), f(t3 / 6)]];
  };
  const [ix, wx] = weights(f(f(f(x - height.x) / cell) - 0.5));
  const [iy, wy] = weights(f(f(f(y - height.y) / cell) - 0.5));
  let value = 0;
  for (let j = 0; j < 4; j++) {
    const row = Math.min(Math.max(iy + j, 0), last) * n;
    let sum = 0;
    for (let i = 0; i < 4; i++) sum = f(sum + f(height.data[row + Math.min(Math.max(ix + i, 0), last)] * wx[i]));
    value = f(value + f(sum * wy[j]));
  }
  return value;
}

export function vaultSection(cave: MaterialRaster<Uint8Array>, height: MaterialRaster<Float32Array>, clearance: number): Float32Array {
  const side = cave.n,
    size = side * side,
    cell = f(cave.width / side),
    origin = [f(cave.x), f(cave.y)];
  clearance = f(clearance);
  // HeightPyramid::controls_at: the raw controls when the grids coincide, else the level-0 spline at the cell centre.
  const same = f(height.x) === origin[0] && f(height.y) === origin[1] && f(height.width) === f(cave.width) && height.n === side;
  const heightAt = (i: number): number => {
    if (same) return height.data[i];
    const x = i % side,
      y = (i - x) / side;
    return heightLevel0(height, f(f(origin[0] + f(x * cell)) + f(0.5 * cell)), f(f(origin[1] + f(y * cell)) + f(0.5 * cell)));
  };
  // ScalarGrid values are byte / 255 in f32; rock is >= 0.5.
  const rock = (i: number): boolean => f(cave.data[i] / 255) >= 0.5;
  const [wallDistance, openings] = distance(side, i => !rock(i));
  const [chamber] = distance(side, rock);
  const cap = f(420 / cell);
  for (let i = 0; i < size; i++) chamber[i] = Math.min(chamber[i], cap);
  for (const backwards of [false, true, false, true]) chamberSweep(side, chamber, backwards);
  const floors = new Float32Array(size),
    locals = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    floors[i] = heightAt(openings[i] < 0 ? i : openings[i]);
    const radius = f(chamber[i] * cell);
    const hall = smooth(180, 420, radius);
    const rise = f(clearance * f(f(f(0.4 + f(1.6 * smooth(0, 400, radius)))) + f(5 * hall)));
    locals[i] = Math.max(rise, Math.min(f(3 * radius), f(2.2 * clearance)));
  }
  let roof = new Float32Array(size);
  for (let i = 0; i < size; i++) roof[i] = f(floors[i] + locals[i]);
  // The nearest-opening floors meet in seams inside the rock. Smooth only the rock side.
  let next = roof.slice();
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < size; i++) {
      if (!rock(i)) continue;
      const x = i % side,
        y = (i - x) / side;
      let sum = 0,
        count = 0;
      for (let row = Math.max(y - 1, 0); row <= Math.min(y + 1, side - 1); row++)
        for (let col = Math.max(x - 1, 0); col <= Math.min(x + 1, side - 1); col++) {
          sum = f(sum + roof[row * side + col]);
          count++;
        }
      next[i] = Math.max(f(sum / count), f(floors[i] + f(0.9 * locals[i])));
    }
    [roof, next] = [next, roof];
  }
  const section = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const base = heightAt(i),
      top = roof[i],
      wall = smooth(1, 2.5, wallDistance[i]),
      low = Math.min(base, top);
    section[i] = f(low + f(f(top - low) * wall));
  }
  return section;
}

const vaults = new WeakMap<Uint8Array, Map<string, Promise<Float32Array>>>();

function build(cave: MaterialRaster<Uint8Array>, height: MaterialRaster<Float32Array>, roof: number): Promise<Float32Array> {
  // Node (tests) has no Worker: build in place.
  if (typeof Worker === 'undefined') return Promise.resolve(vaultSection(cave, height, roof));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../../workers/cavernVault.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<Float32Array>) => {
      worker.terminate();
      resolve(event.data);
    };
    worker.onerror = event => {
      worker.terminate();
      reject(new Error(`cavern vault worker: ${event.message}`));
    };
    // Copies, not transfers: the source grids stay with the material producer.
    worker.postMessage({ cave: { ...cave }, height: { ...height }, roof });
  });
}

/** The vault section for this cave grid, heights and roof: built once off the main thread, then reused. */
export function vaultTexture(cave: MaterialRaster<Uint8Array>, height: MaterialRaster<Float32Array>, roof: number): Promise<Float32Array> {
  const key = `${roof}|${height.x}|${height.y}|${height.width}|${height.n}`;
  let held = vaults.get(cave.data);
  if (!held) vaults.set(cave.data, (held = new Map()));
  let section = held.get(key);
  if (!section) {
    section = build(cave, height, roof);
    held.set(key, section);
    // A failed build is not cached, so the next context retries.
    section.catch(() => held!.delete(key));
  }
  return section;
}
