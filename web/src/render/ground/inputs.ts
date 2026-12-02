/**
 * World textures of the GPU bake: the MaterialSource grids, transformed as the Rust source.rs did at ingest (provenance:
 * assemble.ts), and module-owned textures. Uploaded once per world revision (a grid is uploaded again only when its
 * raster object changes), never per tile. The mips Rust builds at ingest (HeightPyramid, ByteTexture) are built here
 * the same way and uploaded as explicit levels read with texelFetch.
 */
import type { MaterialRaster, MaterialSource } from '../../v2/display/materialTileProtocol';
import type { AnyGroundBakeContext, GroundInput, AnyGroundModule, GroundTextureData, GroundUniformValue } from './module';

const f = Math.fround;

/** relief.rs HeightPyramid::new mips: f64 sums of four f32 controls, times 0.25, back to f32, while the side is even. */
export function heightLevels(controls: Float32Array, size: number): Float32Array[] {
  const levels = [controls];
  for (let n = size; n > 1 && n % 2 === 0; n /= 2) {
    const prev = levels[levels.length - 1],
      half = n / 2,
      level = new Float32Array(half * half);
    for (let i = 0; i < half * half; i++) {
      const j = 2 * (Math.floor(i / half) * n + (i % half));
      level[i] = (prev[j] + prev[j + 1] + prev[j + n] + prev[j + n + 1]) * 0.25;
    }
    levels.push(level);
  }
  return levels;
}

export function heightMipCount(size: number): number {
  let count = 0;
  for (let n = size; n > 1 && n % 2 === 0; n /= 2) count++;
  return count;
}

/** forest.rs ByteTexture::new mips: each texel is raster.rs Bilinear::at of its centre on the finer level, in f32, rounded. */
export function byteLevels(rgba: Uint8Array, size: number): Uint8Array[] {
  const levels = [rgba];
  for (let side = size; side >= 2; side = Math.floor(side / 2)) {
    const prev = levels[levels.length - 1],
      next = Math.floor(side / 2),
      level = new Uint8Array(next * next * 4);
    const coord = (i: number): [number, number, number] => {
      const p = Math.min(Math.max(f(f(f(f(i + 0.5) / next) * side) - 0.5), 0), side - 1);
      const lo = Math.trunc(p);
      return [lo, Math.min(lo + 1, side - 1), f(p - lo)];
    };
    const mix = (a: number, b: number, t: number): number => f(a + f(f(b - a) * t));
    for (let y = 0; y < next; y++) {
      const [iy, jy, v] = coord(y);
      for (let x = 0; x < next; x++) {
        const [ix, jx, u] = coord(x);
        for (let c = 0; c < 4; c++) {
          const at = (px: number, py: number): number => prev[(py * side + px) * 4 + c];
          level[(y * next + x) * 4 + c] = Math.round(mix(mix(at(ix, iy), at(jx, iy), u), mix(at(ix, jy), at(jx, jy), u), v));
        }
      }
    }
    levels.push(level);
  }
  return levels;
}

/** Module formats plus the exact-byte integer formats of the Rust byte grids. */
type Format = GroundTextureData['format'] | 'r8ui' | 'rgba8ui';
export interface GridTexture {
  /** Sampler uniform name. */
  name: string;
  format: Format;
  size: number;
  levels: readonly ArrayBufferView[];
}

const GRID_FORMAT: Record<GroundInput, Format> = { height: 'r32f', cave: 'r8ui', shore: 'rg32f', coast: 'r32f', lake: 'rg32f', lakeCoverage: 'r8ui', forest: 'rgba8ui', bank: 'rgba8ui', occupation: 'rgba8ui', landDetail: 'rgba8ui', beach: 'r8ui' };
const MIPMAPPED = new Set<GroundInput>(['forest', 'bank', 'occupation', 'landDetail']);
const samplerOf = (input: GroundInput): string => `u${input[0].toUpperCase()}${input.slice(1)}`;
const CHANNELS: Record<string, number> = { r8: 1, r8ui: 1, rg8: 2, rgba8: 4, rgba8ui: 4, r32f: 1, rg32f: 2, rgba32f: 4, r32ui: 1, rgba32ui: 4 };

