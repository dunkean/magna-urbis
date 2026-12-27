/**
 * The ground of the towns of the tilted map, shaped for what stands on it: buildings sunk into the slopes, hillside lots
 * and streets levelled (ui/urbanGroundShape.ts, ui/urbanStreetLevel.ts) and moats dug by their depth (ui/urbanGroundCuts.ts),
 * the rules of the separate 3D view.
 *
 * One product per town content, made in steps by v2/display/worldVolumes.ts and hung on the relief (heights.ts
 * `TerrainHeights.shape`): a grid of SHAPE_STEP metres over the blocks of SHAPE_BLOCK metres where the ground moves, two
 * heights per node above the natural ground. `ground` is the levelled ground that houses, streets, walls, fences, bridges
 * and quays stand on; `drawn` is that ground with the moats dug, what the terrain mesh shows and what the camera, picking
 * and the trees read. The terrain shader reads the same nodes with the same interpolation (groundShapeTexture.ts), so
 * everything seated on the relief stands on the ground as it is drawn.
 *
 * The same blocks carry the squeeze of the regional roads that cross steep slopes (render/steepRoads.ts): no ground moves
 * there, the terrain shader draws the map squeezed across the road, per pixel, so a road draped from above (mapDrape.ts)
 * keeps its width on a cliff. Its field is linear across a road: nodes of SQUEEZE_STEP metres hold it.
 */
import { RoadSqueeze, type SteepRoad } from '../steepRoads';
import type { Street } from '../../../../rust/bridge/urban';
import { UrbanGroundShape, type GroundShapeLot } from '../../ui/urbanGroundShape';
import type { UrbanGroundCuts } from '../../ui/urbanGroundCuts';
import { SHAPE_BLOCK, SHAPE_SIDE, SHAPE_STEP, shapeHeightAt } from './shapeNodes';

export { SHAPE_BLOCK, SHAPE_STEP, SHAPE_SIDE };
const CELLS = SHAPE_BLOCK / SHAPE_STEP;
/** Spacing of the nodes of the road squeeze (m), and nodes along the side of a block. */
export const SQUEEZE_STEP = 4;
const SQUEEZE_CELLS = SHAPE_BLOCK / SQUEEZE_STEP;
export const SQUEEZE_SIDE = SQUEEZE_CELLS + 1;
/** CPU admission is shared by the GPU, seats and picking. The texture must address this many blocks. */
export const MAX_SHAPE_BLOCKS = 1024;
/** A node that moves less is left on the natural ground (m). */
const LEAST = 0.01;
/** Lots and buildings shaped, streets profiled, and moat nodes dug, between two steps. */
const LOTS_PER_STEP = 8,
  STREETS_PER_STEP = 32,
  NODES_PER_STEP = 1024;

export class GroundShape {
  /** Heights of the nodes above the natural ground, row by row from the north-west corner of each block. */
  readonly ground: Float32Array[] = [];
  readonly drawn: Float32Array[] = [];
  /** Road squeeze of the blocks a steep road crosses: four floats per node (RoadSqueeze.at), row by row. */
  readonly squeeze: (Float32Array | undefined)[] = [];
  /** Some road is squeezed. */
  squeezed = false;
  /** Blocks per side of the map; `index` gives the layer of a block, -1 where the ground is natural. */
  readonly side: number;
  readonly index: Int16Array;
  /** Deepest cut and highest fill of the drawn ground (m). */
  low = 0;
  high = 0;
  /** A shape made from `base` by a local edit (groundShapeRegionSteps): it shares the blocks it did not touch with
   * it, and `touched` lists its layers that differ, so the GPU updates only those (groundShapeTexture.ts). */
  base?: GroundShape;
  readonly touched = new Set<number>();
  /** Layers shared with `base`, copied before a write. */
  private readonly shared = new Set<number>();
  private readonly sharedSqueeze = new Set<number>();

