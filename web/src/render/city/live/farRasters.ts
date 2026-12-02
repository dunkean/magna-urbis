/**
 * GPU-baked roofscape tiles keep the overview cheap when the town has flat buildings.
 *
 * Every raster is charged to the context's ledger (render/gpu/allocation.ts) as optional storage, together with the
 * multisampled target it is baked through. The towns in view are baked first, nearest the centre first; a raster that
 * does not fit evicts the least recently drawn rasters out of view, and a town that still does not fit keeps its vector
 * roofs (`missingIn`). Finished towns leave the queue, so a work slice only looks at the towns still owed.
 */
import type { LiveFrame, LiveLayerStats } from '../../live/contract';
import type { Box, CityBuildings, CityScene } from '../model/contract';
import { roofSeasonKey } from '../../seasonPalette';
import { deletePending, finishProgram, programLinked, startProgram, type PendingProgram, type Program } from '../gl/programs';
import { fullMipLevels, type Allocation } from '../../gpu/allocation';
import { gpuContext } from '../../gpu/context';
import { createRenderbuffer, createTexture, framebufferComplete } from '../../gpu/targets';

// The raster's world rectangle through the frame's world-to-clip matrix, premultiplied texels times the fade
// (drawFarTown: drawImage with globalAlpha over the buildings). The UV is highp in both stages: at mediump a 2,048-texel
// raster would repeat or skip texels in its upper half.
const FAR_VS = `#version 300 es
uniform mat3 uM;
uniform vec4 uRect;
out highp vec2 vUv;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vUv = vec2(c.x, 1.0 - c.y);
  vec3 p = uM * vec3(mix(uRect.xy, uRect.zw, c), 1.0);
  gl_Position = vec4(p.xy, 0.0, 1.0);
}`;
const FAR_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform float uAlpha;
in highp vec2 vUv;
out vec4 outColor;
void main() { outColor = texture(uTex, vUv) * uAlpha; }`;
type TownBake = (rect: Box, target: { framebuffer: WebGLFramebuffer; width: number; height: number }) => void;
interface FarTexture {
  key: string;
  /** The town it shows; undefined for the survey plan. */
  owed?: Owed;
  texture: WebGLTexture;
  allocation: Allocation;
  rect: [number, number, number, number];
  /** `frame.now` of the last frame that drew it: the least recent out of view is evicted first. */
  drawnAt: number;
}
/** A town drawn as a far raster, with the whole town's buildings (the raster's key). */
export interface FarTown {
  plan: CityScene;
  buildings: CityBuildings;
}
/** A town still owed a raster for the current key. `waitsForView`: it did not fit while out of view, where nothing is
 * evicted for it; it is tried again once in view. */
interface Owed {
  town: FarTown;
  bounds: Box;
  waitsForView: boolean;
}
/** Margin around the buildings, in metres, and the most texels on a side. */
const MARGIN = 18,
  MAX_SIDE = 2048;
const overlaps = (a: Box, b: Box): boolean => a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

export class FarRasters {
  private program: Program | undefined;
  private pending: PendingProgram | undefined;
  private vao: WebGLVertexArrayObject | undefined;
  private readonly textures = new Map<CityBuildings, FarTexture>();
  private plan?: FarTexture & { scale: number; dpr: number };
  private planRejected = '';
  /** Buildings bounds, computed once per building set. */
  private bounds = new WeakMap<CityBuildings, Box | null>();
  /** The towns the queue was made for, its key, the towns still owed and the towns kept as vectors for this key. */
  private queued?: { towns: readonly FarTown[]; key: string };
  private owed: Owed[] = [];
  private readonly vector: Owed[] = [];
  /** Every far town in view has its raster or its vector stand-in (for the current look). */
  ready = false;
  /** Towns looked at by `work` since the last drop, for the qualification of many-town boards. */
  examined = 0;
  constructor(private readonly gl: WebGL2RenderingContext) {}
  get linked(): boolean {
    return !!this.program;
  }
  get bytes(): number {
    let bytes = this.plan?.allocation.bytes ?? 0;
    for (const t of this.textures.values()) bytes += t.allocation.bytes;
    return bytes;
  }
  get count(): number {
    return this.textures.size;
  }
  /** Issues the program's link, or finishes it once linked (`parallel`: polled; else at once). */
  link(parallel: boolean): void {
    if (this.program) return;
    this.pending ??= startProgram(this.gl, FAR_VS, FAR_FS);
    if (programLinked(this.gl, this.pending, parallel)) {
      const pending = this.pending;
      this.pending = undefined;
      this.program = finishProgram(this.gl, pending);
      this.vao = this.gl.createVertexArray()!;
    }
  }
  private boundsOf(buildings: CityBuildings): Box | undefined {
    let box = this.bounds.get(buildings);
    if (box === undefined) {
      const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      for (const item of buildings.bins.boxes) {
        b.minX = Math.min(b.minX, item.minX);
        b.minY = Math.min(b.minY, item.minY);
        b.maxX = Math.max(b.maxX, item.maxX);
        b.maxY = Math.max(b.maxY, item.maxY);
      }
      box = b.maxX > b.minX && b.maxY > b.minY ? { minX: b.minX - MARGIN, minY: b.minY - MARGIN, maxX: b.maxX + MARGIN, maxY: b.maxY + MARGIN } : null;
      this.bounds.set(buildings, box);
    }
    return box ?? undefined;
  }
  private deleteTile(tile: FarTexture): void {
    this.gl.deleteTexture(tile.texture);
    tile.allocation.release();
  }
  /** Frees the least recently drawn raster outside `view`; false when there is none. */
  private evictOne(view: Box): boolean {
    let oldest: [CityBuildings, FarTexture] | undefined;
    for (const entry of this.textures) {
      const [x0, y0, x1, y1] = entry[1].rect;
      if (overlaps(view, { minX: x0, minY: y0, maxX: x1, maxY: y1 })) continue;
      if (!oldest || entry[1].drawnAt < oldest[1].drawnAt) oldest = entry;
    }
    if (!oldest) return false;
    this.deleteTile(oldest[1]);
    this.textures.delete(oldest[0]);
    // Owed again, baked when it comes back into view; meanwhile it keeps its vector roofs (missingIn).
    const owed = oldest[1].owed!;
    owed.waitsForView = true;
    this.owed.push(owed);
    return true;
  }
  /** Bakes `rect` into a new mipmapped texture through a multisampled target; undefined when the storage is refused
   * (after evicting what `evict` allows) or the target is incomplete. Everything temporary is released before it
   * returns, so the ledger's peak holds the raster and its bake target together. */
  private bake(rect: Box, width: number, height: number, key: string, owner: string, stencil: boolean, draw: TownBake, evict: () => boolean): FarTexture | undefined {
    const { gl } = this;
    const samples = Math.max(1, Math.min(4, gpuContext(gl).limits().maxSamples || 1));
    const made = <T>(create: () => { ok: true; handle: T; allocation: Allocation } | { ok: false; reason: string }): { handle: T; allocation: Allocation } | undefined => {
      for (;;) {
        const r = create();
        if (r.ok) return r;
        if (r.reason !== 'budget' || !evict()) return undefined;
      }
    };
    const texture = made(() => createTexture(gl, { owner, priority: 'optional', format: 'RGBA8', width, height, levels: fullMipLevels(width, height), filter: 'mipmap' }));
    if (!texture) return undefined;
    const color = made(() => createRenderbuffer(gl, { owner: 'town:bake', priority: 'optional', format: 'RGBA8', width, height, samples }));
    const depth = stencil && color ? made(() => createRenderbuffer(gl, { owner: 'town:bake', priority: 'optional', format: 'DEPTH24_STENCIL8', width, height, samples })) : undefined;
    const output = gl.createFramebuffer(),
      source = gl.createFramebuffer();
    let complete = false;
    try {
      if (!color || (stencil && !depth) || !output || !source) return undefined;
      gl.bindFramebuffer(gl.FRAMEBUFFER, output);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture.handle, 0);
      if (!framebufferComplete(gl, output)) return undefined;
      gl.bindFramebuffer(gl.FRAMEBUFFER, source);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color.handle);
      if (depth) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth.handle);
      if (!framebufferComplete(gl, source)) return undefined;
      gl.disable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.stencilMask(0xff);
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1);
      gl.clearStencil(0);
      gl.clear(gl.COLOR_BUFFER_BIT | (depth ? gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT : 0));
      draw(rect, { framebuffer: source, width, height });
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, output);
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture.handle);
      gl.generateMipmap(gl.TEXTURE_2D);
      complete = true;
    } finally {
      gl.deleteFramebuffer(output);
      gl.deleteFramebuffer(source);
      for (const target of [color, depth]) {
        if (!target) continue;
        gl.deleteRenderbuffer(target.handle);
        target.allocation.release();
      }
      if (!complete) {
        gl.deleteTexture(texture.handle);
        texture.allocation.release();
      }
    }
    return { key, texture: texture.handle, allocation: texture.allocation, rect: [rect.minX, rect.minY, rect.maxX, rect.maxY], drawnAt: -Infinity };
  }
  /** Rebuilds the queue for other towns or another key: finished towns are not looked at again. */
  private enqueue(towns: readonly FarTown[], key: string): void {
    if (this.queued?.towns === towns && this.queued.key === key) return;
    this.queued = { towns, key };
    const shown = new Set(towns.map(town => town.buildings));
    for (const [buildings, tile] of this.textures)
      if (!shown.has(buildings)) {
        this.deleteTile(tile);
        this.textures.delete(buildings);
      }
    this.owed = [];
    this.vector.length = 0;
    for (const town of towns) {
      const bounds = town.buildings.items.length ? this.boundsOf(town.buildings) : undefined;
      if (bounds && this.textures.get(town.buildings)?.key !== key) this.owed.push({ town, bounds, waitsForView: false });
    }
  }
  /** Bakes the next owed town: in `view` first, nearest its centre first, then the others while they fit without
   * evicting anything. True while it baked or there is more to bake. */
  work(towns: readonly FarTown[], lookKey: string, view: Box, draw: TownBake): boolean {
    const key = lookKey + '|' + roofSeasonKey();
    this.enqueue(towns, key);
    const cx = (view.minX + view.maxX) / 2,
      cy = (view.minY + view.maxY) / 2;
    let best = -1,
      bestVisible = false,
      bestDistance = Infinity;
    for (let i = 0; i < this.owed.length; i++) {
      const owed = this.owed[i],
        b = owed.bounds,
        visible = overlaps(view, b);
      this.examined++;
      if (!visible && (owed.waitsForView || bestVisible)) continue;
      const distance = Math.hypot((b.minX + b.maxX) / 2 - cx, (b.minY + b.maxY) / 2 - cy);
      if ((visible && !bestVisible) || distance < bestDistance) {
        best = i;
        bestVisible = visible;
        bestDistance = distance;
      }
    }
    if (best < 0) {
      this.ready = true;
      return false;
    }
    const owed = this.owed[best],
      b = owed.bounds;
    const cell = Math.max(2, (b.maxX - b.minX) / MAX_SIDE, (b.maxY - b.minY) / MAX_SIDE);
    const width = Math.ceil((b.maxX - b.minX) / cell),
      height = Math.ceil((b.maxY - b.minY) / cell);
    const rect = { minX: b.minX, minY: b.minY, maxX: b.minX + width * cell, maxY: b.minY + height * cell };
    const old = this.textures.get(owed.town.buildings);
    // The previous look's raster stays drawn until its replacement is baked; out of view nothing is evicted for it.
    const tile = this.bake(rect, width, height, key, 'town:far-roof', false, draw, () => bestVisible && this.evictOne(view));
    if (tile) {
      if (old) this.deleteTile(old);
      tile.owed = owed;
      this.textures.set(owed.town.buildings, tile);
    } else if (!bestVisible) {
      owed.waitsForView = true;
      return true;
    } else {
      // In view and refused even after eviction: this town keeps its vector roofs for this look.
      if (old) {
        this.deleteTile(old);
        this.textures.delete(owed.town.buildings);
      }
      this.vector.push(owed);
    }
    this.owed[best] = this.owed[this.owed.length - 1];
    this.owed.pop();
    if (!this.owed.some(o => overlaps(view, o.bounds))) this.ready = true;
    return true;
  }
  /** Some far town in `rect` has no raster of the current look: the overview must draw its vector roofs. */
  missingIn(rect: Box): boolean {
    for (const o of this.owed) if (overlaps(rect, o.bounds)) return true;
    for (const o of this.vector) if (overlaps(rect, o.bounds)) return true;
    return false;
  }
  private planFits(frame: LiveFrame, key: string, rect: Box): boolean {
    const page = this.plan;
    if (!page || page.key !== key || page.dpr !== frame.dpr || Math.abs(frame.view.scale / page.scale - 1) > 0.1) return false;
    const [x0, y0, x1, y1] = page.rect;
    return rect.minX >= x0 && rect.minY >= y0 && rect.maxX <= x1 && rect.maxY <= y1;
  }
  /** A survey has dense flat ink. Cache its retained GL replay with a margin so short gestures can reuse it. */
  preparePlan(frame: LiveFrame, key: string, rect: Box, draw: TownBake): boolean {
    if (this.planFits(frame, key, rect)) return false;
    const dx = (rect.maxX - rect.minX) / frame.width,
      dy = (rect.maxY - rect.minY) / frame.height,
      padX = Math.ceil(frame.width / 8),
      padY = Math.ceil(frame.height / 8),
      width = frame.width + 2 * padX,
      height = frame.height + 2 * padY;
    if (width > MAX_SIDE || height > MAX_SIDE) return false;
    const candidate = key + '|' + width + '|' + height;
    if (this.planRejected === candidate) return false;
    const range = { minX: rect.minX - dx * padX, minY: rect.minY - dy * padY, maxX: rect.maxX + dx * padX, maxY: rect.maxY + dy * padY };
    // The cached plan is only a shortcut for moving frames: it never evicts a roof raster.
    this.clearPlan();
    const next = this.bake(range, width, height, key, 'town:survey', true, draw, () => false);
    if (next) this.plan = { ...next, scale: frame.view.scale, dpr: frame.dpr };
    else this.planRejected = candidate;
    return !!next;
  }
  clearPlan(): void {
    if (this.plan) this.deleteTile(this.plan);
    this.plan = undefined;
    this.planRejected = '';
  }
  drawPlan(frame: LiveFrame, key: string, rect: Box, stats: LiveLayerStats): boolean {
    if (!this.planFits(frame, key, rect) || !this.bind(frame, 1)) return false;
    this.drawTile(this.plan!, frame.now, stats);
    this.gl.bindVertexArray(null);
    return true;
  }
  private bind(frame: LiveFrame, alpha: number): boolean {
    const gl = this.gl,
      p = this.program;
    if (!(alpha > 0) || !p || !this.vao) return false;
    gl.useProgram(p.program);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniformMatrix3fv(p.u.uM, false, frame.worldToClip);
    gl.uniform1f(p.u.uAlpha, Math.min(1, alpha));
    gl.uniform1i(p.u.uTex, 0);
    return true;
  }
  private drawTile(tile: FarTexture, now: number, stats: LiveLayerStats): void {
    const gl = this.gl;
    tile.drawnAt = now;
    gl.bindTexture(gl.TEXTURE_2D, tile.texture);
    gl.uniform4fv(this.program!.u.uRect, tile.rect);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    stats.drawCalls++;
    stats.triangles += 2;
  }
  /** The roofscape tiles in view (all of them for a warm-up) at the current fade. */
  draw(frame: LiveFrame, alpha: number, warmup: boolean, stats: LiveLayerStats): void {
    if (!this.textures.size || !this.bind(frame, alpha)) return;
    const r = frame.rect;
    for (const t of this.textures.values()) {
      const [x0, y0, x1, y1] = t.rect;
      if (!warmup && (x0 > r.maxX || x1 < r.minX || y0 > r.maxY || y1 < r.minY)) continue;
      this.drawTile(t, frame.now, stats);
    }
    this.gl.bindVertexArray(null);
  }
  /** Forgets everything; `deleteHandles` false when the context is lost (the handles are dead, the ledger forgot them). */
  drop(deleteHandles: boolean): void {
    if (deleteHandles) {
      this.clearPlan();
      for (const t of this.textures.values()) this.deleteTile(t);
      if (this.program) this.gl.deleteProgram(this.program.program);
      if (this.pending) deletePending(this.gl, this.pending);
      if (this.vao) this.gl.deleteVertexArray(this.vao);
    }
    this.textures.clear();
    this.plan = undefined;
    this.planRejected = '';
    this.queued = undefined;
    this.owed = [];
    this.vector.length = 0;
    this.program = this.pending = this.vao = undefined;
    this.ready = false;
  }
}
