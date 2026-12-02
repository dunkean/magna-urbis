import { createTexture, type TextureRequest } from '../gpu/targets';
import { ROAD_SQUEEZE_GLSL } from '../steepRoads';
import { MAX_SHAPE_BLOCKS, SHAPE_BLOCK, SHAPE_SIDE, SHAPE_STEP, SQUEEZE_SIDE, SQUEEZE_STEP, type GroundShape } from './groundShape';
import { checkWorldUpload, releaseWorldTexture, type WorldTexture } from './worldTexture';

const BLOCKS_PER_LAYER = 4;
// +1 encodes missing height or squeeze as zero, leaving an independent ID for each field.
const SLOT_BITS = Math.ceil(Math.log2(MAX_SHAPE_BLOCKS + 1));
const SLOT_MASK = (1 << SLOT_BITS) - 1;

/** The index addresses four blocks per layer, so 256 WebGL2 layers cover all retained shapes.
 * Each block includes its edge nodes, which keeps linear filtering inside it. */
const SHAPE_ADDRESS_GLSL = `
uniform highp usampler2D uShapeIndex;
ivec2 shapeBlock(vec2 p) { return ivec2(floor(p / ${SHAPE_BLOCK}.0)); }
vec3 shapeAddress(vec2 node, int slot, float side) {
  vec2 offset = vec2(float(slot & 1), float((slot >> 1) & 1)) * side;
  return vec3((offset + node + 0.5) / (side * 2.0), float(slot >> 2));
}`;

export const GROUND_SHAPE_GLSL = `
uniform highp sampler2DArray uShape;
uniform int uShapeSide;
${SHAPE_ADDRESS_GLSL}
int shapeSlot(ivec2 block) {
  if (any(lessThan(block, ivec2(0))) || any(greaterThanEqual(block, ivec2(uShapeSide)))) return -1;
  return int(texelFetch(uShapeIndex, block, 0).r & ${SLOT_MASK}u) - 1;
}
float shapeMove(vec2 p, ivec2 block, int slot) {
  vec2 node = (p - vec2(block) * ${SHAPE_BLOCK}.0) / ${SHAPE_STEP}.0;
  return textureLod(uShape, shapeAddress(node, slot, ${SHAPE_SIDE}.0), 0.0).r;
}
float shapeMove(vec2 p) {
  ivec2 block = shapeBlock(p);
  int slot = shapeSlot(block);
  if (slot < 0) return 0.0;
  return shapeMove(p, block, slot);
}`;

export const ROAD_SQUEEZE_FIELD_GLSL = `
uniform highp sampler2DArray uSqueeze;
uniform int uSqueezeSide;
${SHAPE_ADDRESS_GLSL}
${ROAD_SQUEEZE_GLSL}
vec2 roadSqueeze(vec2 p, float rise) {
  ivec2 block = shapeBlock(p);
  if (any(lessThan(block, ivec2(0))) || any(greaterThanEqual(block, ivec2(uSqueezeSide)))) return vec2(0.0);
  int slot = int(texelFetch(uShapeIndex, block, 0).r >> ${SLOT_BITS}u) - 1;
  if (slot < 0) return vec2(0.0);
  vec2 node = (p - vec2(block) * ${SHAPE_BLOCK}.0) / ${SQUEEZE_STEP}.0;
  return squeezePush(textureLod(uSqueeze, shapeAddress(node, slot, ${SQUEEZE_SIDE}.0), 0.0), rise);
}`;

interface ShapeStorage {
  drawn: WorldTexture;
  squeeze?: WorldTexture;
  index: WorldTexture;
  capacity: number;
  squeezeSlots: Int16Array;
}

function uploadBlock(gl: WebGL2RenderingContext, side: number, format: number, slot: number, data: Float32Array): void {
  gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, (slot & 1) * side, ((slot >> 1) & 1) * side, slot >> 2, side, side, 1, format, gl.FLOAT, data);
}

function uploadIndex(gl: WebGL2RenderingContext, index: WebGLTexture, shape: GroundShape | undefined, squeezeSlots: Int16Array): void {
  const count = shape?.index.length ?? 1;
  const data = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const slot = shape?.index[i] ?? -1;
    data[i] = (slot + 1) | (((squeezeSlots[slot] ?? -1) + 1) << SLOT_BITS);
  }
  gl.bindTexture(gl.TEXTURE_2D, index);
  const side = shape?.side ?? 1;
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, side, side, gl.RED_INTEGER, gl.UNSIGNED_INT, data);
}

export class GroundShapeTexture {
  private storage?: ShapeStorage;
  private uploaded?: GroundShape;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  get current(): GroundShape | undefined {
    return this.uploaded;
  }

  get side(): number {
    return this.uploaded?.side ?? 0;
  }