  constructor(width: number) {
    this.side = Math.max(1, Math.ceil(width / SHAPE_BLOCK));
    this.index = new Int16Array(this.side * this.side).fill(-1);
  }
  /** A shape holding the blocks of `previous`, to be changed in places. */
  static from(previous: GroundShape): GroundShape {
    const shape = new GroundShape(previous.side * SHAPE_BLOCK);
    shape.index.set(previous.index);
    shape.ground.push(...previous.ground);
    shape.drawn.push(...previous.drawn);
    shape.squeeze.push(...previous.squeeze);
    shape.squeezed = previous.squeezed;
    shape.low = previous.low;
    shape.high = previous.high;
    for (let layer = 0; layer < previous.ground.length; layer++) {
      shape.shared.add(layer);
      if (previous.squeeze[layer]) shape.sharedSqueeze.add(layer);
    }
    // One step back only: an older shape is not kept alive through a chain of edits.
    previous.base = undefined;
    shape.base = previous;
    return shape;
  }
  /** The nodes of a rectangle put back on the natural ground, row by row in the blocks that hold some. A node on the edge
   * of a block is held by its neighbour too, which is visited as well. */
  resetRect(i0: number, i1: number, j0: number, j1: number): void {
    for (let by = Math.max(0, Math.floor((j0 - 1) / CELLS)); by < this.side && by * CELLS <= j1; by++)
      for (let bx = Math.max(0, Math.floor((i0 - 1) / CELLS)); bx < this.side && bx * CELLS <= i1; bx++) {
        const layer = this.index[by * this.side + bx];
        if (layer < 0) continue;
        const x0 = Math.max(0, i0 - bx * CELLS),
          x1 = Math.min(CELLS, i1 - bx * CELLS);
        for (let y = Math.max(0, j0 - by * CELLS); y <= Math.min(CELLS, j1 - by * CELLS); y++) {
          const from = y * SHAPE_SIDE + x0,
            end = y * SHAPE_SIDE + x1 + 1;
          let ground = this.ground[layer],
            drawn = this.drawn[layer],
            at = from;
          while (at < end && !ground[at] && !drawn[at]) at++;
          if (at >= end) continue;
          this.own(layer);
          ground = this.ground[layer];
          drawn = this.drawn[layer];
          ground.fill(0, at, end);
          drawn.fill(0, at, end);
        }
      }
  }
  resetSqueezeRect(i0: number, i1: number, j0: number, j1: number): void {
    if (this.squeezed) this.heldNodes(i0, i1, j0, j1, SQUEEZE_CELLS, (i, j) => this.resetSqueeze(i, j));
  }
  private heldNodes(i0: number, i1: number, j0: number, j1: number, cells: number, visit: (i: number, j: number) => void): void {
    for (let by = Math.max(0, Math.floor((j0 - 1) / cells)); by < this.side && by * cells <= j1; by++)
      for (let bx = Math.max(0, Math.floor((i0 - 1) / cells)); bx < this.side && bx * cells <= i1; bx++) {
        if (this.index[by * this.side + bx] < 0) continue;
        for (let j = Math.max(j0, by * cells); j <= Math.min(j1, (by + 1) * cells); j++) for (let i = Math.max(i0, bx * cells); i <= Math.min(i1, (bx + 1) * cells); i++) visit(i, j);
      }
  }
  /** The layer is this shape's own before it is written. */
  private own(layer: number): void {
    this.touched.add(layer);
    if (!this.shared.delete(layer)) return;
    this.ground[layer] = this.ground[layer].slice();
    this.drawn[layer] = this.drawn[layer].slice();
  }
  get empty(): boolean {
    return !this.ground.length;
  }
  groundAt(x: number, y: number): number {
    return shapeHeightAt(this.side, this.index, this.ground, x, y);
  }
  drawnAt(x: number, y: number): number {
    return shapeHeightAt(this.side, this.index, this.drawn, x, y);
  }
  /** Moves the levelled ground at node (i, j) of the map's grid. */
  level(i: number, j: number, move: number): void {
    if (Math.abs(move) >= LEAST) this.write(i, j, move, false);
  }
  /** Digs the drawn ground at node (i, j) by `depth` under the levelled ground; a negative depth raises it (the outer bank of a moat). */
  dig(i: number, j: number, depth: number): void {
    if (Math.abs(depth) >= LEAST) this.write(i, j, depth, true);
  }

