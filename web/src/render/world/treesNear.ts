/** The Satellite trees near enough for their own boughs and sprays (forestSprays.ts), gathered from the visible blocks into one
 * small buffer. A tree goes there by its height on screen alone. When the view holds more of them than the budget, the height
 * asked for rises, eased over a few frames: every tree of the same size still looks the same, and none changes by turns. */
import { speciesOf, TREE_LEAFLESS, TREE_STRIDE } from '../terrain3dTrees';
import { gpuContext } from '../gpu/context';
import type { Allocation } from '../gpu/allocation';
import { SPRAY_PIXELS } from './forestSprays';
import { TREES_BLOCK } from './treesBlocks';
import { smoothstep } from '../util';

/** What a visible block lends: its instances in buffer order, the trees that may stand bare packed last. */
export interface NearSource {
  data?: Float32Array;
  count: number;
  top: number;
  low: number;
  high: number;
  barePrefix?: Uint32Array;
  installed: number;
}
export interface NearView {
  eye: readonly [number, number, number];
  target: readonly [number, number, number];
  /** World to clip space, counted from `target`. */
  projection: ArrayLike<number>;
  /** Drawn metres per metre of ground relief. */
  relief: number;
  /** CSS pixels of a metre at a metre. */
  focal: number;
  leafless: boolean;
  /** How far the trees count as standing (standingShare). */
  standing: number;
  /** Triangles the near trees may take. */
  budget: number;
  /** Lets the sizes asked for move over several frames. */
  ease: boolean;
}
const BINS = 96,
  LOW = 16,
  TOP = 6000,
  STEP = Math.log(TOP / LOW) / BINS;
/** Largest change per frame of the size asked for. */
const EASE = 1.05;
const bin = (pixels: number): number => Math.min(BINS - 1, Math.max(0, Math.floor(Math.log(pixels / LOW) / STEP)));

/** How far the trees of a view tilted by `pitch` (0 straight down) count as standing. From above, the crowns keep their picture from
 * above, the one the map shows lying down. The whole view changes together: judged tree by tree, a ring of sprays closed in round the eye. */
export const standingShare = (pitch: number): number => smoothstep(0.35, 0.65, pitch);

/** The four sides of the view, as unit planes counted from the target. */
function sidesOf(m: ArrayLike<number>, planes: Float64Array): void {
  for (let p = 0; p < 4; p++) {
    const row = p >> 1,
      sign = p % 2 ? -1 : 1,
      at = (c: number) => m[4 * c + 3] + sign * m[4 * c + row],
      length = Math.hypot(at(0), at(1), at(2));
    for (let c = 0; c < 4; c++) planes[4 * p + c] = at(c) / length;
  }
}

/** The least size whose trees cost no more than `budget`, at `each` triangles, from counts per bin of size. */
export function sizeWithin(counts: Uint32Array, each: number, budget: number, least: number): number {
  let left = budget / each;
  for (let i = BINS - 1; i >= 0; i--) {
    const low = LOW * Math.exp(i * STEP);
    if (low * Math.exp(STEP) <= least) break;
    // The sizes inside a bin are taken as even: the threshold then moves without steps.
    if (counts[i] > left) return Math.max(least, low * Math.exp(STEP * (1 - left / counts[i])));
    left -= counts[i];
  }
  return least;
}

type Place = Pick<NearView, 'eye' | 'relief' | 'focal'>;
/** Squared distance from the eye to the trees of a block. */
function apart(source: NearSource, key: number, { eye: [ex, ey, ez], relief }: Place): number {
  const bx = (key % 65536) * TREES_BLOCK,
    by = Math.floor(key / 65536) * TREES_BLOCK,
    gapX = Math.max(bx - ex, 0, ex - bx - TREES_BLOCK),
    gapY = Math.max(by - ey, 0, ey - by - TREES_BLOCK),
    gapZ = Math.max(source.low * relief - ez, 0, ez - source.high * relief);
  return gapX * gapX + gapY * gapY + gapZ * gapZ;
}

export class NearTrees {
  /** CSS pixels of height from which a tree leaves its block. */
  start = SPRAY_PIXELS;
  /** Trees gathered. */
  count = 0;
  /** The size asked for is still moving. */
  moving = false;
  /** World corner the instances count from. */
  originX = 0;
  originY = 0;
  private settled = false;
  private raised = 1;
  private readonly bins = new Uint32Array(BINS);
  private readonly sides = new Float64Array(16);
  private picked = new Float32Array(0);
  private data = new Float32Array(0);
  private vao?: WebGLVertexArrayObject;
  private buffer?: WebGLBuffer;
  private charge?: Allocation;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** A block that is still fading in, or keeps no instances here, draws all its trees itself. */
  static lends(source: NearSource): boolean {
    return !!source.data && source.installed === -Infinity;
  }

  /** Whether a block may have near trees from here, or from `spare` metres nearer. */
  static reaches(source: NearSource, key: number, view: Place, spare: number): boolean {
    return Math.sqrt(apart(source, key, view)) <= (source.top * view.focal) / SPRAY_PIXELS + spare;
  }

  /** No tree is near: the blocks draw them all, whatever their size. */
  none(): void {
    this.count = 0;
    this.start = 1e9;
    this.moving = this.settled = false;
  }

