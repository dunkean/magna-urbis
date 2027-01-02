import type { Layout, Shape, Street } from './urban';
import type { Point, RoadOutput } from './settlements';

type Bounds = [number, number, number, number];
const EPS = 1e-8;
const bounds = (points: Point[]): Bounds => points.reduce<Bounds>((b, p) => [Math.min(b[0], p.x), Math.min(b[1], p.y), Math.max(b[2], p.x), Math.max(b[3], p.y)], [Infinity, Infinity, -Infinity, -Infinity]);
const overlaps = (a: Bounds, b: Bounds): boolean => a[0] <= b[2] + EPS && a[2] >= b[0] - EPS && a[1] <= b[3] + EPS && a[3] >= b[1] - EPS;
const interpolate = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const same = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS;

/** Uniform grid over boxes: the indices of the boxes whose cells meet a query box (grown by `pad`), ascending.
 * A superset: callers keep their exact test, so a filter over the candidates equals the linear filter, in order. */
function boxGrid(boxes: Bounds[]): (q: Bounds, pad: number) => number[] {
  const finite = (b: Bounds): boolean => b.every(Number.isFinite);
  const spans = boxes
    .filter(finite)
    .map(b => Math.max(b[2] - b[0], b[3] - b[1]))
    .sort((a, b) => a - b);
  const cell = Math.max(1, 2 * (spans[spans.length >> 1] ?? 0)),
    K = 1 << 20;
  const at = (v: number): number => Math.floor(v / cell);
  const cells = new Map<number, number[]>(),
    wide: number[] = [];
  boxes.forEach((b, i) => {
    if (!finite(b)) return;
    const x0 = at(b[0] - EPS),
      y0 = at(b[1] - EPS),
      x1 = at(b[2] + EPS),
      y1 = at(b[3] + EPS);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 256 || Math.max(-x0, -y0, x1, y1) >= K / 2) {
      wide.push(i);
      return;
    }
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const key = (y + K / 2) * K + x + K / 2,
          list = cells.get(key);
        if (list) list.push(i);
        else cells.set(key, [i]);
      }
  });
  return (q, pad) => {
    const x0 = at(q[0] - pad),
      y0 = at(q[1] - pad),
      x1 = at(q[2] + pad),
      y1 = at(q[3] + pad);
    if (!(Number.isFinite(x0) && Number.isFinite(y0) && Number.isFinite(x1) && Number.isFinite(y1)) || (x1 - x0 + 1) * (y1 - y0 + 1) > 4096 || Math.max(-x0, -y0, x1, y1) >= K / 2) return boxes.map((_, i) => i);
    const out = [...wide];
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const list = cells.get((y + K / 2) * K + x + K / 2);
        if (list) for (const i of list) out.push(i);
      }
    out.sort((a, b) => a - b);
    return out.filter((i, j) => j === 0 || out[j - 1] !== i);
  };
}

function oriented(ring: Point[], positive: boolean): Point[] {
  const area = ring.reduce((sum, p, i) => {
    const q = ring[(i + 1) % ring.length];
    return sum + p.x * q.y - p.y * q.x;
  }, 0);
  return area >= 0 === positive ? ring : [...ring].reverse();
}

/** Native ownership for both transport clipping and an SVG nonzero union mask.
 * Allocated land leaves water holes open unless an explicit crossing owns them.
 * Legacy layouts retain quarter ownership; a growth reserve never hides a road.
 */
