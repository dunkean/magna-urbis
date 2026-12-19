import { contextGeneration } from '../gpu/context';
import { GpuStageError } from '../gpu/submission';
import { createTexture } from '../gpu/targets';
import { HeightTextureSlot } from '../world/heightTexture';
import type { TerrainHeights } from '../world/heights';
import { releaseWorldTexture, type WorldTexture } from '../world/worldTexture';
import { resetLiveState } from './contract';
import type { MaterialLight } from './materialLight';

/**
 * Relief-scale sun occlusion of the whole map, in world space (materialLight.ts `reliefShadow`).
 *
 * Each texel holds the horizon towards the sun's azimuth: the steepest rise of the terrain seen from it along that
 * direction, as an angle (atan(rise / run) over a quarter turn): R16F where it is colour-renderable, else RG8 high and low
 * bytes (both decode as r + g / 255, which bilinear filtering keeps exact). A view compares it with the sun's elevation
 * and the light's vertical exaggeration, so the elevation and exaggeration are uniforms: the texture is rebuilt only for
 * another terrain, sun azimuth (rounded to the degree) or display quality, never per frame. Every user of `lightMaterial` samples it by world position, so the
 * long cast shadow of a massif is the same on every tier and mip of the tiles that carry a point.
 *
 * Marched once on the GPU over the map's height grid (the control heights of world/heights.ts, read bilinearly), at most
 * MAX_SIDE texels a side (half that and half the steps at display quality 'light'): relief-scale shadows, the tile's own
 * 32 m march adds the object-scale ones.
 */

/** Texture unit of `uSunHorizon` in every program that links MATERIAL_LIGHT_GLSL. */
export const SUN_HORIZON_UNIT = 7;
const MAX_SIDE = 512;
/** Steps of the march: one texel apart near the point, then spreading (k + k² / (STEPS / 4) texels), to 5 STEPS texels at
 * the last (480 of 512 at full quality, 240 of 256 at light). */
const STEPS = 96;

const VS = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(corner * 2. - 1., 0., 1.);
}`;
const FS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uHeights;
// Height cells per side, texels per side of the horizon, lowest ground drawn (m), metres per height cell.
uniform vec4 uField;
// Unit horizontal direction towards the sun (world x, y).
uniform vec2 uToSun;
// Steps of the march, and whether the target is RG8 (high and low bytes) rather than R16F.
uniform ivec2 uMarch;
out vec4 color;
// The control grid read bilinearly, at a position in height cells (cell centres at .5).
float heightAt(vec2 at) {
  vec2 c = clamp(at - .5, vec2(0.), vec2(uField.x - 1.));
  ivec2 i = ivec2(floor(c)), last = ivec2(uField.x) - 1;
  vec2 f = c - vec2(i);
  float a = texelFetch(uHeights, i, 0).r, b = texelFetch(uHeights, min(i + ivec2(1, 0), last), 0).r;
  float d = texelFetch(uHeights, min(i + ivec2(0, 1), last), 0).r, e = texelFetch(uHeights, min(i + 1, last), 0).r;
  return max(mix(mix(a, b, f.x), mix(d, e, f.x), f.y), uField.z);
}
void main() {
  float cells = uField.x, texel = cells / uField.y;
  vec2 at = gl_FragCoord.xy * texel;
  float base = heightAt(at), rise = 0., spread = float(uMarch.x) / 4.;
  for (int k = 1; k <= uMarch.x; ++k) {
    float t = float(k), run = texel * (t + t * t / spread);
    vec2 q = at + uToSun * run;
    if (q.x < 0. || q.y < 0. || q.x > cells || q.y > cells) break;
    rise = max(rise, (heightAt(q) - base) / (run * uField.w));
  }
  float angle = atan(rise) / 1.5707963, bytes = angle * 255.;
  color = uMarch.y == 1 ? vec4(floor(bytes) / 255., fract(bytes), 0., 1.) : vec4(angle, 0., 0., 1.);
}`;

export interface SunHorizon {
  texture: WebGLTexture;
  /** Side of the map in metres: the texture spans it whole. */
  width: number;
  /** Counts bakes: a lit tile resolved before the last one is stale (materialLightKey). */
  revision: number;
}

