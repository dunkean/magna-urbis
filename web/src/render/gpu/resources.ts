/**
 * GPU-side caches of one vector rasterizer (replay.ts): path geometry in a slab arena (fill fans, stroke instances),
 * textures of pattern and sprite sources, sprite instance buffers. Each is uploaded once and kept under a byte
 * budget, least recently used first; what the current replay uses (`epoch`, `pinned`) is never evicted under it.
 *
 * `counting`: set by the live rasterizer while a frame replays; everything created or uploaded then is counted in
 * `late` (it should have been made by `warm` or `prepare`, in the layer's `work`).
 */
import { GpuRasterError, drawnLevels, opaqueContourPlates, type FillRule, SPRITE_STRIDE, type ImageSource, type Mat, type PathGeometry, type RecordedPath, type SpriteOp, type StrokeOp } from './contract';
import { fillMesh, ruleBit, strokeSegments, type SolidRule, type StrokeGeometry } from './tessellate';
import { tolerance } from './transforms';
import { GEOMETRY_BATCH_BYTES, type MeshBatch, type PackedMeshes, type StrokeRange } from './meshPacking';
import { countWork } from '../workCount';
import type { Allocation } from './allocation';
import { gpuContext } from './context';

const BUDGET = 256 * 1024 * 1024;
/** Textures (patterns, sprite atlases, cut masks) beyond this are dropped least recently used first, never during the render that uses them. */
const TEXTURE_BUDGET = 256 * 1024 * 1024;
const SPRITE_BUDGET = 128 * 1024 * 1024;

interface Block {
  offset: number;
  size: number;
}
interface Page {
  buffer: WebGLBuffer;
  capacity: number;
  free: Block[];
  used: number;
  /** The page's bytes in the context ledger, returned when the page is deleted or its context lost. */
  allocation: Allocation;
}
export interface VectorCommands {
  submitted: number;
}

export interface Slice {
  page: Page;
  offset: number;
  bytes: number;
  floats: number;
  ranges?: readonly StrokeRange[];
}
/** Growing slab arena: tiny paths share buffers; empty slabs are deleted on LRU eviction. */
class Arena {
  readonly pages: Page[] = [];
  capacity = 0;
  private nextSize = 64 * 1024;
  constructor(
    private gl: WebGL2RenderingContext,
    private commands?: VectorCommands,
  ) {}
  upload(data: Float32Array, evict: () => boolean): Slice | null {
    if (!data.length) return null;
    const slice = this.reserve(data.length, evict);
    try {
      this.write(slice, data);
      return slice;
    } catch (error) {
      this.release(slice);
      throw error;
    }
  }
  private write(slice: Slice, data: Float32Array): void {
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, slice.page.buffer);
    this.gl.bufferSubData(this.gl.ARRAY_BUFFER, slice.offset, data);
    if (this.commands) {
      this.commands.submitted++;
      countWork('vector.geometryUpload');
    }
  }
  private reserve(floats: number, evict: () => boolean): Slice {
    const size = floats * 4;
    if (size > BUDGET) throw new GpuRasterError('Vector geometry exceeds the 256 MiB budget');
    for (;;) {
      // Recent slabs have the append space. Older holes are reused only when a whole batch fits there.
      for (let pageIndex = this.pages.length - 1; pageIndex >= 0; pageIndex--) {
        const page = this.pages[pageIndex];
        const i = page.free.findIndex(b => b.size >= size);
        if (i < 0) continue;
        const block = page.free[i],
          offset = block.offset;
        block.offset += size;
        block.size -= size;
        if (!block.size) page.free.splice(i, 1);
        page.used += size;
        return { page, offset, bytes: size, floats };
      }
      const capacity = Math.max(this.nextSize, size);
      if (this.capacity + capacity > BUDGET) {
        if (evict()) continue;
        throw new GpuRasterError('Vector geometry cache is full');
      }
      const buffer = this.gl.createBuffer();
      if (!buffer) throw new GpuRasterError('Cannot allocate vector geometry buffer');
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, buffer);
      this.gl.bufferData(this.gl.ARRAY_BUFFER, capacity, this.gl.STATIC_DRAW);
      if (this.commands) this.commands.submitted++;
      // Required: the arena keeps its own budget and evicts under it; the ledger shows the bytes to the context's other owners.
      const allocation = gpuContext(this.gl).ledger.charge({ owner: 'vector:geometry', priority: 'required', bytes: capacity })!;
      this.pages.push({ buffer, capacity, free: [{ offset: 0, size: capacity }], used: 0, allocation });
      this.capacity += capacity;
      this.nextSize = Math.min(4 * 1024 * 1024, this.nextSize * 2);
    }
  }
  release(slice: Slice | null): void {
    if (!slice) return;
    const p = slice.page;
    p.used -= slice.bytes;
    if (!p.used) {
      this.gl.deleteBuffer(p.buffer);
      p.allocation.release();
      this.capacity -= p.capacity;
      this.pages.splice(this.pages.indexOf(p), 1);
      return;
    }
    p.free.push({ offset: slice.offset, size: slice.bytes });
    p.free.sort((a, b) => a.offset - b.offset);
    for (let i = p.free.length - 1; i > 0; i--) {
      const a = p.free[i - 1],
        b = p.free[i];
      if (a.offset + a.size === b.offset) {
        a.size += b.size;
        p.free.splice(i, 1);
      }
    }
  }
  dispose(): void {
    for (const p of this.pages) this.gl.deleteBuffer(p.buffer);
    this.forget();
  }
  /** Context loss: the buffers died with it. Their charges are returned (a no-op once the ledger saw the loss). */
  forget(): void {
    for (const p of this.pages) p.allocation.release();
    this.pages.length = 0;
    this.capacity = 0;
    this.nextSize = 64 * 1024;
  }
}

