/**
 * The ground of a tilted frame (contract.ts): the terrain as a displaced grid, draped with the baked tiles of the
 * live ground layer and, over them, with the tiles of the map drape of the frame (`LiveFrame.drape`: water,
 * cartography, town plan). Owned by the ground layer (render/live/groundLayer.ts), which calls `prepare` from its work
 * slices and `draw` for every frame whose camera is tilted, and keeps drawing the top view itself.
 *
 * A frame costs one instanced draw per page of ground tiles it shows and builds nothing: the mesh is one grid, the
 * heights one texture uploaded once per terrain (`prepare`), the towns' shaped ground one more per town content, the
 * drape one texture array, and the only data sent while the camera moves is the list of the squares to draw, a few
 * kilobytes; a frame whose camera and tiles are those of the previous one sends nothing.
 */
import { contextGeneration } from '../gpu/context';
import { GpuStageError } from '../gpu/submission';
import { checkedRun, createTexture } from '../gpu/targets';
import { MATERIAL_ROOT_PIXELS, type LiveFrame } from '../live/contract';
import type { MaterialLight } from '../live/materialLight';
import type { DrapedGroundStats, DrapeTile, DrapeTiles } from './contract';
import { drapeFootprintDepth, drapeLevels, drapeTier, SquareRanges } from './footprint';
import type { GroundShape } from './groundShape';
import { GroundShapeTexture } from './groundShapeTexture';
import type { TerrainHeights } from './heights';
import { LATTICE, MAX_PATCHES, PatchList, lodEyeHeight, morphStart, patchLevels, patchRatio, selectPatches, shapedPatchLevels, type PatchQuery } from './patches';
import { SQUARE_FLOATS, SQUARE_TRIANGLES, TerrainMesh } from './terrainMesh';
import { tileKey } from './tilePyramid';
import { NIGHT_HAZE, hazeDistance } from './volumes';
import { CAVE_DUSK, GROUND_LAMPS, caveFogRange, caveGroundLamps, type WorldCave } from './cave';
import { releaseWorldTexture, type WorldTexture } from './worldTexture';

/** Control heights assumed for a map whose relief is not known: the ground is then draped flat. */
const FLAT_GRID = 1024;
/** Haze at the horizon, and the colour beyond the map: the 3D terrain view's. */
const HAZE: readonly [number, number, number] = [0.77, 0.85, 0.88];
/** Pages of baked tiles a frame may show (the ground layer holds at most 32). */
const MAX_PAGES = 64;
/** First of the three texture units of the shaped ground (GroundShapeTexture.bind). */
const SHAPE_UNIT = 3;

/** Half floats would introduce visible terraces on high relief. The spline uses texelFetch and needs no filtering. */
function createHeightTexture(gl: WebGL2RenderingContext, heights?: TerrainHeights): WorldTexture {
  const side = heights?.n ?? 1;
  const texture = createTexture(gl, { owner: 'world:fields', priority: 'required', format: 'R32F', width: side, height: side, filter: 'nearest' });
  if (!texture.ok) throw new GpuStageError('allocate', 'world:fields', `Could not allocate the ${side}×${side} terrain height texture (${texture.reason}).`, contextGeneration(gl), undefined, texture.code);
  if (!heights) return texture;
  try {
    const code = checkedRun(gl, () => {
      gl.bindTexture(gl.TEXTURE_2D, texture.handle);
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, side, side, gl.RED, gl.FLOAT, heights.data);
    });
    if (code !== gl.NO_ERROR || gl.isContextLost()) throw new GpuStageError('upload', 'world:fields', 'Could not upload the terrain height grid.', contextGeneration(gl), undefined, code);
    return texture;
  } catch (error) {
    releaseWorldTexture(gl, texture);
    throw error;
  } finally {
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
}