export function urbanRoadOwnership(layouts: Layout[]): Shape[] {
  const shapes: Shape[] = [];
  for (const layout of layouts) {
    // Within its walls the town draws every road: a regional road never runs inside a curtain.
    for (const curtain of curtainsOf([layout])) shapes.push({ outer: oriented(curtain.ring, true), holes: [] });
    const allocated = layout.structure && layout.structure.mechanism !== 'legacy' ? layout.structure.allocated : layout.quarters.map(q => q.shape);
    for (const shape of allocated)
      if (shape.outer.length >= 3) {
        shapes.push({ outer: oriented(shape.outer, true), holes: shape.holes.map(hole => oriented(hole, false)) });
      }
    // The regional road through the built land runs between the blocks, outside every
    // allocated shape: the town draws it there (its width, junctions and surface), so
    // its span within half a road and 3 m of a block is owned too; in the fields the
    // regional layer keeps it.
    const blocks = layout.blocks.map(b => ({ ring: b.shape.outer, box: bounds(b.shape.outer) }));
    const near = boxGrid(blocks.map(b => b.box));
    const nearBlock = (p: Point, reach: number): boolean =>
      near([p.x, p.y, p.x, p.y], reach).some(i => {
        const { ring, box } = blocks[i];
        return p.x >= box[0] - reach && p.x <= box[2] + reach && p.y >= box[1] - reach && p.y <= box[3] + reach && ring.some((q, j) => segmentDistance(p, ring[(j + 1) % ring.length], q) <= reach);
      });
    for (const street of layout.streets) {
      const regional = street.role === 'regional' || street.role === 'approach';
      if (!regional && !['bridge', 'ford', 'causeway'].includes(street.role)) continue;
      for (let i = 1; i < street.path.length; i++) {
        const a = street.path[i - 1],
          b = street.path[i];
        if (regional) {
          const w = Math.max(street.widths[i - 1] ?? 0, street.widths[i] ?? 0) * 0.5 + 3;
          if (!nearBlock(a, w) && !nearBlock(b, w) && !nearBlock(interpolate(a, b, 0.5), w)) continue;
        }
        const dx = b.x - a.x,
          dy = b.y - a.y,
          length = Math.hypot(dx, dy);
        if (length <= EPS) continue;
        const wa = street.widths[i - 1] ?? street.widths.at(-1) ?? 3,
          wb = street.widths[i] ?? wa;
        // The SVG draws a constant width per segment. Taking its widest end
        // also contains variable-width ribbons, plus one metre for the casing.
        const halfWidth = Math.max(0, wa, wb) * 0.5 + 1;
        const nx = (-dy / length) * halfWidth,
          ny = (dx / length) * halfWidth;
        shapes.push({
          outer: [
            { x: a.x + nx, y: a.y + ny },
            { x: a.x - nx, y: a.y - ny },
            { x: b.x - nx, y: b.y - ny },
            { x: b.x + nx, y: b.y + ny },
          ],
          holes: [],
        });
      }
    }
  }
  return shapes;
}

/** A regional road end this near (m) a curtain face, and farther than `GATE_REACH` m from its gates, ends on the wall. */
const WALL_FACE = 12;
const GATE_REACH = 20;
/** A road meets a street, another road or a deck within `JUNCTION` m. */
const JUNCTION = 1.5;
/** A road end this near (m) the landing of a deck that went led only to it (the span cut, `cityBridges.withoutRetiredSpans`). */
const LANDING = 8;
/** A line meeting a road at a sine under this (about 20°) runs along it. */
const ALONG = 0.34;
/** A road never loses more than this (m) to a closed wall: a longer one stops before it. */
const LOST_ROAD = 250;

/** The walled circuits (a styled curtain with a closed path, as Rust `fortification::walled`). */
function curtainsOf(layouts: readonly Layout[]): { ring: Point[]; gates: Point[]; half: number }[] {
  return layouts.flatMap(layout => (layout.enclosures ?? []).filter(e => e.style && e.path.length >= 4).map(e => ({ ring: same(e.path[0], e.path[e.path.length - 1]) ? e.path.slice(0, -1) : e.path, gates: e.gates, half: Math.max(1.5, (e.curtain_width_m ?? 3) * 0.5) })));
}

/** Whether `p` lies on a curtain face away from its gates: a road may meet a wall only at a gate. */
export function wallFaceEnd(layouts: readonly Layout[]): (p: Point) => boolean {
  const curtains = curtainsOf(layouts).map(c => ({ ...c, box: bounds(c.ring) }));
  return p =>
    curtains.some(c => {
      const reach = c.half + WALL_FACE;
      if (p.x < c.box[0] - reach || p.x > c.box[2] + reach || p.y < c.box[1] - reach || p.y > c.box[3] + reach) return false;
      return c.ring.some((q, i) => segmentDistance(p, q, c.ring[(i + 1) % c.ring.length]) <= reach) && c.gates.every(g => Math.hypot(g.x - p.x, g.y - p.y) > GATE_REACH);
    });
}

