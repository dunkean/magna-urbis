import type { Point } from '../../../rust/bridge/urban';
import type { CityScene } from './city/model/contract';
import { countWork } from './workCount';

/** Parcel vertices closer than this are one node of the boundary graph. */
const SNAP = 0.12;
/** A vertex this close to the limit of a neighbouring parcel lies on it: the two limits are one chain. */
const ON_LIMIT = 0.3;

export interface Edge {
  a: number;
  b: number;
  owners: number[];
  len: number;
}
export interface ParcelRing {
  owner: number;
  ring: readonly Point[];
}
/** A graph belongs to its caller: the road pass moves its nodes. */
interface ParcelGraph {
  nodes: Point[];
  edges: readonly Edge[];
}
/** A graph in columns: a region's towns hold several hundred thousand edges between two edits. */
interface GraphColumns {
  nodes: Float64Array;
  /** Per edge: its two nodes and the end of its owners in `owners`. */
  edges: Uint32Array;
  lengths: Float64Array;
  owners: Uint32Array;
}
function packGraph({ nodes, edges }: ParcelGraph): GraphColumns {
  const columns: GraphColumns = { nodes: new Float64Array(2 * nodes.length), edges: new Uint32Array(3 * edges.length), lengths: new Float64Array(edges.length), owners: new Uint32Array(edges.reduce((n, e) => n + e.owners.length, 0)) };
  nodes.forEach((p, i) => {
    columns.nodes[2 * i] = p.x;
    columns.nodes[2 * i + 1] = p.y;
  });
  let at = 0;
  edges.forEach((e, i) => {
    columns.owners.set(e.owners, at);
    at += e.owners.length;
    columns.edges[3 * i] = e.a;
    columns.edges[3 * i + 1] = e.b;
    columns.edges[3 * i + 2] = at;
    columns.lengths[i] = e.len;
  });
  return columns;
}
function unpackGraph(columns: GraphColumns): ParcelGraph {
  const nodes: Point[] = [],
    edges: Edge[] = [];
  for (let i = 0; i < columns.nodes.length; i += 2) nodes.push({ x: columns.nodes[i], y: columns.nodes[i + 1] });
  for (let i = 0, from = 0; i < columns.lengths.length; i++) {
    const to = columns.edges[3 * i + 2];
    edges.push({ a: columns.edges[3 * i], b: columns.edges[3 * i + 1], owners: Array.from(columns.owners.subarray(from, to)), len: columns.lengths[i] });
    from = to;
  }
  return { nodes, edges };
}
const parcelGraphs = new WeakMap<CityScene['layouts'], { input: Float64Array; graph: GraphColumns }>();
/** The snap and T-junction pass reads just the ordered owners and their XY rings, including the
 * ground-clipped rings. Store the coordinates verbatim so a change smaller than the snap tolerance
 * also rebuilds the graph. Each live layout list retains only its last graph. */
