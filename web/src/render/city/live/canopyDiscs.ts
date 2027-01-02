/**
 * The town canopy of the live town layer: instanced discs on the GPU, drawn over the roofs.
 *
 * Owns its program and its buffers; built and driven by townLayer.ts (program link and uploads from `work`, one draw
 * per pass in a frame). Which discs a crown is and which passes paint them are the look's (render/city/canopyLook.ts).
 */
import { InstanceRanges } from './instanceRanges';
import type { Allocation } from '../../gpu/allocation';
import { createTexture } from '../../gpu/targets';
import type { LiveFrame, LiveLayerStats } from '../../live/contract';
import { INKS, townCrownSpriteIndex, townCrownSpriteKey, townCrownSprites, type CityCanopy } from '../../cityGrove';
import { cityPaletteLook } from '../../style/cityPalette';
import { canopyDiscs, canopyPasses, canopyTrees, type CanopyDiscSet } from '../canopyLook';
import { deletePending, finishProgram, programLinked, startProgram, type PendingProgram, type Program } from '../gl/programs';

// One instance (x, y, r) per crown or lobe, grown by uGrow metres (stroke rims), antialiased over uPad metres (a
// device pixel), premultiplied colour.
const DISC_VS = `#version 300 es
layout(location = 0) in vec4 aDisc;
uniform mat3 uM;
uniform float uGrow, uPad;
out vec2 vLocal;
flat out float vR, vSprite;
void main() {
  float r = aDisc.z + uGrow;
  vR = r; vSprite = aDisc.w;
  vLocal = (vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0) * (r + uPad);
  vec3 p = uM * vec3(aDisc.xy + vLocal, 1.0);
  gl_Position = vec4(p.xy, 0.0, 1.0);
}`;
const DISC_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
flat in float vR, vSprite;
uniform float uPad;
uniform vec4 uColor;
uniform int uSprites;
uniform highp sampler2DArray uAtlas;
out vec4 outColor;
void main() {
  if (uSprites == 1) {
    vec2 uv = vLocal / max(2.0 * vR, 1e-4) + 0.5;
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) discard;
    outColor = texture(uAtlas, vec3(uv, vSprite));
    return;
  }
  float a = clamp(0.5 - (length(vLocal) - vR) / uPad, 0.0, 1.0);
  if (a <= 0.0) discard;
  outColor = uColor * a;
}`;
/** Premultiplied RGBA of '#rrggbb' or 'rgba(r,g,b,a)', times `alpha`. */
function premul(css: string, alpha = 1): [number, number, number, number] {
  const m = /rgba?\((\d+)\D+(\d+)\D+(\d+)(?:\D+([\d.]+))?/.exec(css),
    v = m ? 0 : parseInt(css.slice(1, 7), 16) || 0;
  const rgb = m ? [+m[1], +m[2], +m[3]] : [(v >> 16) & 255, (v >> 8) & 255, v & 255],
    a = (m?.[4] === undefined ? 1 : +m[4]) * alpha;
  return [(rgb[0] / 255) * a, (rgb[1] / 255) * a, (rgb[2] / 255) * a, a];
}

// Linked uniforms need the same precision in both shaders. The default integer precision differs by stage.
const WALK_UNIFORMS = `uniform highp float uMpp, uPad;
uniform highp int uNatural;`;

const WALK_VS = `#version 300 es
layout(location = 0) in vec4 aWay;
uniform mat3 uM;
${WALK_UNIFORMS}
out vec2 vLocal;
flat out float vWidth;
void main() {
  vec2 step = aWay.zw - aWay.xy, n = normalize(vec2(-step.y, step.x));
  vWidth = uNatural == 1 ? 1.5 : max(1.5, 1.3 * uMpp);
  float pad = 0.5 * (vWidth + max(0.45, uMpp * (uNatural == 1 ? 0.5 : 0.9))) + uPad;
  float t = float(gl_VertexID & 1), across = mix(-pad, pad, float(gl_VertexID >> 1));
  vLocal = vec2(t * length(step), across);
  gl_Position = vec4((uM * vec3(aWay.xy + step * t + n * across, 1.0)).xy, 0.0, 1.0);
}`;
const WALK_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
flat in float vWidth;
${WALK_UNIFORMS}
uniform vec3 uWood, uRail;
out vec4 outColor;
void main() {
  float t = abs(vLocal.y);
  float hw = 0.5 * (vWidth + max(0.45, uMpp * (uNatural == 1 ? 0.5 : 0.9)));
  float wood = clamp(0.5 + (0.5 * (vWidth - max(0.2, 0.4 * uMpp)) - t) / uPad, 0.0, 1.0);
  float joints = (1.0 - smoothstep(0.01, 0.05 + uPad, abs(mod(vLocal.x, 0.75) - 0.4))) * (1.0 - smoothstep(0.25, 0.45, uMpp));
  vec3 color = mix(uRail, uWood * (1.0 - 0.25 * joints), wood);
  outColor = vec4(color, 1.0) * clamp(0.5 + (hw - t) / uPad, 0.0, 1.0);
}`;