/** Invariant: a regional road never ends on a curtain away from its gates, nor at a `blind` point (the landing of
 * a deck that went). Such an end goes back to the road's last junction (a town street, another road, a deck) beyond
 * the blind stretch; a short road with none goes whole. A long way to the last junction is the road to a real place:
 * it stops where the blind stretch begins instead. */
function backToJunctions(roads: Street[], layouts: readonly Layout[], blind: (p: Point) => boolean): Street[] {
  if (!roads.some(r => blind(r.path[0]) || blind(r.path[r.path.length - 1]))) return roads;
  const lines = [...layouts.flatMap(l => l.streets.map(s => s.path)), ...roads.map(r => r.path)];
  const owner = lines.map((_, i) => i - (lines.length - roads.length));
  const segments: { a: Point; b: Point; line: number }[] = [];
  lines.forEach((path, line) => path.forEach((p, i) => i && segments.push({ a: path[i - 1], b: p, line })));
  const near = boxGrid(segments.map(s => [Math.min(s.a.x, s.b.x), Math.min(s.a.y, s.b.y), Math.max(s.a.x, s.b.x), Math.max(s.a.y, s.b.y)]));
  /** Distance (m) to the nearest street, road or deck other than `road` within `JUNCTION` m that leaves it, else
   * infinity. A line along the road (`ALONG`, from the road's direction `u`) is no junction: the town's piece of the
   * same road, a lane beside it. */
  const gap = (road: number, p: Point, u: Point): number =>
    near([p.x, p.y, p.x, p.y], JUNCTION).reduce((best, k) => {
      const { a, b, line } = segments[k],
        l = Math.hypot(b.x - a.x, b.y - a.y);
      if (owner[line] === road || (l > EPS && Math.abs(((b.x - a.x) * u.y - (b.y - a.y) * u.x) / l) < ALONG)) return best;
      return Math.min(best, segmentDistance(p, a, b));
    }, Infinity);
  /** The road from its first point to its last junction walked from its last point; undefined without one. */
  const trimEnd = (road: number, path: Point[], widths: number[]): { path: Point[]; widths: number[] } | undefined => {
    let clear: { i: number; q: Point } | undefined,
      walked = 0,
      best: { i: number; q: Point; gap: number } | undefined;
    for (let i = path.length - 1; i > 0; i--) {
      const a = path[i],
        b = path[i - 1],
        length = Math.hypot(b.x - a.x, b.y - a.y),
        u = { x: (b.x - a.x) / (length || 1), y: (b.y - a.y) / (length || 1) },
        steps = Math.max(1, Math.ceil(length * 4));
      for (let k = i === path.length - 1 ? 1 : 0; k <= steps; k++) {
        const q = interpolate(a, b, k / steps);
        if (!clear) {
          if (!blind(q)) clear = { i, q };
          continue;
        }
        // The junction: the nearest point to the street met, walked on while it gets nearer.
        const d = gap(road, q, u);
        if (best && !(d < best.gap)) break;
        if (d < Infinity) best = { i, q, gap: d };
        else if (!best && k) walked += length / steps;
      }
      if (best && i > 1 && !(gap(road, path[i - 1], u) < best.gap)) break;
    }
    const end = walked > LOST_ROAD ? clear : best;
    if (!end) return undefined;
    const kept = [...path.slice(0, end.i), end.q];
    return kept.some((p, j) => j && !same(p, kept[j - 1])) ? { path: kept, widths: [...widths.slice(0, end.i), widths[end.i - 1] ?? widths[0]] } : undefined;
  };
  return roads.flatMap((road, i) => {
    let piece: { path: Point[]; widths: number[] } | undefined = { path: road.path, widths: road.widths };
    if (blind(road.path[road.path.length - 1])) piece = trimEnd(i, piece.path, piece.widths);
    if (piece && blind(piece.path[0])) {
      const back = trimEnd(i, [...piece.path].reverse(), [...piece.widths].reverse());
      piece = back && { path: back.path.reverse(), widths: back.widths.reverse() };
    }
    return piece ? [{ ...road, ...piece }] : [];
  });
}

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l2 = dx * dx + dy * dy;
  const t = l2 > EPS ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Boundary is zero, interior one, exterior minus one. */