/** The horizon of the map on screen for the current sun, owned by the ground layer of one context. */
export function createSunHorizon(gl: WebGL2RenderingContext) {
  const owner = 'ground:sun-horizon';
  const heights = new HeightTextureSlot(gl);
  let program: WebGLProgram | null = null,
    fbo: WebGLFramebuffer | null = null,
    uniforms: { heights: WebGLUniformLocation | null; field: WebGLUniformLocation | null; toSun: WebGLUniformLocation | null; march: WebGLUniformLocation | null } | undefined,
    target: WorldTexture | undefined,
    targetSide = 0,
    packed = false,
    baked: { data: Float32Array; floor: number; x: number; y: number; side: number; steps: number; horizon: SunHorizon } | undefined,
    revision = 0,
    failed = false;

  function link(): boolean {
    if (uniforms) return true;
    if (!program) {
      program = gl.createProgram();
      fbo = gl.createFramebuffer();
      if (!program || !fbo) throw new GpuStageError('allocate', owner, 'Could not allocate the sun horizon program.', contextGeneration(gl));
      for (const [type, source] of [
        [gl.VERTEX_SHADER, VS],
        [gl.FRAGMENT_SHADER, FS],
      ] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
      }
      gl.linkProgram(program);
    }
    // Fetched again after a context restore: the old extension object belongs to the lost context.
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) return false;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new GpuStageError('program', owner, 'Sun horizon shader: ' + gl.getProgramInfoLog(program), contextGeneration(gl));
    uniforms = { heights: gl.getUniformLocation(program, 'uHeights'), field: gl.getUniformLocation(program, 'uField'), toSun: gl.getUniformLocation(program, 'uToSun'), march: gl.getUniformLocation(program, 'uMarch') };
    return true;
  }

  function allocate(side: number): WorldTexture {
    const made = createTexture(gl, { owner, priority: 'required', format: packed ? 'RG8' : 'R16F', width: side, height: side, filter: 'linear' });
    if (!made.ok) throw new GpuStageError('allocate', owner, `Could not allocate the ${side}×${side} sun horizon (${made.reason}).`, contextGeneration(gl), undefined, made.code);
    return made;
  }

  function bake(relief: TerrainHeights, x: number, y: number, side: number, steps: number): void {
    if (target && targetSide !== side) {
      releaseWorldTexture(gl, target);
      target = undefined;
    }
    if (!target) {
      packed = !gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float');
      target = allocate(side);
      targetSide = side;
    }
    const started = performance.now();
    // Never sample the target while it is attached.
    gl.activeTexture(gl.TEXTURE0 + SUN_HORIZON_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    resetLiveState(gl, fbo, side, side);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.handle, 0);
    try {
      // An R16F target the extensions announce but the driver cannot draw into: RG8 bytes instead.
      if (!packed && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        releaseWorldTexture(gl, target);
        target = undefined;
        packed = true;
        target = allocate(side);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.handle, 0);
      }
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new GpuStageError('allocate', owner, `The ${side}×${side} sun horizon target cannot be drawn into.`, contextGeneration(gl));
      gl.disable(gl.BLEND);
      gl.useProgram(program);
      gl.bindTexture(gl.TEXTURE_2D, heights.current!.texture.handle);
      gl.uniform1i(uniforms!.heights, 0);
      gl.uniform4f(uniforms!.field, relief.n, side, Math.max(relief.floor, -1e30), relief.width / relief.n);
      gl.uniform2f(uniforms!.toSun, x, y);
      gl.uniform2i(uniforms!.march, steps, Number(packed));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } finally {
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
      resetLiveState(gl, null, side, side);
    }
    baked = { data: relief.data, floor: relief.floor, x, y, side, steps, horizon: { texture: target.handle, width: relief.width, revision: ++revision } };
    performance.mark('material:sun-horizon', { detail: { cpuMs: performance.now() - started, side, steps } });
  }

  /** Physical light with a sun off the zenith wants a horizon; any other light draws without one. The azimuth is rounded
   * to the degree, so a compass drag bakes at most once per degree. */
  function towardsSun(light: MaterialLight | undefined): [number, number] | undefined {
    if (!light || (light.mode ?? 'physical') !== 'physical' || light.strength <= 0 || light.night) return undefined;
    const [x, y] = light.direction;
    if (Math.hypot(x, y) <= 1e-4) return undefined;
    const azimuth = (Math.round((Math.atan2(y, x) * 180) / Math.PI) * Math.PI) / 180;
    return [Math.cos(azimuth), Math.sin(azimuth)];
  }

  return {
    /** From a work slice (it may draw and upload): bakes the horizon of this terrain, sun azimuth and display quality when
     * it changed (`current()` then carries a new revision). True while it still waits for its program or the height
     * grid's upload. */
    prepare(relief: TerrainHeights | undefined, light: MaterialLight | undefined, quality: 'full' | 'light'): boolean {
      const sun = towardsSun(light);
      if (gl.isContextLost()) return false;
      // No horizon wanted (another look, night, no terrain): neither the height grid nor the last bake (and its terrain) is kept for it.
      if (failed || !relief || !sun) {
        heights.prepare();
        baked = undefined;
        return false;
      }
      const side = Math.min(relief.n, quality === 'light' ? MAX_SIDE / 2 : MAX_SIDE),
        steps = quality === 'light' ? STEPS / 2 : STEPS;
      if (baked && baked.data === relief.data && baked.floor === relief.floor && baked.horizon.width === relief.width && baked.x === sun[0] && baked.y === sun[1] && baked.side === side && baked.steps === steps) return false;
      try {
        if (!link() || !heights.prepare(relief.data, relief.n)) return true;
        bake(relief, sun[0], sun[1], side, steps);
      } catch (error) {
        if (gl.isContextLost()) return false;
        console.warn('Sun horizon bake failed: relief shadows are off', error);
        failed = true;
      }
      return false;
    },
    /** The last horizon baked for this terrain, if the light uses one (a sun turning shows the previous azimuth until
     * the next slice bakes the new one). */
    current(relief: TerrainHeights | undefined, light: MaterialLight | undefined): SunHorizon | undefined {
      return baked && relief && baked.data === relief.data && baked.horizon.width === relief.width && towardsSun(light) ? baked.horizon : undefined;
    },
    /** Every GL handle is dead. */
    contextLost(): void {
      if (target) target.allocation.release();
      heights.dispose(true);
      target = baked = uniforms = undefined;
      program = fbo = null;
      failed = false;
    },
    dispose(): void {
      if (gl.isContextLost()) return this.contextLost();
      if (target) releaseWorldTexture(gl, target);
      heights.dispose();
      if (program) gl.deleteProgram(program);
      if (fbo) gl.deleteFramebuffer(fbo);
      target = baked = uniforms = undefined;
      program = fbo = null;
      failed = false;
    },
  };
}
