/**
 * The replay core of the WebGL2 vector rasterizers (design: web/out/vector-gpu-2026-11-12/DESIGN.md section 2): the
 * ops of a recorded display list (displayList.ts) drawn into the framebuffer in force, in order.
 * - Fills: paths whose rings neither cross nor touch are triangulated once at preparation (tessellate.ts fillMesh) and
 *   painted as plain triangles inside the clip. Other paths, and destination-in, stay stencil-then-cover: triangle fans
 *   write the winding into the stencil (INVERT for evenodd, INCR/DECR_WRAP for nonzero), a cover quad over the bounds
 *   paints where the stencil says inside and resets it. Clips write the winding of either kind of geometry.
 * - Strokes: segment, disc and join instances extruded in the vertex shader; a translucent stroke draws once per
 *   path through the stencil; sub-pixel strokes are modulated hairlines.
 * - Clips: bit 7 of the stencil holds the current clip chain.
 * - Composites: premultiplied source-over, destination-out, destination-in, multiply in two passes.
 *
 * Two subclasses own a context each and differ only in what this class leaves to them: tileRasterizer.ts (a private
 * canvas: exact tiles, captures, the 3D drape) and liveRasterizer.ts (the live compositor's context).
 */
import { GpuRasterError, IDENTITY, SPRITE_STRIDE, type ClipNode, type Composite, type DisplayList, type DrawOp, type FillOp, type FillRule, type Mat, type Paint, type RecordedPath, type SpriteOp, type Stripe, type StrokeOp, type ReplayStats } from './contract';
import { addRanges, rangeTrees, rangesOverlap, strokeRunTree, visibleRanges, visibleStrokeRuns, type DrawRange, type StrokeRun } from './drawRanges';
import { CONTOUR_STRIDE, DISC_STRIDE, JOIN_STRIDE, SEGMENT_STRIDE } from './tessellate';
import { compose, intersect, inverse, overlaps, scale, transformedBox, union, type Box } from './transforms';
import { visibleOps } from './opIndex';
import { GpuResources, strokeKey, type GeometryData, type Slice, type StrokeSlices, type ToleranceRule, type VectorCommands } from './resources';
import { Program } from './program';
import type { ProgramKind } from './shaders';

const emptyStats = (): ReplayStats => ({ drawCalls: 0, triangles: 0, ms: 0, clips: 0, ops: 0, synced: false });

interface FillRun {
  kind: 'solid' | 'winding' | 'compact';
  box: Box;
  ranges: DrawRange[];
}
const FILL_ATTRIBUTES = [2],
  SEGMENT_ATTRIBUTES = [4, 2],
  DISC_ATTRIBUTES = [4],
  JOIN_ATTRIBUTES = [4, 4],
  SPRITE_ATTRIBUTES = [4, 4, 4, 3];

/**
 * A stripe seen from the device pixels of `m` (user -> device): across = gx X + gy Y + k in user units, k reduced modulo
 * the period in double precision (world coordinates far from the origin keep their phase in float32), and the pixel
 * footprint |g| in user units. Null when `m` cannot be inverted or the period is not positive.
 */
export function stripeOfDevice(s: Stripe, m: Mat): readonly [gx: number, gy: number, k: number, footprint: number] | null {
  const inv = inverse(m);
  if (!inv || !(s.period > 0)) return null;
  const gx = s.nx * inv[0] + s.ny * inv[1],
    gy = s.nx * inv[2] + s.ny * inv[3],
    k = s.nx * inv[4] + s.ny * inv[5] - s.offset;
  return [gx, gy, k - Math.floor(k / s.period) * s.period, Math.max(1e-9, Math.hypot(gx, gy))];
}

/** How one stroke op draws under `m`: its device width, whether it is a modulated hairline, its alpha, and whether it
 * paints its instances directly (opaque, or accumulating hairlines) instead of through a draw-once coverage stencil.
 * Null when it draws nothing at this scale. */
function strokeShape(op: StrokeOp, m: Mat, dpr: number): { width: number; hair: boolean; deviceWidth: number; alpha: number; direct: boolean } | null {
  const s = scale(m),
    width = op.widthAt ? op.widthAt(s / dpr) * dpr : op.width * s;
  if (!(width > 0) || !(s > 0)) return null;
  if (op.contourLine) return { width, hair: false, deviceWidth: width, alpha: op.alpha, direct: true };
  // Sub-pixel strokes follow Skia's modulated hairlines (Chrome's Canvas): 1 px wide, alpha x width, every segment
  // blended on its own, so dense parallel lines (field strips) accumulate instead of drawing once per path. A shared
  // coverage (a road or river network split into spatial paths) is one line: its segments meet without beads.
  const hair = width < 1 && (op.composite === 'source-over' || op.composite === 'destination-out');
  const alpha = op.alpha * Math.min(1, width) * (op.opacityAt?.(s / dpr) ?? 1);
  if ((alpha <= 0 || (op.paint.kind === 'color' && op.paint.rgba[3] <= 0)) && op.composite !== 'destination-in') return null;
  const direct = (hair && !op.sharedCoverage) || (op.composite === 'source-over' && op.paint.kind === 'color' && op.paint.rgba[3] === 1 && alpha === 1 && op.dash.length === 0);
  return { width, hair, deviceWidth: hair ? 1 : Math.max(1, width), alpha, direct };
}

/** Paints that cover the same samples identically: consecutive shared coverages of one paint can be painted once. */
const strokePad = (op: StrokeOp, deviceWidth: number): number => (op.contourLine ? deviceWidth + 2 : (deviceWidth * Math.max(op.cap === 'square' ? Math.SQRT2 : 1, op.join === 'miter' ? op.miterLimit : 1)) / 2 + 1);

function sameCoverPaint(a: Paint, b: Paint): boolean {
  if (a === b) return true;
  if (a.kind === 'pattern' || b.kind === 'pattern') return a.kind === 'pattern' && b.kind === 'pattern' && a.source === b.source && a.repeat === b.repeat && a.smoothing === b.smoothing && a.transform.every((v, i) => v === b.transform[i]);
  if (a.kind !== b.kind || (a.kind === 'stripes' && b.kind === 'stripes' && a.stripe !== b.stripe)) return false;
  return a.slot || b.slot ? a.slot === b.slot : a.rgba.every((v, i) => v === b.rgba[i]);
}

/** Debug probe around each replayed op (live/compositor.ts `&gpu=ops`): GPU time per op kind. */
export const replayOpProbe: { tagList?(list: DisplayList): void; begin?(op: DisplayList['ops'][number]): void; end?(): void } = {};