function inRing(point: Point, ring: Point[]): number {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j],
      b = ring[i],
      dx = b.x - a.x,
      dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length > EPS && Math.abs((point.x - a.x) * dy - (point.y - a.y) * dx) <= EPS * length && point.x >= Math.min(a.x, b.x) - EPS && point.x <= Math.max(a.x, b.x) + EPS && point.y >= Math.min(a.y, b.y) - EPS && point.y <= Math.max(a.y, b.y) + EPS) return 0;
    if (a.y > point.y !== b.y > point.y && point.x < a.x + ((point.y - a.y) * dx) / dy) inside = !inside;
  }
  return inside ? 1 : -1;
}

function inShape(point: Point, shape: Shape): boolean {
  // Shared outer edges and the banks bounding a hole belong to the urban plan;
  // the actual hole stays outside unless a separate native crossing owns it.
  return inRing(point, shape.outer) >= 0 && !shape.holes.some(hole => inRing(point, hole) > 0);
}

function cutsAtRing(a: Point, b: Point, ring: Point[], cuts: number[]): void {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    length2 = dx * dx + dy * dy;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const c = ring[j],
      d = ring[i],
      ex = d.x - c.x,
      ey = d.y - c.y;
    const det = dx * ey - dy * ex;
    if (Math.abs(det) > 1e-12 * Math.sqrt(length2 * (ex * ex + ey * ey))) {
      const cx = c.x - a.x,
        cy = c.y - a.y;
      const t = (cx * ey - cy * ex) / det,
        u = (cx * dy - cy * dx) / det;
      if (t > 0 && t < 1 && u >= -EPS && u <= 1 + EPS) cuts.push(t);
    } else if (Math.abs((c.x - a.x) * dy - (c.y - a.y) * dx) <= EPS * Math.sqrt(length2)) {
      // A road following a district edge changes ownership at its endpoints.
      for (const p of [c, d]) {
        const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2;
        if (t > 0 && t < 1) cuts.push(t);
      }
    }
  }
}

/** Avoid doubled regional pieces even when their input vertices differ. */
function uncovered(a: Point, b: Point, covered: Map<string, [number, number][]>): [number, number][] {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  let ux = (b.x - a.x) / length,
    uy = (b.y - a.y) / length;
  if (ux < -EPS || (Math.abs(ux) <= EPS && uy < 0)) {
    ux = -ux;
    uy = -uy;
  }
  const line = `${Math.round(ux * 1e9)},${Math.round(uy * 1e9)},${Math.round((ux * a.y - uy * a.x) * 1e7)}`;
  const from = ux * a.x + uy * a.y,
    to = ux * b.x + uy * b.y;
  const lo = Math.min(from, to),
    hi = Math.max(from, to),
    intervals = covered.get(line) ?? [];
  const remaining: [number, number][] = [];
  let cursor = lo;
  for (const [start, end] of intervals) {
    if (end <= cursor + EPS) continue;
    if (start >= hi - EPS) break;
    if (start > cursor + EPS) remaining.push([cursor, Math.min(start, hi)]);
    cursor = Math.max(cursor, end);
    if (cursor >= hi - EPS) break;
  }
  if (cursor < hi - EPS) remaining.push([cursor, hi]);
  intervals.push([lo, hi]);
  intervals.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const span of intervals) {
    const last = merged[merged.length - 1];
    if (last && span[0] <= last[1] + EPS) last[1] = Math.max(last[1], span[1]);
    else merged.push([...span]);
  }
  covered.set(line, merged);
  return remaining
    .map(([start, end]): [number, number] => {
      const a = (start - from) / (to - from),
        b = (end - from) / (to - from);
      return [Math.min(a, b), Math.max(a, b)];
    })
    .sort((a, b) => a[0] - b[0]);
}

