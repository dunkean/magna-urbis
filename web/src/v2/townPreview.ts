import type { Layout, Point, Shape } from '../../../rust/bridge/urban';
import { D8, D8_DIST, visitSegmentCells } from '../gen/core/grid';
import { MinHeap } from '../gen/core/pq';

/** A portable drawing of the destination when the project is left at an
 * earlier stage. Never used as engine input or as a historical baseline. */
export interface TownSketch {
  population: number;
  estimated?: boolean;
  blocks: Pick<Layout['blocks'][number], 'shape'>[];
  streets: Layout['streets'];
  enclosures?: Pick<NonNullable<Layout['enclosures']>[number], 'path' | 'gates' | 'towers'>[];
  roofs?: Float32Array;
}

/** A layout-only sketch below the peak draws the inherited streets. Its request date
 * and its footprint can have different populations, especially during recovery. */
export function historicalPreviewSketch(sketch: TownSketch, date: number, peak: number): TownSketch {
  if (sketch.population !== date) throw new Error('The preview returned a different historical stage.');
  return date < peak ? { ...sketch, population: peak, estimated: true } : sketch;
}

export function destinationSketch(layout: Layout, population: number, buildings?: readonly { footprint: Shape[] }[]): TownSketch | undefined {
  // Bound both the plan and the optional roofs. Drop heavy simulation
  // products, e.g. moat details, reservations and quarter recipes.
  if (layout.blocks.length + layout.streets.length > 20000) return;
  const plan: TownSketch = { population, blocks: layout.blocks.map(({ shape }) => ({ shape })), streets: layout.streets, enclosures: layout.enclosures?.map(({ path, gates, towers }) => ({ path, gates, towers })) };
  const left = 4 * 1024 * 1024 - new TextEncoder().encode(JSON.stringify(plan)).byteLength;
  if (left < 0) return;
  if (buildings?.length) plan.roofs = packRoofs(buildings, left);
  return plan;
}

/** Per footprint: ring count, then vertex count and x/y pairs for each ring. */
function packRoofs(buildings: readonly { footprint: Shape[] }[], budget: number): Float32Array | undefined {
  let length = 0;
  for (const building of buildings)
    for (const { outer, holes } of building.footprint) {
      length += 2 + 2 * outer.length;
      for (const hole of holes) length += 1 + 2 * hole.length;
      if (length * 4 > budget) return;
    }
  const data = new Float32Array(length);
  let i = 0;
  function ring(points: Point[]) {
    data[i++] = points.length;
    for (const p of points) {
      data[i++] = p.x;
      data[i++] = p.y;
    }
  }
  for (const building of buildings)
    for (const { outer, holes } of building.footprint) {
      data[i++] = 1 + holes.length;
      ring(outer);
      holes.forEach(ring);
    }
  return data;
}

export function visitRoofs(data: Float32Array, visit: (rings: Point[][]) => void): void {
  let i = 0;
  while (i < data.length) {
    const count = data[i++];
    if (!Number.isInteger(count) || count < 1 || count > data.length - i) return;
    const rings: Point[][] = [];
    for (let h = 0; h < count; h++) {
      const length = data[i++];
      if (!Number.isInteger(length) || length < 0 || length * 2 > data.length - i) return;
      const ring: Point[] = [];
      for (let j = 0; j < length; j++) ring.push({ x: data[i++], y: data[i++] });
      rings.push(ring);
    }
    if (rings[0].length) visit(rings);
  }
}

export function previewInterval<T extends { population: number }>(plans: T[], n: number) {
  const high = plans.find(p => p.population >= n) ?? plans[plans.length - 1];
  const low =
    plans
      .slice()
      .reverse()
      .find(p => p.population <= n) ?? high;
  return { low, high, progress: low === high ? 0 : (n - low.population) / (high.population - low.population) };
}

/** A coarse travel time field, computed once per pair of drawings. The
 * advancing front travels quickly down through streets, then fills in
 * adjacent plots. Percentiles tie the slider to developed blocks. */
export function previewArrival(from: TownSketch, to: TownSketch) {
  const size = 160;
  const points = to.blocks.map(b => b.shape.outer[0]).filter(Boolean);
  if (!points.length) return () => 0.5;
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const p of points) {
    x = Math.min(x, p.x);
    y = Math.min(y, p.y);
    right = Math.max(right, p.x);
    bottom = Math.max(bottom, p.y);
  }
  const cell = Math.max(1, right - x, bottom - y) / (size - 2);
  const local = (p: Point) => ({ x: p.x - x, y: p.y - y });
  const clamp = (v: number) => Math.min(size - 1, Math.max(0, Math.floor(v / cell)));
  const index = (p: Point) => clamp(p.y - y) * size + clamp(p.x - x);
  const cost = new Float32Array(size * size).fill(1);
  const grid = { w: size, h: size, cell };
  for (const { path, rank } of to.streets) {
    for (let i = 1; i < path.length; i++) {
      visitSegmentCells(grid, local(path[i - 1]), local(path[i]), j => {
        cost[j] = Math.min(cost[j], rank <= 1 ? 0.14 : 0.43);
      });
    }
  }
  const heap = new MinHeap<number>();
  // Compare costs at the same precision as heap keys. Rounding the stored
  // distance up allows equal routes to enqueue the same cell repeatedly.
  const distance = new Float64Array(size * size).fill(Infinity);
  for (const { shape } of from.blocks) {
    for (const p of shape.outer) {
      const i = index(p);
      if (distance[i] === 0) continue;
      distance[i] = 0;
      heap.push(i, 0);
    }
  }
  if (!heap.size) return () => 0.5;
  while (heap.size) {
    const t = heap.peekKey();
    const i = heap.pop()!;
    if (t > distance[i]) continue;
    const u = i % size,
      v = Math.floor(i / size);
    for (let k = 0; k < D8.length; k++) {
      const a = u + D8[k][0],
        b = v + D8[k][1];
      if (a < 0 || a >= size || b < 0 || b >= size) continue;
      const j = b * size + a;
      const dt = t + cost[j] * D8_DIST[k];
      if (dt >= distance[j]) continue;
      distance[j] = dt;
      heap.push(j, distance[j]);
    }
  }
  const times = points.map(p => distance[index(p)]).sort((a, b) => a - b);
  return (p: Point) => {
    const t = distance[index(p)];
    let lo = 0,
      hi = times.length;
    while (lo < hi) {
      const m = (lo + hi) >>> 1;
      if (times[m] < t) lo = m + 1;
      else hi = m;
    }
    return lo / times.length;
  };
}