export function retainedBoundaryGraph(layouts: CityScene['layouts'], rings: readonly ParcelRing[], retain: boolean): ParcelGraph {
  if (!retain) return boundaryGraph(rings);
  const input = new Float64Array(rings.reduce((size, { ring }) => size + 2 + 2 * ring.length, 0));
  let at = 0;
  for (const { owner, ring } of rings) {
    input[at++] = owner;
    input[at++] = ring.length;
    for (const p of ring) {
      input[at++] = p.x;
      input[at++] = p.y;
    }
  }
  const held = parcelGraphs.get(layouts);
  if (held && held.input.length === input.length && input.every((n, i) => Object.is(n, held.input[i]))) return unpackGraph(held.graph);
  const graph = boundaryGraph(rings);
  parcelGraphs.set(layouts, { input, graph: packGraph(graph) });
  return graph;
}
export const NO_NODES: readonly number[] = [];
/** Items by grid cell, in insertion order: an open-addressed table over chained lists, for at most `size` items. */
class CellLists {
  private readonly mask: number;
  private readonly xs: Int32Array;
  private readonly ys: Int32Array;
  private readonly heads: Int32Array;
  private readonly tails: Int32Array;
  private readonly links: Int32Array;
  constructor(size: number) {
    const slots = 1 << (32 - Math.clz32(2 * size + 1));
    this.mask = slots - 1;
    this.xs = new Int32Array(slots);
    this.ys = new Int32Array(slots);
    this.heads = new Int32Array(slots).fill(-1);
    this.tails = new Int32Array(slots);
    this.links = new Int32Array(size).fill(-1);
  }
  private slot(x: number, y: number): number {
    const { mask, heads, xs, ys } = this;
    let h = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca6b);
    h = (h ^ (h >>> 15)) & mask;
    while (heads[h] >= 0 && (xs[h] !== x || ys[h] !== y)) h = (h + 1) & mask;
    return h;
  }
  /** First item of a cell, -1 for none; `next` gives the following ones. */
  first(x: number, y: number): number {
    return this.heads[this.slot(x, y)];
  }
  next(item: number): number {
    return this.links[item];
  }
  add(x: number, y: number, item: number): void {
    const h = this.slot(x, y);
    if (this.heads[h] < 0) {
      this.xs[h] = x;
      this.ys[h] = y;
      this.heads[h] = item;
    } else this.links[this.tails[h]] = item;
    this.tails[h] = item;
  }
}
/** The planar graph of parcel limits: vertices snapped into nodes, rings split at the T-junctions, one edge per stretch of limit with its owners. */
function boundaryGraph(rings: readonly ParcelRing[]): ParcelGraph {
  countWork('town.yardBoundaryGraph');
  const nodes: Point[] = [],
    vertices = rings.reduce((n, r) => n + r.ring.length, 0),
    fine = new CellLists(vertices),
    coarse = new CellLists(vertices),
    C = 4;
  const node = (p: Point): number => {
    const cx = Math.floor(p.x),
      cy = Math.floor(p.y),
      fx = p.x - cx,
      fy = p.y - cy,
      x1 = fx > 1 - SNAP ? cx + 1 : cx,
      y1 = fy > 1 - SNAP ? cy + 1 : cy;
    for (let x = fx < SNAP ? cx - 1 : cx; x <= x1; x++)
      for (let y = fy < SNAP ? cy - 1 : cy; y <= y1; y++)
        for (let i = fine.first(x, y); i >= 0; i = fine.next(i)) {
          const dx = nodes[i].x - p.x,
            dy = nodes[i].y - p.y;
          if (Math.abs(dx) < SNAP && Math.abs(dy) < SNAP && Math.sqrt(dx * dx + dy * dy) < SNAP) return i;
        }
    const i = nodes.length;
    nodes.push({ x: p.x, y: p.y });
    fine.add(cx, cy, i);
    coarse.add(Math.floor(p.x / C), Math.floor(p.y / C), i);
    return i;
  };
  const ids = rings.map(r => r.ring.map(node));
  // The stretches searched and the edges found, chained by their lower node.
  const stretches: { hi: number; between: readonly number[]; next: number }[] = [],
    stretchOf = new Int32Array(nodes.length).fill(-1),
    edges: Edge[] = [],
    edgeOf = new Int32Array(nodes.length).fill(-1),
    nextEdge: number[] = [];
  /** Nodes lying on a→b, in order; a stretch met from both sides is searched once. */
  const between = (a: number, b: number): readonly number[] => {
    const lo = Math.min(a, b),
      hi = Math.max(a, b);
    let k = stretchOf[lo];
    while (k >= 0 && stretches[k].hi !== hi) k = stretches[k].next;
    let list: readonly number[];
    if (k >= 0) list = stretches[k].between;
    else {
      list = search(lo, hi);
      stretches.push({ hi, between: list, next: stretchOf[lo] });
      stretchOf[lo] = stretches.length - 1;
    }
    return a < b || list.length < 2 ? list : [...list].reverse();
  };
  const search = (lo: number, hi: number): readonly number[] => {
    const A = nodes[lo],
      B = nodes[hi],
      dx = B.x - A.x,
      dy = B.y - A.y,
      L2 = dx * dx + dy * dy,
      L = Math.sqrt(L2),
      reach = (C * 0.75 + ON_LIMIT) * L,
      hits: [number, number][] = [];
    const x0 = Math.floor((Math.min(A.x, B.x) - ON_LIMIT) / C),
      x1 = Math.floor((Math.max(A.x, B.x) + ON_LIMIT) / C),
      y0 = Math.floor((Math.min(A.y, B.y) - ON_LIMIT) / C),
      y1 = Math.floor((Math.max(A.y, B.y) + ON_LIMIT) / C);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) {
        if (Math.abs(((x + 0.5) * C - A.x) * dy - ((y + 0.5) * C - A.y) * dx) > reach) continue; // cell far from the line
        for (let i = coarse.first(x, y); i >= 0; i = coarse.next(i)) {
          if (i === lo || i === hi) continue;
          const vx = nodes[i].x - A.x,
            vy = nodes[i].y - A.y,
            t = (vx * dx + vy * dy) / L2;
          if (t <= 0 || t >= 1) continue;
          if (Math.abs(vx * dy - vy * dx) < ON_LIMIT * L) hits.push([t, i]);
        }
      }
    if (!hits.length) return NO_NODES;
    hits.sort((p, q) => p[0] - q[0]);
    return hits.map(h => h[1]);
  };
  const add = (a: number, b: number, owner: number): void => {
    if (a === b) return;
    const lo = Math.min(a, b),
      hi = Math.max(a, b);
    let k = edgeOf[lo];
    while (k >= 0 && edges[k].b !== hi) k = nextEdge[k];
    if (k < 0) {
      nextEdge.push(edgeOf[lo]);
      edgeOf[lo] = edges.length;
      const dx = nodes[a].x - nodes[b].x,
        dy = nodes[a].y - nodes[b].y;
      edges.push({ a: lo, b: hi, owners: [owner], len: Math.sqrt(dx * dx + dy * dy) });
    } else if (!edges[k].owners.includes(owner)) edges[k].owners.push(owner);
  };
  ids.forEach((ring, r) => {
    const owner = rings[r].owner;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[i + 1 === ring.length ? 0 : i + 1];
      if (a === b) continue;
      let prev = a;
      for (const v of between(a, b)) {
        add(prev, v, owner);
        prev = v;
      }
      add(prev, b, owner);
    }
  });
  return { nodes, edges };
}
