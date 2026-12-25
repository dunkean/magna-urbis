/**
 * The direct paper ground of a moving view, retained (directGround.ts). The paper pass costs about 8 ms of GPU per
 * frame on an RTX 4090 at 2880×1620; in a pan almost all of it repeats the previous frame. While the view moves, the
 * pass renders into a texture on a world-aligned pixel grid and only the cells the motion exposes are rendered; the
 * frame shows the grid resampled to the view. At the grid's own footprint (a pan) the grid is sampled nearest, one
 * cell per pixel, at most half a pixel from the exact pass; the rest frame shows the same grid at that footprint
 * (restarting it after a zoom), so a pan ends without a visible redraw.
 *
 * The grid has a fixed footprint `metres` per cell, cell (i, j) covering world [i, i + 1) × [j, j + 1) × metres,
 * stored toroidally at texel (i mod width, j mod height): a pan writes only the new strips and never moves texels, a
 * zoom reuses the grid until its footprint drifts past REUSE_RATIO from the view's. A cell is the pass at its own
 * centre with the grid footprint, so strips rendered on different frames join without seams.
 */
import { createTexture } from '../gpu/targets';
import type { Allocation } from '../gpu/allocation';
import { gpuContext } from '../gpu/context';

/** Grid cells [x0, x1) × [y0, y1). */
export type CellRect = readonly [x0: number, y0: number, x1: number, y1: number];

/** The texture is this much larger than the target: a zoom out keeps the grid until the view needs more cells. */
const CACHE_OVERSIZE = 1.15;
/** View footprint / grid footprint kept: magnified up to 1/0.8 while zooming in, minified up to 1.15 zooming out. */
const REUSE_MIN = 0.8;
const REUSE_MAX = CACHE_OVERSIZE;

/** A zoom that leaves the grid's footprint shows the new grid through the old one for this long: the marks change size with the footprint, all of them in
 * that frame. */
const REGRID_FADE_MS = 180;

const empty = (r: CellRect): boolean => r[2] <= r[0] || r[3] <= r[1];

/** The cells of `needed` outside `valid`, as at most four rectangles (bands above and below, sides in between). */
export function exposedRects(valid: CellRect | undefined, needed: CellRect): CellRect[] {
  if (empty(needed)) return [];
  const [x0, y0, x1, y1] = needed;
  if (!valid || empty(valid) || valid[0] >= x1 || valid[2] <= x0 || valid[1] >= y1 || valid[3] <= y0) return [needed];
  const top = Math.max(y0, valid[1]),
    bottom = Math.min(y1, valid[3]);
  const out: CellRect[] = [];
  if (top > y0) out.push([x0, y0, x1, top]);
  if (bottom < y1) out.push([x0, bottom, x1, y1]);
  if (valid[0] > x0) out.push([x0, top, valid[0], bottom]);
  if (valid[2] < x1) out.push([valid[2], top, x1, bottom]);
  return out;
}

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** The texel rectangles of a cell rectangle no larger than the texture, split at the wrap: [cell x, cell y, texel x,
 * texel y, width, height]. */
export function toroidalPieces(rect: CellRect, width: number, height: number): [number, number, number, number, number, number][] {
  const out: [number, number, number, number, number, number][] = [];
  const spans = (from: number, to: number, side: number): [number, number, number][] => {
    const start = mod(from, side),
      length = to - from;
    return start + length <= side
      ? [[from, start, length]]
      : [
          [from, start, side - start],
          [from + side - start, 0, length - (side - start)],
        ];
  };
  for (const [cx, tx, w] of spans(rect[0], rect[2], width)) for (const [cy, ty, h] of spans(rect[1], rect[3], height)) out.push([cx, cy, tx, ty, w, h]);
  return out;
}

const VERTEX = '#version 300 es\nvoid main() {\n  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);\n  gl_Position = vec4(c * 2.0 - 1.0, 0.0, 1.0);\n}\n';
// Target pixel -> grid cell coordinates (uCell: x = fx * k.x + b.x, y = fy * k.y + b.y), the map's cells (uMapCells),
// premultiplied output: outside the map the paper cleared below shows, as where the pass discards. The alpha of a cell inside
// the map is 1 - the cover of the bank trees' crowns (directGround.glsl uDirectCrowns): the ground ignores it, uCrowns draws
// those crowns alone, over the water. uClip: the cells the grid holds; uStrength: how much of the picture it makes (a fade).
const FRAGMENT = `#version 300 es
precision highp float;
uniform highp sampler2D uCache;
uniform vec4 uCell;
uniform vec2 uMapCells;
uniform vec2 uSize;
uniform bool uCrowns;
uniform vec4 uClip;
uniform float uStrength;
out vec4 oColor;
void main() {
  vec2 cell = vec2(gl_FragCoord.x * uCell.x + uCell.y, gl_FragCoord.y * uCell.z + uCell.w);
  if (any(lessThan(cell, vec2(0.0))) || any(greaterThan(cell, uMapCells))) discard;
  if (any(lessThan(cell, uClip.xy)) || any(greaterThan(cell, uClip.zw))) discard;
  vec4 ground = texture(uCache, cell / uSize);
  bool rim = any(lessThan(cell, vec2(1.0))) || any(greaterThan(cell, uMapCells - 1.0));
  if (uCrowns) {
    if (rim || ground.a >= 1.0) discard;
    oColor = vec4(ground.rgb, 1.0) * (1.0 - ground.a) * uStrength;
  } else oColor = vec4(ground.rgb, rim ? ground.a : 1.0) * uStrength;
}
`;