/** Keep original regional geometry outside attributed land and crossing ribbons.
 * This is a downstream view; neither RoadOutput nor the generation inputs change.
 * Type-only imports keep this adapter usable without loading the Rust WASM engine.
 */
export function outsideUrbanStreets(streets: Street[], layouts: Layout[], landings: readonly Point[] = []): Street[] {
  return prepareUrbanRoadClip(layouts)(streets, landings);
}

/** Prepare an immutable layout snapshot once for all regional roads and display styles.
 * Each call retains its own duplicate coverage, including independent bridge artwork.
 */
export function prepareUrbanRoadClip(layouts: Layout[]): (streets: Street[], landings?: readonly Point[]) => Street[] {
  const masks = urbanRoadOwnership(layouts).map(shape => ({ shape, bounds: bounds(shape.outer) }));
  // A regional piece lying wholly inside the cadastre's blocks is a retired
  // trajectory (e.g. through plots released by the occupancy trim): the plan
  // replaced it, so it is not drawn. A piece reaching the fields stays whole.
  const blocks = layouts.filter(l => l.structure && l.structure.mechanism !== 'legacy').flatMap(l => l.blocks.filter(b => b.shape.outer.length >= 3).map(b => ({ shape: b.shape, bounds: bounds(b.shape.outer) })));
  const blockGrid = boxGrid(blocks.map(b => b.bounds));
  const inBlock = (p: Point): boolean =>
    blockGrid([p.x, p.y, p.x, p.y], 0).some(i => {
      const b = blocks[i];
      return p.x >= b.bounds[0] && p.x <= b.bounds[2] && p.y >= b.bounds[1] && p.y <= b.bounds[3] && inShape(p, b.shape);
    });
  const retired = (s: Street): boolean => s.path.every((p, i) => i === 0 || [0.02, 0.5, 0.98].every(t => inBlock(interpolate(s.path[i - 1], p, t))));
  // The town may keep part of a regional axis beyond the last parcel.
  // Reserve only those exact intervals. A neighbouring lane or a parallel
  // carriageway still belongs to the regional layer.
  const unique = regionalRemainder(layouts);
  const onWall = wallFaceEnd(layouts),
    walled = curtainsOf(layouts).length > 0;
  return (streets, landings = []) => {
    const clipped = clipUrbanStreets(streets, masks).filter(s => !blocks.length || !retired(s));
    if (!walled && !landings.length) return unique(clipped);
    const blind = (p: Point): boolean => onWall(p) || landings.some(q => Math.hypot(q.x - p.x, q.y - p.y) <= LANDING);
    // Resolve ends first. Dropping a shared section too early can move the
    // last junction of a road whose continuation leads to a closed gate.
    return unique(backToJunctions(clipped, layouts, blind));
  };
}

/** Project onto the local segment. A global line intercept is too sensitive
 * to rounding when a distant road was split into many short samples. */
