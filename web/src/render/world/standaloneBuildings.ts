/**
 * Buildings outside a town, drawn by the map's own program (buildingsShader.ts) with its wall and roof drawings, its roof
 * grain, its sun map and its contact shade. The page gives each one as the map's mesher makes it: the vertices of
 * blockPart and the colours of slotLooks, in metres around the middle of its lot, on level ground by day.
 */
import type { LiveFrame } from '../live/contract';
import { roofSceneSun } from '../roofPlaneLight';
import type { RoofMode } from '../roofMode';
import type { TerrainLighting } from '../terrainLighting';
import { HouseSurfaceTexture } from '../houseSurfaceTexture';
import { visualEffects } from '../visualEffects';
import { craftedMode } from '../roofMode';
import { CoverGrainTexture } from './buildingsGrain';
import { BUILDING_STRIDE, LOOK_TABLE_WIDTH } from './buildingsMesh';
import { WORLD_BUILDING_FS, WORLD_BUILDING_VS, WORLD_HOUSE_FS } from './buildingsShader';
import { HOUSE_SUN_HALF_WIDTH, HouseDepth, houseSunProjection } from './houseSun';
import { fixUniforms, type FixedUniforms } from '../fixedUniforms';
import type { StandaloneTrees } from './standaloneTrees';
import { startVolumeProgram, uniformsOf, VOLUME_HAZE, volumeDepth, volumeDepthEnd, volumeProgramLinked } from './volumes';

const UNIFORMS = ['uProjection', 'uBlock', 'uHouseShadow', 'uYard', 'uEye', 'uCoverGrain', 'uHouseSurface', 'uHouseSurfaceReady', 'uScreenSize', 'cameraDepth', 'depthRange', 'uSunClip', 'uSunDepth', 'uDepthGain', 'uEffects', 'uLook', 'uSelection'] as const;
type Uniforms = Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
interface Linked {
  program: WebGLProgram;
  u?: Uniforms;
}

export interface StandaloneMesh {
  vertices: Float32Array;
  look: Float32Array;
  /** Drawings of houseSurfaceTexture.ts that must be there. */
  surfaces: number;
}
export interface StandaloneUpload {
  readonly vao: WebGLVertexArrayObject;
  readonly buffer: WebGLBuffer;
  readonly look: WebGLTexture;
  readonly count: number;
  readonly surfaces: number;
}
/** What the eye sees, in metres from the middle of the lot (x east, y south, z up). */
export interface StandaloneView {
  /** From metres around `target` to the clip space. */
  projection: Float32Array;
  eye: readonly [number, number, number];
  target: readonly [number, number, number];
  near: number;
  far: number;
  width: number;
  height: number;
  /** Radius (m) of what casts a shadow. */
  reach: number;
  /** CSS pixels that a metre takes, a metre away. */
  focal: number;
  framebuffer: WebGLFramebuffer | null;
}
/** The sun of a picture, for the ground drawn under the building. */
export interface StandaloneShade {
  clip: Float32Array;
  direction: readonly [number, number, number];
}

const real = (...values: number[]): string => {
  const parts = values.map(value => value.toFixed(6));
  return parts.length > 1 ? `vec${parts.length}(${parts.join()})` : parts[0];
};
/** What never changes for a building outside a town: full relief, by day, in clear air, no snow, no ink, nothing selected. */
const alone = ({ direction: [x, y, z], strength, fill }: ReturnType<typeof roofSceneSun>): FixedUniforms => ({
  uRise: '1.',
  uSeatScale: '1.',
  uStand: '1.',
  uTop: 'false',
  uAuthoredRoofs: 'false',
  uSelected: 'false',
  uNight: '0',
  uSnowGrade: 'vec3(1.)',
  uJoineryInk: 'vec4(0.)',
  uJoineryPaper: 'vec3(1.)',
  uPlanRoof: 'vec2(0.,1.)',
  uRoofInkDpr: '0.',
  uHouseInset: 'vec3(0.)',
  uAir: 'vec2(1e9,1.)',
  uHaze: real(...VOLUME_HAZE),
  uCave: 'vec4(0.,1.,1e9,2e9)',
  uRoofSun: real(x, z, y, strength + 1),
  uRoofFill: real(fill[0], fill[2], fill[1]),
});
/** The map's programs, and the first without the fine grain of its materials: it links in a third of the time, and the first
 * pictures are drawn with it. */
