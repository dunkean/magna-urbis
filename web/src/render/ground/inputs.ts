/**
 * World textures of the GPU bake: the MaterialSource grids, transformed as the Rust source.rs did at ingest (provenance:
 * assemble.ts), and module-owned textures. Uploaded once per world revision (a grid is uploaded again only when its
 * raster object changes), never per tile. The mips Rust builds at ingest (HeightPyramid, ByteTexture) are built here
 * the same way and uploaded as explicit levels read with texelFetch.
 */
import type { MaterialRaster, MaterialSource } from './source';
import { bytePatch, heightPatch, type GridRect } from '../heightPatch';
import { FORMAT_BYTES, type GpuFormat } from '../gpu/allocation';
import { allocateBakeTexture, beginCheckedBatch, checkBatch, releaseBakeTexture, type BakeTexture } from './storage';
import type { AnyGroundBakeContext, GroundInput, AnyGroundModule, GroundTextureData, GroundUniformValue } from './module';

const f = Math.fround;
const MIP_TEXELS = 32_768;
const UPLOAD_BYTES = 1_048_576;
const INPUT_IDLE_MS = 30_000;

/** Height mips: f64 sums of four f32 controls, times 0.25, back to f32, while the side is even. */
export function heightLevels(controls: Float32Array, size: number): Float32Array[] {
  return collectLevels(heightMipLevels(controls, size));
}

function* heightMipLevels(controls: Float32Array, size: number): Generator<Float32Array | undefined> {
  let prev = controls;
  yield prev;
  for (let n = size; n > 1 && n % 2 === 0; n /= 2) {
    const half = n / 2;
    const level = new Float32Array(half * half);
    for (let i = 0; i < level.length; i++) {
      const j = 2 * (Math.floor(i / half) * n + (i % half));
      level[i] = (prev[j] + prev[j + 1] + prev[j + n] + prev[j + n + 1]) * 0.25;
      if ((i + 1) % MIP_TEXELS === 0) yield;
    }
    prev = level;
    yield prev;
  }
}

/** Makes again the texels of a height level that read the cells `rect` of the finer level; returns which these are. */
function patchHeightLevel(finer: Float32Array, side: number, level: Float32Array, { x0, y0, x1, y1 }: GridRect): GridRect {
  const rect = { x0: x0 >> 1, y0: y0 >> 1, x1: x1 >> 1, y1: y1 >> 1 };
  for (let y = rect.y0; y <= rect.y1; y++)
    for (let x = rect.x0; x <= rect.x1; x++) {
      const j = 2 * (y * side + x);
      level[(y * side) / 2 + x] = (finer[j] + finer[j + 1] + finer[j + side] + finer[j + side + 1]) * 0.25;
    }
  return rect;
}

export function heightMipCount(size: number): number {
  let count = 0;
  for (let n = size; n > 1 && n % 2 === 0; n /= 2) count++;
  return count;
}

/** forest.rs ByteTexture::new mips: each texel is raster.rs Bilinear::at of its centre on the finer level, in f32, rounded. */
export function byteLevels(rgba: Uint8Array, size: number): Uint8Array[] {
  return collectLevels(byteMipLevels(rgba, size));
}

function collectLevels<T extends ArrayBufferView>(levels: Iterable<T | undefined>): T[] {
  return [...levels].filter(level => level !== undefined);
}

