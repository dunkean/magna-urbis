/**
 * Broad phase of the vector replay (replay.ts): the ops of a retained display list that may reach a target under a
 * replay matrix, in their recorded order. A drape tile or a zoomed-in view then visits the few ops near it instead of
 * every op of the world drawing; the prepared range trees of each op stay the narrow phase.
 *
 * The test is conservative with respect to the replay's own early rejections: an op is left out only when its device
 * box (the box of its list-space box under `post`, padded by at least the stroke pad the replay would use) misses the
 * target, which implies the replay's box tests reject it too (box of a box contains the box of the composed transform).
 * Sprite batches recorded without bounds, which the replay always submits, are bounded here by their instance quads:
 * left out, they would only have drawn outside the target. Ops with a global effect or without provable bounds are
 * always visited: destination-in (empty sources included), clears, non-finite bounds. Paths are immutable once
 * recorded (recorder.ts freezes them in development builds), as the replay's per-paths caches already assume.
 */
import { SPRITE_STRIDE, type DisplayList, type DrawOp, type Mat, type StrokeOp } from './contract';
import { compose, scale, transformedBox, union, type Box } from './transforms';

interface Node {
  box: Box;
  /** Range of `order` below this node. */
  first: number;
  last: number;
  children?: [Node, Node];
}

/** Smaller lists are scanned whole: the index would not pay for itself. */
const MIN_OPS = 64;
/** Morton keys pack the op index below 2^21. */
const MAX_OPS = 1 << 21;
/** Device pixels added to every bound against rounding between the two transform orders. */
const MARGIN = 1;
const EMPTY: Box = [Infinity, Infinity, -Infinity, -Infinity];

const strokeReach = (op: StrokeOp): number => (op.contourLine ? 1 : Math.max(op.cap === 'square' ? Math.SQRT2 : 1, op.join === 'miter' ? op.miterLimit : 1) / 2);

/** List-space box of an op, EMPTY when it draws nothing anywhere, undefined when it must always be visited. */
function opBox(op: DrawOp): Box | undefined {
  if (op.type === 'clear' || op.composite === 'destination-in') return undefined;
  let box = EMPTY;
  if (op.type === 'sprites') {
    if (op.bounds) box = op.bounds;
    else {
      // The same quad the sprite vertex shader places: destination rectangle under the instance matrix.
      const v = op.instances;
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      for (let i = 0, k = 0; i < op.count; i++, k += SPRITE_STRIDE) {
        const dx = v[k + 4],
          dy = v[k + 5],
          dw = v[k + 6],
          dh = v[k + 7],
          a = v[k + 8],
          b = v[k + 9],
          c = v[k + 10],
          d = v[k + 11],
          e = v[k + 12],
          f = v[k + 13];
        const xa = a * dx,
          xb = a * (dx + dw),
          xc = c * dy,
          xd = c * (dy + dh),
          ya = b * dx,
          yb = b * (dx + dw),
          yc = d * dy,
          yd = d * (dy + dh);
        x0 = Math.min(x0, Math.min(xa, xb) + Math.min(xc, xd) + e);
        y0 = Math.min(y0, Math.min(ya, yb) + Math.min(yc, yd) + f);
        x1 = Math.max(x1, Math.max(xa, xb) + Math.max(xc, xd) + e);
        y1 = Math.max(y1, Math.max(ya, yb) + Math.max(yc, yd) + f);
      }
      if (op.count) box = [x0, y0, x1, y1];
    }
    if (op.transform) box = transformedBox(box, op.transform);
  } else {
    for (const path of op.paths) box = union(box, path.bounds());
    box = transformedBox(box, op.transform);
  }
  if (box[0] === Infinity && box[2] === -Infinity) return EMPTY;
  return box.every(Number.isFinite) ? box : undefined;
}

class OpIndex {
  /** Ops visited under every matrix, ascending. */
  private readonly always: number[] = [];
  /** Bounded ops in Morton order of their box centres. */
  private readonly order: Int32Array;
  private readonly root?: Node;
  private readonly scratch: Int32Array;
  /** Strokes of a fixed width: device pad <= max(unit, reach * scale(post)) + extra (strokePad in replay.ts). */
  private unit = 0;
  private reach = 0;
  private extra = 1;
  /** Strokes whose width depends on the scale: evaluated per replay matrix, remembered for a few matrices. */
  private readonly variable: StrokeOp[] = [];
  private readonly pads = new Map<string, number>();