  /** Writes the road squeeze of node (i, j) of the SQUEEZE_STEP grid into every block that holds it. */
  squeezeNode(i: number, j: number, field: Float32Array): void {
    const bx = Math.floor(i / SQUEEZE_CELLS),
      by = Math.floor(j / SQUEEZE_CELLS);
    for (let y = j === by * SQUEEZE_CELLS ? by - 1 : by; y <= by; y++)
      for (let x = i === bx * SQUEEZE_CELLS ? bx - 1 : bx; x <= bx; x++) {
        const layer = this.layer(x, y);
        if (layer < 0) continue;
        let nodes = this.squeeze[layer];
        if (!nodes) this.squeeze[layer] = nodes = new Float32Array(SQUEEZE_SIDE * SQUEEZE_SIDE * 4);
        else if (this.sharedSqueeze.delete(layer)) this.squeeze[layer] = nodes = nodes.slice();
        nodes.set(field, ((j - y * SQUEEZE_CELLS) * SQUEEZE_SIDE + i - x * SQUEEZE_CELLS) * 4);
        this.squeezed = true;
      }
  }

  /** Puts node (i, j) of the SQUEEZE_STEP grid back to no squeeze, in the blocks that already hold it. */
  private resetSqueeze(i: number, j: number): void {
    const bx = Math.floor(i / SQUEEZE_CELLS),
      by = Math.floor(j / SQUEEZE_CELLS);
    for (let y = j === by * SQUEEZE_CELLS ? by - 1 : by; y <= by; y++)
      for (let x = i === bx * SQUEEZE_CELLS ? bx - 1 : bx; x <= bx; x++) {
        const layer = x < 0 || y < 0 || x >= this.side || y >= this.side ? -1 : this.index[y * this.side + x],
          at = ((j - y * SQUEEZE_CELLS) * SQUEEZE_SIDE + i - x * SQUEEZE_CELLS) * 4;
        if (layer < 0 || !this.squeeze[layer]?.subarray(at, at + 4).some(Boolean)) continue;
        if (this.sharedSqueeze.delete(layer)) this.squeeze[layer] = this.squeeze[layer]!.slice();
        this.touched.add(layer);
        this.squeeze[layer]!.fill(0, at, at + 4);
      }
  }

  /** Writes a node into every block that holds it: one, two along an edge, four at a corner. */
  private write(i: number, j: number, value: number, dug: boolean): void {
    const bx = Math.floor(i / CELLS),
      by = Math.floor(j / CELLS);
    for (let y = j === by * CELLS ? by - 1 : by; y <= by; y++)
      for (let x = i === bx * CELLS ? bx - 1 : bx; x <= bx; x++) {
        const layer = this.layer(x, y);
        if (layer < 0) continue;
        this.own(layer);
        const at = (j - y * CELLS) * SHAPE_SIDE + i - x * CELLS;
        if (!dug) this.ground[layer][at] = this.drawn[layer][at] = value;
        else this.drawn[layer][at] = this.ground[layer][at] - value;
        this.low = Math.min(this.low, this.drawn[layer][at]);
        this.high = Math.max(this.high, this.drawn[layer][at]);
      }
  }
  private layer(bx: number, by: number): number {
    if (bx < 0 || by < 0 || bx >= this.side || by >= this.side) return -1;
    const key = by * this.side + bx;
    if (this.index[key] >= 0) return this.index[key];
    if (this.ground.length >= MAX_SHAPE_BLOCKS) return -1;
    this.ground.push(new Float32Array(SHAPE_SIDE * SHAPE_SIDE));
    this.drawn.push(new Float32Array(SHAPE_SIDE * SHAPE_SIDE));
    this.squeeze.push(undefined);
    return (this.index[key] = this.ground.length - 1);
  }
}