/** Stroke instances of one path (segments, discs, joins), uploaded once and kept in the arena. */
export type StrokeSlices = [Slice | null, Slice | null, Slice | null];
export interface GeometryData {
  version: number;
  bucket: number;
  geometry: PathGeometry;
  /** Uploaded on the first fill or clip (undefined: not yet; null: nothing to fill). */
  fan?: Slice | null;
  /** The fan slice holds plain triangles covering the fill of this rule once (tessellate.ts fillMesh), drawn without
   * the stencil; undefined: signed stencil fans, exact for any rule. */
  solid?: SolidRule;
  /** Fill rules the slice was made for (tessellate.ts EVENODD | NONZERO bits). */
  rules?: number;
  /** Stencil winding triangles that stay inside their rings: the cover draws them, not the bounding box. */
  compact?: boolean;
  /** Stroke instances per cap/join, uploaded once and replayed from the arena (one draw per kind for many paths). */
  strokes: Map<string, StrokeSlices>;
  bytes: number;
}
/** The uploaded fill serves `rule`: a stencil fan serves every rule, a solid mesh its own. */
const covers = (entry: GeometryData, rule: FillRule): boolean => entry.fan !== undefined && (!entry.fan || entry.solid === undefined || entry.solid === 'both' || entry.solid === rule);
export const strokeKey = (op: StrokeOp) => (op.contourLine ? 'contour' : `${op.cap}/${op.join}`);
interface PendingStroke {
  contourLine?: true;
  entry: GeometryData;
  key: string;
  cap: StrokeOp['cap'];
  join: StrokeOp['join'];
}

export class GeometryBatch {
  /** Fills to triangulate, with the rules asked for. */
  readonly fans = new Map<GeometryData, number>();
  readonly strokes: PendingStroke[] = [];
  private strokeKeys = new Map<GeometryData, Set<string>>();
  private bytes = 0;

  get full(): boolean {
    return this.bytes >= GEOMETRY_BATCH_BYTES;
  }
  fan(entry: GeometryData, rule: FillRule): void {
    if (covers(entry, rule)) return;
    const asked = this.fans.get(entry);
    if (asked === undefined) this.bytes += entry.geometry.points.byteLength * 3;
    this.fans.set(entry, (asked ?? entry.rules ?? 0) | ruleBit(rule));
  }
  stroke(entry: GeometryData, op: StrokeOp): void {
    const key = strokeKey(op);
    if (entry.strokes.has(key)) return;
    let keys = this.strokeKeys.get(entry);
    if (!keys) this.strokeKeys.set(entry, (keys = new Set()));
    if (keys.has(key)) return;
    keys.add(key);
    this.strokes.push({ entry, key, cap: op.cap, join: op.join, contourLine: op.contourLine });
    this.bytes += entry.geometry.points.byteLength * 7;
  }
  request(solid: boolean): MeshBatch {
    return { solid, fans: [...this.fans].map(([entry, rules]) => ({ geometry: entry.geometry, rules })), strokes: this.strokes.map(({ entry, cap, join, contourLine }) => ({ geometry: entry.geometry, cap, join, contourLine })) };
  }
}
interface SpriteBuffer {
  buffer: WebGLBuffer;
  bytes: number;
  used: number;
  allocation: Allocation;
}
interface TextureImage {
  texture: WebGLTexture;
  width: number;
  height: number;
  bytes: number;
}
interface SharedContour extends TextureImage {
  users: number;
}
interface TextureData extends TextureImage {
  used: number;
  contour?: SharedContour;
}

