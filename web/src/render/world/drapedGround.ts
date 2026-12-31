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
import { CliffRelief } from './cliffRelief';
import { WALK_EYE_HEIGHT } from './camera';
import type { CloudSky } from './clouds';
import { CHANNEL_DEPTH, RiverWindow } from './riverBed';
import { createHeightTexture, HeightTextureSlot } from './heightTexture';
import { MATERIAL_ROOT_PIXELS, type LiveFrame } from '../live/contract';
import type { MaterialLight } from '../live/materialLight';
import { contourBand, contourPx, type ContourInkSource } from '../live/contourInk';
import { CROWN_COVERAGE, type DrapedGroundStats, type DrapeTile, type DrapeTiles } from './contract';
import { drapeFootprintDepth, drapeLevels, drapePriority, drapeTier, SquareRanges, squareOnScreen } from './footprint';
import type { GroundShape } from './groundShape';
import { GroundShapeTexture } from './groundShapeTexture';
import type { TerrainHeights } from './heights';
import type { SunHorizon } from '../live/sunHorizon';
import { LATTICE, MAX_PATCHES, PatchList, lodEyeHeight, morphStart, patchLevels, patchRatio, selectPatches, shapedPatchLevels, type PatchQuery } from './patches';
import { SQUARE_FLOATS, SQUARE_TRIANGLES, TerrainMesh, type TerrainUniforms } from './terrainMesh';
import { GroundVeilPass, type GroundVeil } from './groundVeil';
import { MAX_SQUARE_FADES, SquareFades } from './squareFades';
import { tileKey } from './tilePyramid';
import { quadrantOf, TileRetreat } from './tileRetreat';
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

/** Free cameras share the same pose on foot and at touchdown. */
export function walkingGround(frame: LiveFrame): boolean {
  const { camera } = frame;
  return camera.free && !frame.view.indoor && frame.exportBackground === undefined && camera.eye[2] - camera.target[2] <= WALK_EYE_HEIGHT + 0.01;
}

