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
const BANK_END = 2;
const SIDE = 512,
  STEP = 0.5,
  SPAN = SIDE * STEP,
  UNIT = 8;

function smooth(t: number): number {
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
}

function sample(grid: MaterialRaster<Uint8Array | Float32Array>, x: number, y: number, stride = 1): number {
  const { n, width, data } = grid;
  const u = Math.max(0, Math.min(n - 1, ((x - grid.x) * n) / width - 0.5));
  const v = Math.max(0, Math.min(n - 1, ((y - grid.y) * n) / width - 0.5));
  const i = Math.floor(u),
    j = Math.floor(v),
    fx = u - i,
    fy = v - j;
  const a = (j * n + i) * stride,
    b = a + (j < n - 1 ? n * stride : 0),
    dx = i < n - 1 ? stride : 0;
  return (data[a] * (1 - fx) + data[a + dx] * fx) * (1 - fy) + (data[b] * (1 - fx) + data[b + dx] * fx) * fy;
}

/** Reuse the finest capsule index of the water bake. It already includes the
 * interpolated widths, moat cuts and season of the displayed river network. */
export class RiverBed {
  private readonly cell: number;
  // Evaluate the longitudinal profile once, directly on the uncut relief.
  // Never call heightAt here: that would sample this same channel recursively.
  private readonly profiles = new Map<number, Float32Array>();
  private priorities?: Float32Array;
  private target = 0;
  private weight = 0;
  constructor(
    private readonly pack: RiverPack,
    private readonly source: MaterialSource,
    private readonly terrain: TerrainHeights,
  ) {
    this.cell = pack.levels ? new Float32Array(pack.index.buffer, pack.index.byteOffset + 8, 1)[0] : 1;
  }