export abstract class ListReplayer {
  protected resources: GpuResources;
  protected programs = new Map<ProgramKind, Program>();
  protected vao: WebGLVertexArrayObject | null = null;
  protected disposed = false;
  protected width = 1;
  protected height = 1;
  protected stats: ReplayStats = emptyStats();
  /** Triangles of the last live replay by what drew them: fill and clip fans, stroke instances, sprites
   * (the rest of `stats.triangles` is cover quads); `solid`: fill triangles painted without the stencil. Tells which ops carry a heavy frame. */
  protected tally = { fan: 0, solid: 0, stroke: 0, sprite: 0, late: 0 };
  /** The program in use and scratch arrays for uniforms: no allocation and no redundant program switch per draw. */
  protected bound: Program | null = null;
  protected multiplyGroup = false;
  private stencilEnabled = true;
  private lastBlend?: Composite;
  private lastBlendPass = 0;
  private layoutVao?: WebGLVertexArrayObject | null;
  private layoutBuffer?: WebGLBuffer;
  private layoutOffset = -1;
  private layoutSizes: readonly number[] = [];
  private readonly divisors = [0, 0, 0, 0];
  private mat3Scratch = new Float32Array(9);
  private dashScratch = new Float32Array(16);
  private readonly multiDraw: WEBGL_multi_draw | null;
  private readonly firstVertex = new Int32Array(256);
  private readonly vertexCount = new Int32Array(256);
  private clipBox: Box = [0, 0, 1, 1];
  private currentClip: ClipNode | null | undefined;
  /** Every stencil sample outside this box is 0 (outside the clip, zero winding); undefined when unknown (a new part).
   * A clip rebuilt from the root then rewrites only this box and its own, not the whole target: one full-target
   * stencil clear and cover per clip change cost ~10 ms per frame for 1200 clipped symbol ops at 2880×1620. */
  private stencilBox: Box | undefined;
  /** The last clip asked about by `clipShown`, and the answer, under the current `post`. */
  private shownClip: ClipNode | undefined;
  private shownClipVisible = false;
  private post: Mat = IDENTITY;
  /** Batch breaks per path list (see fills and strokes). */
  private fillRuns = new WeakMap<readonly RecordedPath[], Uint8Array>();
  private preparedFills = new WeakMap<FillOp, { revision: number; box: Box; stencil: boolean; runs: FillRun[]; singlePass?: FillRun[] }>();
  private preparedRanges = new WeakMap<DrawOp, { revision: number; box: Box; ranges: DrawRange[][]; strokes?: StrokeRun; singleSegments: boolean }>();
  /** One ambiguous path keeps its winding pass. Its neighbours retain their direct triangles and every run can be culled. */
  private prepareFillRanges(op: FillOp): void {
    const runs: FillRun[] = [],
      bounds: Box[] = [];
    let box: Box = [Infinity, Infinity, -Infinity, -Infinity],
      stencil = false;
    for (const path of op.paths) {
      const entry = this.resources.geometry(path, op.transform),
        slice = this.resources.fanOf(entry, op.rule);
      if (!slice) continue;
      const b = path.bounds(),
        kind = entry.solid ? 'solid' : entry.compact ? 'compact' : 'winding';
      const disjoint = kind !== 'solid' || op.composite === 'multiply';
      let run = runs[runs.length - 1];
      // Bound the overlap checks for a map-wide operation. Splitting a disjoint run preserves its paint order.
      if (!run || run.kind !== kind || (disjoint && overlaps(run.box, b) && (bounds.length >= 256 || bounds.some(other => overlaps(other, b))))) {
        run = { kind, box: b, ranges: [] };
        runs.push(run);
        bounds.length = 0;
      }
      if (disjoint) bounds.push(b);
      if (kind !== 'solid') stencil = true;
      box = union(box, b);
      run.box = union(run.box, b);
      addRanges(run.ranges, slice, b);
    }
    for (const run of runs) run.ranges = rangeTrees(run.ranges);
    let singlePass: FillRun[] | undefined;
    if (op.composite === 'multiply' && runs.some((run, i) => run.kind === 'solid' && runs[i - 1]?.kind === 'solid')) {
      singlePass = [];
      for (let i = 0; i < runs.length; i++) {
        const first = runs[i];
        if (first.kind !== 'solid' || runs[i + 1]?.kind !== 'solid') {
          singlePass.push(first);
          continue;
        }
        let bounds = first.box;
        const ranges = first.ranges.slice();
        while (runs[i + 1]?.kind === 'solid') {
          const next = runs[++i];
          bounds = union(bounds, next.box);
          for (const range of next.ranges) ranges.push(range);
        }
        singlePass.push({ kind: 'solid', box: bounds, ranges: rangeTrees(ranges) });
      }
    }
    this.preparedFills.set(op, { revision: this.resources.geometryRevision, box, stencil, runs, singlePass });
  }
  /** Compile visible draw ranges while the worker result is resident, before publishing a display list. */
  protected prepareRanges(op: DrawOp): void {
    if (op.type !== 'stroke' && op.type !== 'fill') return;
    if (op.composite === 'destination-in') return;
    if (op.type === 'fill') return this.prepareFillRanges(op);
    const ranges: DrawRange[][] = [[], [], []];
    let box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    const alwaysDirect = op.contourLine || (op.composite === 'source-over' && op.paint.kind === 'color' && op.paint.rgba[3] === 1 && op.alpha === 1 && !op.opacityAt && !op.dash.length && !op.paint.slot);
    const independent = !alwaysDirect && !op.sharedCoverage && !op.clip && op.paths.length > 1 && (op.composite === 'source-over' || op.composite === 'destination-out');
    const leaves: StrokeRun[] = [];
    let singleSegments = !op.sharedCoverage && op.composite === 'source-over';
    const key = strokeKey(op);
    for (const path of op.paths) {
      const entry = this.resources.geometry(path, op.transform),
        bounds = path.bounds();
      box = union(box, bounds);
      const slices = this.resources.strokeSlices(entry, op, key);
      if ((slices[0] && slices[0].floats > SEGMENT_STRIDE) || slices[1] || slices[2]) singleSegments = false;
      const pathRanges = independent ? ([[], [], []] as DrawRange[][]) : ranges;
      for (let k = 0; k < slices.length; k++) addRanges(pathRanges[k], slices[k], bounds);
      if (independent) leaves.push({ box: bounds, gap: Infinity, ranges: pathRanges.map(rangeTrees) });
    }
    const strokes = strokeRunTree(leaves);
    this.preparedRanges.set(op, { revision: this.resources.geometryRevision, box, ranges: strokes?.ranges ?? ranges.map(rangeTrees), strokes, singleSegments });
  }
  private userClip(m: Mat, pad: number, b = this.clipBox): Box {
    if (m[1] === 0 && m[2] === 0 && m[0] > 0 && m[3] > 0) return [(b[0] - pad - m[4]) / m[0], (b[1] - pad - m[5]) / m[3], (b[2] + pad - m[4]) / m[0], (b[3] + pad - m[5]) / m[3]];
    const inv = inverse(m);
    return inv ? transformedBox([b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad], inv) : [-Infinity, -Infinity, Infinity, Infinity];
  }
  /** The cover of a draw-once stroke coverage still open: the next ops of the same paint add their instances to the
   * same stencil, so a road class drawn as several ops (one per width or layer) is painted once at junctions. */
  private heldCover: { box: Box; m: Mat; paint: Paint; alpha: number; composite: Composite } | undefined;
  /** The op being replayed continues into the next one's coverage (`continuesCoverage`). */
  private holdCover = false;
  /** Union of the path bounds of an op (path coordinates): a whole-world list skips its off-target ops at once. */
  private opBounds = new WeakMap<readonly RecordedPath[], Box>();

