/** GPU-baked roofscape tiles keep the overview cheap when the town has flat buildings. */
import type { LiveFrame, LiveLayerStats } from '../../live/contract';
import type { Box, CityBuildings, CityScene } from '../model/contract';
import { roofSeasonKey } from '../../seasonPalette';
import { finishProgram, programLinked, startProgram, type PendingProgram, type Program } from '../gl/programs';

// The raster's world rectangle through the frame's world-to-clip matrix, premultiplied texels times the fade
// (drawFarTown: drawImage with globalAlpha over the buildings).
const FAR_VS = `#version 300 es
uniform mat3 uM;
uniform vec4 uRect;
out vec2 vUv;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vUv = vec2(c.x, 1.0 - c.y);
  vec3 p = uM * vec3(mix(uRect.xy, uRect.zw, c), 1.0);
  gl_Position = vec4(p.xy, 0.0, 1.0);
}`;
const FAR_FS = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
uniform float uAlpha;
in vec2 vUv;
out vec4 outColor;
void main() { outColor = texture(uTex, vUv) * uAlpha; }`;
type TownBake = (rect: Box, target: { framebuffer: WebGLFramebuffer; width: number; height: number }) => void;
interface FarTexture {
  key: string;
  texture: WebGLTexture;
  rect: [number, number, number, number];
  bytes: number;
}
/** A town drawn as a far raster, with the whole town's buildings (the raster's key). */
interface FarTown {
  plan: CityScene;
  buildings: CityBuildings;
}

export class FarRasters {
  private program: Program | undefined;
  private pending: PendingProgram | undefined;
  private vao: WebGLVertexArrayObject | undefined;
  private readonly textures = new Map<CityBuildings, FarTexture>();
  private size = 0;
  private plan?: FarTexture & { scale: number; dpr: number };
  private planRejected = '';
  private skipped = new WeakMap<CityBuildings, string>();
  /** Every far town has its raster on the GPU (for the current look). */
  ready = false;
  constructor(private readonly gl: WebGL2RenderingContext) {}
  get linked(): boolean {
    return !!this.program;
  }
  get bytes(): number {
    return this.size + (this.plan?.bytes ?? 0);
  }
  get count(): number {
    return this.textures.size;
  }
  /** Issues the program's link, or finishes it once linked (`parallel`: polled; else at once). */
  link(parallel: boolean): void {
    if (this.program) return;
    this.pending ??= startProgram(this.gl, FAR_VS, FAR_FS);
    if (programLinked(this.gl, this.pending, parallel)) {
      this.program = finishProgram(this.gl, this.pending);
      this.pending = undefined;
      this.vao = this.gl.createVertexArray()!;
    }
  }
  /** Bake and mipmap directly on the shared context, without reading pixels back. */
  private bakeRoofscape(town: FarTown, key: string, draw: TownBake): void {
    const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const box of town.buildings.bins.boxes) {
      bounds.minX = Math.min(bounds.minX, box.minX);
      bounds.minY = Math.min(bounds.minY, box.minY);
      bounds.maxX = Math.max(bounds.maxX, box.maxX);
      bounds.maxY = Math.max(bounds.maxY, box.maxY);
    }
    if (!(bounds.maxX > bounds.minX && bounds.maxY > bounds.minY)) {
      this.skipped.set(town.buildings, key);
      return;
    }
    const rect = { minX: bounds.minX - 18, minY: bounds.minY - 18, maxX: bounds.maxX + 18, maxY: bounds.maxY + 18 };
    const cell = Math.max(2, (rect.maxX - rect.minX) / 2048, (rect.maxY - rect.minY) / 2048);
    const width = Math.ceil((rect.maxX - rect.minX) / cell),
      height = Math.ceil((rect.maxY - rect.minY) / cell);
    rect.maxX = rect.minX + width * cell;
    rect.maxY = rect.minY + height * cell;

    const old = this.textures.get(town.buildings);
    const tile = this.bake(rect, width, height, key, false, draw);
    if (old) {
      this.gl.deleteTexture(old.texture);
      this.size -= old.bytes;
      this.textures.delete(town.buildings);
    }
    if (!tile) {
      this.skipped.set(town.buildings, key);
      return;
    }
    this.size += tile.bytes;
    this.textures.set(town.buildings, tile);
  }
  private bake(rect: Box, width: number, height: number, key: string, stencil: boolean, draw: TownBake): FarTexture | undefined {
    const { gl } = this;
    const texture = gl.createTexture()!,
      output = gl.createFramebuffer()!,
      source = gl.createFramebuffer()!,
      color = gl.createRenderbuffer()!,
      depth = stencil ? gl.createRenderbuffer() : null;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, output);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, source);
    gl.bindRenderbuffer(gl.RENDERBUFFER, color);
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
    if (depth) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH24_STENCIL8, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth);
    }
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    let complete = false;
    try {
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return;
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
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.generateMipmap(gl.TEXTURE_2D);
      complete = true;
    } finally {
      gl.deleteFramebuffer(output);
      gl.deleteFramebuffer(source);
      gl.deleteRenderbuffer(color);
      if (depth) gl.deleteRenderbuffer(depth);
      if (!complete) gl.deleteTexture(texture);
    }
    return { key, texture, bytes: Math.ceil((width * height * 16) / 3), rect: [rect.minX, rect.minY, rect.maxX, rect.maxY] };
  }
  work(towns: readonly FarTown[], lookKey: string, draw: TownBake): boolean {
    const key = lookKey + '|' + roofSeasonKey();
    if (this.textures.size) {
      const shown = new Set(towns.map(town => town.buildings));
      for (const [buildings, tile] of this.textures)
        if (!shown.has(buildings)) {
          this.gl.deleteTexture(tile.texture);
          this.size -= tile.bytes;
          this.textures.delete(buildings);
        }
    }
    for (const town of towns) {
      if (!town.buildings.items.length || this.textures.get(town.buildings)?.key === key || this.skipped.get(town.buildings) === key) continue;
      this.bakeRoofscape(town, key, draw);
      return true;
    }
    this.ready = true;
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
    if (width > 2048 || height > 2048) return false;
    const candidate = key + '|' + width + '|' + height;
    if (this.planRejected === candidate) return false;
    const range = { minX: rect.minX - dx * padX, minY: rect.minY - dy * padY, maxX: rect.maxX + dx * padX, maxY: rect.maxY + dy * padY };
    const next = this.bake(range, width, height, key, true, draw);
    this.clearPlan();
    if (next) this.plan = { ...next, scale: frame.view.scale, dpr: frame.dpr };
    else this.planRejected = candidate;
    return !!next;
  }
  clearPlan(): void {
    if (this.plan) this.gl.deleteTexture(this.plan.texture);
    this.plan = undefined;
    this.planRejected = '';
  }
  drawPlan(frame: LiveFrame, key: string, rect: Box, stats: LiveLayerStats): boolean {
    if (!this.planFits(frame, key, rect) || !this.bind(frame, 1)) return false;
    this.drawTile(this.plan!, stats);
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
  private drawTile(tile: FarTexture, stats: LiveLayerStats): void {
    const gl = this.gl;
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
      this.drawTile(t, stats);
    }
    this.gl.bindVertexArray(null);
  }
  /** Forgets everything; `deleteHandles` false when the context is lost (the handles are dead). */
  drop(deleteHandles: boolean): void {
    if (deleteHandles) {
      this.clearPlan();
      for (const t of this.textures.values()) this.gl.deleteTexture(t.texture);
      for (const p of [this.program, this.pending]) if (p) this.gl.deleteProgram(p.program);
      if (this.vao) this.gl.deleteVertexArray(this.vao);
    }
    this.textures.clear();
    this.plan = undefined;
    this.planRejected = '';
    this.skipped = new WeakMap();
    this.program = this.pending = this.vao = undefined;
    this.ready = false;
    this.size = 0;
  }
}