  private line(i: number, t: number, dx: number, dy: number): number {
    let levels = this.profiles.get(i);
    if (!levels) {
      const { capsules: c, origin } = this.pack;
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 4));
      levels = new Float32Array(n + 1);
      for (let k = 0; k <= n; k++) {
        const x = c[i] - origin[0] + dx * (k / n),
          y = c[i + 1] - origin[1] + dy * (k / n);
        levels[k] = Math.max(0, this.terrain.naturalAt(x, y) - CHANNEL_DEPTH);
      }
      this.profiles.set(i, levels);
    }
    const u = t * (levels.length - 1),
      lo = Math.min(levels.length - 2, Math.floor(u));
    return levels[lo] + (levels[lo + 1] - levels[lo]) * (u - lo);
  }

  // The wet section is level from bank to bank. Only dry ground rises
  // to the lip, then blends back into the original hillside. At bends and
  // junctions the closest wet centreline wins over every dry shoulder.
  private section(i: number, x: number, y: number, best: number): number {
    const c = this.pack.capsules;
    if (c[i + 8] < 0 || c[i + 6] <= 0) return best;
    const dx = c[i + 2] - c[i],
      dy = c[i + 3] - c[i + 1];
    const px = x - c[i],
      py = y - c[i + 1];
    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / Math.max(1e-12, dx * dx + dy * dy)));
    const width = c[i + 4] + (c[i + 5] - c[i + 4]) * t;
    // Most candidates in a spatial bin miss the wet channel and both
    // shoulders. A dry point cannot outrank a nearer bank already found.
    const squared = (px - dx * t) ** 2 + (py - dy * t) ** 2;
    const reach = 0.5 * width + Math.max(0, BANK_END - best);
    if (squared > reach * reach) return best;
    const distance = Math.sqrt(squared);
    const dry = distance - 0.5 * width;
    const rank = dry > 0 ? BANK_END - dry : BANK_END + 1 - distance / Math.max(0.001, 0.5 * width);
    if (rank <= best) return best;
    const lip = Math.min(0.3, 0.05 + 0.0175 * width);
    this.target = this.line(i, t, dx, dy) + lip * smooth((dry - 0.25) / 0.5);
    this.weight = (1 - smooth((dry - 0.8) / (BANK_END - 0.8))) * this.land(x, y);
    return rank;
  }

  private land(x: number, y: number): number {
    const { coast, lakeCoverage, lake } = this.source;
    let share = coast ? smooth(-sample(coast, x, y) / 2) : 1;
    if (lakeCoverage) share *= 1 - smooth(sample(lakeCoverage, x, y) / 127);
    if (lake) share *= smooth(-sample(lake, x, y, 4) * 2);
    return share;
  }

  /** Map coordinates are local, while the bake's records include the terrain origin. */
  levelAt(x: number, y: number, ground: number): number {
    const { index, origin } = this.pack,
      n = index[1];
    const i = Math.floor(x / this.cell),
      j = Math.floor(y / this.cell);
    if (i < 0 || j < 0 || i >= n || j >= n) return ground;
    const slot = index[0] + j * n + i;
    let best = 0;
    for (let k = index[slot]; k < index[slot + 1]; k++) best = this.section(index[k] * RIVER_INSTANCE_FLOATS, x + origin[0], y + origin[1], best);
    return best ? ground + this.weight * (this.target - ground) : ground;
  }

  /** Premultiply the water level by its influence, so filtering across the
   * dry edge cannot interpolate a mountain down towards sea level. */
  raster(left: number, top: number, pixels: Float32Array): boolean {
    const priority = (this.priorities ??= new Float32Array(SIDE * SIDE));
    priority.fill(0);
    const { index, origin, capsules: c } = this.pack,
      n = index[1];
    const ids = new Set<number>();
    for (let y = Math.max(0, Math.floor(top / this.cell)); y < n && y * this.cell < top + SPAN; y++)
      for (let x = Math.max(0, Math.floor(left / this.cell)); x < n && x * this.cell < left + SPAN; x++) {
        const slot = index[0] + y * n + x;
        for (let k = index[slot]; k < index[slot + 1]; k++) ids.add(index[k]);
      }
    pixels.fill(0);
    left += origin[0];
    top += origin[1];
    let wet = false;
    for (const id of ids) {
      const i = id * RIVER_INSTANCE_FLOATS;
      const r = Math.max(c[i + 4], c[i + 5]) * 0.5 + BANK_END;
      // Clamp-to-edge must read dry land if the camera jumps between work and draw.
      const x0 = Math.max(1, Math.floor((Math.min(c[i], c[i + 2]) - r - left) / STEP));
      const x1 = Math.min(SIDE - 1, Math.ceil((Math.max(c[i], c[i + 2]) + r - left) / STEP));
      const y0 = Math.max(1, Math.floor((Math.min(c[i + 1], c[i + 3]) - r - top) / STEP));
      const y1 = Math.min(SIDE - 1, Math.ceil((Math.max(c[i + 1], c[i + 3]) + r - top) / STEP));
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const at = y * SIDE + x;
          const a = left + (x + 0.5) * STEP,
            b = top + (y + 0.5) * STEP;
          const rank = this.section(i, a, b, priority[at]);
          if (rank > priority[at]) {
            priority[at] = rank;
            pixels[2 * at] = this.target * this.weight;
            pixels[2 * at + 1] = this.weight;
            if (this.weight) wet = true;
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
  private pixels?: Float32Array;
  private terrain?: TerrainHeights;
  private revision = -1;
  private texture?: WorldTexture;
  private left = Infinity;
  private top = Infinity;
  active = false;

  prepare(gl: WebGL2RenderingContext, terrain: TerrainHeights, camera: FrameCamera, context?: AnyGroundBakeContext): boolean {
    if (terrain !== this.terrain || terrain.revision !== this.revision || context?.source !== this.context?.source || context?.configuration !== this.context?.configuration) {
      this.terrain = terrain;
      this.revision = terrain.revision;
      this.context = context;
      this.bed = undefined;
      this.left = Infinity;
      if (context?.configuration?.rivers?.length && context.recipe.kind === 'physical' && context.recipe.water?.visible) {
        const pack = riverPack({ ...context, recipe: context.recipe });
        if (pack.levels) this.bed = new RiverBed(pack, context.source, terrain);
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
    const pixels = (this.pixels ??= new Float32Array(2 * SIDE * SIDE));
    if (!this.bed.raster(this.left, this.top, pixels)) return changed;
    if (!this.texture) {
      const made = createTexture(gl, { owner: 'world:river-bed', priority: 'required', format: 'RG32F', filter: 'nearest', width: SIDE, height: SIDE });
      if (!made.ok) {
        terrain.riverBed = this.bed = undefined;
        return changed;
      }
      this.texture = made;
    }
    try {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture.handle);
      checkWorldUpload(gl, 'River bed', () => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIDE, SIDE, gl.RG, gl.FLOAT, pixels));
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
    if (this.active) gl.uniform3f(u.uChannel, this.left, this.top, rise);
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
    this.terrain = undefined;
    this.texture = this.bed = this.context = undefined;
    this.left = Infinity;
    this.active = false;
  }
}