const STEPS = ['sketch', 'town', 'close'] as const;
type Step = (typeof STEPS)[number];
const GRAIN = 'vec3 materialGrain(vec3 color,float cls,vec3 N,vec3 p,float fp){';
const sourceOf = (step: Step): string => (step === 'close' ? WORLD_HOUSE_FS : step === 'town' ? WORLD_BUILDING_FS : WORLD_BUILDING_FS.replace(GRAIN, `${GRAIN}return color;`));
const close = (detail: RoofMode): boolean => {
  const fx = visualEffects(detail);
  return craftedMode(detail) && (fx.light || fx.bump || fx.patina || fx.shadows || fx.ao || fx.culture);
};

export class StandaloneBuildings {
  private readonly programs = new Map<Step, Linked>();
  private readonly fixed: FixedUniforms;
  private readonly grain: CoverGrainTexture;
  private readonly surfaces: HouseSurfaceTexture;
  private readonly sunDepth: HouseDepth;
  private readonly cameraDepth: HouseDepth;
  private readonly sun: ReturnType<typeof roofSceneSun>;
  /** Asked for with the first building that has some. */
  private trees?: StandaloneTrees;
  private treesAsked = false;
  /** Their code did not come: the building is drawn without them. */
  private treeless = false;
  private grained = false;
  private readonly clip = new Float32Array(16);

  constructor(
    private readonly gl: WebGL2RenderingContext,
    lighting: TerrainLighting,
    private readonly changed: () => void,
  ) {
    this.grain = new CoverGrainTexture(gl);
    this.surfaces = new HouseSurfaceTexture(gl);
    this.sunDepth = new HouseDepth(gl);
    this.cameraDepth = new HouseDepth(gl, true);
    this.sun = roofSceneSun(lighting);
    this.fixed = alone(this.sun);
  }

  /** One step of what a picture at this detail needs besides its mesh: true once all of it is there. */
  work(detail: RoofMode, surfaces: number, trees = false): boolean {
    if (trees && !this.treesWork()) return false;
    const linked = !!this.step(detail);
    if (!this.grained) {
      this.grained = this.grain.step();
      return false;
    }
    if (craftedMode(detail) || detail === 'v2') {
      if (this.surfaces.ready < surfaces && !this.surfaces.step()) return false;
      if (close(detail) && visualEffects(detail).bump && this.surfaces.upgradeRelief()) return false;
    }
    return linked && this.ready(detail, surfaces);
  }
  private treesWork(): boolean {
    if (this.trees) return this.trees.work();
    if (!this.treesAsked) {
      this.treesAsked = true;
      import('./standaloneTrees').then(
        ({ StandaloneTrees }) => {
          this.trees = new StandaloneTrees(this.gl, this.sun, this.changed);
          this.changed();
        },
        () => {
          this.treeless = true;
          this.changed();
        },
      );
    }
    return this.treeless;
  }
  ready(detail: RoofMode, surfaces: number, trees = false): boolean {
    return (!trees || this.treeless || !!this.trees?.ready) && this.grained && !!this.step(detail) && (detail === 'minimal' || detail === 'flat' || this.surfaces.ready >= surfaces);
  }
  /** The finest program there is for a detail: the next one is asked for when the one before it is there. */
  private step(detail: RoofMode): Step | undefined {
    let finest: Step | undefined;
    for (const step of STEPS.slice(0, close(detail) ? 3 : 2)) {
      if (!this.linked(step)) break;
      finest = step;
    }
    return finest;
  }
  /** Pictures at this detail are drawn with its own program: until then they are drawn again when it comes. */
  final = (detail: RoofMode): boolean => !!this.programs.get(close(detail) ? 'close' : 'town')?.u;
  private linked(step: Step): Linked | undefined {
    const gl = this.gl;
    let held = this.programs.get(step);
    if (!held) this.programs.set(step, (held = { program: startVolumeProgram(gl, fixUniforms(WORLD_BUILDING_VS, this.fixed), fixUniforms(sourceOf(step), this.fixed)) }));
    if (held.u) return held;
    if (!volumeProgramLinked(gl, held.program, 'Buildings')) return undefined;
    const u = (held.u = uniformsOf(gl, held.program, UNIFORMS));
    gl.useProgram(held.program);
    gl.uniform1i(u.uCoverGrain, 0);
    gl.uniform1i(u.uHouseSurface, 1);
    gl.uniform1i(u.uLook, 2);
    gl.uniform1i(u.uSelection, 3);
    gl.uniform1i(u.uSunDepth, 4);
    gl.uniform1i(u.cameraDepth, 5);
    return held;
  }