/** Depth of the moat cut at node (i, j) under the natural ground (m; negative: the outer bank rises). The cuts read absolute
 * heights: their bed is the engine's, carried onto the natural ground. */
const moatDepthAt = (cuts: UrbanGroundCuts, natural: (x: number, y: number) => number, i: number, j: number): number => {
  const x = i * SHAPE_STEP,
    y = j * SHAPE_STEP,
    height = natural(x, y);
  return height - cuts.lower(x, y, height);
};

/** What a town shapes: its lots to level and its streets to level across their width (ui/urbanStreetLevel.ts). */
export interface GroundShapeTown {
  lots: readonly GroundShapeLot[];
  streets?: readonly Street[];
}

/** The shaped ground of the towns (lots and streets levelled) and of the moats, and the squeeze of the regional `roads` on
 * steep slopes, over a map of `width` metres whose natural ground is `natural` (m); undefined when no ground moves and no
 * road is squeezed. In steps of a few milliseconds. */
export function* groundShapeSteps(width: number, towns: Iterable<GroundShapeTown>, cuts: UrbanGroundCuts, natural: (x: number, y: number) => number, roads: readonly SteepRoad[] = []): Generator<void, GroundShape | undefined> {
  const shape = new GroundShape(width),
    last = Math.floor(width / SHAPE_STEP),
    all = [...towns];
  for (let t = 0; t < all.length; t++) {
    const { lots, streets = [] } = all[t],
      platforms = new UrbanGroundShape([], natural),
      // Overlapping boxes: each node is shaped once.
      seen = new Map<number, Uint8Array>();
    for (let k = 0; k < streets.length; k++) {
      platforms.addStreet(streets[k]);
      if (k % STREETS_PER_STEP === STREETS_PER_STEP - 1) yield;
    }
    for (let k = 0; k < lots.length; k++) {
      platforms.add(lots[k]);
      if (k % LOTS_PER_STEP === LOTS_PER_STEP - 1) yield;
    }
    let shaped = 0;
    for (const box of platforms.boxes()) {
      for (let j = Math.max(0, Math.ceil(box.y0 / SHAPE_STEP)); j <= Math.min(last, Math.floor(box.y1 / SHAPE_STEP)); j++)
        for (let i = Math.max(0, Math.ceil(box.x0 / SHAPE_STEP)); i <= Math.min(last, Math.floor(box.x1 / SHAPE_STEP)); i++) {
          const block = Math.floor(j / CELLS) * (last + 1) + Math.floor(i / CELLS),
            node = (j % CELLS) * CELLS + (i % CELLS);
          let done = seen.get(block);
          if (!done) seen.set(block, (done = new Uint8Array(CELLS * CELLS)));
          if (done[node]) continue;
          done[node] = 1;
          const x = i * SHAPE_STEP,
            y = j * SHAPE_STEP,
            height = natural(x, y);
          shape.level(i, j, platforms.shape(x, y, height) - height);
        }
      if (++shaped % LOTS_PER_STEP === 0) yield;
    }
  }
  for (const nodes of cuts.nodes(SHAPE_STEP)) {
    for (let k = 0; k < nodes.length; k++) {
      const [i, j] = nodes[k];
      if (i >= 0 && j >= 0 && i <= last && j <= last) shape.dig(i, j, moatDepthAt(cuts, natural, i, j));
      if (k % NODES_PER_STEP === NODES_PER_STEP - 1) yield;
    }
    yield;
  }
  if (roads.length) yield* squeezeSteps(shape, width, roads, natural, all);
  return shape.empty ? undefined : shape;
}