const mix = (a: number, b: number, t: number): number => f(a + f(f(b - a) * t));
/** Which texels of a level of `side` texels each texel of the next one is read between; `midpoints`: halfway everywhere. */
function levelAxis(side: number): { lo: Int32Array; hi: Int32Array; weight: Float32Array; midpoints: boolean } {
  const next = Math.floor(side / 2),
    lo = new Int32Array(next),
    hi = new Int32Array(next),
    weight = new Float32Array(next);
  let midpoints = side === next * 2;
  for (let i = 0; i < next; i++) {
    const p = Math.min(Math.max(f(f(f(f(i + 0.5) / next) * side) - 0.5), 0), side - 1);
    const base = Math.trunc(p);
    lo[i] = base * 4;
    hi[i] = Math.min(base + 1, side - 1) * 4;
    weight[i] = p - base;
    midpoints &&= p === 2 * i + 0.5;
  }
  return { lo, hi, weight, midpoints };
}
/** Makes again the texels of `level` that read the cells `rect` of the finer level `prev`; returns which these are. */
export function patchByteLevel(prev: Uint8Array, side: number, level: Uint8Array, rect: GridRect): GridRect {
  const { lo, hi, weight } = levelAxis(side),
    next = lo.length,
    range = (from: number, to: number): [number, number] => {
      let a = 0,
        b = next - 1;
      while (a < next && hi[a] < from * 4) a++;
      while (b >= 0 && lo[b] > to * 4) b--;
      return [a, b];
    },
    [x0, x1] = range(rect.x0, rect.x1),
    [y0, y1] = range(rect.y0, rect.y1);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const top = lo[y] * side,
        bottom = hi[y] * side;
      for (let c = 0; c < 4; c++) level[(y * next + x) * 4 + c] = Math.round(mix(mix(prev[top + lo[x] + c], prev[top + hi[x] + c], weight[x]), mix(prev[bottom + lo[x] + c], prev[bottom + hi[x] + c], weight[x]), weight[y]));
    }
  return { x0, y0, x1, y1 };
}

function* byteMipLevels(rgba: Uint8Array, size: number): Generator<Uint8Array | undefined> {
  // Whole texels are read below: their bytes must start on a word.
  let prev = rgba.byteOffset % 4 ? rgba.slice() : rgba;
  yield prev;
  for (let side = size; side >= 2; side = Math.floor(side / 2)) {
    const next = Math.floor(side / 2);
    const level = new Uint8Array(next * next * 4);
    const { lo, hi, weight, midpoints } = levelAxis(side);
    const rows = Math.max(1, Math.floor(MIP_TEXELS / next));
    const texels = new Uint32Array(prev.buffer, prev.byteOffset, side * side),
      halved = new Uint32Array(level.buffer);
    let out = 0;
    for (let y = 0; y < next; y++) {
      const top = lo[y] * side;
      const bottom = hi[y] * side;
      if (midpoints) {
        // All byte interpolations are exact at halves and quarters in f32. Add two to round the sum / 4: two channels
        // at a time, each in its own sixteen bits.
        for (let left = y * 2 * side, end = left + side, at = y * next; left < end; left += 2) {
          const a = texels[left],
            b = texels[left + 1],
            d = texels[left + side],
            e = texels[left + side + 1];
          const even = (a & 0xff00ff) + (b & 0xff00ff) + (d & 0xff00ff) + (e & 0xff00ff) + 0x20002,
            odd = ((a >>> 8) & 0xff00ff) + ((b >>> 8) & 0xff00ff) + ((d >>> 8) & 0xff00ff) + ((e >>> 8) & 0xff00ff) + 0x20002;
          halved[at++] = ((even >>> 2) & 0xff00ff) | (((odd >>> 2) & 0xff00ff) << 8);
        }
      } else {
        const v = weight[y];
        for (let x = 0; x < next; x++) {
          const left = lo[x],
            right = hi[x],
            u = weight[x];
          const a = top + left,
            b = top + right,
            d = bottom + left,
            e = bottom + right;
          for (let c = 0; c < 4; c++) level[out++] = Math.round(mix(mix(prev[a + c], prev[b + c], u), mix(prev[d + c], prev[e + c], u), v));
        }
      }
      if ((y + 1) % rows === 0) yield;
    }
    prev = level;
    yield prev;
  }
}

/** Module formats plus the exact-byte integer formats of the Rust byte grids. */
type Format = GroundTextureData['format'] | 'r8ui' | 'rgba8ui';

const GRID_FORMAT = { height: 'r32f', cave: 'r8ui', shore: 'rg32f', coast: 'r32f', lake: 'rgba32f', lakeCoverage: 'r8ui', forest: 'rgba8ui', bank: 'rgba8ui', occupation: 'rgba8ui', landDetail: 'rgba8ui', beach: 'r8ui', landClass: 'r8ui' } satisfies Record<GroundInput, Format>;
const ALL_INPUTS = Object.keys(GRID_FORMAT) as GroundInput[];
const GEOMETRY_GRIDS = ['height', 'cave', 'shore', 'coast', 'lake', 'lakeCoverage'] as const;
const LAND_GRIDS = ['forest', 'bank', 'occupation', 'landDetail', 'beach', 'landClass'] as const;
const gridIds = new WeakMap<ArrayBufferView, number>();
let nextGridId = 0;

