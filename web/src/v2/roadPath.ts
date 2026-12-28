/** The path of a road drawn by hand: from its start to its end through the points in order, each leg as close to the straight
 * line between its points as the ground allows. */
import type { Polyline, Vec2 } from '../gen/types';
import { MinHeap } from '../gen/core/pq';
import { nearestOn } from '../gen/core/pline';
import type { RoadClass, RoadConfig, RoadOutput, SettlementRaster } from '../../../rust/bridge/settlements';
import type { Rect4 } from '../render/view';
import { roadGeometry, sameRoadPoint, type RoadGeometry } from './roadControlModel';

const noRoute = () => new Error('No road route could be found between these points.');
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
/** Two rings of moves: with the eight neighbours alone every road ran at 45 degrees. */
const MOVES: [number, number][] = [];
for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (Math.max(Math.abs(x), Math.abs(y)) === 1 || Math.abs(x * y) === 2) MOVES.push([x, y]);

type Node = { p: Vec2; id: number; cell: number; links?: Set<Node> };
type Visit = { node: Node; cost: number; from?: Visit; pinned?: boolean };

export function traceRoad(raster: SettlementRaster, roads: RoadConfig, cls: RoadClass, controls: readonly Vec2[], tunnels: readonly RoadOutput['segments'][number][], existing: readonly Polyline[], bounds?: Rect4, variant = 0): RoadGeometry {
  const { n, width, height, water, riverWidth, rock } = raster,
    step = width / n,
    rank = ['highway', 'main', 'local', 'track', 'trail'].indexOf(cls),
    span = [400, 300, 200, 100, 40][rank],
    grade = (roads.maxGrade || 0.1) * [1, 1, 1.2, 1.5, 2.2][rank],
    turn = Math.min(step * 2, [120, 90, 60, 35, 15][rank]);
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
    if (water[cell] === 2) return roads.culture === 'mesoamerican' && raster.waterLevel[cell] - height[cell] > 0 && raster.waterLevel[cell] - height[cell] <= 8;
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

  function groundCost(a: number, b: number, length: number): number {
    const wet = water[b];
    if (wet) return roads.crossingCost * (wet === 2 ? 20 : riverWidth[b] > 3.7 ? 30 : 40);
    if (water[a]) return 1;
    const steep = Math.abs(height[b] - height[a]) / Math.max(length, step) / grade;
    return 1 + 0.25 * roads.gradeWeight * (0.3 * steep + 0.6 * Math.max(0, steep - 1)) + Math.min(100, Math.max(0, steep - 4) ** 2);
  }
  /** Another way asked for between the same points: ground made dearer in patches of its own, so the road bends elsewhere. */
  const patches = Math.max(2, Math.min(...stops.slice(1).map((stop, i) => distance(stop.p, stops[i].p))) / step / 6);
  function whim(cell: number): number {
    if (!variant) return 0;
    const h = Math.sin(Math.floor((cell % n) / patches) * 127.1 + Math.floor(cell / n / patches) * 311.7 + variant * 74.7) * 43758.5453;
    return 2 * (h - Math.floor(h));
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
      // A long leg heads for its end sooner: the best way of all took seconds to find, for a few metres less.
      eager = 1 + Math.min(0.6, line / step / 1500),
      ux = (target.p.x - start.p.x) / line,
      uy = (target.p.y - start.p.y) / line;
    const stray = (p: Vec2): number => {
      const x = p.x - start.p.x,
        y = p.y - start.p.y,
        along = Math.max(0, Math.min(line, x * ux + y * uy)),
        off = Math.hypot(x - along * ux, y - along * uy) - free;
      return off > 0 ? Math.min(STRAY, (off / (0.25 * line)) ** 2 * STRAY) : 0;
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
      const offer = (b: Node, follows = false): void => {
        const length = distance(a.p, b.p);
        if (b === a || !inside(b.p)) return;
        const dot = previous && length > 0 ? cosine(previous, a.p, b.p) : 1;
        // A road never turns back on itself between two points.
        if (dot < -1e-6 && b !== target) return;
        const away = distance(b.p, start.p) > 6 * step,
          price = (follows ? FOLLOW : groundCost(a.cell, b.cell, length) + (near.has(b.cell) ? roads.sharing : 0) + whim(b.cell)) + stray(b.p) + (away && beside.has(b.cell) ? OWN_BESIDE : 0),
          cost = current.cost + length * price + turn * (1 - dot) + (away && own.has(b.cell) ? OWN_CROSSING * step : 0);
        if (!(cost < best[b.id])) return;
        best[b.id] = cost;
        queue.push({ node: b, cost, from: current, pinned: follows }, cost + eager * distance(b.p, target.p));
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
        offer(centre);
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
      if (made <= kept * 1.04) return line;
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
        if (length > 0 && inside(q) && passable(cellOf(q)) && !water[cellOf(q)]) points[k] = q;
      }
      from = to;
    }
    for (let round = 0; round < 14; round++)
      points = points.map((p, i) => {
        if (held[i]) return p;
        const q = { x: (p.x * 2 + points[i - 1].x + points[i + 1].x) / 4, y: (p.y * 2 + points[i - 1].y + points[i + 1].y) / 4 },
          from = cellOf(leg[i].p),
          to = cellOf(q);
        return inside(q) && passable(to) && !water[to] && Math.abs(height[to] - height[from]) <= 4 * grade * step ? q : p;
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
  const path = legs.flatMap((leg, i) => smooth(leg).slice(i ? 1 : 0));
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
