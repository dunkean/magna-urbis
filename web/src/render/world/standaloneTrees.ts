/**
 * The trees a building is hung in, beside a building drawn alone (standaloneBuildings.ts): the map's Satellite trees at their nearest level in
 * Ultra, with its species, pictures, sprays and shader. A handful of trees needs none of the map's streaming (treesLayer.ts).
 */
import { CLIMATE_ZONES } from '../../../../rust/bridge/terrainClimate';
import { woodColours } from '../ground/modules/climate';
import type { roofSceneSun } from '../roofPlaneLight';
import { TREE_STRIDE, treeSeasonUniforms } from '../terrain3dTrees';
import { ForestAtlas } from './forestAtlas';
import { FOREST_MESHES, FOREST_NEAR } from './forestSheets';
import { SPRAY_PIXELS, SprayTable } from './forestSprays';
import { SATELLITE_TREES, SHEET_TREE_FS, SHEET_TREE_VS } from './treesShader';
import type { StandaloneView } from './standaloneBuildings';
import { startVolumeProgram, uniformsOf, volumeDepth, volumeDepthEnd, volumeProgramLinked } from './volumes';

/** Where and when they stand: a temperate summer, as the buildings of the page. */
export const TREE_PLACE = { climateZone: 'temperate', season: 0.5, renderV2: 1, climate: { temperature: 11, precipitation: 900 } } as const;
const ZONE = CLIMATE_ZONES.indexOf(TREE_PLACE.climateZone);
const UNIFORMS = [
  'uProjection',
  'uBlock',
  'uRelief',
  'uSegments',
  'uForest',
  'uSpeciesRow[0]',
  'uSprays',
  'uSpray',
  'uFacing',
  'uTreeUp',
  'uFocal',
  'uTrunk',
  'eye',
  'treeLight',
  'treeStrength',
  'fogDistance',
  'uNight',
  'uSeasonColour',
  'uFlattened',
  'uFruitSnow',
  'uSnowBand',
  'uSnowLut[0]',
  'uWoodTint',
  'uSheetTint',
  'uWoodNeedle',
  'uWoodFloor',
  'uWoodOpen',
  'uTreeFade',
  'uCanopy',
] as const;
/** The picture of a whole tree, and its boughs and sprays: the shader keeps one of the two by the height on screen. */
const MESHES = [FOREST_MESHES[0], FOREST_MESHES[FOREST_NEAR]];
type Vec3 = readonly [number, number, number];

export class StandaloneTrees {
  private readonly atlas = new ForestAtlas();
  private readonly sprays = new SprayTable();
  private readonly season = treeSeasonUniforms(TREE_PLACE);
  private readonly sheet = woodColours(TREE_PLACE.climateZone, undefined, TREE_PLACE.season).canopy;
  private program?: WebGLProgram;
  private u?: ReturnType<typeof uniformsOf<(typeof UNIFORMS)[number]>>;
  private vao?: WebGLVertexArrayObject;
  private instances?: WebGLBuffer;
  private ranges: { offset: number; count: number }[] = [];