export class DrapedGround {
  readonly cliffs = new CliffRelief();
  readonly channels = new RiverWindow();
  readonly stats: DrapedGroundStats = { drawCalls: 0, triangles: 0, patches: 0, uploads: 0, otherTier: 0, drapeOtherTier: 0 };
  private presented = false;
  /** The survey interval shown (contourBand). */
  private contours?: number;
  private mesh?: TerrainMesh;
  /** The height texture and the grid it holds; `flat` stands in for a map without relief. */
  private readonly heights: HeightTextureSlot;
  private flat?: WorldTexture;
  private readonly shape: GroundShapeTexture;
  private readonly patches = new PatchList();
  /** The drawn heights over each square, for its depth and slope (`select`). */
  private readonly squareRanges = new SquareRanges();
  private readonly boxClip = new Float64Array(24);
  private readonly query: PatchQuery = { mapSize: 1, levels: 1, ratio: 3, low: 0, high: 0, tanX: 1, tanY: 1 };
  private readonly tile: DrapeTile = { page: 0, layer: 0, u0: 0, v0: 0, span: 1 };
  private readonly drapeTile: DrapeTile = { page: 0, layer: 0, u0: 0, v0: 0, span: 1 };
  private readonly quadrants = Array.from({ length: 4 }, () => ({ tile: { page: 0, layer: 0, u0: 0, v0: 0, span: 1 } as DrapeTile, drape: { page: 0, layer: 0, u0: 0, v0: 0, span: 1 } as DrapeTile, tier: 0, ink: false }));
  private veil?: GroundVeilPass;
  /** The squares in the buffer name tiles of the map drape. */
  private draped = false;
  /** The squares in selection order with their pages, then grouped by page as the instance buffer holds them. */
  private readonly found = new Float32Array(MAX_PATCHES * SQUARE_FLOATS);
  private readonly pageOf = new Uint16Array(MAX_PATCHES);
  private readonly batches = new Map<number, number>();
  private readonly squares = new Float32Array(MAX_PATCHES * SQUARE_FLOATS);
  /** Per draw call: page, first instance, count. */
  private readonly ranges = new Int32Array(MAX_PATCHES * 4);
  /** The squares that still show their previous tile over the new one: instances after the others in the buffer. */
  private readonly fades = new SquareFades();
  private readonly retreat = new TileRetreat();
  private readonly fadePages = new Int32Array(MAX_SQUARE_FADES * 2);
  private readonly fadeSquares = new Float32Array(MAX_SQUARE_FADES * SQUARE_FLOATS);
  private fadeCount = 0;
  private lastMotion = -Infinity;
  get fading(): number {
    return this.fadeCount;
  }
  private draws = 0;
  private count = 0;
  /** Anchor of the cell grids of the squares in the buffer, relative to their target (m). */
  private anchorX = 0;
  private anchorY = 0;
  /** What the squares in the buffer were selected for: a frame with the same values draws them again as they are. */
  private readonly selectedFor = new Float64Array(16 + 3 + 10).fill(NaN);
  private selectedDrape?: DrapeTiles;
  private selectedHeights?: TerrainHeights;
  private selectedShape?: GroundShape;
  /** Tier of the tiles each square of the last selection showed, by square key (footprint.ts drapeTier `previous`);
   * the two maps swap at each selection. */
  private tierOf = new Map<number, number>();
  private tierBefore = new Map<number, number>();
  private crownsOf = new Map<number, number>();
  private crownsBefore = new Map<number, number>();
  /** Underdark: the fog range and the lanterns of the frame, refilled in place. */
  private readonly fog: [number, number] = [0, 1];
  private readonly lamps = new Float32Array(GROUND_LAMPS * 4);

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly tiles: DrapeTiles,
  ) {
    this.shape = new GroundShapeTexture(gl);
    this.heights = new HeightTextureSlot(gl);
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
    this.shape.prepare(heights?.shape);
    return this.heights.prepare(heights?.data, heights?.n);
  }

  private heightMatches(heights: TerrainHeights | undefined): boolean {
    return this.heights.current?.data === heights?.data && this.heights.current?.side === heights?.n;
  }

  /** The frame was selected for these very values: its squares are in the instance buffer. */
  private selected(frame: LiveFrame, heights: TerrainHeights | undefined): boolean {
    const key = this.selectedFor,
      camera = frame.camera;
    let same = this.selectedHeights === heights && this.selectedShape === heights?.shape && this.selectedDrape === frame.drape;
    if (this.selectedHeights !== heights || this.selectedDrape !== frame.drape || key[24] !== this.tiles.mapSize()) this.retreat.clear();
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
    note(26, Number(!!frame.moving));
    note(27, heights?.revision ?? -1);
    note(28, Number(this.channels.active));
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
    // For a walker distance is the reach of the entire map. Using it as the focus depth ranked
    // a central patch hundreds of metres away before the ground alongside the walker.
    const focusDepth = walkingGround(frame) ? 16 : camera.distance;
    // The walk's floor on square depths (patches.ts).
    const nearDepth = Math.hypot(camera.eye[0] - camera.target[0], camera.eye[1] - camera.target[1], camera.eye[2] - camera.target[2]) * 0.05;
    const textureLevels = drapeLevels(camera.focal, eyeHeight, mapSize, tiles.tilePixels, finest);
    query.levels = Math.max(textureLevels, shape ? shapedPatchLevels(levels, mapSize) : levels);
    // Near a channel, even a coarse DEM needs sub-metre cells for the banks.
    const cut = this.channels.active ? CHANNEL_DEPTH : 0;
    if (cut) query.levels = Math.max(query.levels, Math.min(16, Math.ceil(Math.log2(mapSize / (0.25 * LATTICE)))));
    // Keep ridgelines on the same lattice when a walk starts or stops.
    query.ratio = patchRatio(camera.focal / frame.dpr, walkingGround(frame) ? 'full' : frame.quality);
    query.low = heights ? (heights.low + (shape?.low ?? 0) * heights.exaggeration - cut) * camera.rise : 0;
    query.high = heights ? (heights.high + (shape?.high ?? 0) * heights.exaggeration) * camera.rise : 0;
    query.tanX = frame.width / (2 * camera.focal);
    query.tanY = frame.height / (2 * camera.focal);
    const cornerDepth = 1 / Math.hypot(1, query.tanX, query.tanY);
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
    this.batches.clear();
    tiles.begin();
    drape?.begin();
    // At rest the compositor can already be fading the whole picture of
    // this pose. A second fade here would resubmit every visible layer
    // for 180 ms. Keep square fades when moving or without a retained frame.
    if (frame.moving) this.lastMotion = frame.now;
    const retainFiner = !!frame.moving && frame.exportBackground === undefined;
    const blend = !frame.blendingScene && frame.quality !== 'light' && frame.exportBackground === undefined && (frame.moving || frame.now - this.lastMotion < 900);
    this.fades.begin();
    this.retreat.begin();
    this.fadeCount = 0;
    // The tier of each square in the last selection (or of its parent, for a square that has just split).
    const previous = this.tierOf,
      current = (this.tierOf = this.tierBefore);
    this.tierBefore = previous;
    current.clear();
    const previousCrowns = this.crownsOf,
      currentCrowns = (this.crownsOf = this.crownsBefore),
      quadrants = this.quadrants;
    this.crownsBefore = previousCrowns;
    currentCrowns.clear();
    const squareCrowns = (t: DrapeTile, ink: DrapeTile | undefined) => Number(!!t.crownFree || (t.bareLayer ?? -1) >= 0 || !!t.floorPending) | ((ink?.coverage ?? 0) & CROWN_COVERAGE);
    const write = (found: Float32Array, o: number, tier: number, x: number, y: number, layer: number, t: DrapeTile, ink: DrapeTile | undefined, split: number, cut: number): void => {
      const finer = 2 ** (tier - 1);
      found[o] = x * LATTICE - anchorX * finer;
      found[o + 1] = y * LATTICE - anchorY * finer;
      found[o + 2] = coarsest / finer;
      found[o + 3] = layer;
      const floor = cut === 1 && t.bareSpan !== undefined;
      found[o + 4] = floor ? t.bareU0! : t.u0;
      found[o + 5] = floor ? t.bareV0! : t.v0;
      found[o + 6] = floor ? t.bareSpan! : t.span;
      found[o + 7] = ink?.u0 ?? 0;
      found[o + 8] = ink?.v0 ?? 0;
      found[o + 9] = ink?.span ?? 0;
      found[o + 10] = ink?.layer ?? -1;
      found[o + 11] = split;
      found[o + 12] = cut;
    };
    const put = (tier: number, x: number, y: number, page: number, layer: number, t: DrapeTile, ink: DrapeTile | undefined, split: number, cut: number): void => {
      write(found, count * SQUARE_FLOATS, tier, x, y, layer, t, ink, split, cut);
      const inkPage = ink?.page ?? 0,
        pages = page + MAX_PAGES * inkPage;
      let batch = this.batches.get(pages);
      if (batch === undefined) {
        batch = this.batches.size;
        this.batches.set(pages, batch);
        this.ranges[4 * batch] = page;
        this.ranges[4 * batch + 1] = inkPage;
        this.ranges[4 * batch + 3] = 0;
      }
      this.ranges[4 * batch + 3]++;
      pageOf[count++] = batch;
    };
    /** `after`: instances still to come at the least, kept room for. */
    const add = (tier: number, x: number, y: number, wanted: number, t: DrapeTile, ink: DrapeTile | undefined, depth: number, after: number): void => {
      // The shader scales its vertex step by 1 + split. Draw texture
      // fragments of the same mesh, never extra levels of displaced relief.
      const step = 1 << depth,
        split = step - 1;
      if (frame.exportBackground === undefined && step < LATTICE / 2 && count + 4 + after <= MAX_PATCHES) {
        const missing = this.retreat.missing(tier, x, y, wanted, t, ink, tiles, drape);
        if (missing) {
          for (let q = 0; q < 4; q++) {
            const sx = 2 * x + (q & 1),
              sy = 2 * y + (q >> 1);
            const part = this.retreat.quadrant(depth, missing, tier + 1, sx, sy, q, t, ink, tiles, drape);
            add(tier + 1, sx, sy, wanted, part.tile, part.hasInk ? part.ink : undefined, depth + 1, after + 3 - q);
          }
          return;
        }
      }
      if (frame.exportBackground === undefined) this.retreat.shown(tier, x, y, t, ink);
      const span = 2 ** (wanted - tier);
      if (t.span < span) otherTier++;
      if (ink && ink.span < span) drapeOtherTier++;
      // A square the standing trees cover in part (DrapeTile.bareLayer): the crowned tile beyond their reach, its
      // crown-free twin within, each instance discarding the other's pixels (terrainShader.ts).
      const cut = (t.bareLayer ?? -1) >= 0 && count + 2 + after <= MAX_PATCHES;
      put(tier, x, y, t.page, t.layer, t, ink, split, cut ? -1 : 0);
      if (cut) put(tier, x, y, t.barePage ?? 0, t.bareLayer!, t, ink, split, 1);
      const key = tileKey(tier, x, y);
      if (!cut) {
        const fade = this.fades.shows(key, tileKey(tier - 1, x >> 1, y >> 1), (x & 1) + 2 * (y & 1), t, ink, frame.now, !!blend, tiles, drape);
        if (fade) {
          const { tile, ink } = fade.from;
          write(this.fadeSquares, this.fadeCount * SQUARE_FLOATS, tier, x, y, tile.layer, tile, ink, split, 2 + Math.min(0.999, fade.strength));
          this.fadePages[2 * this.fadeCount] = tile.page;
          this.fadePages[2 * this.fadeCount++ + 1] = ink?.page ?? 0;
        }
      }
      current.set(key, wanted);
      currentCrowns.set(key, squareCrowns(t, ink));
    };
    for (let i = 0; i < list.count; i++) {
      const tier = list.tier[i],
        ix = list.ix[i],
        iy = list.iy[i],
        key = tileKey(tier, ix, iy);
      // The square's tier follows its own box, not the ground at the target's height: a cliff beside a low view rises
      // towards the eye and faces it, and was draped as distant flat ground (fb4 SA2).
      let nearest = list.depth[i],
        relief = 0;
      const spanM = mapSize / 2 ** tier;
      const range = heights ? this.squareRanges.of(heights, key, ix * spanM, iy * spanM, spanM) : undefined;
      if (!squareOnScreen(camera, ix, iy, spanM, (range?.[0] ?? 0) - cut, range?.[1] ?? 0, this.boxClip)) continue;
      if (range) {
        const span = spanM,
          { eye, forward } = camera;
        const along = (a: number, b: number, e: number, f: number): number => Math.min((a - e) * f, (b - e) * f);
        const box = along(ix * span, (ix + 1) * span, eye[0], forward[0]) + along(iy * span, (iy + 1) * span, eye[1], forward[1]) + along(range[0] * camera.rise, range[1] * camera.rise, eye[2], forward[2]);
        nearest = Math.max(nearDepth, Math.min(nearest, box));
        relief = ((range[1] - range[0]) * camera.rise) / span;
        if (camera.free) {
          // On foot the spline support and global town offsets can be much
          // taller than an entire patch. Keep that safe box for clipping.
          // No visible point projects closer than its horizontal range times
          // the cosine at the corner of the frustum.
          const dx = Math.max(0, ix * span - eye[0], eye[0] - (ix + 1) * span);
          const dy = Math.max(0, iy * span - eye[1], eye[1] - (iy + 1) * span);
          nearest = Math.max(nearest, Math.hypot(dx, dy) * cornerDepth);
        }
      }
      const depth = drapeFootprintDepth(nearest, eyeHeight, relief);
      const priority = drapePriority(nearest, focusDepth, list.centreOffset[i]);
      let childTiers = -1,
        childCrowns = 0;
      if (!previous.has(key) && previous.size)
        for (let q = 0; q < 4; q++) {
          const child = tileKey(tier + 1, 2 * ix + (q & 1), 2 * iy + (q >> 1));
          childTiers = Math.max(childTiers, previous.get(child) ?? -1);
          childCrowns |= previousCrowns.get(child) ?? 0;
        }
      const old = previous.get(key) ?? (childTiers >= 0 ? Math.min(childTiers, tier + 1) : (previous.get(tileKey(tier - 1, ix >> 1, iy >> 1)) ?? -1));
      // A square holds one tile of its own tier, but the walk sizes squares by distance, not by texel density: at a high
      // focal (DPR 2, large screens) and on the whole map at maximum dezoom, every square wanted one tier more and showed
      // its tile magnified up to twice. Such a square draws its quadrants with their own tiles on its geometry.
      let needed = drapeTier(camera.focal, depth, mapSize, tiles.tilePixels, tier + 1, finest, old);
      // A finer tier is held past its range only where its tile is there. Baked just for the hold, such tiles were half of
      // what a pan asked for: they took the slots of the view just left, whose rivers came back two tiers coarser.
      if (needed === old && tiles.baked) {
        const natural = drapeTier(camera.focal, depth, mapSize, tiles.tilePixels, tier + 1, finest);
        const there = needed <= natural || (needed > tier ? [0, 1, 2, 3].every(q => tiles.baked!(tier + 1, 2 * ix + (q & 1), 2 * iy + (q >> 1), needed)) : tiles.baked(tier, ix, iy, needed));
        if (!there) needed = natural;
      }
      if (needed > tier && count + list.count - i + 3 <= MAX_PATCHES) {
        let resolved = true;
        for (let q = 0; q < 4; q++) {
          const part = quadrants[q],
            x = 2 * ix + (q & 1),
            y = 2 * iy + (q >> 1);
          part.tier = needed;
          resolved = tiles.resolve(tier + 1, x, y, needed, priority, part.tile, retainFiner) && part.tile.page < MAX_PAGES && resolved;
          part.ink = !!drape?.resolve(tier + 1, x, y, needed, priority, part.drape, !!frame.moving);
        }
        if (resolved) {
          for (let q = 0; q < 4; q++) {
            const part = quadrants[q];
            add(tier + 1, 2 * ix + (q & 1), 2 * iy + (q >> 1), needed, part.tile, part.ink ? part.drape : undefined, 1, list.count - i + 2 - q);
          }
          continue;
        }
      }
      const wanted = Math.min(needed, tier);
      const shown = wanted === 0 && tier > 0 && finest > 0 && camera.focal / depth > MATERIAL_ROOT_PIXELS / mapSize ? 1 : wanted;
      if (!tiles.resolve(tier, ix, iy, shown, priority, tile, retainFiner) || tile.page >= MAX_PAGES) continue;
      const ink = drape?.resolve(tier, ix, iy, shown, priority, drapeTile, !!frame.moving) ? drapeTile : undefined;
      const span = 2 ** (shown - tier),
        crowns = squareCrowns(tile, ink);
      // Check the immediate children for crown transitions and the moving
      // ground and ink hold. add() also handles jumps past several levels.
      if (childTiers >= 0 && count + list.count - i + 3 <= MAX_PATCHES && (tile.span < span || (drape && (!ink || ink.span < span)) || (retainFiner && childTiers > shown) || childCrowns & ~crowns)) {
        let improved = false;
        for (let q = 0; q < 4; q++) {
          const x = 2 * ix + (q & 1),
            y = 2 * iy + (q >> 1),
            part = quadrants[q],
            child = tileKey(tier + 1, x, y);
          // A merge must not requeue the four old road tiles (including those
          // never baked). resolve can still show a resident finer tile, and
          // TileRetreat recovers earlier descendants across larger jumps.
          // Only the ground may need the old tier for a change of tree cover.
          part.tier = shown;
          const groundTier = (previousCrowns.get(child) ?? 0) & ~crowns ? Math.min(finest, Math.max(shown, previous.get(child) ?? shown)) : shown;
          if (!tiles.resolve(tier + 1, x, y, groundTier, priority, part.tile, retainFiner) || part.tile.page >= MAX_PAGES || part.tile.span < tile.span * 0.5) quadrantOf(part.tile, tile, q);
          part.ink = !!drape?.resolve(tier + 1, x, y, part.tier, priority, part.drape, !!frame.moving);
          if (ink && (!part.ink || part.drape.span < ink.span * 0.5)) {
            quadrantOf(part.drape, ink, q);
            part.ink = true;
          }
          improved ||= part.tile.span > tile.span * 0.5 || (part.ink && part.drape.span > (ink?.span ?? 0) * 0.5) || !!(squareCrowns(part.tile, part.ink ? part.drape : undefined) & ~crowns);
        }
        if (improved) {
          for (let q = 0; q < 4; q++) {
            const part = quadrants[q];
            add(tier + 1, 2 * ix + (q & 1), 2 * iy + (q >> 1), part.tier, part.tile, part.ink ? part.drape : undefined, 1, list.count - i + 2 - q);
          }
          continue;
        }
      }
      add(tier, ix, iy, shown, tile, ink, 0, list.count - i - 1);
    }
    this.stats.otherTier = otherTier;
    this.stats.drapeOtherTier = drapeOtherTier;
    const squares = this.squares,
      ranges = this.ranges;
    let used = 0;
    this.draws = this.batches.size;
    for (let i = 0; i < this.draws; i++) {
      ranges[i * 4 + 2] = used;
      used += ranges[i * 4 + 3];
    }
    for (let i = 0; i < count; i++) {
      const cursor = 4 * pageOf[i] + 2;
      const dest = ranges[cursor]++ * SQUARE_FLOATS;
      for (let c = 0; c < SQUARE_FLOATS; c++) squares[dest + c] = found[i * SQUARE_FLOATS + c];
    }
    this.count = count;
    this.fadeCount = this.fades.trim(MAX_PATCHES - used);
    squares.set(this.fadeSquares.subarray(0, this.fadeCount * SQUARE_FLOATS), used * SQUARE_FLOATS);
    if (this.mesh!.setSquares(squares, used + this.fadeCount)) this.stats.uploads++;
  }

  prepared(heights: TerrainHeights | undefined): boolean {
    return this.ready && this.heightMatches(heights) && heights?.shape === this.shape.current;
  }

  /** Draws the ground of a tilted frame over `paper`, the colour around the map (0..1 components); in the Underdark
   * (`cave`) under no sky, in the cave's own light; at `night` under a dark one. `horizon`: the map's sun horizon for
   * `lighting` (live/sunHorizon.ts), the relief's long cast shadows. */
  draw(
    frame: LiveFrame,
    heights: TerrainHeights | undefined,
    paper: readonly [number, number, number],
    cave?: WorldCave,
    night = false,
    lighting?: MaterialLight,
    canopyOverDrape = false,
    survey?: ContourInkSource,
    horizon?: SunHorizon,
    veil?: GroundVeil,
    clouds?: CloudSky,
  ): void {
    const gl = this.gl,
      camera = frame.camera,
      stats = this.stats;
    const mesh = this.mesh!,
      rise = camera.rise;
    if (!this.selected(frame, heights) || this.fadeCount) this.select(frame, heights);
    // Beyond the map and above the horizon: the paper in the top view, the haze once the relief stands (the darkness
    // of the cave in the Underdark).
    const air = cave && heights ? CAVE_DUSK : night ? NIGHT_HAZE : HAZE;
    gl.clearColor(paper[0] + (air[0] - paper[0]) * rise, paper[1] + (air[1] - paper[1]) * rise, paper[2] + (air[2] - paper[2]) * rise, 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // No depth writes: every terrain silhouette, tree or roof will cover the sky.
    const sky = clouds?.draw(frame, night, lighting) ?? 0;
    stats.drawCalls = this.draws + sky;
    stats.patches = this.count;
    stats.triangles = this.count * SQUARE_TRIANGLES + sky;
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
    // The perspective mesh already exposes the relief: the tile's short march casts in metres. The relief's long shadows go
    // from the light's exaggeration (the top view) to that of the relief displayed as the camera tilts.
    if (lighting) {
      const shadowExaggeration = heights ? lighting.exaggeration + (heights.exaggeration - lighting.exaggeration) * rise : lighting.exaggeration;
      mesh.lightUniforms?.({ ...lighting, marchExaggeration: 1, shadowExaggeration }, frame.quality, horizon);
    }
    // What the vertex shader reads, the same for the ground and the picture over it.
    const physical = frame.quality === 'full' && !!lighting && (lighting.mode ?? 'physical') === 'physical' && !lighting.paper && !cave && rise > 0.5;
    const geometry = (u: TerrainUniforms): void => {
      gl.uniformMatrix4fv(u.uProjection, false, camera.targetViewProjection);
      gl.uniform2f(u.uAnchor, this.anchorX, this.anchorY);
      gl.uniform3f(u.uTarget, camera.target[0], camera.target[1], camera.target[2]);
      gl.uniform3f(u.uEye, eyeX, eyeY, eyeZ);
      gl.uniform3f(u.uLevel, this.patches.ratio * 2 * LATTICE, morphStart(this.patches.ratio), lodEyeHeight(camera));
      if (heights) gl.uniform4f(u.uGrid, heights.n / heights.width, heights.n, Math.max(heights.floor, -1e30), heights.exaggeration * rise);
      else gl.uniform4f(u.uGrid, 1, 1, 0, 0);
      gl.uniform1f(u.uShore, heights?.shore ? 1 : 0);
      gl.uniform2f(u.uAir, hazeDistance(camera), rise);
      gl.uniform1i(u.uShape, SHAPE_UNIT);
      gl.uniform1i(u.uShapeIndex, SHAPE_UNIT + 1);
      gl.uniform1i(u.uShapeSide, this.shape.side);
      gl.uniform1i(u.uHeights, 1);
      this.channels.bind(gl, u, rise);
    };
    geometry(u);
    gl.uniform1i(u.uCloseTerrain, Number(physical));
    const relief = this.cliffs.bind(gl, u.uCliffNormals, frame.quality);
    gl.uniform1i(u.uCliffDetail, Number(physical && relief));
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
    gl.uniform1i(u.uDrape, 2);
    if (survey && survey.data === heights?.data) {
      // The steps and widths of the top view at this scale.
      const [thin, index] = contourPx(survey, frame.view.scale);
      this.contours = contourBand(frame.view.scale, this.contours);
      gl.uniform3f(u.uSurveyContour, survey.intervals[this.contours], thin * frame.dpr, index * frame.dpr);
      gl.uniform4f(u.uSurveyInk, ...survey.rgba);
    } else gl.uniform3f(u.uSurveyContour, 0, 0, 0);
    gl.uniform1i(u.uCanopyOverDrape, Number(canopyOverDrape));
    gl.uniform1f(u.uCrownReach, this.tiles.crownReach?.() ?? 0);
    gl.uniform1i(u.uSqueeze, SHAPE_UNIT + 2);
    gl.uniform1i(u.uSqueezeSide, this.shape.squeezeSide);
    this.shape.bind(SHAPE_UNIT);
    const ranges = this.ranges;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, (heights ? this.heights.current!.texture : this.flat!).handle);
    for (let d = 0; d < this.draws; d++) {
      const base = d * 4,
        ground = this.tiles.page(ranges[base]),
        count = ranges[base + 3];
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.draped ? frame.drape!.page(ranges[base + 1]) : ground);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, ground);
      mesh.drawSquares(ranges[base + 2] - count, count);
    }
    if (this.fadeCount) {
      // The same geometry at the same depth, over the squares just drawn; the picture stays opaque.
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.depthFunc(gl.LEQUAL);
      // Opacity and UVs are per-instance. Consecutive squares from the
      // same two pages share a draw, preserving their blending order.
      for (let i = 0; i < this.fadeCount;) {
        const page = this.fadePages[2 * i],
          inkPage = this.fadePages[2 * i + 1];
        let end = i + 1;
        while (end < this.fadeCount && this.fadePages[2 * end] === page && this.fadePages[2 * end + 1] === inkPage) end++;
        const ground = this.tiles.page(page);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.draped ? frame.drape!.page(inkPage) : ground);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, ground);
        mesh.drawSquares(this.count + i, end - i);
        stats.drawCalls++;
        i = end;
      }
      gl.depthFunc(gl.LESS);
      gl.disable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      stats.triangles += this.fadeCount * SQUARE_TRIANGLES;
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    if (veil)
      (this.veil ??= new GroundVeilPass(gl)).draw(veil, mesh, this.count, u => {
        geometry(u);
        gl.uniform4f(u.uCave, 0, 0, 1, 0);
      });
    else if (this.veil) this.releaseVeil();
    this.shape.bind(SHAPE_UNIT, false);
    this.channels.unbind(gl);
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
    this.channels.reset(this.gl, true);
    this.cliffs.reset(this.gl, true);
    this.releaseHeights(true);
    this.releaseVeil();
    this.presented = false;
    this.mesh = undefined;
    this.shape.contextLost();
    this.selectedFor.fill(NaN);
    this.lastMotion = -Infinity;
    this.retreat.clear();
    this.count = this.draws = 0;
  }

  dispose(): void {
    this.channels.reset(this.gl, this.gl.isContextLost());
    this.cliffs.reset(this.gl, this.gl.isContextLost());
    this.mesh?.dispose();
    this.shape.dispose();
    this.releaseHeights(this.gl.isContextLost());
    this.contextLost();
  }

  private releaseVeil(): void {
    this.veil?.dispose();
    this.veil = undefined;
  }
  private releaseHeights(lost: boolean): void {
    this.heights.dispose(lost);
    if (this.flat) releaseWorldTexture(this.gl, this.flat, lost);
    this.flat = undefined;
  }
}