// Top-view ink and drape replay share the immutable coverage within their WebGL context.
const contourTextures = new WeakMap<WebGL2RenderingContext, WeakMap<ImageSource | ImageData, SharedContour>>();
const CONTOUR_UPLOAD_BYTES = 1024 * 1024;

function uploadContour(gl: WebGL2RenderingContext, source: HTMLCanvasElement, width: number, height: number, mipLevels: number): void {
  const ctx = source.getContext('2d');
  if (!ctx) throw new GpuRasterError('Contour coverage pixels are unavailable');
  const rows = Math.max(1, Math.floor(CONTOUR_UPLOAD_BYTES / (width * 2)));
  const channels = new Uint8Array(width * Math.min(height, rows) * 2);
  gl.texStorage2D(gl.TEXTURE_2D, mipLevels, gl.RG8, width, height);
  gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
  gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
  gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
  gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  try {
    for (let y = 0; y < height; y += rows) {
      if (gl.isContextLost()) throw new GpuRasterError('Context lost during contour upload', true);
      const count = Math.min(rows, height - y);
      const { data } = ctx.getImageData(0, y, width, count);
      for (let from = 0, to = 0; from < data.length; from += 4, to += 2) {
        channels[to] = data[from];
        channels[to + 1] = data[from + 1];
      }
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, width, count, gl.RG, gl.UNSIGNED_BYTE, channels.subarray(0, width * count * 2));
    }
  } finally {
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }
}

/** Which flattening tolerance a path is uploaded at. `m`: the op's transform under the replay matrix; `recorded`:
 * the transform it was recorded with. */
export interface ToleranceRule {
  bucket(m: Mat, recorded: Mat): number;
  /** A finer geometry already uploaded serves instead of flattening the path again. */
  readonly keepsFinerGeometry: boolean;
}
/** Tile rasterizer: each replay flattens at its own scale. */
export const REPLAY_TOLERANCE: ToleranceRule = { bucket: m => tolerance(m), keepsFinerGeometry: false };
/** Live geometry uses the recorded tolerance under any camera transform. */
const recordedBuckets = new WeakMap<Mat, number>();
export const RECORDED_TOLERANCE: ToleranceRule = {
  bucket(_m, recorded) {
    let bucket = recordedBuckets.get(recorded);
    if (bucket === undefined) recordedBuckets.set(recorded, (bucket = tolerance(recorded)));
    return bucket;
  },
  keepsFinerGeometry: true,
};

/** Uploading a replacement must leave the resources of the drawing still on screen resident. */
class PreparedInputs {
  readonly geometry = new Set<GeometryData>();
  readonly textures = new Set<ImageSource | ImageData>();
  readonly sprites = new Set<Float32Array>();
}

export class GpuResources {
  private arena: Arena;
  private cache = new Map<RecordedPath, GeometryData>();
  private prepared = new PreparedInputs();
  private preparing?: PreparedInputs;
  /** Entries a replay is about to draw: a later upload must not evict them. */
  readonly pinned = new Set<GeometryData>();
  private textures = new Map<ImageSource | ImageData, TextureData>();
  private textureBytes = 0;
  /** Sprite buffers per immutable instance array (LRU, never evicted during the render that uses them). */
  private spriteBuffers = new Map<Float32Array, SpriteBuffer>();
  private spriteCapacity = 0;
  /** Render counter: textures and sprite buffers used by the current render are never evicted. */
  epoch = 0;
  geometryRevision = 0;
  /** Fills become solid triangles where exact (tessellate.ts fillMesh); false only under the test hook's `&fills=stencil`. */
  solidFills = true;
  counting = false;
  late = 0;

  constructor(
    private gl: WebGL2RenderingContext,
    private rule: ToleranceRule,
    private commands?: VectorCommands,
  ) {
    this.arena = new Arena(gl, commands);
  }

  /** Something a frame had to create or upload itself (counted while `counting`). */
  noteLate(): void {
    if (this.counting) this.late++;
  }
  bytes(): number {
    return this.arena.capacity + this.spriteCapacity + this.textureBytes;
  }