/** The texture levels of one grid as the shaders read it; an absent grid is one zero texel. */
export function gridTexture(input: GroundInput, raster: MaterialRaster<Float32Array | Uint8Array> | undefined): GridTexture {
  const format = GRID_FORMAT[input];
  if (!raster) return { name: samplerOf(input), format, size: 1, levels: [format.endsWith('f') ? new Float32Array(CHANNELS[format]) : new Uint8Array(CHANNELS[format])] };
  const { n, data } = raster;
  const levels = input === 'height' ? heightLevels(data as Float32Array, n) : MIPMAPPED.has(input) ? byteLevels(data as Uint8Array, n) : [data];
  return { name: samplerOf(input), format, size: n, levels };
}

/** Rectangles (origin, width, highest level) and presence flags of every grid, as inputs.glsl reads them. */
export function gridUniforms(source: MaterialSource): Record<string, GroundUniformValue> {
  const uniforms: Record<string, GroundUniformValue> = {};
  const { height } = source;
  for (const input of ['height', 'cave', 'shore', 'coast', 'lake', 'lakeCoverage', 'forest', 'bank', 'occupation', 'landDetail', 'beach'] as const) {
    // A ForestField without stands keeps a 1x1 stand over the source rectangle (ForestField::land_only); the bank shares the stand's extent.
    const raster = source[input] ?? (input === 'forest' || input === 'bank' ? (source.forest ?? height) : height);
    const top = input === 'height' ? heightMipCount(raster.n) : MIPMAPPED.has(input) && source[input] ? Math.floor(Math.log2(raster.n)) : 0;
    uniforms[`${samplerOf(input)}Rect`] = [f(raster.x), f(raster.y), f(raster.width), top];
    if (input !== 'height') uniforms[`uHas${input[0].toUpperCase()}${input.slice(1)}`] = source[input] ? 1 : 0;
  }
  uniforms.uHasForestField = source.forest || source.occupation || source.landDetail || source.beach ? 1 : 0;
  uniforms.uBakeOrigin = [f(height.x), f(height.y)];
  return uniforms;
}

interface GlFormat {
  internal: number;
  format: number;
  type: number;
}

function glFormat(gl: WebGL2RenderingContext, format: Format): GlFormat {
  switch (format) {
    case 'r8':
      return { internal: gl.R8, format: gl.RED, type: gl.UNSIGNED_BYTE };
    case 'rg8':
      return { internal: gl.RG8, format: gl.RG, type: gl.UNSIGNED_BYTE };
    case 'rgba8':
      return { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE };
    case 'r8ui':
      return { internal: gl.R8UI, format: gl.RED_INTEGER, type: gl.UNSIGNED_BYTE };
    case 'rgba8ui':
      return { internal: gl.RGBA8UI, format: gl.RGBA_INTEGER, type: gl.UNSIGNED_BYTE };
    case 'r32f':
      return { internal: gl.R32F, format: gl.RED, type: gl.FLOAT };
    case 'rg32f':
      return { internal: gl.RG32F, format: gl.RG, type: gl.FLOAT };
    case 'rgba32f':
      return { internal: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT };
    case 'r32ui':
      return { internal: gl.R32UI, format: gl.RED_INTEGER, type: gl.UNSIGNED_INT };
    case 'rgba32ui':
      return { internal: gl.RGBA32UI, format: gl.RGBA_INTEGER, type: gl.UNSIGNED_INT };
  }
}

/** Uploads levels with nearest filtering only: every read is a texelFetch at an explicit level. */
function upload(gl: WebGL2RenderingContext, texture: WebGLTexture, format: Format, width: number, height: number, levels: readonly (ArrayBufferView | ImageBitmap)[]): void {
  const { internal, format: layout, type } = glFormat(gl, format);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, levels.length, internal, width, height);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
  // Decoded images go in as stored: no premultiply, no colour conversion, rows top-first like the grids.
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  for (const [level, data] of levels.entries()) {
    if (ArrayBuffer.isView(data)) gl.texSubImage2D(gl.TEXTURE_2D, level, 0, 0, Math.max(1, width >> level), Math.max(1, height >> level), layout, type, data);
    else gl.texSubImage2D(gl.TEXTURE_2D, level, 0, 0, layout, type, data);
  }
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels.length > 1 ? gl.NEAREST_MIPMAP_NEAREST : gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, levels.length - 1);
  for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
}

interface Resident {
  texture: WebGLTexture;
  /** The raster object or module texture data it holds. */
  from: unknown;
}