function regionalRemainder(layouts: Layout[]): (roads: Street[]) => Street[] {
  const town = layouts.flatMap(l => l.streets.filter(s => s.role === 'regional').flatMap(s => s.path.slice(1).map((b, i) => ({ a: s.path[i], b }))));
  if (!town.length) return roads => roads;
  const near = boxGrid(town.map(({ a, b }) => bounds([a, b])));
  const tolerance = 0.0001;
  return roads =>
    roads.flatMap(road => {
      if (road.role !== 'regional') return [road];
      const out: Street[] = [];
      let run: Street | undefined;
      for (let i = 1; i < road.path.length; i++) {
        const a = road.path[i - 1],
          b = road.path[i];
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length <= EPS) continue;
        const ux = (b.x - a.x) / length,
          uy = (b.y - a.y) / length;
        const along = (p: Point) => (p.x - a.x) * ux + (p.y - a.y) * uy;
        const offset = (p: Point) => Math.abs((p.x - a.x) * uy - (p.y - a.y) * ux);
        const spans: [number, number][] = [];
        for (const k of near(bounds([a, b]), tolerance)) {
          const { a: p, b: q } = town[k];
          if (offset(p) > tolerance || offset(q) > tolerance) continue;
          const u = along(p),
            v = along(q);
          const lo = Math.max(0, Math.min(u, v)),
            hi = Math.min(length, Math.max(u, v));
          if (hi - lo > EPS) spans.push([lo, hi]);
        }
        const width = (d: number) => road.widths[i - 1] + (road.widths[i] - road.widths[i - 1]) * (d / length);
        const emit = (lo: number, hi: number) => {
          if (hi - lo <= EPS) return;
          if (!run) {
            run = { ...road, path: [interpolate(a, b, lo / length)], widths: [width(lo)] };
            out.push(run);
          }
          run.path.push(interpolate(a, b, hi / length));
          run.widths.push(width(hi));
        };
        let from = 0;
        for (const [lo, hi] of spans.sort((p, q) => p[0] - q[0])) {
          if (hi <= from) continue;
          emit(from, lo);
          from = hi;
          run = undefined;
        }
        emit(from, length);
      }
      // Discard only sub-millimetre residue at rounded mask boundaries.
      return out.filter(s => s.path.some(p => Math.hypot(p.x - s.path[0].x, p.y - s.path[0].y) > tolerance));
    });
}

function clipUrbanStreets(streets: Street[], masks: { shape: Shape; bounds: Bounds }[]): Street[] {
  const result: Street[] = [],
    covered = new Map<string, [number, number][]>(),
    maskGrid = boxGrid(masks.map(mask => mask.bounds));
  for (const street of streets) {
    let path: Point[] = [],
      widths: number[] = [];
    const flush = (): void => {
      if (path.length > 1) result.push({ path, widths, rank: street.rank, role: street.role });
      path = [];
      widths = [];
    };
    for (let i = 1; i < street.path.length; i++) {
      const a = street.path[i - 1],
        b = street.path[i];
      if (same(a, b)) continue;
      const segmentBounds: Bounds = [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
      const relevant = maskGrid(segmentBounds, EPS)
        .map(i => masks[i])
        .filter(mask => overlaps(mask.bounds, segmentBounds));
      const cuts = [0, 1];
      for (const { shape } of relevant) {
        cutsAtRing(a, b, shape.outer, cuts);
        for (const hole of shape.holes) cutsAtRing(a, b, hole, cuts);
      }
      cuts.sort((a, b) => a - b);
      const unique = cuts.filter((t, j) => j === 0 || t - cuts[j - 1] > 1e-10);
      const wa = street.widths[i - 1] ?? street.widths.at(-1) ?? 4;
      const wb = street.widths[i] ?? wa;
      for (let j = 1; j < unique.length; j++) {
        const from = unique[j - 1],
          to = unique[j];
        const mid = interpolate(a, b, (from + to) * 0.5);
        if (relevant.some(mask => inShape(mid, mask.shape))) {
          flush();
          continue;
        }
        const start = interpolate(a, b, from),
          end = interpolate(a, b, to);
        if (same(start, end)) continue;
        const spans = uncovered(start, end, covered);
        if (!spans.length) {
          flush();
          continue;
        }
        for (const [lo, hi] of spans) {
          const p = interpolate(start, end, lo),
            q = interpolate(start, end, hi);
          if (path.length && !same(path[path.length - 1], p)) flush();
          if (!path.length) {
            path.push(p);
            widths.push(wa + (wb - wa) * (from + (to - from) * lo));
          }
          path.push(q);
          widths.push(wa + (wb - wa) * (from + (to - from) * hi));
        }
      }
    }
    flush();
  }
  return result;
}

export function regionalOutsideUrban(roads: RoadOutput | undefined, layouts: Layout[]): Street[] {
  return outsideUrbanStreets(roads?.segments.map(segment => ({ path: segment.path, widths: segment.path.map(() => segment.width), rank: segment.class === 'highway' ? 0 : segment.class === 'main' ? 1 : 2, role: 'regional' })) ?? [], layouts);
}