function rasterKey(raster: MaterialSource[GroundInput]): string | undefined {
  if (!raster) return;
  const { data, x, y, width, n } = raster;
  let id = gridIds.get(data);
  if (id === undefined) gridIds.set(data, (id = ++nextGridId));
  return `${id}:${x}:${y}:${width}:${n}`;
}

export function groundGeometry({ source, heightEncoding, configuration }: AnyGroundBakeContext) {
  return {
    source,
    encoding: `${heightEncoding.min}|${heightEncoding.span}`,
    rivers: configuration.rivers,
    estuaries: configuration.estuaries,
    terrain: [heightEncoding.min, heightEncoding.span, ...GEOMETRY_GRIDS.map(input => rasterKey(source[input]))].join('|'),
    land: LAND_GRIDS.map(input => rasterKey(source[input])),
  };
}
export type GroundGeometry = ReturnType<typeof groundGeometry>;

export function groundGeometryChanged(before: GroundGeometry, after: GroundGeometry): boolean {
  // Occupation, forest and field grids repaint tiles on the same relief and with the same height encoding.
  return before.terrain !== after.terrain;
}

/** Squares of the map, a side, in which two grounds are told apart. */
const SQUARES = 128;
/** Heights (m) closer than this look the same: water computed again after an edit moves its banks by less, all along. */
const SAME_HEIGHT = 0.01;
/** Numbers of a river segment or mouth: both ends, both widths, colour or flow (modules/rivers.ts). */
const SEGMENT_FLOATS = 9;

/** Where a ground differs from the one before it. */
export interface GroundDifference {
  /** Whether anything changed in this box (metres). */
  meets(x0: number, y0: number, x1: number, y1: number): boolean;
}

/**
 * Compares what two grounds are baked from (relief, shores, woods, occupied land, fields, rivers), whatever edit led from
 * one to the other: a house, a quarter, a road or a river repaints the tiles it stands on and no others. Undefined when
 * they are not two states of one map (another size, another grid), and every tile is baked again.
 */
export function groundDifference(before: GroundGeometry, after: GroundGeometry): GroundDifference | undefined {
  const { x, y, width } = after.source.height,
    square = width / SQUARES,
    changed = new Uint8Array(SQUARES * SQUARES),
    at = (v: number): number => Math.max(0, Math.min(SQUARES - 1, Math.floor(v / square)));
  if (before.encoding !== after.encoding) return undefined;
  const mark = (x0: number, y0: number, x1: number, y1: number): void => {
    for (let j = at(y0 - y); j <= at(y1 - y); j++) changed.fill(1, j * SQUARES + at(x0 - x), j * SQUARES + at(x1 - x) + 1);
  };
  for (const input of [...GEOMETRY_GRIDS, ...LAND_GRIDS]) {
    const a = before.source[input],
      b = after.source[input];
    if (a === b) continue;
    if (!a || !b || a.x !== b.x || a.y !== b.y || a.width !== b.width || a.n !== b.n || a.data.length !== b.data.length) return undefined;
    if (a.data !== b.data) differingCells(a, b, input === 'height' ? SAME_HEIGHT : 0, mark);
  }
  differingSegments(before.rivers, after.rivers, mark);
  differingSegments(before.estuaries, after.estuaries, mark);
  return {
    meets(x0, y0, x1, y1) {
      const left = at(x0 - x),
        right = at(x1 - x);
      for (let j = at(y0 - y); j <= at(y1 - y); j++) for (let i = left; i <= right; i++) if (changed[j * SQUARES + i]) return true;
      return false;
    },
  };
}

