/** The path of a road drawn by hand: from its start to its end through the points in order, each leg as close to the straight
 * line between its points as the ground allows. */
import type { Polyline, Vec2 } from '../gen/types';
import { MinHeap } from '../gen/core/pq';
import { nearestOn } from '../gen/core/pline';
import type { RoadClass, RoadConfig, RoadOutput, SettlementRaster } from '../../../rust/bridge/settlements';
import type { Rect4 } from '../render/view';
import { roadGeometry, sameRoadPoint, type RoadGeometry } from './roadControlModel';

export const NO_ROAD_ROUTE = 'No road route could be found between these points.';
const noRoute = () => new Error(NO_ROAD_ROUTE);
const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
function cosine(a: Vec2, b: Vec2, c: Vec2): number {
  return ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (distance(a, b) * distance(b, c) || 1);
}

/** Cost of a metre along a road already there, against one on open level ground. */
const FOLLOW = 0.6;
/** What a metre far from the straight line of its leg costs more, at most. */
const STRAY = 2;
/** A leg that crosses the road's own earlier legs pays this many cells; beside them, this much more per metre. */
const OWN_CROSSING = 6,
  OWN_BESIDE = 1.5;
/** The search trusts its guide this much more than the way already made: the best way of all took seconds to find, for a few metres less. */
const EAGER = 1.25;
/** Rise over run of a rock face: a road goes round it, however far, unless there is no other way. */
const CLIFF = 0.7;
/** Two rings of moves: with the eight neighbours alone every road ran at 45 degrees. */
const MOVES: [number, number][] = [];
for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (Math.max(Math.abs(x), Math.abs(y)) === 1 || Math.abs(x * y) === 2) MOVES.push([x, y]);

type Node = { p: Vec2; id: number; cell: number; links?: Set<Node> };
type Visit = { node: Node; cost: number; from?: Visit; pinned?: boolean };