  beginPreparation(): void {
    this.preparing = new PreparedInputs();
  }
  endPreparation(complete: boolean): void {
    if (complete && this.preparing) this.prepared = this.preparing;
    this.preparing = undefined;
  }

  private ensurePreparation(): void {
    if (this.counting && this.rule.keepsFinerGeometry) throw new GpuRasterError('Live vector geometry was not prepared');
  }

  geometry(path: RecordedPath, m: Mat, recorded: Mat = m): GeometryData {
    if (!path.readable) throw new GpuRasterError('Unreadable vector path');
    let bucket = this.rule.bucket(m, recorded);
    let entry = this.cache.get(path);
    if (entry && entry.version === path.version && entry.bucket !== bucket) {
      if (this.rule.keepsFinerGeometry && entry.bucket < bucket) bucket = entry.bucket;
      // A straight path returns the same geometry at every tolerance: keep its uploads across zoom levels.
      else if (path.geometry(bucket) === entry.geometry) entry.bucket = bucket;
    }
    if (entry && (entry.version !== path.version || entry.bucket !== bucket)) {
      this.ensurePreparation();
      this.release(entry);
      this.cache.delete(path);
      entry = undefined;
    }
    if (entry && this.counting && this.rule.keepsFinerGeometry) return entry;
    if (!entry) {
      this.ensurePreparation();
      entry = { version: path.version, bucket, geometry: path.geometry(bucket), strokes: new Map(), bytes: 0 };
    }
    if (!this.counting) this.preparing?.geometry.add(entry);
    this.cache.delete(path);
    this.cache.set(path, entry);
    return entry;
  }
  uploadGeometry(batch: GeometryBatch, meshes: PackedMeshes): void {
    const fans = [...batch.fans],
      strokes = batch.strokes;
    // A fill asked for under another rule replaces a solid mesh of one rule.
    for (const [entry] of fans) this.releaseFan(entry);
    const filled: (Slice | null)[] = new Array(fans.length).fill(null),
      solids: (SolidRule | undefined)[] = new Array(fans.length),
      compacts: boolean[] = new Array(fans.length).fill(false),
      lined: StrokeSlices[] = strokes.map(() => [null, null, null]),
      allocations: Slice[] = [];
    try {
      for (let kind = 0; kind < meshes.length; kind++) {
        for (const { data, parts } of meshes[kind]) {
          const slice = this.arena.upload(data, this.evict)!;
          for (const { index, first, floats, ranges, solid, compact } of parts) {
            const part = { page: slice.page, offset: slice.offset + first * 4, bytes: floats * 4, floats, ranges };
            allocations.push(part);
            if (kind === 0) {
              filled[index] = part;
              solids[index] = solid;
              compacts[index] = compact === true;
            } else lined[index][kind - 1] = part;
          }
        }
      }
      fans.forEach(([entry, rules], i) => {
        entry.fan = filled[i];
        entry.solid = solids[i];
        entry.compact = compacts[i];
        entry.rules = rules;
        entry.bytes += filled[i]?.bytes ?? 0;
      });
      strokes.forEach(({ entry, key }, i) => {
        const slices = lined[i];
        entry.strokes.set(key, slices);
        for (const slice of slices) entry.bytes += slice?.bytes ?? 0;
      });
    } catch (error) {
      for (const slice of allocations) this.arena.release(slice);
      throw error;
    }
  }
  /** The fill triangles (solid) or stencil fan, uploaded on first use (strokes never need it). */
  fanOf(entry: GeometryData, rule: FillRule): Slice | null {
    if (!covers(entry, rule)) {
      this.ensurePreparation();
      this.noteLate();
      this.pinned.add(entry);
      try {
        const rules = (entry.rules ?? 0) | ruleBit(rule);
        this.releaseFan(entry);
        const mesh = fillMesh(entry.geometry, this.solidFills, rules);
        entry.fan = this.arena.upload(mesh.data, this.evict);
        entry.solid = mesh.solid;
        entry.compact = mesh.compact === true;
        entry.rules = rules;
        entry.bytes += entry.fan?.bytes ?? 0;
      } finally {
        this.pinned.delete(entry);
      }
    }
    return entry.fan ?? null;
  }
  /** Instances depend neither on the width (a uniform) nor on the miter limit (recomputed in the shader): uploaded once
   * per path, cap and join, then replayed from the arena at every frame (map-wide contours never stream again). */
  strokeSlices(entry: GeometryData, op: StrokeOp, key = strokeKey(op)): StrokeSlices {
    let slices = entry.strokes.get(key);
    if (!slices) {
      this.ensurePreparation();
      this.noteLate();
      const mesh: StrokeGeometry = strokeSegments(entry.geometry, { width: 1, cap: op.cap, join: op.join, miterLimit: op.miterLimit, contourLine: op.contourLine }, false);
      const made: (Slice | null)[] = [];
      this.pinned.add(entry);
      try {
        for (const data of [mesh.segments, mesh.discs, mesh.joins]) made.push(this.arena.upload(data, this.evict));
      } catch (error) {
        for (const slice of made) this.arena.release(slice);
        throw error;
      } finally {
        this.pinned.delete(entry);
      }
      slices = made as StrokeSlices;
      entry.strokes.set(key, slices);
      for (const slice of slices) entry.bytes += slice?.bytes ?? 0;
    }
    return slices;
  }