/** Textures by sampler name and the world/recipe uniforms of one bake context. */
export class GroundInputs {
  private readonly resident = new Map<string, Resident>();
  private context?: AnyGroundBakeContext;
  private moduleSet?: readonly AnyGroundModule[];
  private values: Record<string, GroundUniformValue> = {};
  /**
   * Per module: its last `textures()` result. A module returns the same array or promise while its data is unchanged
   * (rivers.ts keys its pack on the river arrays, the painted atlas keeps its promise), so a recipe-only revision
   * re-uploads nothing. A promise's arrival or failure belongs to that request only: a later request (new data, or a
   * retry after a failure) replaces both.
   */
  private readonly requests = new Map<string, unknown>();
  private readonly waiting = new Set<string>();
  private readonly arrived = new Map<string, readonly GroundTextureData[]>();
  private readonly failures = new Map<string, unknown>();
  /** Bumped when textures or uniforms change: programs bound to an older value re-bind. */
  revision = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** Brings the textures and uniforms to this context. Cheap when nothing changed (identity checks). False while this
   * context's module textures are still being fetched; throws when one of them failed. */
  update(context: AnyGroundBakeContext, modules: readonly AnyGroundModule[]): boolean {
    if (context !== this.context || modules !== this.moduleSet) this.configure(context, modules);
    if (this.arrived.size) {
      for (const [name, list] of this.arrived) {
        this.waiting.delete(name);
        this.placeModule(list);
      }
      this.arrived.clear();
      this.revision++;
    }
    for (const module of modules) if (this.failures.has(module.name)) throw this.failures.get(module.name);
    return !modules.some(module => this.waiting.has(module.name));
  }

  private configure(context: AnyGroundBakeContext, modules: readonly AnyGroundModule[]): void {
    const gl = this.gl;
    for (const input of ['height', 'cave', 'shore', 'coast', 'lake', 'lakeCoverage', 'forest', 'bank', 'occupation', 'landDetail', 'beach'] as const) {
      const raster = context.source[input];
      const name = samplerOf(input);
      const held = this.resident.get(name);
      if (held && held.from === (raster ?? input)) continue;
      const grid = gridTexture(input, raster);
      this.place(name, raster ?? input, held, texture => upload(gl, texture, grid.format, grid.size, grid.size, grid.levels));
    }
    const values: Record<string, GroundUniformValue> = gridUniforms(context.source);
    for (const module of modules) {
      Object.assign(values, module.uniforms(context));
      if (!module.textures) continue;
      const request = module.textures(context);
      if (request === this.requests.get(module.name)) continue;
      this.requests.set(module.name, request);
      this.failures.delete(module.name);
      this.arrived.delete(module.name);
      if (!(request instanceof Promise)) {
        this.waiting.delete(module.name);
        this.placeModule(request);
        continue;
      }
      this.waiting.add(module.name);
      request.then(
        list => {
          if (this.requests.get(module.name) === request) this.arrived.set(module.name, list);
        },
        error => {
          if (this.requests.get(module.name) !== request) return;
          this.waiting.delete(module.name);
          this.failures.set(module.name, error);
          // The next context asks again (the module dropped its failed promise).
          this.requests.delete(module.name);
        },
      );
    }
    values.uBakeHeight = [f(context.heightEncoding.min), f(context.heightEncoding.span)];
    this.values = values;
    this.context = context;
    this.moduleSet = modules;
    this.revision++;
  }

  /** A texture whose data buffer is already resident is not uploaded again. */
  private placeModule(textures: readonly GroundTextureData[]): void {
    for (const data of textures) {
      const held = this.resident.get(data.name);
      if (held?.from !== data.data) this.place(data.name, data.data, held, texture => upload(this.gl, texture, data.format, data.width, data.height, [data.data]));
    }
  }

  private place(name: string, from: unknown, held: Resident | undefined, fill: (texture: WebGLTexture) => void): void {
    // texStorage is immutable: a changed grid gets a new texture.
    if (held) this.gl.deleteTexture(held.texture);
    const texture = this.gl.createTexture()!;
    fill(texture);
    this.resident.set(name, { texture, from });
  }

  texture(name: string): WebGLTexture | undefined {
    return this.resident.get(name)?.texture;
  }

  uniforms(): Readonly<Record<string, GroundUniformValue>> {
    return this.values;
  }

  dispose(): void {
    if (!this.gl.isContextLost()) for (const { texture } of this.resident.values()) this.gl.deleteTexture(texture);
    this.resident.clear();
    this.context = undefined;
    this.moduleSet = undefined;
    this.requests.clear();
    this.waiting.clear();
    this.arrived.clear();
    this.failures.clear();
  }
}
