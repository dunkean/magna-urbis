import { RIVER_INSTANCE_FLOATS } from '../../ui/terrain/riverProfiles';
import type { AnyGroundBakeContext } from '../ground/module';
import { riverPack, type RiverPack } from '../ground/modules/rivers';
import type { MaterialRaster, MaterialSource } from '../ground/source';
import { createTexture } from '../gpu/targets';
import type { FrameCamera } from './contract';
import type { TerrainHeights } from './heights';
import type { TerrainUniforms } from './terrainMesh';
import { checkWorldUpload, releaseWorldTexture, type WorldTexture } from './worldTexture';

export const CHANNEL_DEPTH = 0.12;
const SIDE = 512, STEP = 0.5, SPAN = SIDE * STEP, UNIT = 8;

function smooth(t: number): number {
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
}

function sample(grid: MaterialRaster<Uint8Array | Float32Array>, x: number, y: number, stride = 1): number {
  const { n, width, data } = grid;
  const u = Math.max(0, Math.min(n - 1, (x - grid.x) * n / width - 0.5));
  const v = Math.max(0, Math.min(n - 1, (y - grid.y) * n / width - 0.5));
  const i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j;
  const a = (j * n + i) * stride, b = a + (j < n - 1 ? n * stride : 0), dx = i < n - 1 ? stride : 0;
  return (data[a] * (1 - fx) + data[a + dx] * fx) * (1 - fy) + (data[b] * (1 - fx) + data[b + dx] * fx) * fy;
}

/** Reuse the finest capsule index of the water bake. It already includes the
 * interpolated widths, moat cuts and season of the displayed river network. */
export class RiverBed {
  private readonly cell: number;
  constructor(private readonly pack: RiverPack, private readonly source: MaterialSource) {
    this.cell = pack.levels ? new Float32Array(pack.index.buffer, pack.index.byteOffset + 8, 1)[0] : 1;
  }

  private bank(i: number, x: number, y: number): number {
    const c = this.pack.capsules;
    if (c[i + 8] < 0 || c[i + 6] <= 0) return 0; // Plumes, inlets and dry beds.
    const dx = c[i + 2] - c[i], dy = c[i + 3] - c[i + 1];
    x -= c[i];
    y -= c[i + 1];
    const t = Math.max(0, Math.min(1, (dx * x + dy * y) / Math.max(1e-12, dx * dx + dy * dy)));
    const radius = 0.5 * (c[i + 4] + (c[i + 5] - c[i + 4]) * t);
    // Level across the thread, then ease through the waterline over a short bank.
    const inner = Math.min(0.35, 0.5 * radius);
    return smooth((radius + 0.45 - Math.sqrt((x - dx * t) ** 2 + (y - dy * t) ** 2)) / (0.45 + inner));
  }

  private land(x: number, y: number): number {
    const { coast, lakeCoverage, lake } = this.source;
    let share = coast ? smooth(-sample(coast, x, y) / 2) : 1;
    if (lakeCoverage) share *= 1 - smooth(sample(lakeCoverage, x, y) / 127);
    if (lake) share *= smooth(-sample(lake, x, y, 4) * 2);
    return share;
  }

  /** Map coordinates are local, while the bake's records include the terrain origin. */
  depthAt(x: number, y: number): number {
    const { index, origin } = this.pack, n = index[1];
    const i = Math.floor(x / this.cell), j = Math.floor(y / this.cell);
    if (i < 0 || j < 0 || i >= n || j >= n) return 0;
    const slot = index[0] + j * n + i;
    x += origin[0];
    y += origin[1];
    let depth = 0;
    for (let k = index[slot]; k < index[slot + 1] && depth < 1; k++)
      depth = Math.max(depth, this.bank(index[k] * RIVER_INSTANCE_FLOATS, x, y));
    return depth && CHANNEL_DEPTH * depth * this.land(x, y);
  }