  /** `changed`: their pictures have come. */
  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly sun: ReturnType<typeof roofSceneSun>,
    private readonly changed: () => void,
  ) {}

  /** One step towards drawing them: nothing is asked for before the first building that has some. */
  work(): boolean {
    const gl = this.gl;
    this.program ??= startVolumeProgram(gl, SHEET_TREE_VS, SHEET_TREE_FS);
    this.atlas.prepare(gl, ZONE, this.changed);
    this.sprays.prepare(gl, this.changed);
    if (!this.u && volumeProgramLinked(gl, this.program, 'Trees of a building')) {
      this.u = uniformsOf(gl, this.program, UNIFORMS);
      this.meshes();
    }
    return this.ready;
  }
  get ready(): boolean {
    return !!this.u && !!this.atlas.side && this.sprays.ready;
  }
  private meshes(): void {
    const gl = this.gl,
      vertices: number[] = [],
      indices: number[] = [];
    this.ranges = MESHES.map(mesh => {
      const first = vertices.length / 4,
        offset = indices.length * 2;
      for (const value of mesh.vertices) vertices.push(value);
      for (const index of mesh.indices) indices.push(first + index);
      return { offset, count: mesh.indices.length };
    });
    this.vao = gl.createVertexArray()!;
    this.instances = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, Uint16Array.from(indices), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(vertices), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    for (let a = 0; a < 3; a++) {
      gl.enableVertexAttribArray(a);
      gl.vertexAttribDivisor(a, 1);
      gl.vertexAttribPointer(a, 4, gl.FLOAT, false, TREE_STRIDE * 4, a * 16);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  /** `trees`: instances of the map (terrain3dTrees.ts TREE_STRIDE), in metres from the middle of the lot. */
  draw(trees: Float32Array, view: StandaloneView): void {
    const [x, y, z] = view.eye.map((value, i) => value - view.target[i]),
      level = Math.hypot(x, y) || 1,
      away = Math.hypot(x, y, z);
    this.pass(trees, view.target, view.projection, [x, y, z], [-y / level, x / level, z / away], view.focal);
  }
  /** What the sun sees of them, for their shadow on the ground. */
  shade(trees: Float32Array, view: StandaloneView, clip: Float32Array): void {
    const [x, y, z] = this.sun.direction,
      level = Math.hypot(x, y) || 1,
      far = 1000;
    // As tall on the sun's picture as needed for their sprays.
    this.pass(trees, view.target, clip, [x * far, y * far, z * far], [-y / level, x / level, z], far * SPRAY_PIXELS);
  }
  private pass(trees: Float32Array, [tx, ty, tz]: Vec3, projection: Float32Array, eye: Vec3, facing: Vec3, focal: number): void {
    const gl = this.gl,
      u = this.u!,
      { season, sheet } = this,
      { trunk } = SATELLITE_TREES,
      reach = Math.hypot(...eye);
    gl.useProgram(this.program!);
    volumeDepth(gl);
    this.atlas.bind(gl, u.uForest, u['uSpeciesRow[0]']);
    this.sprays.bind(gl, u.uSprays);
    gl.uniformMatrix4fv(u.uProjection, false, projection);
    gl.uniform4f(u.uBlock, -tx, -ty, 1, 1);
    gl.uniform3f(u.uRelief, 1, 1, -tz);
    gl.uniform1i(u.uSegments, 0);
    gl.uniform1f(u.uFlattened, 1);
    gl.uniform3f(u.eye, ...eye);
    gl.uniform3f(u.uFacing, ...facing);
    gl.uniform3f(u.uTreeUp, (-facing[1] * -eye[2]) / reach, (facing[0] * -eye[2]) / reach, Math.hypot(eye[0], eye[1]) / reach);
    gl.uniform1f(u.uFocal, focal);
    gl.uniform3f(u.uTrunk, trunk[0], trunk[1], trunk[2]);
    gl.uniform3f(u.treeLight, ...this.sun.direction);
    gl.uniform1f(u.treeStrength, this.sun.strength);
    gl.uniform1f(u.fogDistance, 1e9);
    gl.uniform1i(u.uNight, 0);
    // No tree fades with the distance, and none is seen as part of a wood.
    gl.uniform4f(u.uTreeFade, 600, 1000, 1e6, 1);
    gl.uniform3f(u.uCanopy, 1000, 0, 1);
    gl.uniform4fv(u.uSeasonColour, season.colour);
    gl.uniform4fv(u.uFruitSnow, season.fruitSnow);
    gl.uniform2fv(u.uSnowBand, season.snowBand);
    gl.uniform1fv(u['uSnowLut[0]'], season.snowLut);
    gl.uniform3f(u.uSheetTint, sheet[0], sheet[1], sheet[2]);
    gl.uniform3f(u.uWoodTint, 1, 1, 1);
    gl.uniform3f(u.uWoodNeedle, 1, 1, 1);
    gl.uniform3f(u.uWoodFloor, 0, 0, 0);
    gl.uniform4f(u.uWoodOpen, 0, 0, 0, 0);
    gl.bindVertexArray(this.vao!);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances!);
    gl.bufferData(gl.ARRAY_BUFFER, trees, gl.STREAM_DRAW);
    this.ranges.forEach(({ offset, count }, near) => {
      gl.uniform2f(u.uSpray, SPRAY_PIXELS, near);
      gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, offset, trees.length / TREE_STRIDE);
    });
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    volumeDepthEnd(gl);
  }

  lost(): void {
    this.atlas.reset(this.gl, true);
    this.sprays.reset(this.gl, true);
    this.program = this.u = this.vao = this.instances = undefined;
  }
}