export class CanopyDiscs {
  private program: Program | undefined;
  private pending: PendingProgram | undefined;
  private walkProgram?: Program;
  private walkPending?: PendingProgram;
  private walks?: InstanceRanges;
  private sprites?: InstanceRanges;
  private atlas?: { texture?: WebGLTexture; charge?: Allocation; key: string };
  private altitude = 0;
  private sets?: Record<CanopyDiscSet, InstanceRanges>;
  /** The canopies the discs were built from (identity per town). */
  private source: readonly CityCanopy[] | undefined;
  private homes = true;
  private size = 0;
  constructor(private readonly gl: WebGL2RenderingContext) {}
  get linked(): boolean {
    return !!this.program && (!this.walks?.count || !!this.walkProgram);
  }
  get bytes(): number {
    return this.size;
  }
  /** Issues the program's link, or finishes it once linked (`parallel`: polled; else at once). */
  link(parallel: boolean): void {
    if (!this.program) {
      this.pending ??= startProgram(this.gl, DISC_VS, DISC_FS);
      if (programLinked(this.gl, this.pending, parallel)) {
        const pending = this.pending;
        this.pending = undefined;
        this.program = finishProgram(this.gl, pending);
      }
    }
    if (this.walks?.count && !this.walkProgram) {
      this.walkPending ??= startProgram(this.gl, WALK_VS, WALK_FS);
      if (programLinked(this.gl, this.walkPending, parallel)) {
        const pending = this.walkPending;
        this.walkPending = undefined;
        this.walkProgram = finishProgram(this.gl, pending);
      }
    }
  }
  ready(palette: string, night: boolean): boolean {
    return !this.sprites?.count || !cityPaletteLook(palette).naturalMaterials || this.atlas?.key === townCrownSpriteKey(this.altitude, night);
  }
  prepare(palette: string, night: boolean): void {
    if (this.ready(palette, night)) return;
    const gl = this.gl;
    const key = townCrownSpriteKey(this.altitude, night);
    const sprites = townCrownSprites(this.altitude, night)?.lobes.flat();
    this.dropAtlas(true);
    this.atlas = { key };
    if (!sprites?.length) return;
    const side = sprites[0].width,
      made = createTexture(gl, { owner: 'town:crowns', priority: 'required', format: 'RGBA8', width: side, height: side, layers: sprites.length, levels: 1 + Math.floor(Math.log2(side)), filter: 'mipmap' });
    // Without its pictures the grove keeps its discs.
    if (!made.ok) return;
    this.atlas = { texture: made.handle, charge: made.allocation, key };
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, made.handle);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (const [layer, sprite] of sprites.entries()) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, side, side, 1, gl.RGBA, gl.UNSIGNED_BYTE, sprite);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
  }
  private dropAtlas(deleteHandles: boolean): void {
    if (deleteHandles && this.atlas?.texture) this.gl.deleteTexture(this.atlas.texture);
    this.atlas?.charge?.release();
    this.atlas = undefined;
  }
  /** Uploads the discs when the towns' canopies changed; true when it did. `homes`: the style draws no town trees, which
   * otherwise carry the crowns of the homes. */
  set(list: readonly CityCanopy[], homes: boolean): boolean {
    if (this.source === list && this.homes === homes) return false;
    const old = new Set(this.source),
      next = new Set(list),
      // Every disc is made again, also when no town is left to have any.
      again = this.homes !== homes && !!this.source;
    if (again) {
      for (const c of old) for (const set of Object.values(this.sets ?? {})) set.replace(c, []);
      for (const c of old) this.walks?.replace(c, []);
      old.clear();
    }
    this.source = list;
    this.homes = homes;
    if (!again && old.size === next.size && [...next].every(c => old.has(c))) return false;
    if (this.sets) for (const c of old) if (!next.has(c)) for (const set of Object.values(this.sets)) set.replace(c, []);
    for (const c of next)
      if (!old.has(c) && (c.trees.length || c.dwellings.length)) {
        const discs = canopyDiscs([c], homes);
        const sets = (this.sets ??= {} as Record<CanopyDiscSet, InstanceRanges>);
        for (const name of Object.keys(discs) as CanopyDiscSet[]) (sets[name] ??= new InstanceRanges(this.gl, 3)).replace(c, discs[name]);
      }
    if (this.walks || list.some(c => c.walkways.length)) {
      const walks = (this.walks ??= new InstanceRanges(this.gl, 4));
      for (const c of old) if (!next.has(c)) walks.replace(c, []);
      for (const c of next)
        if (!old.has(c))
          walks.replace(
            c,
            c.walkways.flatMap(w => (w.a.x === w.b.x && w.a.y === w.b.y ? [] : [w.a.x, w.a.y, w.b.x, w.b.y])),
          );
      walks.flush();
    }
    const trees = list.flatMap(c => canopyTrees(c, homes)).sort((a, b) => a.h + a.r * 0.6 - b.h - b.r * 0.6);
    this.altitude = list.find(c => c.altitude)?.altitude ?? 0;
    if (this.sprites || trees.length) {
      const sprites = (this.sprites ??= new InstanceRanges(this.gl, 4));
      const data = trees.flatMap(t => [...t.lobes].sort((a, b) => a.z - b.z).flatMap((l, i) => [l.x, l.y, l.r * 1.08, townCrownSpriteIndex(t.seed, i)]));
      sprites.replace('all', data);
      sprites.flush();
    }
    this.size = (this.walks?.bytes ?? 0) + (this.sprites?.bytes ?? 0);
    for (const set of Object.values(this.sets ?? {})) {
      set.flush();
      this.size += set.bytes;
    }
    return true;
  }
  /** The look's passes over the discs. Translucent passes cover each sample once (stencil), as one Canvas fill of
   * their union. */
  draw(frame: LiveFrame, palette: string, night: boolean, mpp: number, stats: LiveLayerStats): void {
    const gl = this.gl,
      d = this.program,
      sets = this.sets;
    if (!d) return;
    const natural = !!cityPaletteLook(palette).naturalMaterials;
    const sprites = natural && mpp <= 2.5 && this.atlas?.texture && this.sprites?.count ? this.sprites : undefined;
    if (natural) this.drawWalkways(frame, palette, night, mpp, stats);
    if (!sets) {
      if (!natural) this.drawWalkways(frame, palette, night, mpp, stats);
      return;
    }
    gl.useProgram(d.program);
    gl.uniformMatrix3fv(d.u.uM, false, frame.worldToClip);
    gl.uniform1f(d.u.uPad, 1 / frame.worldToPixel[0]);
    gl.uniform1i(d.u.uAtlas, 0);
    gl.uniform1i(d.u.uSprites, 0);
    gl.enable(gl.STENCIL_TEST);
    gl.stencilMask(0xff);
    // One stencil clear for every pass: pass k paints samples below k and raises them to k, so each pass still
    // covers a sample once (rising reference instead of a full-target clear per pass).
    gl.clearStencil(0);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    let rank = 0;
    for (const pass of canopyPasses(palette, mpp)) {
      if (sprites && pass.discs !== 'shade') continue;
      const p = sets[pass.discs],
        c = premul(pass.color, pass.alpha);
      if (night && pass.discs !== 'shade') for (let i = 0; i < 3; i++) c[i] *= 0.43;
      if (!p.count || !(c[3] > 0)) continue;
      gl.stencilFunc(gl.GREATER, ++rank, 0xff);
      gl.uniform4f(d.u.uColor, c[0], c[1], c[2], c[3]);
      gl.uniform1f(d.u.uGrow, pass.growPx * mpp);
      gl.bindVertexArray(p.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, p.count);
      stats.drawCalls++;
      stats.triangles += 2 * p.count;
    }
    gl.disable(gl.STENCIL_TEST);
    if (sprites) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlas!.texture!);
      gl.uniform1f(d.u.uGrow, 0);
      gl.uniform1i(d.u.uSprites, 1);
      gl.bindVertexArray(sprites.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sprites.count);
      stats.drawCalls++;
      stats.triangles += 2 * sprites.count;
    }
    gl.bindVertexArray(null);
    if (!natural) this.drawWalkways(frame, palette, night, mpp, stats);
  }
  /** The timber walkways between the platforms (the painted tree stamps draw the crowns over them). */
  drawWalkways(frame: LiveFrame, palette: string, night: boolean, mpp: number, stats: LiveLayerStats): void {
    const gl = this.gl,
      d = this.walkProgram,
      ways = this.walks;
    if (!d || !ways?.count) return;
    const ink = INKS[palette] ?? INKS.terrain,
      natural = !!cityPaletteLook(palette).naturalMaterials;
    const wood = premul(natural ? '#8b7b64' : ink.wood, night ? 0.45 : 1);
    const rail = premul(natural ? '#4f4334' : ink.rail, night ? 0.45 : 1);
    gl.useProgram(d.program);
    gl.uniformMatrix3fv(d.u.uM, false, frame.worldToClip);
    gl.uniform1f(d.u.uMpp, mpp);
    gl.uniform1f(d.u.uPad, 1 / frame.worldToPixel[0]);
    gl.uniform1i(d.u.uNatural, natural ? 1 : 0);
    gl.uniform3f(d.u.uWood, wood[0], wood[1], wood[2]);
    gl.uniform3f(d.u.uRail, rail[0], rail[1], rail[2]);
    gl.bindVertexArray(ways.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, ways.count);
    gl.bindVertexArray(null);
    stats.drawCalls++;
    stats.triangles += 2 * ways.count;
  }
  private deleteSets(): void {
    if (this.sets) for (const p of Object.values(this.sets)) p.dispose();
    this.sets = undefined;
    this.size = 0;
  }
  /** Forgets everything; `deleteHandles` false when the context is lost (the handles are dead). */
  drop(deleteHandles: boolean): void {
    if (deleteHandles) {
      this.deleteSets();
      this.walks?.dispose();
      this.sprites?.dispose();
      for (const p of [this.program, this.walkProgram]) if (p) this.gl.deleteProgram(p.program);
      for (const p of [this.pending, this.walkPending]) if (p) deletePending(this.gl, p);
    }
    this.dropAtlas(deleteHandles);
    this.sets = this.source = this.program = this.pending = undefined;
    this.walks = this.sprites = this.walkProgram = this.walkPending = undefined;
    this.size = 0;
  }
}