  /** Rasterise only nearby capsule bounds. A confluence takes the greater
   * cut, never the sum. The lattice stays fixed as the window advances. */
  raster(left: number, top: number, bytes: Uint8Array): boolean {
    const { index, origin, capsules: c } = this.pack, n = index[1];
    const ids = new Set<number>();
    for (let y = Math.max(0, Math.floor(top / this.cell)); y < n && y * this.cell < top + SPAN; y++)
      for (let x = Math.max(0, Math.floor(left / this.cell)); x < n && x * this.cell < left + SPAN; x++) {
        const slot = index[0] + y * n + x;
        for (let k = index[slot]; k < index[slot + 1]; k++) ids.add(index[k]);
      }
    bytes.fill(0);
    left += origin[0];
    top += origin[1];
    let wet = false;
    for (const id of ids) {
      const i = id * RIVER_INSTANCE_FLOATS;
      const r = Math.max(c[i + 4], c[i + 5]) * 0.5 + 0.45;
      // Clamp-to-edge must read dry land if the camera jumps between work and draw.
      const x0 = Math.max(1, Math.floor((Math.min(c[i], c[i + 2]) - r - left) / STEP));
      const x1 = Math.min(SIDE - 1, Math.ceil((Math.max(c[i], c[i + 2]) + r - left) / STEP));
      const y0 = Math.max(1, Math.floor((Math.min(c[i + 1], c[i + 3]) - r - top) / STEP));
      const y1 = Math.min(SIDE - 1, Math.ceil((Math.max(c[i + 1], c[i + 3]) + r - top) / STEP));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const at = y * SIDE + x;
        if (bytes[at] === 255) continue;
        const a = left + (x + 0.5) * STEP, b = top + (y + 0.5) * STEP;
        const cut = this.bank(i, a, b);
        if (cut > 0) {
          bytes[at] = Math.max(bytes[at], Math.round(255 * cut * this.land(a, b)));
          if (bytes[at]) wet = true;
        }
      }
    }
    return wet;
  }
}

/** One local window shared by every terrain patch, independent of texture
 * tiers. The 96 m fade ends before either side of the window can be seen. */
export class RiverWindow {
  private context?: AnyGroundBakeContext;
  private bed?: RiverBed;
  private pixels?: Uint8Array;
  private texture?: WorldTexture;
  private left = Infinity;
  private top = Infinity;
  active = false;

  prepare(gl: WebGL2RenderingContext, terrain: TerrainHeights, camera: FrameCamera, context?: AnyGroundBakeContext): boolean {
    if (context?.source !== this.context?.source || context?.configuration !== this.context?.configuration) {
      this.context = context;
      this.bed = undefined;
      this.left = Infinity;
      if (context?.configuration?.rivers?.length && context.recipe.kind === 'physical' && context.recipe.water?.visible) {
        const pack = riverPack({ ...context, recipe: context.recipe });
        if (pack.levels) this.bed = new RiverBed(pack, context.source);
      }
    }
    terrain.riverBed = this.bed;
    const high = terrain.high + (terrain.shape?.high ?? 0) * terrain.exaggeration;
    if (!this.bed || !terrain.exaggeration || !camera.rise || camera.eye[2] - high * camera.rise >= 96) {
      const changed = this.active;
      this.active = false;
      this.left = Infinity;
      return changed;
    }
    const [x, y] = camera.eye;
    if (Math.abs(x - this.left - SPAN / 2) <= 28 && Math.abs(y - this.top - SPAN / 2) <= 28) return false;
    this.left = Math.round(x / 16) * 16 - SPAN / 2;
    this.top = Math.round(y / 16) * 16 - SPAN / 2;
    const changed = this.active;
    this.active = false;
    const pixels = this.pixels ??= new Uint8Array(SIDE * SIDE);
    if (!this.bed.raster(this.left, this.top, pixels)) return changed;
    if (!this.texture) {
      const made = createTexture(gl, { owner: 'world:river-bed', priority: 'required', format: 'R8', width: SIDE, height: SIDE });
      if (!made.ok) {
        terrain.riverBed = this.bed = undefined;
        return changed;
      }
      this.texture = made;
    }
    try {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture.handle);
      checkWorldUpload(gl, 'River bed', () => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIDE, SIDE, gl.RED, gl.UNSIGNED_BYTE, pixels));
      this.active = true;
    } catch (error) {
      releaseWorldTexture(gl, this.texture);
      this.texture = terrain.riverBed = this.bed = undefined;
      if (gl.isContextLost()) throw error;
      return changed;
    } finally {
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    return true;
  }

  bind(gl: WebGL2RenderingContext, u: TerrainUniforms, rise: number): void {
    gl.uniform1i(u.uBed, this.active ? UNIT : 1);
    if (this.active) gl.uniform3f(u.uChannel, this.left, this.top, CHANNEL_DEPTH * rise);
    else gl.uniform3f(u.uChannel, 0, 0, 0);
    if (this.active) {
      gl.activeTexture(gl.TEXTURE0 + UNIT);
      gl.bindTexture(gl.TEXTURE_2D, this.texture!.handle);
      gl.activeTexture(gl.TEXTURE0);
    }
  }

  unbind(gl: WebGL2RenderingContext): void {
    if (!this.active) return;
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
  }

  reset(gl: WebGL2RenderingContext, lost: boolean): void {
    if (this.texture) releaseWorldTexture(gl, this.texture, lost);
    this.texture = this.bed = this.context = undefined;
    this.left = Infinity;
    this.active = false;
  }
}