export interface DirectCacheView {
  /** worldToPixel of the frame (y down). */
  worldToPixel: readonly [number, number, number, number];
  width: number;
  height: number;
  mapSize: number;
  /** `performance.now()` of the frame. */
  now: number;
}

/** Draws `pass(view)` into the bound framebuffer with uDirectView `view`; the caller's pass sets everything else. */
export type DirectPass = (view: readonly [number, number, number, number]) => void;

/** One world-aligned grid. Keep the last settled zoom while a second footprint is filled. */
class CacheGrid {
  texture?: WebGLTexture;
  allocation?: Allocation;
  framebuffer?: WebGLFramebuffer;
  width = 0;
  height = 0;
  metres = 0;
  valid?: CellRect;
  nearest = false;
  settled = false;
}

export class DirectCache {
  private grid = new CacheGrid();
  private previous = new CacheGrid();
  /** A third, optional grid: the one a long zoom has just left, while it fades. */
  private spare = new CacheGrid();
  /** The grid fading out over `grid`, since when, and the frame shown. */
  private from?: CacheGrid;
  private since = 0;
  private shown?: DirectCacheView;
  private program?: WebGLProgram;
  private uniforms?: { cell: WebGLUniformLocation | null; map: WebGLUniformLocation | null; size: WebGLUniformLocation | null; crowns: WebGLUniformLocation | null; clip: WebGLUniformLocation | null; strength: WebGLUniformLocation | null };
  private key: unknown[] = [];
  private failed = false;
  /** Cells rendered by the last `draw`, for the layer stats. */
  rendered = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly yieldGroundPages: (bytes: number) => void,
  ) {}

  /** Retained content no longer matches `key` (inputs, uniforms, light): forget it. */
  private keyed(key: unknown[]): void {
    if (key.length === this.key.length && key.every((value, i) => value === this.key[i])) return;
    this.key = key;
    this.grid.valid = this.previous.valid = this.spare.valid = this.from = undefined;
    this.grid.settled = this.previous.settled = false;
  }

  /** Shows the frame from the retained grid, rendering the cells it lacks. False when it cannot (no storage, a grid
   * larger than the texture): the caller draws the pass directly. Leaves `target` bound; restores the caller's viewport,
   * scissor and clear colour. `exact`: the frame must show the grid at its own footprint (a frame at rest), so a grid
   * of another footprint restarts. */
  draw(frame: DirectCacheView, target: WebGLFramebuffer | null, key: unknown[], pass: DirectPass, exact = false): boolean {
    this.rendered = 0;
    if (this.failed) return false;
    const gl = this.gl;
    const [sx, sy, tx, ty] = frame.worldToPixel;
    const footprint = 1 / sx;
    this.keyed(key);
    const ratioBefore = footprint / this.grid.metres;
    const incompatible = !this.grid.valid || (exact ? ratioBefore !== 1 : ratioBefore < REUSE_MIN || ratioBefore > REUSE_MAX);
    if (footprint !== this.grid.metres && ((this.previous.valid && footprint === this.previous.metres) || (incompatible && this.grid.settled))) {
      const other = this.previous;
      this.previous = this.grid;
      this.grid = other;
      this.fade(this.previous, frame.now);
    } else if (incompatible && this.grid.valid && !exact && this.fades(frame)) {
      const other = this.spare;
      this.spare = this.grid;
      this.grid = other;
      this.fade(this.spare, frame.now);
    }
    if (exact || this.from === this.grid) this.from = undefined;
    const width = Math.ceil(frame.width * CACHE_OVERSIZE) + 4,
      height = Math.ceil(frame.height * CACHE_OVERSIZE) + 4;
    if (!this.ensure(width, height)) {
      // The other grids are optional. Reuse their storage on a smaller device.
      this.from = undefined;
      this.releaseTexture(this.spare);
      if (!this.previous.texture) return false;
      const active = this.grid;
      this.grid = this.previous;
      this.previous = active;
      if (!this.ensure(width, height)) return false;
    }
    let ratio = footprint / this.grid.metres;
    if (!this.grid.valid || !(ratio >= REUSE_MIN && ratio <= REUSE_MAX) || (exact && ratio !== 1)) {
      this.grid.metres = footprint;
      this.grid.settled = false;
      this.grid.valid = undefined;
      ratio = 1;
    }
    const metres = this.grid.metres;
    // Cells under the target, one more on each side for the bilinear footprint, clipped to the map and one cell out.
    const left = -tx / sx / metres,
      top = -ty / sy / metres;
    const mapCells = frame.mapSize / metres;
    const needed: CellRect = [Math.max(-1, Math.floor(left) - 1), Math.max(-1, Math.floor(top) - 1), Math.min(Math.ceil(mapCells) + 1, Math.ceil(left + frame.width * ratio) + 1), Math.min(Math.ceil(mapCells) + 1, Math.ceil(top + frame.height * ratio) + 1)];
    if (needed[2] - needed[0] > this.grid.width || needed[3] - needed[1] > this.grid.height) {
      if (ratio === 1) return false;
      // Zoomed out past the texture: restart the grid at the view's footprint.
      this.grid.valid = undefined;
      this.grid.metres = footprint;
      return this.draw(frame, target, key, pass, exact);
    }
    const exposed = exposedRects(this.grid.valid, needed);
    if (exposed.length) {
      const viewport = gl.getParameter(gl.VIEWPORT) as Int32Array,
        scissor = gl.getParameter(gl.SCISSOR_BOX) as Int32Array,
        scissored = gl.isEnabled(gl.SCISSOR_TEST),
        clear = gl.getParameter(gl.COLOR_CLEAR_VALUE) as Float32Array;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.grid.framebuffer!);
      gl.viewport(0, 0, this.grid.width, this.grid.height);
      gl.enable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      for (const rect of exposed)
        for (const [cx, cy, x, y, w, h] of toroidalPieces(rect, this.grid.width, this.grid.height)) {
          gl.scissor(x, y, w, h);
          gl.clear(gl.COLOR_BUFFER_BIT);
          // Texel (x, y) holds cell (cx, cy): uDirectView row mode (w = 0) reads row = gl_FragCoord.y.
          pass([(cx - x) * metres, (cy - y) * metres, metres, 0]);
          this.rendered += w * h;
        }
      if (!scissored) gl.disable(gl.SCISSOR_TEST);
      gl.scissor(scissor[0], scissor[1], scissor[2], scissor[3]);
      gl.clearColor(clear[0], clear[1], clear[2], clear[3]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
    }
    this.grid.valid = needed;
    this.grid.settled ||= exact;
    this.shown = frame;
    this.show(this.grid, 1, false);
    const strength = this.strength(frame.now);
    if (strength) this.show(this.from!, strength, false);
    return true;
  }

  /** The bank trees' crowns of the frame `draw` just showed, blended over what is drawn since: the same grids, cell uniforms
   * and filter. */
  drawCrowns(): void {
    if (!this.program || !this.grid.texture || !this.shown) return;
    const strength = this.strength(this.shown.now);
    this.show(this.grid, 1 - strength, true);
    if (strength) this.show(this.from!, strength, true);
  }

  /** A moving frame may leave the grid through a fade: not while the last one is in its first half (the picture is still the older grid's), nor without
   * room for a third grid. */
  private fades(frame: DirectCacheView): boolean {
    if (this.from && frame.now - this.since < REGRID_FADE_MS / 2) return false;
    const { width, height } = this.grid;
    return !!this.spare.texture || gpuContext(this.gl).ledger.fits(4 * width * height);
  }

  private fade(from: CacheGrid, now: number): void {
    this.from = from.valid && from.texture ? from : undefined;
    this.since = now;
  }

  /** How much of the picture the grid fading out still makes. */
  private strength(now: number): number {
    if (!this.from?.valid) return 0;
    const left = 1 - (now - this.since) / REGRID_FADE_MS;
    if (left > 0) return left * left * (3 - 2 * left);
    this.from = undefined;
    return 0;
  }

  /** Lays a grid over the target in the view of the frame, only the cells it holds. */
  private show(grid: CacheGrid, strength: number, crowns: boolean): void {
    const gl = this.gl,
      { worldToPixel, height, mapSize } = this.shown!,
      [sx, sy, tx, ty] = worldToPixel,
      metres = grid.metres,
      k = 1 / sx / metres,
      cells = mapSize / metres,
      [x0, y0, x1, y1] = grid.valid!;
    gl.useProgram(this.program!);
    gl.uniform1i(this.uniforms!.crowns, crowns ? 1 : 0);
    gl.uniform1f(this.uniforms!.strength, strength);
    // Target pixel (fx, fy up) -> cell: x = (fx - tx) / sx / metres, y = (height - fy - ty) / sy / metres.
    gl.uniform4f(this.uniforms!.cell, k, -tx / sx / metres, -k, -ty / sy / metres + height * k);
    gl.uniform2f(this.uniforms!.map, cells, cells);
    gl.uniform2f(this.uniforms!.size, grid.width, grid.height);
    gl.uniform4f(this.uniforms!.clip, x0 + 0.5, y0 + 0.5, x1 - 0.5, y1 - 0.5);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, grid.texture!);
    // One cell per pixel: nearest keeps grain and hatching as sharp as the exact pass (bilinear between cells at a
    // fractional offset would soften them); a zoom resamples.
    const nearest = k === 1;
    if (nearest !== grid.nearest) {
      const filter = nearest ? gl.NEAREST : gl.LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      grid.nearest = nearest;
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.useProgram(null);
  }

  private ensure(width: number, height: number): boolean {
    const gl = this.gl;
    if (!this.program) {
      const program = gl.createProgram(),
        vs = gl.createShader(gl.VERTEX_SHADER),
        fs = gl.createShader(gl.FRAGMENT_SHADER);
      if (!program || !vs || !fs) return !(this.failed = true);
      gl.shaderSource(vs, VERTEX);
      gl.compileShader(vs);
      gl.shaderSource(fs, FRAGMENT);
      gl.compileShader(fs);
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        console.warn('Direct paper cache: program', gl.getProgramInfoLog(program));
        gl.deleteProgram(program);
        return !(this.failed = true);
      }
      this.program = program;
      this.uniforms = {
        cell: gl.getUniformLocation(program, 'uCell'),
        map: gl.getUniformLocation(program, 'uMapCells'),
        size: gl.getUniformLocation(program, 'uSize'),
        crowns: gl.getUniformLocation(program, 'uCrowns'),
        clip: gl.getUniformLocation(program, 'uClip'),
        strength: gl.getUniformLocation(program, 'uStrength'),
      };
      gl.useProgram(program);
      gl.uniform1i(gl.getUniformLocation(program, 'uCache'), 0);
      gl.useProgram(null);
    }
    if (this.grid.texture && width <= this.grid.width && height <= this.grid.height && width >= this.grid.width * 0.75 && height >= this.grid.height * 0.75) return true;
    this.releaseTexture();
    const bytes = 4 * width * height;
    if (!gpuContext(gl).ledger.fits(bytes)) this.yieldGroundPages(bytes);
    const made = createTexture(gl, { owner: 'ground:direct-cache', priority: 'optional', format: 'RGBA8', width, height, filter: 'linear' });
    if (!made.ok) return false;
    const framebuffer = gl.createFramebuffer();
    if (!framebuffer) {
      gl.deleteTexture(made.handle);
      made.allocation.release();
      return false;
    }
    gl.bindTexture(gl.TEXTURE_2D, made.handle);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    // An RGBA8 2D colour attachment is always complete in WebGL2: no status check (a synchronous round trip).
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, made.handle, 0);
    this.grid.texture = made.handle;
    this.grid.allocation = made.allocation;
    this.grid.framebuffer = framebuffer;
    this.grid.nearest = false;
    this.grid.width = width;
    this.grid.height = height;
    this.grid.valid = undefined;
    return true;
  }

  private releaseTexture(grid = this.grid, lost = false): void {
    if (!lost && !this.gl.isContextLost()) {
      if (grid.framebuffer) this.gl.deleteFramebuffer(grid.framebuffer);
      if (grid.texture) this.gl.deleteTexture(grid.texture);
    }
    grid.allocation?.release();
    grid.texture = grid.framebuffer = grid.allocation = grid.valid = undefined;
    grid.width = grid.height = 0;
    grid.settled = false;
  }

  forget(): void {
    this.releaseTexture(this.grid, true);
    this.releaseTexture(this.previous, true);
    this.releaseTexture(this.spare, true);
    this.from = undefined;
    this.program = this.uniforms = undefined;
    this.failed = false;
  }

  dispose(): void {
    this.releaseTexture();
    this.releaseTexture(this.previous);
    this.releaseTexture(this.spare);
    this.from = undefined;
    if (this.program && !this.gl.isContextLost()) this.gl.deleteProgram(this.program);
    this.program = this.uniforms = undefined;
  }
}