type RoadRaster = Pick<SettlementRaster, 'n' | 'width' | 'height' | 'water' | 'waterLevel' | 'riverWidth' | 'rock'>;
/** A shore detour must also clear the water between samples, even where causeways are customary. */
export function traceRoad(raster: RoadRaster, roads: RoadConfig, cls: RoadClass, controls: readonly Vec2[], tunnels: readonly RoadOutput['segments'][number][], existing: readonly Polyline[], bounds?: Rect4, variant = 0, clear?: (path: Polyline) => boolean): RoadGeometry {
  const { n, width, height, water, riverWidth, rock } = raster,
    step = width / n,
    rank = ['highway', 'main', 'local', 'track', 'trail'].indexOf(cls),
    span = [400, 300, 200, 100, 40][rank],
    grade = (roads.maxGrade || 0.1) * [1, 1, 1.2, 1.5, 2.2][rank],
    turn = Math.min(step * (clear ? 6 : 2), [120, 90, 60, 35, 15][rank]);
  const coord = (x: number) => Math.min(n - 1, Math.max(0, Math.floor(x / step))),
    cellOf = (p: Vec2) => coord(p.y) * n + coord(p.x),
    inside = (p: Vec2) => p.x >= (bounds?.minX ?? 0) && p.x <= (bounds?.maxX ?? width) && p.y >= (bounds?.minY ?? 0) && p.y <= (bounds?.maxY ?? width),
    centreOf = (cell: number): Vec2 => ({ x: ((cell % n) + 0.5) * step, y: (Math.floor(cell / n) + 0.5) * step });
  function around(cell: number, reach: number, visit: (cell: number) => void): void {
    const x = cell % n,
      y = Math.floor(cell / n);
    for (let row = Math.max(0, y - reach); row <= Math.min(n - 1, y + reach); row++) for (let col = Math.max(0, x - reach); col <= Math.min(n - 1, x + reach); col++) visit(row * n + col);
  }
  function passable(cell: number): boolean {
    if (rock?.[cell]) return false;
    if (water[cell] === 3) return riverWidth[cell] <= span;
    // A causeway through a shallow lake, where the culture builds them.
    if (water[cell] === 2) return !clear && roads.culture === 'mesoamerican' && raster.waterLevel[cell] - height[cell] > 0 && raster.waterLevel[cell] - height[cell] <= 8;
    return !water[cell];
  }

  // The roads already there, point by point: a leg can join them, follow them and take their bridges.
  const nodes = new Map<number, Node[]>(),
    grid = new Map<number, Node>(),
    near = new Set<number>();
  let id = n * n;
  function nodeAt(p: Vec2): Node {
    const cell = cellOf(p),
      bucket = nodes.get(cell) ?? [],
      found = bucket.find(v => sameRoadPoint(v.p, p));
    if (found) return found;
    const node = { p, cell, id: id++ };
    bucket.push(node);
    nodes.set(cell, bucket);
    return node;
  }
  const stops = controls.map(p => {
    if (!inside(p)) throw noRoute();
    return { p, cell: cellOf(p), id: id++ } as Node;
  });
  for (const path of [...tunnels.map(tunnel => tunnel.path), ...existing]) {
    let last: Node | undefined;
    for (let i = 0; i < path.length; i++) {
      const a = path[Math.max(0, i - 1)],
        b = path[i],
        count = Math.max(1, Math.ceil(distance(a, b) / step));
      for (let k = i ? 1 : count; k <= count; k++) {
        const to = nodeAt(k === count ? b : { x: a.x + ((b.x - a.x) * k) / count, y: a.y + ((b.y - a.y) * k) / count });
        if (last && last !== to) {
          (last.links ??= new Set()).add(to);
          (to.links ??= new Set()).add(last);
        }
        last = to;
        around(to.cell, 1, cell => near.add(cell));
      }
    }
  }
  const open = (cell: number): boolean => passable(cell) || nodes.has(cell);
  if (stops.some(stop => !open(stop.cell))) throw noRoute();
  // A point on another island: said at once, instead of after a search of the whole land.
  {
    const seen = new Uint8Array(n * n),
      queue = new Int32Array(n * n);
    let tail = 0;
    const push = (cell: number) => {
      if (seen[cell] || !open(cell)) return;
      seen[cell] = 1;
      queue[tail++] = cell;
    };
    push(stops[0].cell);
    for (let i = 0; i < tail; i++) around(queue[i], 1, push);
    if (stops.some(stop => !seen[stop.cell])) throw noRoute();
  }

  /** `over`: what a slanted move passes, so that a face it takes in one cell is not counted over its whole length. */
  function groundCost(a: number, b: number, length: number, over: readonly number[] = []): number {
    const wet = water[b];
    if (wet) return roads.crossingCost * (wet === 2 ? 20 : riverWidth[b] > 3.7 ? 30 : 40);
    if (water[a]) return 1;
    let rise = Math.abs(height[b] - height[a]) / Math.max(length, step);
    for (const c of over) rise = Math.max(rise, Math.abs(height[c] - height[a]) / (1.4 * step), Math.abs(height[b] - height[c]) / (1.4 * step));
    const steep = rise / grade;
    return 1 + 0.25 * roads.gradeWeight * (0.3 * steep + 0.6 * Math.max(0, steep - 1)) + 12 * Math.max(0, steep - 2) ** 2 + (rise > CLIFF ? 10000 : 0);
  }
  /** No smoothing leaves a road steeper beside a point than it was, beyond what its class climbs. */
  function keepsGrade(p: Vec2, q: Vec2, a: Vec2, b: Vec2): boolean {
    const [at, to, before, after] = [p, q, a, b].map(v => height[cellOf(v)]);
    return Math.max(Math.abs(to - before), Math.abs(to - after)) <= Math.max(1.5 * grade * step, Math.abs(at - before), Math.abs(at - after));
  }
  /** Another way asked for between the same points: ground made dearer in patches of its own, so the road bends elsewhere. */
  const patches = Math.max(2, Math.min(...stops.slice(1).map((stop, i) => distance(stop.p, stops[i].p))) / step / 6);
  function whim(cell: number): number {
    if (!variant) return 0;
    const h = Math.sin(Math.floor((cell % n) / patches) * 127.1 + Math.floor(cell / n / patches) * 311.7 + variant * 74.7) * 43758.5453;
    return 2 * (h - Math.floor(h));
  }
  /** Side of a square of the guide, in cells, and squares along the map. */
  const block = Math.max(1, Math.ceil(n / 256)),
    side = Math.ceil(n / block);
  /** The cost left to the end of a leg from every square of the map: it leads the search round a cliff or a bay at once. */
  function guide(target: Node, stray: (p: Vec2) => number): Float64Array {
    const left = new Float64Array(side * side).fill(Infinity),
      queue = new MinHeap<number>();
    // The best of the lines of cells from a square to its neighbour: a pass narrower than a square stays open.
    function between(x: number, y: number, dx: number, dy: number): number {
      let least = Infinity;
      for (let lane = 0; lane < block; lane++) {
        let col = x * block + (dx && !dy ? block >> 1 : lane),
          row = y * block + (dy ? (dx * dy > 0 ? lane : dx ? block - 1 - lane : block >> 1) : lane),
          sum = 0;
        for (let k = 0; k < block && sum < least; k++) {
          const from = row * n + col;
          col += dx;
          row += dy;
          const to = row * n + col;
          if (col < 0 || row < 0 || col >= n || row >= n || !open(from) || !open(to)) sum = Infinity;
          // Either way, one of the two may be the wet side.
          else sum += nodes.has(from) && nodes.has(to) ? FOLLOW : groundCost(from, to, dx && dy ? step * Math.SQRT2 : step);
        }
        least = Math.min(least, sum);
      }
      return least * step * (dx && dy ? Math.SQRT2 : 1);
    }
    const end = Math.floor(Math.floor(target.cell / n) / block) * side + Math.floor((target.cell % n) / block);
    left[end] = 0;
    queue.push(end, 0);
    const done = new Uint8Array(side * side);
    while (queue.size) {
      const at = queue.pop()!;
      if (done[at]) continue;
      done[at] = 1;
      const x = at % side,
        y = Math.floor(at / side),
        off = stray({ x: (x + 0.5) * block * step, y: (y + 0.5) * block * step });
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const to = (y + dy) * side + x + dx;
          if ((!dx && !dy) || x + dx < 0 || y + dy < 0 || x + dx >= side || y + dy >= side || done[to]) continue;
          const cost = left[at] + between(x, y, dx, dy) + off * block * step * (dx && dy ? Math.SQRT2 : 1);
          if (cost < left[to]) {
            left[to] = cost;
            queue.push(to, cost);
          }
        }
    }
    return left;
  }
  /** The least cost found to each cell and each point of the roads there. */
  const best = new Float64Array(id);
  const own = new Set<number>(),
    beside = new Set<number>();
  const legs: { p: Vec2; pinned: boolean }[][] = [];
  for (let i = 1; i < stops.length; i++) {
    const start = stops[i - 1],
      target = stops[i],
      line = distance(start.p, target.p),
      free = Math.max(3 * step, 0.06 * line),
      ux = (target.p.x - start.p.x) / line,
      uy = (target.p.y - start.p.y) / line;
    const stray = (p: Vec2): number => {
      const x = p.x - start.p.x,
        y = p.y - start.p.y,
        along = Math.max(0, Math.min(line, x * ux + y * uy)),
        off = Math.hypot(x - along * ux, y - along * uy) - free;
      return off > 0 ? Math.min(STRAY, (off / (0.25 * line)) ** 2 * STRAY) : 0;
    };
    const left = guide(target, stray);
    // Within two squares of the end the guide is too coarse; a square it could not reach may still hold a way.
    const remaining = (b: Node): number => {
      const straight = distance(b.p, target.p);
      if (straight < 2 * block * step) return straight;
      const fx = Math.max(0, Math.min(side - 1.001, b.p.x / step / block - 0.5)),
        fy = Math.max(0, Math.min(side - 1.001, b.p.y / step / block - 0.5)),
        [x, y] = [Math.floor(fx), Math.floor(fy)],
        at = y * side + x,
        [tx, ty] = [fx - x, fy - y],
        value = (left[at] * (1 - tx) + left[at + 1] * tx) * (1 - ty) + (left[at + side] * (1 - tx) + left[at + side + 1] * tx) * ty,
        own = left[Math.floor(Math.floor(b.cell / n) / block) * side + Math.floor((b.cell % n) / block)];
      // Across a cliff or a shore the mean of the squares around says nothing.
      return Math.max(straight, EAGER * (value < 1.5 * own ? value : own < Infinity ? own : straight));
    };
    const queue = new MinHeap<Visit>();
    best.fill(Infinity);
    queue.push({ node: start, cost: 0 }, 0);
    let reached: Visit | undefined;
    while (queue.size) {
      const current = queue.pop()!,
        a = current.node;
      if (a === target) {
        reached = current;
        break;
      }
      const previous = current.from?.node.p;
      if (current.cost > best[a.id]) continue;
      const offer = (b: Node, follows = false, over?: readonly number[]): void => {
        const length = distance(a.p, b.p);
        if (b === a || !inside(b.p)) return;
        if (clear && (a === start || b === target) && !clear([a.p, b.p])) return;
        const dot = previous && length > 0 ? cosine(previous, a.p, b.p) : 1;
        // A road never turns back on itself between two points.
        if (dot < -1e-6 && b !== target) return;
        const away = distance(b.p, start.p) > 6 * step,
          price = (follows ? FOLLOW : groundCost(a.cell, b.cell, length, over) + (near.has(b.cell) ? roads.sharing : 0) + whim(b.cell)) + stray(b.p) + (away && beside.has(b.cell) ? OWN_BESIDE : 0),
          cost = current.cost + length * price + turn * (1 - dot) + (away && own.has(b.cell) ? OWN_CROSSING * step : 0);
        if (!(cost < best[b.id])) return;
        best[b.id] = cost;
        queue.push({ node: b, cost, from: current, pinned: follows }, cost + remaining(b));
      };
      if (a.links) for (const b of a.links) offer(b, true);
      const x = a.cell % n,
        y = Math.floor(a.cell / n);
      if (Math.abs((target.cell % n) - x) <= 1 && Math.abs(Math.floor(target.cell / n) - y) <= 1) offer(target);
      around(a.cell, 1, cell => nodes.get(cell)?.forEach(b => !a.links?.has(b) && offer(b)));
      for (const [dx, dy] of MOVES) {
        const col = x + dx,
          row = y + dy,
          cell = row * n + col;
        if (col < 0 || row < 0 || col >= n || row >= n || !passable(cell)) continue;
        // What a slanted move passes over is ground too: no corner of a lake is cut.
        const mx = Math.trunc(dx / 2),
          my = Math.trunc(dy / 2),
          passed = Math.abs(dx * dy) === 2 ? [(y + my) * n + x + mx, (y + dy - my) * n + x + dx - mx] : dx && dy ? [y * n + col, row * n + x] : [];
        if (passed.some(over => water[over] || rock?.[over] || Math.abs(height[over] - height[a.cell]) > 4 * grade * step + Math.abs(height[cell] - height[a.cell]))) continue;
        let centre = grid.get(cell);
        if (!centre) grid.set(cell, (centre = { p: centreOf(cell), id: cell, cell }));
        offer(centre, false, passed);
      }
    }
    if (!reached) throw noRoute();
    let leg: { p: Vec2; pinned: boolean }[] = [];
    for (let visit: Visit | undefined = reached; visit; visit = visit.from) {
      const wet = !!water[visit.node.cell];
      leg.push({ p: visit.node.p, pinned: !visit.from || visit === reached || !!visit.pinned || wet });
    }
    leg.reverse();
    // The moves of a grid make long level and slanted runs: a straight line that costs no more takes their place.
    const price = (from: Vec2, to: Vec2): number => {
      const length = distance(from, to);
      return length * (groundCost(cellOf(from), cellOf(to), length) + (near.has(cellOf(to)) ? roads.sharing : 0) + whim(cellOf(to)) + stray(to));
    };
    const straighten = (from: number, to: number): { p: Vec2; pinned: boolean }[] => {
      if (to - from < 2) return [leg[to]];
      const a = leg[from].p,
        b = leg[to].p,
        count = Math.max(1, Math.ceil(distance(a, b) / (1.4 * step))),
        line = Array.from({ length: count }, (_, k) => (k === count - 1 ? leg[to] : { p: { x: a.x + ((b.x - a.x) * (k + 1)) / count, y: a.y + ((b.y - a.y) * (k + 1)) / count }, pinned: false }));
      let made = 0,
        kept = 0;
      for (let k = 0; k < count; k++) made += k < count - 1 && (!passable(cellOf(line[k].p)) || water[cellOf(line[k].p)]) ? Infinity : price(k ? line[k - 1].p : a, line[k].p);
      for (let k = from + 1; k <= to; k++) kept += price(leg[k - 1].p, leg[k].p);
      if (made <= kept * 1.04 && (!clear || clear([a, b]))) return line;
      const half = (from + to) >> 1;
      return [...straighten(from, half), ...straighten(half, to)];
    };
    const straight = [leg[0]];
    for (let k = 1, from = 0; k < leg.length; k++)
      if (leg[k].pinned) {
        straight.push(...straighten(from, k));
        from = k;
      }
    leg = straight;
    for (const { p } of leg) {
      own.add(cellOf(p));
      around(cellOf(p), 2, cell => beside.add(cell));
    }
    legs.push(leg);
  }

  /** The steps of the grid rounded off; the points, the bridges and the roads followed stay. */
  function smooth(leg: { p: Vec2; pinned: boolean }[]): Polyline {
    let points = leg.map(({ p }) => p);
    const held = leg.map(({ pinned }, i) => pinned || !!leg[i - 1]?.pinned !== !!leg[i + 1]?.pinned);
    // No road runs quite straight over a kilometre: a slow swing of a few metres between the points that hold it.
    for (let from = 0, to = 1; to < points.length; to++) {
      if (!held[to]) continue;
      const a = points[from],
        b = points[to],
        length = distance(a, b),
        swing = Math.min(2 * step, 0.012 * length) * Math.min(1, roads.wobble),
        phase = (a.x * 0.013 + b.y * 0.017) % 6.283;
      for (let k = from + 1; k < to; k++) {
        const s = (k - from) / (to - from),
          by = swing * Math.sin(Math.PI * s) * (Math.sin(phase + (s * length) / (9 * step)) + 0.5 * Math.sin(phase * 2 + (s * length) / (4 * step))),
          q = { x: points[k].x - ((b.y - a.y) / length) * by, y: points[k].y + ((b.x - a.x) / length) * by };
        if (length > 0 && inside(q) && passable(cellOf(q)) && !water[cellOf(q)] && keepsGrade(points[k], q, points[k - 1], points[k + 1])) points[k] = q;
      }
      from = to;
    }
    for (let round = 0; round < 14; round++)
      points = points.map((p, i) => {
        if (held[i]) return p;
        const q = { x: (p.x * 2 + points[i - 1].x + points[i + 1].x) / 4, y: (p.y * 2 + points[i - 1].y + points[i + 1].y) / 4 },
          to = cellOf(q);
        return inside(q) && passable(to) && !water[to] && keepsGrade(p, q, points[i - 1], points[i + 1]) ? q : p;
      });
    // Straight stretches keep their ends only.
    const out: Polyline = [points[0]];
    let from = 0;
    for (let i = 2; i < points.length; i++) {
      let straight = true;
      for (let k = from + 1; straight && k < i; k++) straight = nearestOn([points[from], points[i]], points[k]).d < 0.08 * step;
      if (straight && !leg[i - 1].pinned) continue;
      out.push(points[i - 1]);
      from = i - 1;
    }
    out.push(points[points.length - 1]);
    return out.filter((p, i) => !i || !sameRoadPoint(p, out[i - 1]));
  }
  const path = legs.flatMap((leg, i) => {
    const rounded = smooth(leg);
    return (clear && !clear(rounded) ? leg.map(v => v.p) : rounded).slice(i ? 1 : 0);
  });
  // The road bends gently at a point it passes; a point it comes back from stays a corner.
  const passed = new Set(controls.slice(1, -1)),
    line = path.flatMap((p, i) => {
      if (!passed.has(p) || cosine(path[i - 1], p, path[i + 1]) < -0.2) return [p];
      const a = path[i - 1],
        b = path[i + 1],
        left = distance(a, p),
        right = distance(p, b),
        dx = (p.x - a.x) / left + (b.x - p.x) / right,
        dy = (p.y - a.y) / left + (b.y - p.y) / right,
        scale = (0.25 * Math.min(left, right)) / (Math.hypot(dx, dy) || 1),
        before = { x: p.x - scale * dx, y: p.y - scale * dy },
        after = { x: p.x + scale * dx, y: p.y + scale * dy };
      return inside(before) && inside(after) ? [before, p, after] : [p];
    });
  return roadGeometry(line, controls.slice());
}