  get squeezeSide(): number {
    return this.uploaded?.squeezed ? this.uploaded.side : 0;
  }

  prepare(shape: GroundShape | undefined): void {
    const previous = this.storage;
    if (previous && this.uploaded === shape) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_IMAGES, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    try {
      if (shape && previous && shape.base && shape.base === this.uploaded && this.update(previous, shape, shape.base)) return;
      const next = this.create(shape);
      this.dispose();
      this.storage = next;
      this.uploaded = shape;
    } finally {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    }
  }

  private create(shape: GroundShape | undefined): ShapeStorage {
    const gl = this.gl;
    const count = shape?.drawn.length ?? 0;
    // Keep room for local edits without adding a full 32 blocks to every small shape.
    const capacity = Math.min(MAX_SHAPE_BLOCKS, Math.ceil(count / 16) * 16);
    const squeezeSlots = new Int16Array(count).fill(-1);
    let squeezed = 0;
    for (let i = 0; i < count; i++) if (shape!.squeeze[i]) squeezeSlots[i] = squeezed++;
    const textures: WorldTexture[] = [];
    const alloc = (width: number, layers: number | undefined, format: TextureRequest['format']): WorldTexture => {
      const storage = createTexture(gl, { owner: 'world:shape', priority: 'required', width, height: width, layers, format, filter: format === 'R32UI' ? 'nearest' : 'linear' });
      if (!storage.ok) throw new Error(`Shaped ground ${format} allocation: ${storage.reason}`);
      textures.push(storage);
      return storage;
    };
    try {
      const drawn = alloc(count ? SHAPE_SIDE * 2 : 1, Math.max(1, capacity / BLOCKS_PER_LAYER), 'R16F');
      const squeeze = squeezed ? alloc(SQUEEZE_SIDE * 2, Math.ceil(squeezed / BLOCKS_PER_LAYER), 'RGBA16F') : undefined;
      const index = alloc(shape?.side ?? 1, undefined, 'R32UI');
      checkWorldUpload(gl, 'Shaped ground upload', () => {
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, drawn.handle);
        for (let i = 0; i < count; i++) uploadBlock(gl, SHAPE_SIDE, gl.RED, i, shape!.drawn[i]);
        if (squeeze) {
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, squeeze.handle);
          for (let i = 0; i < count; i++) if (squeezeSlots[i] >= 0) uploadBlock(gl, SQUEEZE_SIDE, gl.RGBA, squeezeSlots[i], shape!.squeeze[i]!);
        }
        uploadIndex(gl, index.handle, shape, squeezeSlots);
      });
      return { drawn, squeeze, index, capacity, squeezeSlots };
    } catch (error) {
      for (const texture of textures) releaseWorldTexture(gl, texture);
      throw error;
    }
  }

  /** Regional edits keep the road field and the existing block IDs. */
  private update(storage: ShapeStorage, shape: GroundShape, base: GroundShape): boolean {
    const count = shape.drawn.length;
    if (count > storage.capacity || shape.side !== base.side || shape.squeeze.some((nodes, i) => nodes !== base.squeeze[i])) return false;
    const gl = this.gl;
    try {
      checkWorldUpload(gl, 'Shaped ground edit', () => {
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, storage.drawn.handle);
        for (const slot of shape.touched) uploadBlock(gl, SHAPE_SIDE, gl.RED, slot, shape.drawn[slot]);
        if (count !== base.drawn.length) uploadIndex(gl, storage.index.handle, shape, storage.squeezeSlots);
      });
    } catch (error) {
      // A partial in-place upload is no longer a coherent version of either shape.
      this.dispose();
      throw error;
    }
    this.uploaded = shape;
    return true;
  }

  /** Binds the drawn heights, block index and squeeze to consecutive texture units. */
  bind(unit: number, on = true): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, on ? (this.storage?.drawn.handle ?? null) : null);
    gl.activeTexture(gl.TEXTURE0 + unit + 1);
    gl.bindTexture(gl.TEXTURE_2D, on ? (this.storage?.index.handle ?? null) : null);
    gl.activeTexture(gl.TEXTURE0 + unit + 2);
    // Both samplers require a complete float array. uSqueezeSide is zero when it uses the drawn array.
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, on ? ((this.storage?.squeeze ?? this.storage?.drawn)?.handle ?? null) : null);
  }

  contextLost(): void {
    this.dispose(true);
  }

  dispose(lost = this.gl.isContextLost()): void {
    if (this.storage) {
      const { drawn, squeeze, index } = this.storage;
      releaseWorldTexture(this.gl, drawn, lost);
      if (squeeze) releaseWorldTexture(this.gl, squeeze, lost);
      releaseWorldTexture(this.gl, index, lost);
    }
    this.storage = this.uploaded = undefined;
  }
}
