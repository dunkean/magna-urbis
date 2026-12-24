/** What the relief brush must not move: water, farm lots and towns, as a distance the brush fades over. */
import type { Polygon, World } from '../../gen/types';
import { urbanLayers } from '../zoneLayers';

interface LockField {
  n: number;
  cell: number;
  /** Metres from each planning cell to the nearest locked one, 0 inside. */
  distance: Float32Array;
}
const fields = [0, 1].map(() => new WeakMap<Uint8Array, { landuse: World['landuse']; urban: World['urban']; settlements: World['settlements']; field: LockField }>());

/** Marks the cells whose centre lies inside the rings (even-odd). */
function fillRings(rings: readonly Polygon[], n: number, cell: number, mark: Uint8Array): void {
  let top = Infinity,
    bottom = -Infinity;
  for (const ring of rings)
    for (const p of ring) {
      top = Math.min(top, p.y);
      bottom = Math.max(bottom, p.y);
    }
  for (let row = Math.max(0, Math.ceil(top / cell - 0.5)); row <= Math.min(n - 1, Math.floor(bottom / cell - 0.5)); row++) {
    const y = (row + 0.5) * cell,
      crossings: number[] = [];
    for (const ring of rings)
      for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
        const a = ring[j],
          b = ring[k];
        if (a.y > y !== b.y > y) crossings.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const from = Math.max(0, Math.ceil(crossings[k] / cell - 0.5)),
        to = Math.min(n - 1, Math.floor(crossings[k + 1] / cell - 0.5));
      if (to >= from) mark.fill(1, row * n + from, row * n + to + 1);
    }
  }
}

function lockField(world: World, water: boolean): LockField {
  const t = world.terrain,
    held = fields[Number(water)].get(t.water);
  if (held && held.landuse === world.landuse && held.urban === world.urban && held.settlements === world.settlements) return held.field;
  const n = t.height.w,
    cell = t.height.cell,
    mark = Uint8Array.from(t.water, kind => Number(water && kind !== 0));
  for (const farm of world.landuse?.farmsteads ?? []) {
    const ring = farm.lot ?? farm.yard;
    if (ring?.length > 2) fillRings([ring], n, cell, mark);
  }
  for (const { urban } of urbanLayers(world)) {
    if (urban.footprintH?.length) for (const part of urban.footprintH) fillRings([part.outer, ...(part.holes ?? [])], n, cell, mark);
    else for (const ring of urban.footprint ?? []) fillRings([ring], n, cell, mark);
  }
  for (const ring of world.landuse?.reserve ?? []) fillRings([ring], n, cell, mark);
  // Two-pass chamfer distance, within a few percent of the true one: enough for a fade.
  const distance = Float32Array.from(mark, locked => (locked ? 0 : 1e9)),
    diagonal = cell * Math.SQRT2;
  const near = (at: number, x: number, y: number, step: number): void => {
    if (x >= 0 && y >= 0 && x < n && y < n && distance[y * n + x] + step < distance[at]) distance[at] = distance[y * n + x] + step;
  };
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const at = y * n + x;
      near(at, x - 1, y, cell);
      near(at, x, y - 1, cell);
      near(at, x - 1, y - 1, diagonal);
      near(at, x + 1, y - 1, diagonal);
    }
  for (let y = n - 1; y >= 0; y--)
    for (let x = n - 1; x >= 0; x--) {
      const at = y * n + x;
      near(at, x + 1, y, cell);
      near(at, x, y + 1, cell);
      near(at, x + 1, y + 1, diagonal);
      near(at, x - 1, y + 1, diagonal);
    }
  const field = { n, cell, distance };
  fields[Number(water)].set(t.water, { landuse: world.landuse, urban: world.urban, settlements: world.settlements, field });
  return field;
}

/** True where the brushes leave a town, a farm or its fields as they are. */
export function heldGround(world: World, { x, y }: { x: number; y: number }): boolean {
  const { n, cell, distance } = lockField(world, false),
    at = (v: number): number => Math.max(0, Math.min(n - 1, Math.floor(v / cell)));
  return distance[at(y) * n + at(x)] === 0;
}

/** Share of the brush (0..1) each cell of an `n` x `n` grid over the map takes. It fades over part of the radius, so a
 * hill raised beside a river keeps a bank and one beside a town keeps a foot instead of a wall. `water`: whether water is locked too. */
export function brushWeight(world: World, n: number, radius: number, water = true): (cell: number) => number {
  const lock = lockField(world, water),
    scale = lock.n / n,
    fade = Math.max(2 * lock.cell, Math.min(150, radius * 0.4)),
    last = lock.n - 1;
  return at => {
    const x = Math.max(0, Math.min(last, ((at % n) + 0.5) * scale - 0.5)),
      y = Math.max(0, Math.min(last, (Math.floor(at / n) + 0.5) * scale - 0.5)),
      ix = Math.floor(x),
      iy = Math.floor(y),
      jx = Math.min(last, ix + 1),
      jy = Math.min(last, iy + 1),
      u = x - ix,
      v = y - iy,
      d = lock.distance;
    const metres = (d[iy * lock.n + ix] * (1 - u) + d[iy * lock.n + jx] * u) * (1 - v) + (d[jy * lock.n + ix] * (1 - u) + d[jy * lock.n + jx] * u) * v;
    const t = Math.max(0, Math.min(1, (metres - lock.cell) / fade));
    return t * t * (3 - 2 * t);
  };
}