  /** Binds the texture of `source` on unit 0 with these sampling parameters, uploading it (with mipmaps) on first use.
   * Null for a source without pixels (an emptied canvas): its draw is skipped instead of failing the whole replay. */
  texture(source: ImageSource | ImageData, smoothing: boolean, repeatX = false, repeatY = false, unit = 0): TextureData | null {
    const gl = this.gl;
    let t = this.textures.get(source);
    gl.activeTexture(gl.TEXTURE0 + unit);
    if (!t) {
      const dimensions = source as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number; videoWidth?: number; videoHeight?: number; displayWidth?: number; displayHeight?: number };
      const width = dimensions.naturalWidth ?? dimensions.videoWidth ?? dimensions.displayWidth ?? dimensions.width ?? 0;
      const height = dimensions.naturalHeight ?? dimensions.videoHeight ?? dimensions.displayHeight ?? dimensions.height ?? 0;
      if (!(width > 0 && height > 0)) return null;
      // RG8 samples as (r, g, 0, 1), exactly the producer's pixels even for ordinary drawImage and patterns.
      const coverage = opaqueContourPlates.has(source);
      const size = Math.ceil((width * height * (coverage ? 2 : 4) * 4) / 3);
      this.evictTextures(TEXTURE_BUDGET - size);
      let shared = coverage ? contourTextures.get(gl) : undefined;
      if (coverage && !shared) {
        shared = new WeakMap();
        contourTextures.set(gl, shared);
      }
      let contour = shared?.get(source);
      if (contour) {
        contour.users++;
        t = { texture: contour.texture, width, height, bytes: size, contour, used: this.epoch };
      } else {
        const texture = gl.createTexture();
        if (!texture) throw new GpuRasterError('Cannot allocate vector texture');
        this.noteLate();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        try {
          if (this.commands) this.commands.submitted++;
          if (coverage && width * height * 2 > CONTOUR_UPLOAD_BYTES) uploadContour(gl, source as HTMLCanvasElement, width, height, Math.floor(Math.log2(Math.max(width, height))) + 1);
          else gl.texImage2D(gl.TEXTURE_2D, 0, coverage ? gl.RG8 : gl.RGBA, coverage ? gl.RG : gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
          gl.generateMipmap(gl.TEXTURE_2D);
          drawnLevels.get(source)?.forEach((level, k) => gl.texImage2D(gl.TEXTURE_2D, k + 1, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, level as TexImageSource));
          if (gl.isContextLost()) throw new GpuRasterError('Context lost during vector texture preparation', true);
        } catch (error) {
          gl.deleteTexture(texture);
          throw error;
        }
        if (shared) {
          contour = { texture, width, height, bytes: size, users: 1 };
          shared.set(source, contour);
        }
        t = { texture, width, height, bytes: size, contour, used: this.epoch };
      }
      this.textures.set(source, t);
      this.textureBytes += t.bytes;
      gl.bindTexture(gl.TEXTURE_2D, t.texture);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, t.texture);
      this.textures.delete(source);
      this.textures.set(source, t);
      t.used = this.epoch;
    }
    if (!this.counting) this.preparing?.textures.add(source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, smoothing ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, smoothing ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeatX ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeatY ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    return t;
  }
  /** A source canvas changed after it was first drawn: drop its texture. */
  invalidateImage(source: ImageSource): void {
    const t = this.textures.get(source);
    if (t) {
      this.dropTexture(source, t);
    }
  }