  upload(mesh: StandaloneMesh): StandaloneUpload {
    const gl = this.gl,
      vao = gl.createVertexArray()!,
      buffer = gl.createBuffer()!,
      look = gl.createTexture()!,
      stride = BUILDING_STRIDE * 4;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    for (const [location, size, offset] of [
      [0, 3, 0],
      [1, 3, 12],
      [2, 3, 24],
      [4, 1, 36],
    ]) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, look);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, LOOK_TABLE_WIDTH, mesh.look.length / 4 / LOOK_TABLE_WIDTH, 0, gl.RGBA, gl.FLOAT, mesh.look);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    return { vao, buffer, look, count: mesh.vertices.length / BUILDING_STRIDE, surfaces: mesh.surfaces };
  }
  release(upload: StandaloneUpload): void {
    this.gl.deleteVertexArray(upload.vao);
    this.gl.deleteBuffer(upload.buffer);
    this.gl.deleteTexture(upload.look);
  }

  /** Draws it into the view's target, which has depth and is cleared; its sun map stays on unit 4 for the ground. */
  draw(building: StandaloneUpload, view: StandaloneView, detail: RoofMode, trees?: Float32Array): StandaloneShade {
    const gl = this.gl,
      step = this.step(detail)!,
      inspection = step === 'close',
      { program, u } = this.programs.get(step) as Required<Linked>,
      fx = visualEffects(detail),
      direction = this.sun.direction,
      frame = { target: view.framebuffer, width: view.width, height: view.height } as unknown as LiveFrame,
      drawn = craftedMode(detail) || detail === 'v2',
      [tx, ty, tz] = view.target;
    gl.useProgram(program);
    volumeDepth(gl);
    gl.uniform4f(u!.uBlock, -tx, -ty, -tz, -1);
    gl.uniform3f(u!.uHouseShadow, 0, 0, 0);
    gl.uniform3f(u!.uYard, view.height, 0, 1);
    gl.uniform3f(u!.uEye, view.eye[0] - tx, view.eye[1] - ty, view.eye[2] - tz);
    gl.uniform1f(u!.uHouseSurfaceReady, drawn ? this.surfaces.ready : 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, drawn ? (this.surfaces.texture ?? null) : null);
    for (const unit of [gl.TEXTURE2, gl.TEXTURE3]) {
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, building.look);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.grain.texture ?? null);
    const pass = (projection: Float32Array, hidden: boolean): void => {
      gl.uniformMatrix4fv(u!.uProjection, false, projection);
      gl.uniform3f(u!.uHouseShadow, 0, 0, hidden ? -1 : 0);
      gl.bindVertexArray(building.vao);
      gl.drawArrays(gl.TRIANGLES, 0, building.count);
    };
    if (inspection) gl.uniform2f(u!.uDepthGain, 0, 0);
    // The map's square of light, wider for a building that fills it.
    houseSunProjection(direction, this.clip);
    const wide = Math.min(1, (0.97 * HOUSE_SUN_HALF_WIDTH) / view.reach);
    for (const i of [0, 1, 4, 5, 8, 9]) this.clip[i] *= wide;
    this.sunDepth.render(frame, () => pass(this.clip, true));
    if (inspection) {
      const ambient = fx.ao && this.cameraDepth.render(frame, () => pass(view.projection, true));
      gl.uniform4f(u!.uEffects, +fx.light, +fx.bump, +fx.patina, +fx.culture);
      gl.uniformMatrix4fv(u!.uSunClip, false, this.clip);
      gl.uniform2f(u!.uScreenSize, view.width, view.height);
      gl.uniform2f(u!.depthRange, view.near, view.far);
      gl.uniform2f(u!.uDepthGain, fx.shadows ? 1 : 0, ambient ? 1 : 0);
    }
    pass(view.projection, false);
    const crowns = trees && this.trees;
    if (crowns) {
      // As on the map, their shadow falls on the ground and not on the house: it is added once the house is drawn.
      this.sunDepth.render(frame, () => {
        pass(this.clip, true);
        crowns.shade(trees, view, this.clip);
        // The sun map is bound on the unit in use.
        gl.activeTexture(gl.TEXTURE4);
      });
      crowns.draw(trees, view);
    }
    gl.bindVertexArray(null);
    volumeDepthEnd(gl);
    return { clip: this.clip, direction };
  }

  /** The context was lost: nothing it held is there any more. */
  lost(): void {
    this.programs.clear();
    this.grain.lost();
    this.surfaces.lost();
    this.trees?.lost();
    this.grained = false;
    this.sunDepth.dispose();
    this.cameraDepth.dispose();
  }
}