type Grid = MaterialRaster<Float32Array | Uint8Array>;
/** Where two states of a grid differ, when that is known or quickly read. */
const gridPatch = (before: unknown, after: unknown, n: number): GridRect | undefined => {
  if (before instanceof Float32Array && after instanceof Float32Array) return heightPatch(before, after);
  return before instanceof Uint8Array && after instanceof Uint8Array ? bytePatch(before, after, n) : undefined;
};
function differingCells(before: Grid, after: Grid, tolerance: number, mark: (x0: number, y0: number, x1: number, y1: number) => void): void {
  const { n, x, y, width } = after,
    cell = width / n,
    step = Math.max(1, Math.floor(n / SQUARES)),
    // A noted stroke of a brush says where to look.
    noted = gridPatch(before.data, after.data, n),
    { x0, y0, x1, y1 } = noted ?? { x0: 0, y0: 0, x1: n - 1, y1: n - 1 },
    // Bytes are compared four at a time.
    words = !tolerance && after.data.byteLength % (4 * n * n) === 0 && !(before.data.byteOffset % 4) && !(after.data.byteOffset % 4),
    view = (data: Float32Array | Uint8Array): ArrayLike<number> => (words ? new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4) : data),
    a = view(before.data),
    b = view(after.data),
    channels = b.length / (n * n);
  for (let top = Math.floor(Math.max(0, y0) / step) * step; top <= Math.min(n - 1, y1); top += step)
    for (let left = Math.floor(Math.max(0, x0) / step) * step; left <= Math.min(n - 1, x1); left += step) {
      const bottom = Math.min(n, top + step),
        right = Math.min(n, left + step);
      search: for (let j = top; j < bottom; j++)
        for (let k = (j * n + left) * channels, end = (j * n + right) * channels; k < end; k++) {
          if (a[k] === b[k] || (tolerance && Math.abs(a[k] - b[k]) <= tolerance)) continue;
          mark(x + left * cell, y + top * cell, x + right * cell, y + bottom * cell);
          break search;
        }
    }
}

/** Segments found in one list only: the reach that was drawn, moved or removed. */
function differingSegments(before: Float32Array | undefined, after: Float32Array | undefined, mark: (x0: number, y0: number, x1: number, y1: number) => void): void {
  if (before === after) return;
  const count = new Map<string, number>(),
    each = (list: Float32Array | undefined, visit: (key: string, segment: Float32Array) => void): void => {
      for (let i = 0; i < (list?.length ?? 0); i += SEGMENT_FLOATS) {
        const segment = list!.subarray(i, i + SEGMENT_FLOATS);
        visit(segment.join(), segment);
      }
    },
    touch = ([ax, ay, bx, by, from, to]: Float32Array): void => {
      const reach = Math.max(Math.abs(from), Math.abs(to));
      mark(Math.min(ax, bx) - reach, Math.min(ay, by) - reach, Math.max(ax, bx) + reach, Math.max(ay, by) + reach);
    };
  each(before, key => count.set(key, (count.get(key) ?? 0) + 1));
  each(after, (key, segment) => {
    const left = count.get(key) ?? 0;
    if (left) count.set(key, left - 1);
    else touch(segment);
  });
  each(before, (key, segment) => {
    if (count.get(key)) touch(segment);
  });
}
const MIPMAPPED = new Set<GroundInput>(['forest', 'bank', 'occupation', 'landDetail']);
const samplerOf = (input: GroundInput): string => `u${input[0].toUpperCase()}${input.slice(1)}`;

function topLevel(input: GroundInput, raster: MaterialRaster<Float32Array | Uint8Array> | undefined): number {
  return raster ? (input === 'height' ? heightMipCount(raster.n) : MIPMAPPED.has(input) ? Math.floor(Math.log2(raster.n)) : 0) : 0;
}

/** Unwritten immutable storage is zero-initialized by WebGL, including absent grids. */
function gridLevels(input: GroundInput, raster: MaterialRaster<Float32Array | Uint8Array> | undefined): Iterable<ArrayBufferView | undefined> {
  if (!raster) return [];
  if (input === 'height') return heightMipLevels(raster.data as Float32Array, raster.n);
  if (MIPMAPPED.has(input)) return byteMipLevels(raster.data as Uint8Array, raster.n);
  return [raster.data];
}

/** Rectangles and presence flags as inputs.glsl reads them. */
export function gridUniforms(source: MaterialSource, required: Iterable<GroundInput> = ALL_INPUTS): Record<string, GroundUniformValue> {
  const uniforms: Record<string, GroundUniformValue> = {};
  const { height } = source;
  for (const input of required) {
    // A ForestField without stands keeps a 1x1 stand over the source rectangle (ForestField::land_only); the bank shares the stand's extent.
    const raster = source[input] ?? (input === 'forest' || input === 'bank' ? (source.forest ?? height) : height);
    uniforms[`${samplerOf(input)}Rect`] = [f(raster.x), f(raster.y), f(raster.width), topLevel(input, source[input])];
    if (input !== 'height') uniforms[`uHas${input[0].toUpperCase()}${input.slice(1)}`] = source[input] ? 1 : 0;
  }
  uniforms.uHasForestField = source.forest || source.occupation || source.landDetail || source.beach ? 1 : 0;
  uniforms.uBakeOrigin = [f(height.x), f(height.y)];
  return uniforms;
}