  constructor(
    protected gl: WebGL2RenderingContext,
    tolerance: ToleranceRule,
    commands?: VectorCommands,
  ) {
    this.resources = new GpuResources(gl, tolerance, commands);
    this.multiDraw = gl.getExtension('WEBGL_multi_draw');
  }

  get lost(): boolean {
    return this.disposed || this.gl.isContextLost();
  }
  bytes(): number {
    return this.resources.bytes();
  }
  lastStats(): ReplayStats {
    return { ...this.stats };
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.bound = null;
    this.resources.dispose();
    for (const p of this.programs.values()) p.dispose();
    this.programs.clear();
    this.gl.deleteVertexArray(this.vao);
    this.vao = null;
  }

  /** State of the context this instance does not own that the winding stencil depends on (reset in `setup`). */
  protected abstract resetForeignState(): void;

  protected program(kind: ProgramKind): Program {
    let p = this.programs.get(kind);
    if (!p) {
      p = Program.link(this.gl, kind);
      this.programs.set(kind, p);
      this.resources.noteLate();
    }
    // A started program used before `warm` said it was ready (it should not be): wait for it here.
    else if (!p.ready) {
      p.settle(null);
      this.resources.noteLate();
    }
    // `bound` is forgotten at the start of every replay (another user of the context may have switched programs).
    if (this.bound !== p) {
      this.gl.useProgram(p.handle);
      this.bound = p;
    }
    if (p.viewW !== this.width || p.viewH !== this.height) {
      this.gl.uniform2f(p.u('uViewport'), this.width, this.height);
      p.viewW = this.width;
      p.viewH = this.height;
    }
    return p;
  }
  /** `m` as a column-major 3x3 in a scratch array (uniformMatrix3fv copies it at once). */
  protected mat3(m: Mat): Float32Array {
    const a = this.mat3Scratch;
    a[0] = m[0];
    a[1] = m[1];
    a[2] = 0;
    a[3] = m[2];
    a[4] = m[3];
    a[5] = 0;
    a[6] = m[4];
    a[7] = m[5];
    a[8] = 1;
    return a;
  }
  private matrices(p: Program, m: Mat): void {
    if (p.matrix && p.matrix.every((value, i) => value === m[i])) return;
    p.matrix = m;
    const forward = p.u('uMatrix'),
      backward = p.u('uInverse');
    if (forward) this.gl.uniformMatrix3fv(forward, false, this.mat3(m));
    if (backward) this.gl.uniformMatrix3fv(backward, false, this.mat3(inverse(m) ?? IDENTITY));
  }
  private ink(p: Program, rgba: ArrayLike<number>, opacity: number): void {
    const alpha = rgba[3] * opacity;
    this.gl.uniform4f(p.u('uInk'), rgba[0] * alpha, rgba[1] * alpha, rgba[2] * alpha, alpha);
  }
  private fillProgram(m: Mat, paint: Paint, alpha: number): void {
    const p = this.program(paint.kind === 'color' ? 'inkFill' : 'solid');
    this.matrices(p, m);
    if (paint.kind === 'color') this.ink(p, paint.rgba, alpha);
    else this.paint(p, paint, alpha, m);
  }
  private paint(p: Program, paint: Paint, alpha: number, m: Mat): void {
    const gl = this.gl;
    gl.uniform1f(p.u('uAlpha'), alpha);
    gl.uniform1i(p.u('uPattern'), paint.kind === 'pattern' ? 1 : paint.kind === 'stripes' ? 2 : 0);
    if (paint.kind !== 'pattern') {
      const c = paint.rgba;
      gl.uniform4f(p.u('uColor'), c[0], c[1], c[2], c[3]);
      if (paint.kind === 'stripes') this.stripe(p, paint.stripe, m);
      return;
    }
    const inv = inverse(paint.transform);
    if (!inv) {
      gl.uniform1i(p.u('uPattern'), 0);
      gl.uniform4f(p.u('uColor'), 0, 0, 0, 0);
      return;
    }
    const rx = paint.repeat === 'repeat' || paint.repeat === 'repeat-x',
      ry = paint.repeat === 'repeat' || paint.repeat === 'repeat-y';
    const t = this.resources.texture(paint.source, paint.smoothing, rx, ry);
    if (!t) {
      gl.uniform1i(p.u('uPattern'), 0);
      gl.uniform4f(p.u('uColor'), 0, 0, 0, 0);
      return;
    }
    gl.uniform1i(p.u('uImage'), 0);
    gl.uniform2f(p.u('uImageSize'), t.width, t.height);
    gl.uniform2i(p.u('uRepeat'), rx ? 1 : 0, ry ? 1 : 0);
    gl.uniformMatrix3fv(p.u('uPatternInverse'), false, this.mat3(inv));
  }
  /** Two uniforms per stripe op (stripeOfDevice), nothing uploaded per frame; a degenerate stripe covers nothing. */
  private stripe(p: Program, s: Stripe, m: Mat): void {
    const gl = this.gl,
      d = stripeOfDevice(s, m);
    gl.uniform4f(p.u('uStripe'), d ? d[0] : 0, d ? d[1] : 0, d ? s.period : 1, d ? d[2] : 0.5);
    gl.uniform2f(p.u('uStripeLine'), d ? s.width / 2 : 0, d ? d[3] : 1);
  }
  private attributes(buffer: WebGLBuffer, start: number, stride: number, sizes: readonly number[]): void {
    const gl = this.gl;
    if (this.layoutVao !== this.vao) {
      this.layoutVao = this.vao;
      this.layoutSizes = [];
      this.layoutBuffer = undefined;
      this.divisors.fill(0);
    }
    if (this.layoutBuffer === buffer && this.layoutOffset === start && this.layoutSizes === sizes) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let offset = start;
    const divisor = sizes === FILL_ATTRIBUTES ? 0 : 1;
    for (let i = 0; i < sizes.length; i++) {
      if (i >= this.layoutSizes.length) gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, sizes[i], gl.FLOAT, false, stride * 4, offset);
      if (this.divisors[i] !== divisor) {
        gl.vertexAttribDivisor(i, divisor);
        this.divisors[i] = divisor;
      }
      offset += sizes[i] * 4;
    }
    for (let i = sizes.length; i < this.layoutSizes.length; i++) gl.disableVertexAttribArray(i);
    this.layoutBuffer = buffer;
    this.layoutOffset = start;
    this.layoutSizes = sizes;
  }
  private quad(box: Box, p: Program): void {
    const x0 = Math.max(0, Math.floor(box[0])),
      y0 = Math.max(0, Math.floor(box[1])),
      x1 = Math.min(this.width, Math.ceil(box[2])),
      y1 = Math.min(this.height, Math.ceil(box[3]));
    if (!(x1 > x0 && y1 > y0)) return;
    this.gl.uniform1i(p.u('uRectMode'), 0);
    this.gl.uniform4f(p.u('uBox'), x0, y0, x1, y1);
    this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4);
    this.stats.drawCalls++;
    this.stats.triangles += 2;
  }
  private get viewport(): Box {
    return [0, 0, this.width, this.height];
  }
  private reset(box: Box): void {
    const gl = this.gl,
      p = this.program('clear');
    gl.colorMask(false, false, false, false);
    gl.stencilMask(0x7f);
    gl.stencilFunc(gl.ALWAYS, 0, 0xff);
    gl.stencilOp(gl.ZERO, gl.ZERO, gl.ZERO);
    this.quad(box, p);
    gl.colorMask(true, true, true, true);
  }
  private windingState(rule: FillRule): void {
    const gl = this.gl;
    gl.colorMask(false, false, false, false);
    gl.stencilFunc(gl.EQUAL, 0x80, 0x80);
    gl.stencilMask(rule === 'evenodd' ? 1 : 0x7f);
    if (rule === 'evenodd') gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
    else {
      gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.INCR_WRAP);
      gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.DECR_WRAP);
    }
  }
  private fan(entry: GeometryData, m: Mat, rule: FillRule): void {
    const slice = this.resources.fanOf(entry, rule);
    if (!slice) return;
    this.fanSlice(slice, m, slice.floats);
  }
  private fanSlice(slice: Slice, m: Mat, floats: number, kind: 'fan' | 'solid' = 'fan', offset = slice.offset): void {
    const gl = this.gl,
      base = offset % 8;
    if (kind === 'fan') this.matrices(this.program('fan'), m);
    this.fillAttributes(slice.page.buffer, base);
    gl.drawArrays(gl.TRIANGLES, (offset - base) / 8, floats / 2);
    this.stats.drawCalls++;
    this.stats.triangles += floats / 6;
    this.tally[kind] += floats / 6;
  }
  private fillAttributes(buffer: WebGLBuffer, offset: number): void {
    this.attributes(buffer, offset, 2, FILL_ATTRIBUTES);
  }
  private clip(node: ClipNode | null): void {
    if (node === this.currentClip) return;
    const gl = this.gl,
      chain: ClipNode[] = [];
    this.stats.clips++;
    if (node && !node.parent) {
      const m = compose(this.post, node.transform);
      const entry = this.resources.geometry(node.path, m, node.transform);
      const slice = this.resources.fanOf(entry, node.rule);
      if (slice && entry.solid) {
        gl.stencilMask(0xff);
        gl.clearStencil(0);
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.colorMask(false, false, false, false);
        gl.stencilFunc(gl.ALWAYS, 0x80, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        this.fanSlice(slice, m, slice.floats);
        gl.colorMask(true, true, true, true);
        this.currentClip = node;
        this.stencilBox = this.clipBox = intersect(transformedBox(node.path.bounds(), m, 1), this.viewport);
        return;
      }
    }
    // A clip pushed on the current one (save, clip) intersects in place; anything else rebuilds from the root.
    if (node && this.currentClip !== undefined && node.parent === this.currentClip) chain.push(node);
    else if (!node) {
      gl.stencilMask(0xff);
      gl.clearStencil(0x80);
      gl.clear(gl.STENCIL_BUFFER_BIT);
      this.clipBox = this.stencilBox = this.viewport;
    } else {
      for (let n: ClipNode | null = node; n; n = n.parent) chain.push(n);
      chain.reverse();
      // Bit 7 (inside) only within the outermost path's box: zero what the previous clip left, then mark that box.
      const root = chain[0],
        first = intersect(transformedBox(root.path.bounds(), compose(this.post, root.transform), 1), this.viewport);
      const left = this.stencilBox ?? this.viewport;
      if (!(left[0] >= first[0] && left[1] >= first[1] && left[2] <= first[2] && left[3] <= first[3])) this.stencilFill(left, 0);
      this.stencilFill(first, 0x80);
      this.clipBox = this.stencilBox = first;
    }
    for (const n of chain) {
      const m = compose(this.post, n.transform),
        pathBox = intersect(transformedBox(n.path.bounds(), m, 1), this.viewport);
      this.windingState(n.rule);
      this.fan(this.resources.geometry(n.path, m, n.transform), m, n.rule);
      const p = this.program('clear');
      // Compare against the old clip and zero winding; REPLACE uses the same reference 0x80,
      // so ZERO (equivalent to REPLACE ref 0) clears just bit 7 on matching samples. Bit 7 is only set inside clipBox.
      gl.stencilFunc(gl.EQUAL, 0x80, n.rule === 'evenodd' ? 0x81 : 0xff);
      gl.stencilMask(0x80);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.ZERO);
      this.quad(this.clipBox, p);
      // Winding was only written inside the old clip and the path bounds.
      this.reset(intersect(pathBox, this.clipBox));
      this.clipBox = intersect(this.clipBox, pathBox);
    }
    // Bit 7 is now set only inside the clip box, and winding is only ever written where it is set: the next rebuild
    // zeroes no more than that box.
    if (node) this.stencilBox = this.clipBox;
    gl.colorMask(true, true, true, true);
    this.currentClip = node;
  }
  /** Sets every stencil sample of `box` (within the scissor in force) to `value`. */
  private stencilFill(box: Box, value: number): void {
    const gl = this.gl;
    gl.stencilMask(0xff);
    if (box[0] <= 0 && box[1] <= 0 && box[2] >= this.width && box[3] >= this.height) {
      gl.clearStencil(value);
      gl.clear(gl.STENCIL_BUFFER_BIT);
      gl.clearStencil(0x80);
      return;
    }
    const p = this.program('clear');
    gl.colorMask(false, false, false, false);
    gl.stencilFunc(gl.ALWAYS, value, 0xff);
    gl.stencilOp(gl.REPLACE, gl.REPLACE, gl.REPLACE);
    this.quad(box, p);
    gl.colorMask(true, true, true, true);
  }
  /** False when the clip leaves nothing of the target: its ops draw nothing, and need no stencil. */
  private clipShown(node: ClipNode): boolean {
    if (node === this.shownClip) return this.shownClipVisible;
    let box = this.viewport;
    for (let n: ClipNode | null = node; n && box[2] > box[0] && box[3] > box[1]; n = n.parent) box = intersect(box, transformedBox(n.path.bounds(), compose(this.post, n.transform), 1));
    this.shownClip = node;
    return (this.shownClipVisible = box[2] > box[0] && box[3] > box[1]);
  }
  private blend(composite: Composite, pass = 0): void {
    if (this.lastBlend === composite && this.lastBlendPass === pass) return;
    this.lastBlend = composite;
    this.lastBlendPass = pass;
    const gl = this.gl;
    if (composite === 'multiply') {
      if (this.multiplyGroup) gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      else if (!pass) gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      else gl.blendFuncSeparate(gl.ONE_MINUS_DST_ALPHA, gl.ONE, gl.ONE_MINUS_DST_ALPHA, gl.ONE);
    } else if (composite === 'destination-out') gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    else if (composite === 'destination-in') gl.blendFunc(gl.ZERO, gl.SRC_ALPHA);
    else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  /** Cover a retained coverage stencil; both multiply passes see precisely the same samples. */
  private cover(box: Box, m: Mat, paint: Paint, alpha: number, composite: Composite, rule: FillRule | 'stroke'): void {
    const gl = this.gl,
      p = this.program('cover');
    this.matrices(p, m);
    this.paint(p, paint, alpha, m);
    gl.colorMask(true, true, true, true);
    gl.stencilMask(0);
    if (rule === 'stroke') gl.stencilFunc(gl.EQUAL, 0x81, 0xff);
    else gl.stencilFunc(gl.LESS, 0x80, rule === 'evenodd' ? 0x81 : 0xff);
    const finish = (): void => {
      gl.stencilMask(0x7f);
      gl.stencilOp(gl.ZERO, gl.ZERO, gl.ZERO);
    };
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    if ((composite !== 'multiply' || this.multiplyGroup) && composite !== 'destination-in') finish();
    this.blend(composite);
    this.quad(box, p);
    if (composite === 'multiply' && !this.multiplyGroup) {
      finish();
      this.blend(composite, 1);
      this.quad(box, p);
    }
    if (composite === 'destination-in') {
      // Canvas destination-in also clears the clipped destination outside source coverage.
      const clear = this.program('clear');
      gl.stencilFunc(gl.EQUAL, 0x80, rule === 'evenodd' ? 0x81 : 0xff);
      gl.blendFunc(gl.ZERO, gl.ZERO);
      this.lastBlend = undefined;
      this.quad(this.viewport, clear);
      this.reset(box);
    }
  }
  /** Plain triangles of solid fills (resources fillMesh): painted in place inside the clip, no winding, no cover.
   * Triangles of one path never overlap and paths stay in order, so source-over and destination-out match Canvas fills
   * path after path; the two multiply passes see each sample once because a run holds no overlapping paths. */
  private solid(slices: readonly Slice[], m: Mat, paint: Paint, alpha: number, composite: Composite, ranges?: readonly DrawRange[], view?: Box): void {
    const gl = this.gl;
    this.fillProgram(m, paint, alpha);
    gl.colorMask(true, true, true, true);
    if (this.stencilEnabled) {
      gl.stencilMask(0);
      gl.stencilFunc(gl.EQUAL, 0x80, 0x80);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    }
    for (let pass = 0; pass < (composite === 'multiply' && !this.multiplyGroup ? 2 : 1); pass++) {
      this.blend(composite, pass);
      if (ranges && view) this.triangleRanges(ranges, view, 'solid');
      else this.slices(slices, m, 'solid');
    }
  }
  /** Fragments on the edge of the view share one binding and one submission per arena page. */
  private triangleRanges(ranges: readonly DrawRange[], view: Box, kind: 'solid' | 'fan'): void {
    const gl = this.gl;
    let buffer: WebGLBuffer | undefined,
      alignment = 0,
      count = 0;
    const flush = (): void => {
      if (!count) return;
      if (this.multiDraw && count > 1) {
        this.multiDraw.multiDrawArraysWEBGL(gl.TRIANGLES, this.firstVertex, 0, this.vertexCount, 0, count);
        this.stats.drawCalls++;
      } else {
        for (let i = 0; i < count; i++) gl.drawArrays(gl.TRIANGLES, this.firstVertex[i], this.vertexCount[i]);
        this.stats.drawCalls += count;
      }
      count = 0;
    };
    visibleRanges(ranges, view, (slice, offset, floats) => {
      const base = offset % 8;
      if (buffer !== slice.page.buffer || base !== alignment) {
        flush();
        buffer = slice.page.buffer;
        alignment = base;
        this.fillAttributes(buffer, alignment);
      }
      this.firstVertex[count] = (offset - alignment) / 8;
      this.vertexCount[count++] = floats / 2;
      this.stats.triangles += floats / 6;
      this.tally[kind] += floats / 6;
      if (count === this.firstVertex.length) flush();
    });
    flush();
  }
  /** The cover of a stencil run drawn with its own winding triangles (source-over and destination-out only). */
  private coverTriangles(slices: readonly Slice[], m: Mat, paint: Paint, alpha: number, composite: Composite, rule: FillRule, ranges?: readonly DrawRange[], view?: Box): void {
    const gl = this.gl;
    this.fillProgram(m, paint, alpha);
    gl.colorMask(true, true, true, true);
    gl.stencilFunc(gl.LESS, 0x80, rule === 'evenodd' ? 0x81 : 0xff);
    gl.stencilMask(0x7f);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.ZERO);
    this.blend(composite);
    if (ranges && view) this.triangleRanges(ranges, view, 'solid');
    else this.slices(slices, m, 'solid');
  }
  private drawFillRuns(runs: readonly FillRun[], op: FillOp, m: Mat): void {
    const view = this.userClip(m, 1);
    for (const run of runs) {
      if (!overlaps(run.box, view)) continue;
      if (run.kind === 'solid') {
        this.solid([], m, op.paint, op.alpha, op.composite, run.ranges, view);
        continue;
      }
      this.windingState(op.rule);
      this.matrices(this.program('fan'), m);
      this.triangleRanges(run.ranges, view, 'fan');
      if (run.kind === 'compact' && (op.composite === 'source-over' || op.composite === 'destination-out' || (op.composite === 'multiply' && this.multiplyGroup))) this.coverTriangles([], m, op.paint, op.alpha, op.composite, op.rule, run.ranges, view);
      else this.cover(intersect(transformedBox(run.box, m, 1), this.clipBox), m, op.paint, op.alpha, op.composite, op.rule);
    }
  }
  /** One draw per run of contiguous arena slices. */
  private slices(slices: readonly Slice[], m: Mat, kind: 'fan' | 'solid'): void {
    let first: Slice | null = null,
      floats = 0;
    for (const slice of slices) {
      if (first && (first.page !== slice.page || first.offset + floats * 4 !== slice.offset)) {
        this.fanSlice(first, m, floats, kind);
        first = null;
        floats = 0;
      }
      first ??= slice;
      floats += slice.floats;
    }
    if (first) this.fanSlice(first, m, floats, kind);
  }
  /** False when no path of the op reaches the clip box (padded by `pad` device pixels). */
  private reaches(paths: readonly RecordedPath[], m: Mat, pad: number): boolean {
    let bounds = this.opBounds.get(paths);
    if (!bounds) {
      bounds = [Infinity, Infinity, -Infinity, -Infinity];
      for (const path of paths) bounds = union(bounds, path.bounds());
      this.opBounds.set(paths, bounds);
    }
    return bounds[2] >= bounds[0] && overlaps(transformedBox(bounds, m, pad), this.clipBox);
  }
  private fills(paths: readonly RecordedPath[], rule: FillRule, m: Mat, paint: Paint, alpha: number, composite: Composite, recorded: Mat): void {
    // Run breaks of every path are known after the first replay: an off-target op is then skipped whole.
    if (composite !== 'destination-in' && this.fillRuns.has(paths) && !this.reaches(paths, m, 1)) return;
    const pinned = this.resources.pinned,
      held: GeometryData[] = [];
    // destination-in clears the clip outside its source: it keeps the stencil cover (`cover`).
    const direct = composite !== 'destination-in';
    let pending: Slice[] = [],
      count = 0,
      solidRun = false,
      compactRun = true,
      boxes: Box[] = [],
      box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    const flush = (): void => {
      if (count) {
        if (solidRun) this.solid(pending, m, paint, alpha, composite);
        else {
          this.windingState(rule);
          this.slices(pending, m, 'fan');
          // Winding triangles inside their rings cover less than the bounding box (a river network's box is the whole
          // view): the first fragment of a sample paints it and zeroes its winding, so overlaps paint once. Multiply
          // paints twice per sample and destination-in clears outside: they keep the box.
          if (compactRun && (composite === 'source-over' || composite === 'destination-out')) this.coverTriangles(pending, m, paint, alpha, composite, rule);
          else this.cover(box, m, paint, alpha, composite, rule);
        }
      }
      for (const entry of held) pinned.delete(entry);
      held.length = 0;
      pending = [];
      count = 0;
      compactRun = true;
      box = [Infinity, Infinity, -Infinity, -Infinity];
    };
    // Run breaks depend only on which bounds overlap, invariant under the view (scale and translation): computed once per
    // op. A stencil run holds no overlapping paths (one winding per sample); solid runs also flush where the kind changes.
    const known = this.fillRuns.get(paths),
      breaks = known ?? new Uint8Array(paths.length);
    try {
      for (let i = 0; i < paths.length; i++) {
        const b = transformedBox(paths[i].bounds(), m, 1);
        // destination-in affects the whole clip per path, even for disjoint or empty paths.
        if (!known && boxes.length && (composite === 'destination-in' || boxes.some(other => overlaps(other, paths[i].bounds())))) breaks[i] = 1;
        if (breaks[i]) {
          flush();
          boxes = [];
        }
        if (!known) boxes.push(paths[i].bounds());
        if (known && direct && !overlaps(b, this.clipBox)) continue;
        const entry = this.resources.geometry(paths[i], m, recorded),
          slice = this.resources.fanOf(entry, rule),
          solid = direct && slice !== null && entry.solid !== undefined;
        if (!slice && direct) continue;
        if (count && solid !== solidRun) flush();
        solidRun = solid;
        count++;
        box = union(box, b);
        if (!slice) continue;
        if (!entry.compact) compactRun = false;
        pinned.add(entry);
        held.push(entry);
        pending.push(slice);
      }
      if (!known) this.fillRuns.set(paths, breaks);
      flush();
    } finally {
      for (const entry of held) pinned.delete(entry);
    }
  }
  private strokeInstances(meshes: readonly StrokeSlices[], op: StrokeOp, m: Mat, alpha: number, deviceWidth: number, pad: number, hair: boolean, ranges?: DrawRange[][]): void {
    const gl = this.gl,
      plainInk = op.paint.kind === 'color' && !op.dash.length,
      p = this.program(plainInk ? 'inkStroke' : op.dash.length ? 'stroke' : 'undashedStroke');
    this.matrices(p, m);
    if (plainInk) this.ink(p, op.paint.rgba, alpha);
    else this.paint(p, op.paint, alpha, m);
    gl.uniform1f(p.u('uWidth'), deviceWidth);
    gl.uniform1f(p.u('uMiterLimit'), op.miterLimit);
    gl.uniform1i(p.u('uCap'), hair || op.cap === 'butt' ? 0 : op.cap === 'round' ? 1 : 2);
    if (op.dash.length > 16) throw new GpuRasterError('GPU strokes support at most sixteen dash entries');
    if (op.dash.length) {
      const dash = this.dashScratch;
      let total = 0;
      for (let i = 0; i < op.dash.length; i++) total += dash[i] = op.dash[i];
      if (total > 0) gl.uniform1fv(p.u('uDash[0]'), dash);
      gl.uniform1i(p.u('uDashCount'), total > 0 ? op.dash.length : 0);
      gl.uniform1f(p.u('uDashTotal'), total);
      gl.uniform1f(p.u('uDashOffset'), op.dashOffset);
    }
    const view = ranges && this.userClip(m, pad);
    // One instanced draw per run of contiguous arena slices (consecutive uploads usually are).
    const draw = (kind: 0 | 1 | 2, stride: number, sizes: readonly number[]): void => {
      let buffer: WebGLBuffer | undefined,
        first = 0,
        count = 0;
      const emit = (): void => {
        if (!buffer || !count) return;
        this.attributes(buffer, first, stride, sizes);
        gl.uniform1i(p.u('uKind'), op.contourLine ? 3 : kind === 0 && !op.dash.length && hair && !op.sharedCoverage ? 4 : kind);
        gl.drawArraysInstanced(kind === 2 ? gl.TRIANGLES : gl.TRIANGLE_STRIP, 0, kind === 2 ? 6 : 4, count);
        this.stats.drawCalls++;
        this.stats.triangles += count * 2;
        this.tally.stroke += count * 2;
        count = 0;
      };
      const append = (next: WebGLBuffer, offset: number, floats: number): void => {
        if (!count || buffer !== next || first + count * stride * 4 !== offset) {
          emit();
          buffer = next;
          first = offset;
        }
        count += floats / stride;
      };
      if (ranges && view) visibleRanges(ranges[kind], view, (slice, offset, floats) => append(slice.page.buffer, offset, floats));
      else
        for (const slices of meshes) {
          const slice = slices[kind];
          if (!slice) continue;
          if (!slice.ranges) append(slice.page.buffer, slice.offset, slice.floats);
          else for (const range of slice.ranges) if (overlaps(transformedBox(range.box, m, pad), this.clipBox)) append(slice.page.buffer, slice.offset + range.first * 4, range.floats);
        }
      emit();
    };
    if (op.contourLine) {
      draw(0, CONTOUR_STRIDE, JOIN_ATTRIBUTES);
      return;
    }
    draw(0, SEGMENT_STRIDE, SEGMENT_ATTRIBUTES);
    if (hair) return; // hairlines have neither caps nor joins
    draw(1, DISC_STRIDE, DISC_ATTRIBUTES);
    draw(2, JOIN_STRIDE, JOIN_ATTRIBUTES);
  }
  /** True when `next` paints the same coverage as `op` (both shared, same paint, alpha, clip and transform): `op`
   * leaves its cover to it. */
  private continuesCoverage(op: StrokeOp, next: DrawOp | undefined, m: Mat, dpr: number): boolean {
    if (!next || next.type !== 'stroke' || !op.sharedCoverage || !next.sharedCoverage || op.composite !== 'source-over' || next.composite !== 'source-over' || next.clip !== op.clip) return false;
    if (!next.transform.every((v, i) => v === op.transform[i]) || !sameCoverPaint(op.paint, next.paint)) return false;
    const a = strokeShape(op, m, dpr),
      b = strokeShape(next, m, dpr);
    return !!a && !!b && !a.direct && !b.direct && a.alpha === b.alpha;
  }
  private coverHeld(): void {
    const held = this.heldCover;
    if (!held) return;
    this.heldCover = undefined;
    this.cover(held.box, held.m, held.paint, held.alpha, held.composite, 'stroke');
  }
  private strokes(op: StrokeOp, m: Mat, dpr: number, shape = strokeShape(op, m, dpr), coverageTag = 0): void {
    const gl = this.gl,
      pinned = this.resources.pinned;
    if (!shape) {
      if (op.composite === 'destination-in') this.cover([0, 0, 0, 0], m, op.paint, 0, op.composite, 'stroke');
      return;
    }
    const { hair, deviceWidth, alpha, direct } = shape;
    const pad = strokePad(op, deviceWidth);
    // Paths with pairwise disjoint bounds stroke together (one draw per instance kind, one cover): the draw-once
    // stencil then matches per-path Canvas strokes. Opaque direct strokes always batch.
    let meshes: StrokeSlices[] = [],
      boxes: Box[] = [],
      box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    // Entries of the pending run stay pinned: a later upload must not evict slices this run is about to draw.
    const held: GeometryData[] = [];
    const prepared = this.preparedRanges.get(op);
    const ranges = prepared?.revision === this.resources.geometryRevision && (direct || op.sharedCoverage || coverageTag) ? prepared.ranges : undefined;
    const flush = (): void => {
      if (!meshes.length && !ranges) return;
      if (coverageTag) {
        gl.stencilFunc(gl.NOTEQUAL, coverageTag, 0xff);
        gl.stencilMask(0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      } else if (this.stencilEnabled) {
        gl.stencilFunc(gl.EQUAL, 0x80, direct ? 0x80 : 0xff);
        gl.stencilMask(direct ? 0 : 0x7f);
        gl.stencilOp(gl.KEEP, gl.KEEP, direct ? gl.KEEP : gl.INCR);
      }
      const paint = direct || coverageTag !== 0;
      gl.colorMask(paint, paint, paint, paint);
      this.blend(op.composite);
      this.strokeInstances(meshes, op, m, alpha, deviceWidth, pad, hair, ranges);
      if (!paint) {
        const all = this.heldCover ? union(box, this.heldCover.box) : box;
        if (this.holdCover) this.heldCover = { box: all, m, paint: op.paint, alpha, composite: op.composite };
        else {
          this.heldCover = undefined;
          this.cover(all, m, op.paint, alpha, op.composite, 'stroke');
        }
      }
      meshes = [];
      boxes = [];
      box = [Infinity, Infinity, -Infinity, -Infinity];
      for (const entry of held) pinned.delete(entry);
      held.length = 0;
    };
    if (ranges && prepared) {
      box = intersect(transformedBox(prepared.box, m, pad), this.clipBox);
      if (box[2] >= box[0] && box[3] >= box[1]) flush();
      return;
    }
    if (op.composite !== 'destination-in' && !this.reaches(op.paths, m, pad)) return;
    const key = strokeKey(op);
    try {
      for (const path of op.paths) {
        const b = transformedBox(path.bounds(), m, pad);
        if (op.composite !== 'destination-in' && !overlaps(b, this.clipBox)) continue;
        // Variable-width strokes that overlapped at one zoom can be disjoint at the next.
        if (!direct && !op.sharedCoverage) {
          if (op.composite === 'destination-in' || boxes.some(other => overlaps(other, b))) flush();
          boxes.push(b);
        }
        if (!direct) box = union(box, b);
        const entry = this.resources.geometry(path, m, op.transform);
        const slices = this.resources.strokeSlices(entry, op, key);
        pinned.add(entry);
        held.push(entry);
        meshes.push(slices);
      }
      flush();
    } finally {
      for (const entry of held) pinned.delete(entry);
    }
  }
  private sprites(op: SpriteOp): void {
    if (!op.count) return;
    const gl = this.gl,
      p = this.program(op.landTint ? 'land' : op.tint ? 'pen' : op.contourTint ? 'contour' : 'sprite'),
      t = this.resources.texture(op.source, op.smoothing);
    if (!t) return;
    // World instance buffers survive a new recording transform. Ordinary image batches already include that transform.
    const buffer = this.resources.spriteBuffer(op);
    gl.uniform1i(p.u('uImage'), 0);
    gl.uniform2f(p.u('uImageSize'), t.width, t.height);
    gl.uniformMatrix3fv(p.u('uPost'), false, this.mat3(op.transform ? compose(this.post, op.transform) : this.post));
    gl.uniform1i(p.u('uFull'), op.composite === 'destination-in' ? 1 : 0);
    if (op.landTint) {
      const { heights, maxHeight, tint, snow } = op.landTint;
      this.resources.texture(heights, true, false, false, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(p.u('uHeight'), 1);
      gl.uniform1f(p.u('uMaxH'), maxHeight);
      gl.uniform4f(p.u('uLandTint'), ...tint);
      gl.uniform4f(p.u('uLandSnow'), ...snow);
    } else if (op.tint) {
      gl.uniform4fv(p.u('uInk'), op.tint[0].rgba);
      gl.uniform4fv(p.u('uWash'), op.tint[1].rgba);
    } else if (op.contourTint) {
      const [r, g, b, a] = op.contourTint.rgba;
      gl.uniform4f(p.u('uContourTint'), r, g, b, a);
    }
    const bind = (first: number): void => {
      this.attributes(buffer, first * SPRITE_STRIDE * 4, SPRITE_STRIDE, SPRITE_ATTRIBUTES);
    };
    const draw = (count: number): void => {
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      this.stats.drawCalls++;
      this.stats.triangles += count * 2;
      this.tally.sprite += count * 2;
    };
    gl.colorMask(true, true, true, true);
    if (op.composite !== 'multiply' || this.multiplyGroup) {
      if (this.stencilEnabled) {
        gl.stencilMask(0);
        gl.stencilFunc(gl.EQUAL, 0x80, 0x80);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      }
      this.blend(op.composite);
      bind(0);
      draw(op.count);
    } else {
      // Sequential instances preserve Canvas ordering when translucent sprites overlap.
      // Mark once in pass 1 and consume the marker in pass 2, without an extra coverage draw.
      for (let i = 0; i < op.count; i++) {
        bind(i);
        gl.stencilMask(0x7f);
        gl.stencilFunc(gl.EQUAL, 0x80, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
        this.blend('multiply');
        draw(1);
        gl.stencilFunc(gl.EQUAL, 0x81, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.DECR);
        this.blend('multiply', 1);
        draw(1);
      }
    }
  }
  private clear(x: number, y: number, w: number, h: number, m: Mat): void {
    const gl = this.gl,
      p = this.program('clear');
    this.matrices(p, m);
    gl.uniform1i(p.u('uRectMode'), 1);
    gl.uniform4f(p.u('uRect'), x, y, w, h);
    gl.stencilMask(0);
    gl.stencilFunc(gl.EQUAL, 0x80, 0x80);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    gl.colorMask(true, true, true, true);
    gl.blendFunc(gl.ZERO, gl.ZERO);
    this.lastBlend = undefined;
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.stats.drawCalls++;
    this.stats.triangles += 2;
  }
  /** The state every replay starts from, on `target` (null: the default framebuffer), with `width` x `height` already set. */
  protected setup(target: WebGLFramebuffer | null): void {
    const gl = this.gl;
    if (!this.vao) {
      this.vao = gl.createVertexArray();
      if (!this.vao) throw new GpuRasterError('Cannot allocate vector vertex array');
      this.resources.noteLate();
    }
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.enable(gl.STENCIL_TEST);
    this.stencilEnabled = true;
    this.lastBlend = undefined;
    gl.colorMask(true, true, true, true);
    gl.stencilMask(0xff);
    gl.clearColor(0, 0, 0, 0);
    gl.clearStencil(0x80);
    this.bound = null;
    this.resetForeignState();
  }
  /** The ops of one list under `post`, inside the scissor in force. */
  protected replayList(list: DisplayList, post: Mat, continuing = false, dpr = 1): void {
    // Each part starts from the full clip (the stencil clear of the first clip change respects the scissor).
    this.post = post;
    this.shownClip = undefined;
    if (!continuing) {
      this.currentClip = undefined;
      this.stencilBox = undefined;
      this.clipBox = this.viewport;
    }
    this.stats.ops += list.ops.length;
    const ops = list.ops;
    this.heldCover = undefined;
    let continued = false,
      tag = 0,
      keepTag = false;
    let activeClipBox = this.clipBox;
    const nextTag = (): number => {
      if (!tag || tag === 255) {
        this.gl.stencilMask(0xff);
        this.gl.clearStencil(0);
        this.gl.clear(this.gl.STENCIL_BUFFER_BIT);
        tag = 0;
      }
      return ++tag;
    };
    // Broad phase: only ops whose bounds may reach the target, in order (opIndex.ts). An op it leaves out draws nothing
    // in the target; with prepared ranges the checks below reject it before any state change.
    const visible = visibleOps(list, post, dpr, this.viewport),
      count = visible ? visible.length : ops.length;
    let previous = -1;
    for (let n = 0; n < count; n++) {
      const i = visible ? visible[n] : n;
      const op = ops[i];
      // Skipped ops end a held coverage and a shared tag, as an op rejected below does.
      if (i !== previous + 1) continued = keepTag = false;
      previous = i;
      const reuseTag = keepTag;
      keepTag = false;
      // A coverage left open for an op that does not continue it (skipped, or another kind) is painted first.
      if (!continued) this.coverHeld();
      continued = false;
      // Canvas clips every composite, destination-in included: under an off-target clip an op changes nothing.
      if (op.clip && !this.clipShown(op.clip)) continue;
      if (op.type === 'sprites' && op.bounds && op.composite !== 'destination-in' && !overlaps(transformedBox(op.bounds, op.transform ? compose(post, op.transform) : post, 1), this.viewport)) continue;
      const m = op.type === 'sprites' ? post : compose(post, op.transform);
      const prepared = this.preparedRanges.get(op),
        hasRanges = prepared?.revision === this.resources.geometryRevision;
      const fills = op.type === 'fill' ? this.preparedFills.get(op) : undefined,
        hasFills = fills?.revision === this.resources.geometryRevision;
      const shape = op.type === 'stroke' ? strokeShape(op, m, dpr) : undefined;
      // Separate Canvas strokes may overlap each other. Each of these paths contains just one quad, so it cannot paint itself twice.
      if (shape && hasRanges && prepared.singleSegments) shape.direct = true;
      if (op.type === 'stroke' && !shape && op.composite !== 'destination-in') continue;
      if (op.type === 'stroke' && shape && hasRanges) {
        const pad = strokePad(op, shape.deviceWidth);
        if (!overlaps(transformedBox(prepared.box, m, pad), this.viewport)) continue;
        // A regional network can surround the camera without a single visible segment. Skip its stencil clear and shader setup.
        if (op.sharedCoverage && op.composite !== 'destination-in' && !rangesOverlap(prepared.ranges, this.userClip(m, pad, this.viewport))) continue;
      }
      if (hasFills && !overlaps(transformedBox(fills.box, m, 1), this.viewport)) continue;
      const plain = !op.clip && (op.type === 'clear' || (op.type === 'sprites' && (op.composite !== 'multiply' || this.multiplyGroup)) || (hasFills && !fills.stencil) || !!shape?.direct);
      replayOpProbe.begin?.(op);
      // The first sample of an unclipped network can write its paint and its coverage tag together.
      // Subsequent segments see the tag, including across adjacent equal-ink widths at junctions.
      const separate = hasRanges && prepared.strokes;
      if (op.type === 'stroke' && !op.clip && shape && !shape.direct && (op.sharedCoverage || op.paths.length === 1 || separate) && (op.composite === 'source-over' || op.composite === 'destination-out')) {
        const gl = this.gl;
        if (!this.stencilEnabled) gl.enable(gl.STENCIL_TEST);
        this.stencilEnabled = true;
        this.clipBox = this.viewport;
        this.currentClip = this.stencilBox = undefined;
        if (separate) {
          const pad = strokePad(op, shape.deviceWidth),
            inv = inverse(m);
          const diameter = inv ? 2 * pad * Math.max(Math.abs(inv[0]) + Math.abs(inv[2]), Math.abs(inv[1]) + Math.abs(inv[3])) : Infinity;
          gl.colorMask(true, true, true, true);
          gl.stencilMask(0xff);
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
          this.blend(op.composite);
          visibleStrokeRuns(separate, this.userClip(m, pad), diameter, ranges => {
            gl.stencilFunc(gl.NOTEQUAL, nextTag(), 0xff);
            this.strokeInstances([], op, m, shape.alpha, shape.deviceWidth, pad, shape.hair, ranges);
          });
        } else {
          this.strokes(op, m, dpr, shape, reuseTag ? tag : nextTag());
          keepTag = this.continuesCoverage(op, ops[i + 1], m, dpr);
        }
        replayOpProbe.end?.();
        continue;
      }
      if (plain) {
        if (this.stencilEnabled) {
          this.gl.disable(this.gl.STENCIL_TEST);
          this.stencilEnabled = false;
          activeClipBox = this.clipBox;
          this.clipBox = this.viewport;
        }
      } else {
        tag = 0;
        if (!this.stencilEnabled) {
          this.gl.enable(this.gl.STENCIL_TEST);
          this.clipBox = activeClipBox;
        }
        this.stencilEnabled = true;
        this.clip(op.clip);
      }
      if (op.type === 'sprites') this.sprites(op);
      else if (op.type === 'clear') this.clear(op.x, op.y, op.w, op.h, m);
      else if (op.type === 'fill') {
        if (hasFills) this.drawFillRuns(this.multiplyGroup && fills.singlePass ? fills.singlePass : fills.runs, op, m);
        else this.fills(op.paths, op.rule, m, op.paint, op.alpha, op.composite, op.transform);
      } else {
        continued = this.holdCover = this.continuesCoverage(op, ops[i + 1], m, dpr);
        this.strokes(op, m, dpr, shape);
        this.holdCover = false;
        if (!continued) this.coverHeld();
      }
      replayOpProbe.end?.();
    }
    this.coverHeld();
    if (!this.stencilEnabled) {
      this.gl.enable(this.gl.STENCIL_TEST);
      this.stencilEnabled = true;
      this.clipBox = activeClipBox;
    }
  }
}