  select(sources: readonly NearSource[], keys: Float64Array, counts: Int32Array, n: number, view: NearView, each: number): void {
    const [ex, ey, ez] = view.eye,
      least = SPRAY_PIXELS / view.standing;
    this.originX = Math.floor(view.target[0] / TREES_BLOCK) * TREES_BLOCK;
    this.originY = Math.floor(view.target[1] / TREES_BLOCK) * TREES_BLOCK;
    this.bins.fill(0);
    const sides = this.sides;
    sidesOf(view.projection, sides);
    const { relief, focal, leafless } = view,
      [tx, ty, tz] = view.target,
      // Sizes are compared squared: most trees of a wood are turned down here, every frame.
      // An eased size comes down by EASE at most: no smaller tree can be near in this frame.
      lowest = view.ease && this.settled ? Math.max(least, (this.raised / EASE) * least) : least,
      reachSquared = (focal / (0.999 * lowest)) ** 2;
    let found = 0;
    for (let i = 0; i < n; i++) {
      const source = sources[i];
      if (!NearTrees.lends(source)) continue;
      const data = source.data!,
        bx = (keys[i] % 65536) * TREES_BLOCK,
        by = Math.floor(keys[i] / 65536) * TREES_BLOCK;
      if (source.top * focal < lowest * Math.sqrt(apart(source, keys[i], view))) continue;
      const bare = source.barePrefix?.[counts[i]] ?? 0,
        leafy = counts[i] - bare,
        bareAt = source.count - (source.barePrefix?.[source.count] ?? 0);
      if (this.picked.length < (found + counts[i]) * 3) {
        const grown = new Float32Array(Math.max(3072, (found + counts[i]) * 6));
        grown.set(this.picked);
        this.picked = grown;
      }
      for (let part = 0; part < (leafless ? 1 : 2); part++) {
        const first = part ? bareAt : 0,
          end = first + (part ? bare : leafy);
        for (let k = first; k < end; k++) {
          const at = k * TREE_STRIDE,
            x = bx + data[at],
            y = by + data[at + 1],
            z = data[at + 2] * relief,
            height = data[at + 4],
            away = (x - ex) * (x - ex) + (y - ey) * (y - ey) + (z - ez) * (z - ez);
          if (height * height * reachSquared < away) continue;
          const flags = Math.floor(data[at + 11] + 0.5);
          // Tufts, orchards and firs keep their own drawings.
          if (data[at + 7] < 0 || (data[at + 6] === 1 && speciesOf(flags) === 0) || (leafless && flags & TREE_LEAFLESS)) continue;
          // A tree beside the view costs nothing of the budget.
          const reach = 0.6 * height + 2 * data[at + 3],
            dx = x - tx,
            dy = y - ty,
            dz = z + 0.5 * height - tz;
          let beside = false;
          for (let p = 0; p < 16 && !beside; p += 4) beside = sides[p] * dx + sides[p + 1] * dy + sides[p + 2] * dz + sides[p + 3] < -reach;
          if (beside) continue;
          const pixels = (height * focal) / Math.max(1, Math.sqrt(away));
          this.bins[bin(pixels)]++;
          const to = 3 * found++;
          this.picked[to] = i;
          this.picked[to + 1] = k;
          this.picked[to + 2] = pixels;
        }
      }
    }
    const start = sizeWithin(this.bins, each, view.budget, lowest);
    // Only the share the budget takes is eased: the tilt moves the size by itself.
    const eased = (from: number, to: number) => (view.ease && this.settled ? Math.min(from * EASE, Math.max(from / EASE, to)) : to);
    this.raised = eased(this.raised, start / least);
    this.start = this.raised * least;
    this.moving = (start === lowest && lowest > least) || Math.abs(this.raised / (start / least) - 1) > 0.002;
    this.settled = true;
    this.write(sources, keys, found);
  }

  private write(sources: readonly NearSource[], keys: Float64Array, found: number): void {
    const { gl, picked } = this;
    if (this.data.length < found * TREE_STRIDE) this.data = new Float32Array(Math.ceil(found * 1.3) * TREE_STRIDE);
    let count = 0;
    for (let j = 0; j < found; j++) {
      // The shader decides at the exact size: a tree within a rounding of the limit is sent along.
      if (picked[3 * j + 2] < 0.999 * this.start) continue;
      const i = picked[3 * j],
        at = picked[3 * j + 1] * TREE_STRIDE,
        source = sources[i].data!,
        out = count++ * TREE_STRIDE;
      for (let c = 0; c < TREE_STRIDE; c++) this.data[out + c] = source[at + c];
      this.data[out] += (keys[i] % 65536) * TREES_BLOCK - this.originX;
      this.data[out + 1] += Math.floor(keys[i] / 65536) * TREES_BLOCK - this.originY;
    }
    this.count = count;
    if (!count) return;
    this.buffer ??= gl.createBuffer()!;
    const bytes = count * TREE_STRIDE * 4;
    if (!this.charge || this.charge.bytes < bytes) {
      this.charge?.release();
      this.charge = gpuContext(gl).ledger.charge({ owner: 'trees:near', bytes: Math.ceil(bytes * 1.3), priority: 'required' });
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, count * TREE_STRIDE), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  /** Binds the instances with the shared mesh buffers. */
  bind(meshes: { indices: WebGLBuffer; vertices: WebGLBuffer }): void {
    const { gl } = this;
    if (!this.vao) {
      this.vao = gl.createVertexArray()!;
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, meshes.indices);
      gl.bindBuffer(gl.ARRAY_BUFFER, meshes.vertices);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer!);
      for (let a = 0; a < 3; a++) {
        gl.enableVertexAttribArray(a);
        gl.vertexAttribDivisor(a, 1);
        gl.vertexAttribPointer(a, 4, gl.FLOAT, false, TREE_STRIDE * 4, a * 16);
      }
    } else gl.bindVertexArray(this.vao);
  }

  reset(lost: boolean): void {
    if (!lost) {
      if (this.vao) this.gl.deleteVertexArray(this.vao);
      if (this.buffer) this.gl.deleteBuffer(this.buffer);
    }
    this.charge?.release();
    this.vao = this.buffer = this.charge = undefined;
    this.none();
  }
}