interface GlFormat {
  format: number;
  type: number;
  channels: number;
}

function glFormat(gl: WebGL2RenderingContext, format: Format): GlFormat {
  switch (format) {
    case 'r8':
      return { format: gl.RED, type: gl.UNSIGNED_BYTE, channels: 1 };
    case 'rg8':
      return { format: gl.RG, type: gl.UNSIGNED_BYTE, channels: 2 };
    case 'rgba8':
      return { format: gl.RGBA, type: gl.UNSIGNED_BYTE, channels: 4 };
    case 'r8ui':
      return { format: gl.RED_INTEGER, type: gl.UNSIGNED_BYTE, channels: 1 };
    case 'rgba8ui':
      return { format: gl.RGBA_INTEGER, type: gl.UNSIGNED_BYTE, channels: 4 };
    case 'r32f':
      return { format: gl.RED, type: gl.FLOAT, channels: 1 };
    case 'rg32f':
      return { format: gl.RG, type: gl.FLOAT, channels: 2 };
    case 'rgba32f':
      return { format: gl.RGBA, type: gl.FLOAT, channels: 4 };
    case 'r32ui':
      return { format: gl.RED_INTEGER, type: gl.UNSIGNED_INT, channels: 1 };
    case 'rgba32ui':
      return { format: gl.RGBA_INTEGER, type: gl.UNSIGNED_INT, channels: 4 };
  }
}