  /** The instance buffer of a sprite op for a draw: made on first use (a retained list replays it at every frame). */
  spriteBuffer(op: SpriteOp): WebGLBuffer {
    let held = this.spriteBuffers.get(op.instances);
    if (!held) {
      this.noteLate();
      held = this.makeSpriteBuffer(op);
    } else {
      this.spriteBuffers.delete(op.instances);
      this.spriteBuffers.set(op.instances, held);
      held.used = this.epoch;
    }
    return held.buffer;
  }
  /** The instance buffer of a sprite op, made ahead of its first draw. */
  uploadSprites(op: SpriteOp): void {
    if (!op.count) return;
    if (!this.counting) this.preparing?.sprites.add(op.instances);
    if (!this.spriteBuffers.has(op.instances)) this.makeSpriteBuffer(op);
  }
  private makeSpriteBuffer(op: SpriteOp): SpriteBuffer {
    const gl = this.gl,
      buffer = gl.createBuffer();
    if (!buffer) throw new GpuRasterError('Cannot allocate sprite buffer');
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, op.instances.subarray(0, op.count * SPRITE_STRIDE), gl.STATIC_DRAW);
    if (this.commands) this.commands.submitted++;
    const bytes = op.count * SPRITE_STRIDE * 4;
    const held = { buffer, bytes, used: this.epoch, allocation: gpuContext(gl).ledger.charge({ owner: 'vector:sprites', priority: 'required', bytes })! };
    this.spriteBuffers.set(op.instances, held);
    this.spriteCapacity += held.bytes;
    this.evictSprites();
    return held;
  }

  private evictSprites(): void {
    for (const [op, held] of this.spriteBuffers) {
      if (this.spriteCapacity <= SPRITE_BUDGET) return;
      if (held.used === this.epoch || this.prepared.sprites.has(op) || this.preparing?.sprites.has(op)) continue;
      this.gl.deleteBuffer(held.buffer);
      held.allocation.release();
      this.spriteBuffers.delete(op);
      this.spriteCapacity -= held.bytes;
    }
  }
  private evictTextures(limit: number): void {
    for (const [source, t] of this.textures) {
      if (this.textureBytes <= limit) return;
      if (t.used === this.epoch || this.prepared.textures.has(source) || this.preparing?.textures.has(source)) continue;
      this.dropTexture(source, t);
    }
  }
  private dropTexture(source: ImageSource | ImageData, t: TextureData, deleteHandle = true): void {
    if (t.contour) {
      if (--t.contour.users === 0) {
        contourTextures.get(this.gl)?.delete(source);
        if (deleteHandle) this.gl.deleteTexture(t.texture);
      }
    } else if (deleteHandle) this.gl.deleteTexture(t.texture);
    this.textures.delete(source);
    this.textureBytes -= t.bytes;
  }
  private releaseFan(entry: GeometryData): void {
    if (!entry.fan) return;
    this.geometryRevision++;
    this.arena.release(entry.fan);
    entry.bytes -= entry.fan.bytes;
    entry.fan = undefined;
  }
  private release(entry: GeometryData): void {
    this.geometryRevision++;
    this.arena.release(entry.fan ?? null);
    for (const slices of entry.strokes.values()) for (const slice of slices) this.arena.release(slice);
  }
  private evict = (): boolean => {
    for (const [path, entry] of this.cache) {
      if (this.pinned.has(entry) || this.prepared.geometry.has(entry) || this.preparing?.geometry.has(entry)) continue;
      this.release(entry);
      this.cache.delete(path);
      return true;
    }
    return false;
  };

  dispose(): void {
    this.arena.dispose();
    this.cache.clear();
    this.pinned.clear();
    this.prepared = new PreparedInputs();
    this.preparing = undefined;
    for (const [source, t] of this.textures) this.dropTexture(source, t);
    for (const held of this.spriteBuffers.values()) {
      this.gl.deleteBuffer(held.buffer);
      held.allocation.release();
    }
    this.spriteBuffers.clear();
    this.spriteCapacity = 0;
  }
  /** The context was lost: every handle died with it; forget them without a GL call. */
  drop(): void {
    this.geometryRevision++;
    this.arena.forget();
    this.arena = new Arena(this.gl, this.commands);
    this.cache.clear();
    this.pinned.clear();
    this.prepared = new PreparedInputs();
    this.preparing = undefined;
    for (const [source, t] of this.textures) this.dropTexture(source, t, false);
    for (const held of this.spriteBuffers.values()) held.allocation.release();
    this.spriteBuffers.clear();
    this.spriteCapacity = 0;
  }
}