  constructor(ops: readonly DrawOp[]) {
    const boxes: Box[] = [],
      bounded: number[] = [];
    let extent = EMPTY;
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i],
        box = opBox(op);
      if (!box) {
        this.always.push(i);
        continue;
      }
      if (box === EMPTY) continue;
      boxes[i] = box;
      bounded.push(i);
      extent = union(extent, box);
      if (op.type !== 'stroke') continue;
      const k = strokeReach(op);
      this.extra = Math.max(this.extra, op.contourLine ? 2 : 1);
      if (op.widthAt) this.variable.push(op);
      else {
        this.unit = Math.max(this.unit, k);
        this.reach = Math.max(this.reach, k * op.width * scale(op.transform));
      }
    }
    this.scratch = new Int32Array(ops.length);
    const keys = new Float64Array(bounded.length),
      sx = extent[2] > extent[0] ? 65535 / (extent[2] - extent[0]) : 0,
      sy = extent[3] > extent[1] ? 65535 / (extent[3] - extent[1]) : 0;
    for (let n = 0; n < bounded.length; n++) {
      const b = boxes[bounded[n]];
      keys[n] = morton(Math.round(((b[0] + b[2]) / 2 - extent[0]) * sx), Math.round(((b[1] + b[3]) / 2 - extent[1]) * sy)) * MAX_OPS + bounded[n];
    }
    keys.sort();
    this.order = new Int32Array(bounded.length);
    for (let n = 0; n < keys.length; n++) this.order[n] = keys[n] % MAX_OPS;
    const build = (first: number, last: number): Node => {
      if (first === last) return { box: boxes[this.order[first]], first, last };
      const mid = (first + last) >>> 1,
        a = build(first, mid),
        b = build(mid + 1, last);
      return { box: union(a.box, b.box), first, last, children: [a, b] };
    };
    if (bounded.length) this.root = build(0, bounded.length - 1);
  }

  /** An upper bound of the device pad of every bounded op under `post` (at least the 1 px of fills and sprites). */
  private pad(post: Mat, dpr: number): number {
    let pad = Math.max(1, Math.max(this.unit, this.reach * scale(post)) + this.extra);
    if (this.variable.length) {
      const key = `${post[0]},${post[1]},${post[2]},${post[3]},${dpr}`;
      let widest = this.pads.get(key);
      if (widest === undefined) {
        widest = 0;
        // As strokeShape: the width at the op's own scale; a stroke without width draws nothing.
        for (const op of this.variable) {
          const width = op.widthAt!(scale(compose(post, op.transform)) / dpr) * dpr;
          if (width > 0) widest = Math.max(widest, strokeReach(op) * Math.max(1, width) + (op.contourLine ? 2 : 1));
        }
        if (this.pads.size >= 8) this.pads.clear();
        this.pads.set(key, widest);
      }
      pad = Math.max(pad, widest);
    }
    return pad + MARGIN;
  }

  /** Indices of the ops that may reach `view` (device pixels) under `post`, ascending; null: visit every op. */
  visible(post: Mat, dpr: number, view: Box): Int32Array | null {
    const root = this.root;
    if (!root) return Int32Array.from(this.always);
    const pad = this.pad(post, dpr);
    if (!(pad < Infinity)) return null;
    const [a, b, c, d, e, f] = post;
    /** transformedBox(box, post, pad) against `view` without allocating: 0 misses, 1 overlaps, 2 inside. */
    const classify = (box: Box): number => {
      const xa = a * box[0],
        xb = a * box[2],
        xc = c * box[1],
        xd = c * box[3],
        ya = b * box[0],
        yb = b * box[2],
        yc = d * box[1],
        yd = d * box[3];
      const x0 = Math.min(xa, xb) + Math.min(xc, xd) + e - pad,
        y0 = Math.min(ya, yb) + Math.min(yc, yd) + f - pad,
        x1 = Math.max(xa, xb) + Math.max(xc, xd) + e + pad,
        y1 = Math.max(ya, yb) + Math.max(yc, yd) + f + pad;
      if (!(x0 <= view[2] && view[0] <= x1 && y0 <= view[3] && view[1] <= y1)) return 0;
      return x0 >= view[0] && y0 >= view[1] && x1 <= view[2] && y1 <= view[3] ? 2 : 1;
    };
    if (classify(root.box) === 2) return null;
    const out = this.scratch,
      order = this.order;
    let count = 0;
    const visit = (node: Node): void => {
      const seen = classify(node.box);
      if (!seen) return;
      if (node.children && seen === 1) {
        visit(node.children[0]);
        visit(node.children[1]);
        return;
      }
      for (let n = node.first; n <= node.last; n++) out[count++] = order[n];
    };
    visit(root);
    for (const i of this.always) out[count++] = i;
    return out.subarray(0, count).sort();
  }
}

function morton(x: number, y: number): number {
  const spread = (v: number): number => {
    v &= 0xffff;
    v = (v | (v << 8)) & 0x00ff00ff;
    v = (v | (v << 4)) & 0x0f0f0f0f;
    v = (v | (v << 2)) & 0x33333333;
    return (v | (v << 1)) & 0x55555555;
  };
  return (spread(x) | (spread(y) << 1)) >>> 0;
}

const indices = new WeakMap<DisplayList, OpIndex | null>();

/**
 * The ops of `list` that may reach `view` under `post`, ascending, or null to visit every op. A list is indexed on its
 * second replay: one-shot lists (exact tiles, captures) never pay for the index.
 */
export function visibleOps(list: DisplayList, post: Mat, dpr: number, view: Box): Int32Array | null {
  const ops = list.ops;
  if (ops.length < MIN_OPS || ops.length >= MAX_OPS) return null;
  let index = indices.get(list);
  if (index === undefined) {
    indices.set(list, null);
    return null;
  }
  index ??= new OpIndex(ops);
  indices.set(list, index);
  return index.visible(post, dpr, view);
}