function upload(gl: WebGL2RenderingContext, texture: WebGLTexture, submit: () => void): void {
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
  gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
  gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
  gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
  // Decoded images go in as stored: no premultiply, no colour conversion, rows top-first like the grids.
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  try {
    submit();
  } finally {
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
}

interface Resident {
  texture: BakeTexture;
  from: GroundInput | ArrayBufferView | ImageBitmap;
  layout: string;
  input?: GroundInput;
  /** The mips of an edited grid, kept to redo only what the next edit covers. */
  levels?: (Float32Array | Uint8Array)[];
  used: number;
}

type ModuleTextureState = { state: 'waiting' } | { state: 'ready'; data: readonly GroundTextureData[] } | { state: 'failed'; error: unknown };
interface InputRevision {
  context: AnyGroundBakeContext;
  modules: readonly AnyGroundModule[];
  required: ReadonlySet<GroundInput>;
  values: Record<string, GroundUniformValue>;
  textures: Map<string, Resident>;
  requests: Map<AnyGroundModule, ModuleTextureState>;
  candidates: BakeTexture[];
}

/** Stage a replacement independently of the uniforms and textures the last successful revision uses. */
export class GroundInputs {
  private readonly cache = new Map<string, Resident>();
  private current?: InputRevision;
  private pending?: InputRevision;
  private stages?: Generator<boolean>;
  private uploaded = false;
  submissionCount = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  matches(context: AnyGroundBakeContext, modules: readonly AnyGroundModule[], required: ReadonlySet<GroundInput>): boolean {
    return this.current?.context === context && this.current.modules === modules && this.current.required === required;
  }

  /** Progress at least one bounded operation, even when linking or warming exhausted this slice. */
  update(context: AnyGroundBakeContext, modules: readonly AnyGroundModule[], required: ReadonlySet<GroundInput>, deadline: number): boolean {
    if (this.matches(context, modules, required)) {
      if (this.pending) this.cancel();
      return true;
    }
    try {
      if (this.pending?.context !== context || this.pending.modules !== modules || this.pending.required !== required) this.configure(context, modules, required);
      const pending = this.pending!;
      for (const request of pending.requests.values()) if (request.state === 'failed') throw request.error;
      do {
        const step = this.stages!.next();
        if (step.done) {
          this.flushUploads();
          this.commit(pending);
          return true;
        }
        if (step.value === false) break;
      } while (performance.now() < deadline);
      this.flushUploads();
      return false;
    } catch (error) {
      // Check the batch before dropping it so its errors do not leak to the next owner.
      try {
        this.flushUploads();
      } finally {
        this.cancel();
      }
      throw error;
    }
  }

  private configure(context: AnyGroundBakeContext, modules: readonly AnyGroundModule[], required: ReadonlySet<GroundInput>): void {
    this.cancel();
    const values = gridUniforms(context.source, required);
    values.uBakeHeight = [f(context.heightEncoding.min), f(context.heightEncoding.span)];
    const requests = new Map<AnyGroundModule, ModuleTextureState>();
    const pending: InputRevision = { context, modules, required, values, textures: new Map(), requests, candidates: [] };
    this.pending = pending;
    for (const module of modules) {
      Object.assign(values, module.uniforms(context));
      if (!module.textures) continue;
      const request = module.textures(context);
      if (!('then' in request)) {
        requests.set(module, { state: 'ready', data: request });
        continue;
      }
      requests.set(module, { state: 'waiting' });
      request.then(
        data => {
          if (this.pending?.requests === requests) requests.set(module, { state: 'ready', data });
        },
        error => {
          if (this.pending?.requests === requests) requests.set(module, { state: 'failed', error });
        },
      );
    }
    this.stages = this.stage(pending);
  }

  private *stage(pending: InputRevision): Generator<boolean> {
    for (const input of pending.required) {
      const raster = pending.context.source[input];
      const side = raster?.n ?? 1;
      yield* this.stageTexture(pending, samplerOf(input), raster?.data ?? input, GRID_FORMAT[input], side, side, topLevel(input, raster) + 1, gridLevels(input, raster), input);
    }
    for (const module of pending.requests.keys()) {
      let request = pending.requests.get(module)!;
      while (request.state === 'waiting') {
        yield false;
        request = pending.requests.get(module)!;
      }
      if (request.state === 'failed') throw request.error;
      for (const { name, data, format, width, height, filter, levels } of request.data)
        yield* this.stageTexture(pending, name, data, format, width, height, filter === 'mipmap' ? levels ?? 1 : 1, [data]);
    }
  }

  private *stageTexture(pending: InputRevision, name: string, from: Resident['from'], format: Format, width: number, height: number, levels: number, data: Iterable<ArrayBufferView | ImageBitmap | undefined>, input?: GroundInput): Generator<boolean> {
    const key = `${format}:${width}:${height}:${levels}`;
    const held = this.cache.get(name);
    if (held?.from === from && held.layout === key) {
      pending.textures.set(name, held);
      return;
    }
    const edit = input && held?.layout === key ? gridPatch(held.from, from, width) : undefined;
    if (held && edit && (input === 'height' || 2 * (edit.x1 - edit.x0 + 1) * (edit.y1 - edit.y0 + 1) < width * height)) {
      // The grid of the held texture is locally edited: its own texels move, no other revision draws from it afterwards.
      this.patchGrid(held, from as Float32Array | Uint8Array, format, width, levels, edit);
      pending.textures.set(name, held);
      yield true;
      return;
    }
    this.flushUploads();
    const gl = this.gl;
    const internal = format.toUpperCase() as GpuFormat;
    const texture = allocateBakeTexture(gl, { owner: 'bake:inputs', priority: 'required', format: internal, width, height, levels });
    this.submissionCount++;
    pending.candidates.push(texture);
    if (levels > 1) {
      // Module art has a single base level. Data grids supply their own chain and keep nearest filtering.
      this.submitUpload(texture.handle, () => {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, input ? gl.NEAREST_MIPMAP_NEAREST : gl.LINEAR_MIPMAP_LINEAR);
        if (!input) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, levels - 1);
      });
    }
    yield true;
    const { format: layout, type, channels } = glFormat(gl, format);
    let level = 0;
    for (const pixels of data) {
      if (pixels === undefined) {
        yield true;
        continue;
      }
      if (ArrayBuffer.isView(pixels)) {
        const w = Math.max(1, width >> level);
        const h = Math.max(1, height >> level);
        const rows = Math.max(1, Math.floor(UPLOAD_BYTES / (w * FORMAT_BYTES[internal])));
        for (let y = 0; y < h; y += rows) {
          const count = Math.min(rows, h - y);
          this.submitUpload(texture.handle, () => gl.texSubImage2D(gl.TEXTURE_2D, level, 0, y, w, count, layout, type, pixels, y * w * channels));
          yield true;
        }
      } else {
        this.submitUpload(texture.handle, () => gl.texSubImage2D(gl.TEXTURE_2D, level, 0, 0, layout, type, pixels));
        yield true;
      }
      level++;
    }
    if (!input && levels > 1) {
      this.submitUpload(texture.handle, () => gl.generateMipmap(gl.TEXTURE_2D));
      yield true;
    }
    pending.textures.set(name, { texture, from, layout: key, input, used: 0 });
  }

  private patchGrid(held: Resident, data: Float32Array | Uint8Array, format: Format, n: number, count: number, edit: GridRect): void {
    const gl = this.gl,
      { format: layout, type, channels } = glFormat(gl, format),
      made = (): (Float32Array | Uint8Array)[] => (count === 1 ? [data] : data instanceof Float32Array ? heightLevels(data, n) : byteLevels(data, n)),
      levels = held.levels ? [data, ...held.levels.slice(1)] : made();
    let rect = edit;
    for (let level = 0; level < levels.length && rect.x0 <= rect.x1 && rect.y0 <= rect.y1; level++) {
      const values = levels[level],
        finer = levels[level - 1],
        side = Math.max(1, n >> level);
      if (level) rect = finer instanceof Float32Array ? patchHeightLevel(finer, n >> (level - 1), values as Float32Array, rect) : patchByteLevel(finer, n >> (level - 1), values as Uint8Array, rect);
      const { x0, y0 } = rect,
        w = rect.x1 - x0 + 1,
        h = rect.y1 - y0 + 1,
        pixels = data instanceof Float32Array ? new Float32Array(w * h * channels) : new Uint8Array(w * h * channels);
      if (w <= 0 || h <= 0) break;
      for (let y = 0; y < h; y++) {
        const from = ((y0 + y) * side + x0) * channels;
        pixels.set(values.subarray(from, from + w * channels), y * w * channels);
      }
      this.submitUpload(held.texture.handle, () => gl.texSubImage2D(gl.TEXTURE_2D, level, x0, y0, w, h, layout, type, pixels));
    }
    held.levels = levels;
    held.from = data;
  }

  private submitUpload(texture: WebGLTexture, submit: () => void): void {
    if (!this.uploaded) {
      beginCheckedBatch(this.gl);
      this.uploaded = true;
    }
    upload(this.gl, texture, submit);
    this.submissionCount++;
  }

  private flushUploads(): void {
    if (!this.uploaded) return;
    this.uploaded = false;
    checkBatch(this.gl, 'bake:inputs', 'upload');
  }

  private commit(pending: InputRevision): void {
    const now = performance.now();
    for (const held of this.current?.textures.values() ?? []) held.used = now;
    for (const [name, held] of this.cache) {
      const replacement = pending.textures.get(name);
      const staleGrid = held.input && held.from !== (pending.context.source[held.input]?.data ?? held.input);
      if (replacement ? held !== replacement : staleGrid) {
        releaseBakeTexture(this.gl, held.texture);
        this.cache.delete(name);
      }
    }
    for (const [name, held] of pending.textures) {
      held.used = now;
      this.cache.set(name, held);
    }
    pending.candidates.length = 0;
    pending.requests.clear();
    this.current = pending;
    this.pending = undefined;
    this.stages = undefined;
  }

  private cancel(): void {
    if (this.pending) {
      for (const texture of this.pending.candidates) releaseBakeTexture(this.gl, texture);
      this.pending.candidates.length = 0;
      this.pending.textures.clear();
      this.pending.requests.clear();
    }
    this.pending = undefined;
    this.stages = undefined;
  }

  reclaim(now: number, pressure: boolean): void {
    for (const [name, held] of this.cache) {
      if (this.current?.textures.has(name) || this.pending?.textures.has(name) || (!pressure && now - held.used < INPUT_IDLE_MS)) continue;
      releaseBakeTexture(this.gl, held.texture);
      this.cache.delete(name);
    }
  }

  texture(name: string): WebGLTexture | undefined {
    return this.current?.textures.get(name)?.texture.handle;
  }

  uniforms(): Readonly<Record<string, GroundUniformValue>> {
    return this.current?.values ?? EMPTY_UNIFORMS;
  }

  dispose(): void {
    this.cancel();
    for (const { texture } of this.cache.values()) releaseBakeTexture(this.gl, texture);
    this.cache.clear();
    this.current = undefined;
  }
}

const EMPTY_UNIFORMS: Record<string, GroundUniformValue> = {};