export class DrapedGround {
  readonly stats: DrapedGroundStats = { drawCalls: 0, triangles: 0, patches: 0, uploads: 0, otherTier: 0, drapeOtherTier: 0 };
  private presented = false;
  private mesh?: TerrainMesh;
  /** The height texture and the grid it holds; `flat` stands in for a map without relief. */
  private heightField?: { texture: WorldTexture; data: Float32Array; side: number };
  private flat?: WorldTexture;
  private readonly shape: GroundShapeTexture;
  private readonly patches = new PatchList();
  /** The drawn heights over each square, for its depth and slope (`select`). */
  private readonly squareRanges = new SquareRanges();
  private readonly query: PatchQuery = { mapSize: 1, levels: 1, ratio: 3, low: 0, high: 0, tanX: 1, tanY: 1 };
  private readonly tile: DrapeTile = { page: 0, layer: 0, u0: 0, v0: 0, span: 1 };
  private readonly drapeTile: DrapeTile = { page: 0, layer: 0, u0: 0, v0: 0, span: 1 };
  /** The squares in the buffer name tiles of the map drape. */
  private draped = false;
  /** The squares in selection order with their pages, then grouped by page as the instance buffer holds them. */
  private readonly found = new Float32Array(MAX_PATCHES * SQUARE_FLOATS);
  private readonly pageOf = new Uint8Array(MAX_PATCHES);
  private readonly squares = new Float32Array(MAX_PATCHES * SQUARE_FLOATS);
  /** Per draw call: page, first instance, count. */
  private readonly ranges = new Int32Array(MAX_PAGES * 3);
  private draws = 0;
  private count = 0;
  /** Anchor of the cell grids of the squares in the buffer, relative to their target (m). */
  private anchorX = 0;
  private anchorY = 0;
  /** What the squares in the buffer were selected for: a frame with the same values draws them again as they are. */
  private readonly selectedFor = new Float64Array(16 + 3 + 7).fill(NaN);
  private selectedDrape?: DrapeTiles;
  private selectedHeights?: TerrainHeights;
  private selectedShape?: GroundShape;
  /** Tier of the tiles each square of the last selection showed, by square key (footprint.ts drapeTier `previous`);
   * the two maps swap at each selection. */
  private tierOf = new Map<number, number>();
  private tierBefore = new Map<number, number>();
  /** Underdark: the fog range and the lanterns of the frame, refilled in place. */
  private readonly fog: [number, number] = [0, 1];
  private readonly lamps = new Float32Array(GROUND_LAMPS * 4);

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly tiles: DrapeTiles,
  ) {
    this.shape = new GroundShapeTexture(gl);
  }

  get ready(): boolean {
    return this.mesh?.ready === true && !!this.flat;
  }

  /** Between frames: the program and the mesh, and the heights of the map when they changed (once per terrain). */
  prepare(heights: TerrainHeights | undefined): boolean {
    const gl = this.gl;
    this.mesh ??= new TerrainMesh(gl);
    if (!this.mesh.prepare()) return false;
    this.flat ??= createHeightTexture(gl);
    if (this.heightMatches(heights)) {
      this.shape.prepare(heights?.shape);
      return true;
    }
    const next = heights && { texture: createHeightTexture(gl, heights), data: heights.data, side: heights.n };
    try {
      this.shape.prepare(heights?.shape);
    } catch (error) {
      if (next) releaseWorldTexture(gl, next.texture);
      throw error;
    }
    const previous = this.heightField;
    this.heightField = next;
    if (previous) releaseWorldTexture(gl, previous.texture);
    return true;
  }

  private heightMatches(heights: TerrainHeights | undefined): boolean {
    return this.heightField?.data === heights?.data && this.heightField?.side === heights?.n;
  }

  /** The frame was selected for these very values: its squares are in the instance buffer. */
  private selected(frame: LiveFrame, heights: TerrainHeights | undefined): boolean {
    const key = this.selectedFor,
      camera = frame.camera;
    let same = this.selectedHeights === heights && this.selectedShape === heights?.shape && this.selectedDrape === frame.drape;
    const note = (index: number, value: number): void => {
      if (key[index] !== value) {
        key[index] = value;
        same = false;
      }
    };
    for (let i = 0; i < 16; i++) note(i, camera.targetViewProjection[i]);
    for (let i = 0; i < 3; i++) note(16 + i, camera.target[i]);
    note(19, frame.width);
    note(20, frame.height);
    note(21, frame.dpr);
    note(22, frame.quality === 'light' ? 1 : 0);
    note(23, this.tiles.revision());
    note(24, this.tiles.mapSize());
    note(25, frame.drape ? frame.drape.revision() : -1);
    this.selectedDrape = frame.drape;
    this.selectedHeights = heights;
    this.selectedShape = heights?.shape;
    return same;
  }

  /** Chooses the squares of the frame and the tile of each, and sends them to the GPU grouped by tile page. */
  private select(frame: LiveFrame, heights: TerrainHeights | undefined): void {
    const camera = frame.camera,
      tiles = this.tiles,
      query = this.query,
      mapSize = tiles.mapSize();
    query.mapSize = mapSize;
    const shape = heights?.shape,
      levels = patchLevels(heights?.n ?? FLAT_GRID);
    // Even a flat or coarsely sampled relief can carry a detailed river outline.
    // Allow nearby squares to split for the screen's texture density. The distance
    // walk still emits coarse squares in the distance and retains its patch budget.
    const finest = tiles.finestTier(frame.dpr);
    const eyeHeight = lodEyeHeight(camera);
    // The walk's floor on square depths (patches.ts).
    const nearDepth = Math.hypot(camera.eye[0] - camera.target[0], camera.eye[1] - camera.target[1], camera.eye[2] - camera.target[2]) * 0.05;
    const textureLevels = drapeLevels(camera.focal, eyeHeight, mapSize, tiles.tilePixels, finest);
    query.levels = Math.max(textureLevels, shape ? shapedPatchLevels(levels, mapSize) : levels);
    query.ratio = patchRatio(camera.focal / frame.dpr, frame.quality);
    query.low = heights ? (heights.low + (shape?.low ?? 0) * heights.exaggeration) * camera.rise : 0;
    query.high = heights ? (heights.high + (shape?.high ?? 0) * heights.exaggeration) * camera.rise : 0;
    query.tanX = frame.width / (2 * camera.focal);
    query.tanY = frame.height / (2 * camera.focal);
    const list = this.patches;
    selectPatches(list, camera, query);
    // Cells are counted from an anchor near the target, a whole number of cells of every level: the positions of a
    // square are small numbers there, and two squares that share a vertex compute the same bits for it.
    const coarsest = mapSize / (2 * LATTICE),
      anchorX = Math.round(camera.target[0] / coarsest),
      anchorY = Math.round(camera.target[1] / coarsest);
    this.anchorX = anchorX * coarsest - camera.target[0];
    this.anchorY = anchorY * coarsest - camera.target[1];
    const tile = this.tile,
      drapeTile = this.drapeTile,
      found = this.found,
      pageOf = this.pageOf;
    // The map drape, when it holds tiles of this map in the ground's tiling: a square then names the same tile in both.
    const drape = frame.drape && frame.drape.pageCount() > 0 && frame.drape.mapSize() === mapSize && frame.drape.tilePixels === tiles.tilePixels ? frame.drape : undefined;
    this.draped = !!drape;
    let count = 0,
      otherTier = 0,
      drapeOtherTier = 0;
    tiles.begin();
    drape?.begin();
    // The tier of each square in the last selection (or of its parent, for a square that has just split).
    const previous = this.tierOf,
      current = (this.tierOf = this.tierBefore);
    this.tierBefore = previous;
    current.clear();
    for (let i = 0; i < list.count; i++) {
      const tier = list.tier[i],
        ix = list.ix[i],
        iy = list.iy[i],
        finer = 2 ** (tier - 1),
        key = tileKey(tier, ix, iy);
      // The square's tier follows its own box, not the ground at the target's height: a cliff beside a low view rises
      // towards the eye and faces it, and was draped as distant flat ground (fb4 SA2).
      let nearest = list.depth[i],
        relief = 0;
      if (heights) {
        const span = mapSize / 2 ** tier,
          range = this.squareRanges.of(heights, key, ix * span, iy * span, span),
          { eye, forward } = camera;
        const along = (a: number, b: number, e: number, f: number): number => Math.min((a - e) * f, (b - e) * f);
        const box = along(ix * span, (ix + 1) * span, eye[0], forward[0]) + along(iy * span, (iy + 1) * span, eye[1], forward[1]) + along(range[0] * camera.rise, range[1] * camera.rise, eye[2], forward[2]);
        nearest = Math.max(nearDepth, Math.min(nearest, box));
        relief = ((range[1] - range[0]) * camera.rise) / span;
      }
      const depth = drapeFootprintDepth(nearest, eyeHeight, relief);
      const old = previous.get(key) ?? (tier > 0 ? (previous.get(tileKey(tier - 1, ix >> 1, iy >> 1)) ?? -1) : -1);
      const wanted = drapeTier(camera.focal, depth, mapSize, tiles.tilePixels, tier, finest, old);
      const shown = wanted === 0 && tier > 0 && finest > 0 && camera.focal / depth > MATERIAL_ROOT_PIXELS / mapSize ? 1 : wanted;
      current.set(key, shown);
      if (!tiles.resolve(tier, ix, iy, shown, list.centreOffset[i], tile) || tile.page >= MAX_PAGES) continue;
      // The part of the wanted tile under the square: another span means another tier stands in.
      const span = 2 ** (shown - tier),
        o = count * SQUARE_FLOATS;
      if (tile.span !== span) otherTier++;
      found[o] = ix * LATTICE - anchorX * finer;
      found[o + 1] = iy * LATTICE - anchorY * finer;
      found[o + 2] = coarsest / finer;
      // Texture arrays round the layer to the nearest integer; a quarter marks the companion planes.
      found[o + 3] = tile.layer;
      found[o + 4] = tile.u0;
      found[o + 5] = tile.v0;
      found[o + 6] = tile.span;
      if (drape?.resolve(tier, ix, iy, shown, list.centreOffset[i], drapeTile)) {
        found[o + 7] = drapeTile.u0;
        found[o + 8] = drapeTile.v0;
        found[o + 9] = drapeTile.span;
        found[o + 10] = drapeTile.layer;
        if (drapeTile.span !== span) drapeOtherTier++;
      } else {
        found[o + 10] = -1;
        drapeOtherTier++;
      }
      pageOf[count++] = tile.page;
    }
    this.stats.otherTier = otherTier;
    this.stats.drapeOtherTier = drapeOtherTier;
    const squares = this.squares,
      ranges = this.ranges,
      pages = Math.min(MAX_PAGES, tiles.pageCount());
    let used = 0,
      draws = 0;
    for (let page = 0; page < pages && used < count; page++) {
      const first = used;
      for (let i = 0; i < count; i++) {
        if (pageOf[i] !== page) continue;
        for (let c = 0; c < SQUARE_FLOATS; c++) squares[used * SQUARE_FLOATS + c] = found[i * SQUARE_FLOATS + c];
        used++;
      }
      if (used === first) continue;
      ranges[draws * 3] = page;
      ranges[draws * 3 + 1] = first;
      ranges[draws * 3 + 2] = used - first;
      draws++;
    }
    this.count = used;
    this.draws = draws;
    if (this.mesh!.setSquares(squares, used)) this.stats.uploads++;
  }

  prepared(heights: TerrainHeights | undefined): boolean {
    return this.ready && this.heightMatches(heights) && heights?.shape === this.shape.current;
  }

  /** Draws the ground of a tilted frame over `paper`, the colour around the map (0..1 components); in the Underdark
   * (`cave`) under no sky, in the cave's own light; at `night` under a dark one. */
  draw(frame: LiveFrame, heights: TerrainHeights | undefined, paper: readonly [number, number, number], cave?: WorldCave, night = false, lighting?: MaterialLight): void {
    const gl = this.gl,
      camera = frame.camera,
      stats = this.stats;
    const mesh = this.mesh!,
      rise = camera.rise;
    if (!this.selected(frame, heights)) this.select(frame, heights);
    // Beyond the map and above the horizon: the paper in the top view, the haze once the relief stands (the darkness
    // of the cave in the Underdark).
    const air = cave && heights ? CAVE_DUSK : night ? NIGHT_HAZE : HAZE;
    gl.clearColor(paper[0] + (air[0] - paper[0]) * rise, paper[1] + (air[1] - paper[1]) * rise, paper[2] + (air[2] - paper[2]) * rise, 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    stats.drawCalls = this.draws;
    stats.patches = this.count;
    stats.triangles = this.count * SQUARE_TRIANGLES;
    if (!this.draws) return;
    const first = !this.presented ? performance.now() : 0;
    const u = mesh.uniforms,
      eyeX = camera.eye[0] - camera.target[0],
      eyeY = camera.eye[1] - camera.target[1],
      eyeZ = camera.eye[2] - camera.target[2];
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    mesh.bind();
    // The perspective mesh already exposes the relief. Cast terrain shadows in metres, as the natural horizon does.
    if (lighting) mesh.lightUniforms?.({ ...lighting, exaggeration: 1 }, frame.quality);
    gl.uniformMatrix4fv(u.uProjection, false, camera.targetViewProjection);
    gl.uniform2f(u.uAnchor, this.anchorX, this.anchorY);
    gl.uniform3f(u.uTarget, camera.target[0], camera.target[1], camera.target[2]);
    gl.uniform3f(u.uEye, eyeX, eyeY, eyeZ);
    gl.uniform3f(u.uLevel, this.query.ratio * 2 * LATTICE, morphStart(this.query.ratio), lodEyeHeight(camera));
    if (heights) gl.uniform4f(u.uGrid, heights.n / heights.width, heights.n, Math.max(heights.floor, -1e30), heights.exaggeration * rise);
    else gl.uniform4f(u.uGrid, 1, 1, 0, 0);
    gl.uniform1f(u.uShore, heights?.shore ? 1 : 0);
    gl.uniform2f(u.uAir, hazeDistance(camera), rise);
    gl.uniform3f(u.uHaze, air[0], air[1], air[2]);
    if (cave && heights) {
      const fog = caveFogRange(cave, camera, heights.exaggeration, this.fog);
      gl.uniform4f(u.uCave, rise, fog[0], fog[1], cave.settings.darkness);
      gl.uniform1i(u.uCaveLampCount, caveGroundLamps(cave, camera, this.lamps));
      gl.uniform4fv(u.uCaveLamps, this.lamps);
    } else {
      gl.uniform4f(u.uCave, 0, 0, 1, 0);
      gl.uniform1i(u.uCaveLampCount, 0);
    }
    gl.uniform1i(u.uTiles, 0);
    gl.uniform1i(u.uHeights, 1);
    gl.uniform1i(u.uDrape, 2);
    gl.uniform1i(u.uShape, SHAPE_UNIT);
    gl.uniform1i(u.uShapeIndex, SHAPE_UNIT + 1);
    gl.uniform1i(u.uShapeSide, this.shape.side);
    gl.uniform1i(u.uSqueeze, SHAPE_UNIT + 2);
    gl.uniform1i(u.uSqueezeSide, this.shape.squeezeSide);
    this.shape.bind(SHAPE_UNIT);
    const ranges = this.ranges,
      drape = this.draped && frame.drape && frame.drape.pageCount() > 0 ? frame.drape.page(0) : undefined;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, (heights ? this.heightField!.texture : this.flat!).handle);
    // Without a drape no square reads it (its layer is negative): a page of ground tiles keeps the sampler complete.
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, drape ?? this.tiles.page(ranges[0]));
    gl.activeTexture(gl.TEXTURE0);
    for (let d = 0; d < this.draws; d++) {
      const page = ranges[d * 3];
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tiles.page(page));
      mesh.drawSquares(ranges[d * 3 + 1], ranges[d * 3 + 2]);
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    this.shape.bind(SHAPE_UNIT, false);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    mesh.unbind();
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    if (!this.presented) {
      this.presented = true;
      performance.mark('material:first-draw-tilted', { detail: { cpuMs: performance.now() - first } });
    }
  }

  /** Every GL handle is dead; the next `prepare` builds them again. */
  contextLost(): void {
    this.releaseHeights(true);
    this.presented = false;
    this.mesh = undefined;
    this.shape.contextLost();
    this.selectedFor.fill(NaN);
    this.count = this.draws = 0;
  }

  dispose(): void {
    this.mesh?.dispose();
    this.shape.dispose();
    this.releaseHeights(this.gl.isContextLost());
    this.contextLost();
  }

  private releaseHeights(lost: boolean): void {
    if (this.heightField) releaseWorldTexture(this.gl, this.heightField.texture, lost);
    if (this.flat) releaseWorldTexture(this.gl, this.flat, lost);
    this.heightField = this.flat = undefined;
  }
}