/** A box of the map (m). */
export interface ShapeRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** Reach of a street or a lot beyond its outline on the shaped ground (m): the bank of a sunk building, a lot's bank. */
const SHAPE_REACH = 24;
const meets = (a: ShapeRect, rects: readonly ShapeRect[]): boolean => rects.some(r => a.x0 <= r.x1 && r.x0 <= a.x1 && a.y0 <= r.y1 && r.y0 <= a.y1);
function pointsBox(rings: Iterable<readonly { x: number; y: number }[]>, pad: number): ShapeRect {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const ring of rings)
    for (const p of ring) {
      box.x0 = Math.min(box.x0, p.x - pad);
      box.y0 = Math.min(box.y0, p.y - pad);
      box.x1 = Math.max(box.x1, p.x + pad);
      box.y1 = Math.max(box.y1, p.y + pad);
    }
  return box;
}

/** `previous` changed only inside `rects` (a local edit, v2/localEditRegion.ts): the nodes there are shaped again from
 * the streets, lots and moats that reach them, every other block is kept. The road squeeze is kept, unless the relief
 * under the regional `roads` or the roads themselves moved: it is then made again there. The shape made is a new object whose `touched` layers alone differ from `previous`. */
export function* groundShapeRegionSteps(previous: GroundShape, rects: readonly ShapeRect[], width: number, towns: Iterable<GroundShapeTown>, cuts: UrbanGroundCuts, natural: (x: number, y: number) => number, roads?: readonly SteepRoad[]): Generator<void, GroundShape | undefined> {
  const shape = GroundShape.from(previous),
    last = Math.floor(width / SHAPE_STEP),
    span = (r: ShapeRect) => ({ i0: Math.max(0, Math.ceil(r.x0 / SHAPE_STEP)), i1: Math.min(last, Math.floor(r.x1 / SHAPE_STEP)), j0: Math.max(0, Math.ceil(r.y0 / SHAPE_STEP)), j1: Math.min(last, Math.floor(r.y1 / SHAPE_STEP)) });
  for (const rect of rects) {
    const { i0, i1, j0, j1 } = span(rect);
    shape.resetRect(i0, i1, j0, j1);
    yield;
  }
  const inside = (i: number, j: number): boolean => i >= bounds.i0 && i <= bounds.i1 && j >= bounds.j0 && j <= bounds.j1 && rects.some(r => i * SHAPE_STEP >= r.x0 && i * SHAPE_STEP <= r.x1 && j * SHAPE_STEP >= r.y0 && j * SHAPE_STEP <= r.y1);
  const all = [...towns],
    spans = rects.map(span),
    bounds = { i0: Math.min(last + 1, ...spans.map(s => s.i0)), i1: Math.max(-1, ...spans.map(s => s.i1)), j0: Math.min(last + 1, ...spans.map(s => s.j0)), j1: Math.max(-1, ...spans.map(s => s.j1)) },
    columns = Math.max(0, bounds.i1 - bounds.i0 + 1);
  for (const { lots, streets = [] } of all) {
    const platforms = new UrbanGroundShape([], natural);
    let added = 0;
    for (const street of streets)
      if (meets(pointsBox([street.path], SHAPE_REACH + Math.max(0, ...street.widths) / 2), rects)) {
        platforms.addStreet(street);
        if (++added % STREETS_PER_STEP === 0) yield;
      }
    for (const lot of lots)
      if (meets(pointsBox([lot.ring ?? [], ...lot.pads.map(pad => pad.ring)], SHAPE_REACH), rects)) {
        platforms.add(lot);
        if (++added % LOTS_PER_STEP === 0) yield;
      }
    // The nodes still to shape: rectangles and boxes overlap, and each node is shaped once.
    const waiting = new Uint8Array(columns * Math.max(0, bounds.j1 - bounds.j0 + 1));
    for (const rect of rects) {
      const { i0, i1, j0, j1 } = span(rect);
      if (i0 <= i1) for (let j = j0; j <= j1; j++) waiting.fill(1, (j - bounds.j0) * columns + i0 - bounds.i0, (j - bounds.j0) * columns + i1 - bounds.i0 + 1);
    }
    let shaped = 0;
    for (const box of platforms.boxes()) {
      const { i0, i1, j0, j1 } = span(box);
      for (let j = Math.max(j0, bounds.j0); j <= Math.min(j1, bounds.j1); j++)
        for (let i = Math.max(i0, bounds.i0); i <= Math.min(i1, bounds.i1); i++) {
          const node = (j - bounds.j0) * columns + i - bounds.i0;
          if (!waiting[node]) continue;
          waiting[node] = 0;
          const x = i * SHAPE_STEP,
            y = j * SHAPE_STEP,
            height = natural(x, y);
          shape.level(i, j, platforms.shape(x, y, height) - height);
        }
      if (++shaped % LOTS_PER_STEP === 0) yield;
    }
  }
  for (const nodes of cuts.nodes(SHAPE_STEP)) {
    for (let k = 0; k < nodes.length; k++) {
      const [i, j] = nodes[k];
      if (i >= 0 && j >= 0 && i <= last && j <= last && inside(i, j)) shape.dig(i, j, moatDepthAt(cuts, natural, i, j));
    }
    yield;
  }
  // Given but empty: the last road was removed, its squeeze goes with it.
  if (roads) {
    const cells = Math.floor(width / SQUEEZE_STEP);
    for (const r of rects) shape.resetSqueezeRect(Math.max(0, Math.ceil(r.x0 / SQUEEZE_STEP)), Math.min(cells, Math.floor(r.x1 / SQUEEZE_STEP)), Math.max(0, Math.ceil(r.y0 / SQUEEZE_STEP)), Math.min(cells, Math.floor(r.y1 / SQUEEZE_STEP)));
    if (roads.length) yield* squeezeSteps(shape, width, roads, natural, all, rects);
  }
  return shape.empty ? undefined : shape;
}

/** Writes the squeeze of the steep `roads` into `shape`, nearest the towns first: each node once, inside `rects` when given. */
function* squeezeSteps(shape: GroundShape, width: number, roads: readonly SteepRoad[], natural: (x: number, y: number) => number, towns: readonly GroundShapeTown[], rects?: readonly ShapeRect[]): Generator<void, void> {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const { lots } of towns)
    for (const lot of lots)
      for (const ring of [lot.ring ?? [], ...lot.pads.map(pad => pad.ring)])
        for (const p of ring) {
          x0 = Math.min(x0, p.x);
          y0 = Math.min(y0, p.y);
          x1 = Math.max(x1, p.x);
          y1 = Math.max(y1, p.y);
        }
  const squeeze = new RoadSqueeze(roads, natural, x0 <= x1 ? { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } : undefined),
    last = Math.floor(width / SQUEEZE_STEP),
    seen = new Set<number>(),
    field = new Float32Array(4);
  let boxes = 0;
  for (const box of squeeze.boxes) {
    if (rects && !rects.some(r => box.x0 <= r.x1 && box.x1 >= r.x0 && box.y0 <= r.y1 && box.y1 >= r.y0)) continue;
    for (let j = Math.max(0, Math.ceil(box.y0 / SQUEEZE_STEP)); j <= Math.min(last, Math.floor(box.y1 / SQUEEZE_STEP)); j++)
      for (let i = Math.max(0, Math.ceil(box.x0 / SQUEEZE_STEP)); i <= Math.min(last, Math.floor(box.x1 / SQUEEZE_STEP)); i++) {
        const node = j * (last + 1) + i;
        if (seen.has(node)) continue;
        seen.add(node);
        if (rects && !rects.some(r => i * SQUEEZE_STEP >= r.x0 && i * SQUEEZE_STEP <= r.x1 && j * SQUEEZE_STEP >= r.y0 && j * SQUEEZE_STEP <= r.y1)) continue;
        if (squeeze.at(i * SQUEEZE_STEP, j * SQUEEZE_STEP, field)) shape.squeezeNode(i, j, field);
      }
    if (++boxes % LOTS_PER_STEP === 0) yield;
  }
}
