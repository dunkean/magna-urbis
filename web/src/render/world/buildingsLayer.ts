import { visualEffects, fittingsKey } from '../visualEffects';
import { refuseStudio, studioChoice } from '../studioLight';
import type { CoverageQuery } from '../live/contract';
import { Retained } from '../live/retained';
import { ambienceLook } from '../style/ambience';
import { cityPaletteLook, joineryTones } from '../style/cityPalette';
import { roofSnowGrade } from '../cityBuildingPalette';
/**
 * Building volumes created by worldVolumes and drawn by the live compositor after the draped town, against its terrain depth.
 * Selects block/cell levels by screen size, protecting buildings over DETAILED_PIXELS from budget demotion. A large
 * town refines block by block, nearest first. In a tilt, near houses show their roof overview as soon as it arrives
 * and each cell can switch to its finished mesh independently. A block that shows nothing yet draws the nearest
 * level it has in the meantime (including boxes built ahead), so a district in view is never empty
 * while its detailed houses are meshed. buildingsCache owns mesh jobs, staged uploads and level eviction;
 * buildingsGrain owns roof marks. Draws build and upload no geometry.
 */
import { mapGroundLightness, roadGroundKey } from '../roadStyle';
import { roofSunKey, type RoofSun } from '../roofPlaneLight';
import { wearKey } from '../city/model/paint';
import { mapSeasonKey, roofSeasonKey } from '../seasonPalette';
import type { Building3dScene } from '../urbanBuildingGeometry';
import { showsCraftedHouses, type UrbanBuildingAppearance } from '../urbanBuildingStyle';
import type { LiveFrame, LiveLayerStats } from '../live/contract';
import { BUILDING_STRIDE, LOOK_TABLE_WIDTH, type BuildingPaint, type BuildingSeat } from './buildingsMesh';
import { BuildingColorSlots } from './buildingsSlots';
import { HouseMeshers } from './houseMeshers';
import { BLOCK_CELLS, BUILDING_BLOCK, BlockGrouping, YARD_HOUSE, blockHigh, blockLow, blockHidden, blockLevelHeld, lookBoxing, type Boxing, meshKey, worldPaint, worldSeat, finePales, yardBlockLevel, yardRise, type BuildingBlock } from './buildingsBlocks';
import { BuildingLookTable } from './buildingsLookTable';
import { WORLD_BUILDING_FS, WORLD_HOUSE_FS, WORLD_STUDIO_FS, WORLD_BUILDING_VS } from './buildingsShader';
import { sameReliefFrame, type TerrainHeights } from './heights';
import { NIGHT_HAZE, VOLUME_HAZE, ViewVolume, hazeDistance, startVolumeProgram, volumeProgramLinked, uniformsOf, volumeDepth, volumeDepthEnd, volumeFailure, volumesDrawn, type VolumeLayer } from './volumes';
import { CAVE_DUSK, caveFogRange, type WorldCave } from './cave';
import { pickBuilding, type BuildingPick } from './buildingsPick';
import type { Building3dVisual } from '../urbanBuildingGeometry';
import { CoverGrainTexture } from './buildingsGrain';
import { COVER_GRAIN_MAX_MPP } from '../buildingMaterials';
import { drawingSet, HouseSurfaceTexture } from '../houseSurfaceTexture';
import { HouseDepth, houseDepthGain, houseSunProjection, inSunMap } from './houseSun';
import { CRAFTED_BLOCK_MARGIN } from '../craftedMassingBounds';
import { BuildingBlockCache, type BuildingLevel as Level, type BuildingSlot as Slot } from './buildingsCache';
import { drawPanels } from './buildingsPanels';
import type { VolumeTownLook } from '../city/buildingLook';
import { BuildingDiagnostics, layerDiagnosticsEnabled } from '../live/layerDiagnostics';
import { buildingTriangleBudget, getViewDepth, VIEW_DEPTH_MAX } from './viewDepth';
import { detailBudget } from './detailBudget';
import { getDisplayQualityPolicy } from '../displayQuality';
import { countWork } from '../workCount';
import { WorldGroveLayer } from './groveLayer';
import { traceStyle } from '../style/trace';

export interface WorldBuildingsOptions {
  /** The display scene of the town (what the separate 3D view draws); undefined: no town. Compared by identity: a new
   * object is a new town and starts the blocks again. */
  scene(): Building3dScene | undefined;
  /** A replacement scene is being composed between publications. */
  composing?(): boolean;
  /** The building appearance of the page (style, colours, snow, night). */
  appearance(): UrbanBuildingAppearance;
  /** The look of the top view's town, which the roofs and walls of its buildings take (buildingsMesh.ts); undefined:
   * the volumes' own paint. Compared by identity, with its frame's key. */
  look?(): VolumeTownLook | undefined;
  structurePaint?(): { key: string; color: NonNullable<BuildingPaint['structureColor']> } | undefined;
  /** The relief of the map, the draped ground's; undefined: nothing to stand on yet. */
  terrain(): TerrainHeights | undefined;
  /** When set, terrain() supplies stable physical metres for the mesh cache. */
  displayTerrain?(): TerrainHeights | undefined;
  /** The Underdark of the map (cave.ts): the town is lit by its lanterns and dissolves into the cave's darkness. */
  cave?(): WorldCave | undefined;
  /** A fast look: the buildings are drawn as boxes however near (blockLevel). */
  boxed?(): boolean;
  /** The same meshes draw the top view, including far buildings that have no draped plan copy. */
  topView?(): boolean;
  /** GPU memory the block levels may use, in bytes. */
  budgetBytes?: number;
  /** Asks for a frame (a wanted level was built). */
  invalidate(): void;
}

/** The buildings layer, and the building under a pixel of a tilted view (buildingsPick.ts), for the page's picking. */
export interface WorldBuildingsLayer extends VolumeLayer {
  readonly coverage: CoverageQuery;
  readonly yardCoverage: CoverageQuery;
  readonly boardwalkCoverage: CoverageQuery;
  /** Issues the link while the scene and other layers prepare. */
  prepareProgram(): void;
  presented(): boolean;
  /** The blocks or levels the last frame asked for are still being made. */
  awaited(): boolean;
  /** The building first met by the ray from `origin` along `direction` (map metres, z as drawn) before `limit`, among
   * those `accept` takes; undefined before the town is grouped into blocks. CPU only, for a click. */
  pick(origin: ArrayLike<number>, direction: ArrayLike<number>, rise: number, limit: number, accept: (building: Building3dVisual) => boolean): BuildingPick | undefined;
  /** Tints the faces of the building whose volume has this id (the page's selection); undefined: none. */
  highlight(id: string | undefined): void;
  /** Leaves these buildings out of the picture: something else stands in their place (openHousesLayer.ts). */
  conceal(ids: ReadonlySet<string>): void;
}

/** Buildings spanning this many pixels keep their full volumes whatever the budget (the protected near field). */
const DETAILED_PIXELS = 18;
/** Units (blocks, cells of near blocks) a frame may weigh. */
const MAX_UNITS = 32768;
/** Draws a frame may issue: a block whole, or the runs of its cells that share a level. */
const MAX_DRAWS = 8192;
const CELLS = BLOCK_CELLS * BLOCK_CELLS;
/** A unit that changes level while the camera moves shows both for this long, each on its share of a pixel's samples; the most units that do. */
const LEVEL_FADE_MS = 200;
/** Longest time (ms) the picture before an edit stands for the blocks the edit makes again. */
const EDIT_HOLD_MS = 4000;
const MAX_LEVEL_FADES = 48;
/** Underdark: the fog range of the frame, refilled in place. */
const caveFog: [number, number] = [0, 1];
/** Blocks whose bounds span more BUILDING_BLOCK squares are weighed for every coverage query (blockCoverage). */
const WIDE_SQUARES = 64;
const squareKey = (x: number, y: number): number => (x + 32768) * 65536 + (y + 32768);
/** Pixels per metre between which the lot boundaries of the frame rise from the ground, refilled in place. */
const yardSizes: [number, number] = [0, 1];
/** Look tables of a mesh set kept for a switch back, the shown one included (a few MiB each for a large town). */
const LOOK_TABLES = 3;
const UNIFORMS = [
  'uProjection',
  'uBlock',
  'uRise',
  'uSeatScale',
  'uStand',
  'uTop',
  'uPlanRoof',
  'uRoofInkDpr',
  'uRoofInk',
  'uRoofInkWidth',
  'uHouseInset',
  'uHouseShadow',
  'uAuthoredRoofs',
  'uYard',
  'uEye',
  'uAir',
  'uHaze',
  'uNight',
  'uRoofSun',
  'uSnowGrade',
  'uJoineryInk',
  'uJoineryPaper',
  'uRoofFill',
  'uCoverGrain',
  'uCave',
  'uHouseSurface',
  'uHouseSurfaceReady',
  'uScreenSize',
  'cameraDepth',
  'depthRange',
  'uSunClip',
  'uSunDepth',
  'uDepthGain',
  'uEffects',
  'uStudio',
  'uLook',
  'uSelection',
  'uSelected',
] as const;

/** One variant of the building program: the plain one, the close inspection of Ultra, or that one with the studio lighting. */
type Program = { program: WebGLProgram; inspection: boolean; studio: boolean; warmed: boolean; u: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null> };
/** The meshes of one detail tier of a town, their colour slots and the
 * look tables made for them. */
interface MeshSet {
  key: string;
  grouped: Pick<BlockGrouping, 'blocks' | 'altitudes'>;
  cache: BuildingBlockCache;
  slots: BuildingColorSlots;
  tables: Map<string, BuildingLookTable>;
}

/** The view depth with the adaptive detail of the machine (detailBudget.ts): it moves the size thresholds, the far
 * cutoff and the triangle budget together. The viewer's maximum depth stays what it is. */
const detailDepth = (): number => {
  const depth = getViewDepth();
  return depth >= VIEW_DEPTH_MAX ? depth : Math.min(VIEW_DEPTH_MAX * 0.99, depth * detailBudget.value);
};

/** The houses next to the camera are drawn as Extra's on the machines the page gives its full quality; a phone keeps the houses it had. */
const nearestHouses = (): boolean => getDisplayQualityPolicy() === 'full';

export function createWorldBuildingsLayer(gl: WebGL2RenderingContext, options: WorldBuildingsOptions): WorldBuildingsLayer {
  let drawFailure: ReturnType<typeof volumeFailure> | undefined;
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, bytes: 0 };
  let presentedScene: Building3dScene | undefined,
    missingDraw = false,
    presented = false;
  const diagnostics = layerDiagnosticsEnabled() ? new BuildingDiagnostics(stats) : undefined;
  const volume = new ViewVolume();
  let submitted = false;
  const noteSubmission = (): void => {
    submitted = true;
  };
  let grove: WorldGroveLayer | undefined;
  const meshers = new HouseMeshers(),
    newCache = (terrain?: TerrainHeights): BuildingBlockCache =>
      new BuildingBlockCache(
        gl,
        () => options.budgetBytes,
        getViewDepth,
        terrain,
        noteSubmission,
        meshers,
        () => colourRead(),
      );
  let cache = newCache();
  /** Every look of a mesh set shares its meshes: a look draws them through its table (buildingsLookTable.ts). The
   * colour slots of the meshes, the look tables by appearance key (most recent last), the table of the look on screen
   * and the one drawn: the previous look's until the new one is filled, so a switch never shows a face unpainted. */
  let slots = new BuildingColorSlots(),
    tables = new Map<string, BuildingLookTable>(),
    table: BuildingLookTable | undefined;
  const lookTable = new Retained<BuildingLookTable, BuildingLookTable>();
  /** The mesh set of the other detail tier last shown, for a switch
   * back. The blocks (grouped) depend on the scene only. */
  let dormant: MeshSet | undefined;
  let grouped: Pick<BlockGrouping, 'blocks' | 'altitudes'> | undefined;
  const dropTables = (held: Map<string, BuildingLookTable>, lost = false): void => {
    for (const t of held.values()) {
      if (lost) t.lost();
      else t.dispose(gl);
    }
    held.clear();
  };
  const dropDormant = (lost = false): void => {
    if (!dormant) return;
    if (lost) dormant.cache.contextLost();
    else dormant.cache.clear();
    dropTables(dormant.tables, lost);
    dormant = undefined;
  };
  /** The other geometry's meshes never take the shown ones past their budget: they go as the shown ones grow, once
   * no held picture draws them (the tier just left stays on screen until the new one covers it). */
  const trimDormant = (): void => {
    if (dormant && !held && cache.bytes + dormant.cache.bytes > cache.budget()) dropDormant();
  };
  /** The table of the look on screen while an edit replaces the town: the new scene goes on with it (takeLook). */
  let carried: BuildingLookTable | undefined;
  const dropCarried = (lost = false): void => {
    const old = carried;
    carried = undefined;
    if (!old || old === held?.table) return;
    if (lost) old.lost();
    else old.dispose(gl);
  };
  /** The table of the look on screen: kept, or made (filled in work slices); the oldest other tables go. */
  const takeLook = (): void => {
    const sunlit = look && roofSun ? { ...look, frame: { ...look.frame, sun: roofSun } } : look;
    paint = { ...worldPaint(scene!, appearance!, grouped!.altitudes, sunlit, slots), sun: roofSun, structureColor: structurePaint?.color };
    let next = tables.get(appearanceKey);
    if (next) {
      tables.delete(appearanceKey);
      // Houses painted since: the faces of those alone change.
      if (next.paint.look?.paints !== paint.look?.paints) next.carry(paint);
      else next.paint = paint;
    } else if (carried?.key === appearanceKey) {
      next = carried;
      carried = undefined;
      next.carry(paint);
    } else next = new BuildingLookTable(appearanceKey, paint);
    dropCarried();
    tables.set(appearanceKey, next);
    table = next;
    lookTable.request(next);
    for (const [key, old] of tables) {
      if (tables.size <= LOOK_TABLES) break;
      if (old === lookTable.shown || old === table) continue;
      old.dispose(gl);
      tables.delete(key);
    }
  };
  /** Tells the tables which slots were written again. */
  const takeReused = (): boolean => {
    const reused = slots.takeReused();
    if (reused)
      for (const index of reused) {
        for (const t of tables.values()) t.invalidate(index);
        if (maskSlots === slots) maskReused.add(index);
      }
    return !!reused;
  };
  /** The colours of the houses a worker sent back, in the slice that reads them: the next frame would have them all to paint. */
  const colourRead = (): void => {
    takeReused();
    if (table && lookTable.shown === table) table.fill(slots, Infinity);
  };
  /** Paints the slots of the levels built since: the drawn table at once (a few slots), the table of a new look in
   * slices until it is whole, then drawn. True while it fills. */
  const colour = (deadline: number): boolean => {
    if (!table) return false;
    const reused = takeReused(),
      shown = lookTable.shown;
    if (shown && shown !== table && (reused || shown.filled < slots.length)) {
      shown.fill(slots, Infinity);
      shown.upload(gl, noteSubmission);
    }
    if (!table.fill(slots, shown === table ? Infinity : deadline)) return true;
    table.upload(gl, noteSubmission);
    if (!lookTable.current) {
      lookTable.promote(lookTable.request(table), table);
      countWork('volumes.lookTable');
      options.invalidate();
    }
    return false;
  };
  /** Goes through the paint of a carried table once the picture has what it needs. True while it does. */
  const repaint = (deadline: number): boolean => {
    if (!table || !lookTable.current) return false;
    const done = table.repaint(slots, deadline);
    if (table.stale) {
      table.upload(gl, noteSubmission);
      options.invalidate();
    }
    return !done;
  };
  // The blocks in view of a frame: slot, height centre and half range, radius.
  const visible: Slot[] = [],
    cellBox = { low: 0, high: 0 },
    visibleReach = new Float64Array(16384);
  // The draws of a frame: slot, level, first vertex, vertices; and the same of its triangles that may cast a house
  // shadow (BuildingLevel.shadow).
  const drawSlot: Slot[] = [],
    drawLevel: Level[] = [],
    drawFirst = new Int32Array(MAX_DRAWS),
    drawCount = new Int32Array(MAX_DRAWS),
    drawShadowFirst = new Int32Array(MAX_DRAWS),
    drawShadowCount = new Int32Array(MAX_DRAWS),
    /** Share of the samples a draw covers while its unit changes level: s > 0 the first s of them (the level that leaves), s < 0 all but those (the new
     * one), 0 all. */
    drawShare = new Float32Array(MAX_DRAWS);
  let drawTotal = 0;
  /** Units changing level in the frame, its time, and whether changes fade in it: at rest the compositor dissolves the picture (restDissolve.ts), and a
   * light moving frame has one sample per pixel. */
  let fadeCount = 0,
    clock = 0,
    fading = false;
  /** The last presentation of a scene being replaced (a new town mesh set, the yard meshes of a first tilt): its draws
   * and look table, drawn while the new scene groups, adopts the kept levels and builds the rest, until the new one
   * draws every block the held picture shows (heldCovered). `caches` keep the old levels they did not hand over alive
   * meanwhile: one per scene change adopted under the same hold (quick successive edits), all cleared when the hold
   * ends. `keys`: the blocks it draws, made at the first check. `edit`: when an edit of the town replaced its scene. */
  let held: { table: BuildingLookTable; slots: Slot[]; levels: Level[]; first: Int32Array; count: Int32Array; shadowFirst: Int32Array; shadowCount: Int32Array; share: Float32Array; total: number; edit?: number; caches: BuildingBlockCache[]; keys?: Set<string> } | undefined;
  /** The last frame's draws, held for the picture of the scene that replaces it. */
  const hold = (table: BuildingLookTable): NonNullable<typeof held> => ({
    table,
    slots: drawSlot.slice(0, drawTotal),
    levels: drawLevel.slice(0, drawTotal),
    first: drawFirst.slice(0, drawTotal),
    count: drawCount.slice(0, drawTotal),
    shadowFirst: drawShadowFirst.slice(0, drawTotal),
    shadowCount: drawShadowCount.slice(0, drawTotal),
    share: drawShare.slice(0, drawTotal),
    total: drawTotal,
    caches: [],
  });
  /** The slots of the cache on screen by block key, for heldCovered. */
  let slotsByKey: { slots: Slot[]; byKey: Map<string, Slot> } | undefined;
  /** The frame just selected draws something for every block of the held picture it still wants: the blocks the new
   * scene kept (their levels were adopted, so they draw at once) and those it built again. The hold then ends, and the
   * blocks the held picture never had (the lot boundaries of a first tilt, a district that came into view meanwhile)
   * appear one by one as they are built. Waiting for the complete set of the new scene instead froze a large town on
   * its previous draws for as long as its far districts took to mesh. An edit makes a few blocks again: their boxes are
   * no picture of them, so those blocks wait for the levels the frame asks for (EDIT_HOLD_MS at most). */
  const heldCovered = (): boolean => {
    if (!held) return true;
    if (!slotsByKey || slotsByKey.slots !== cache.slots) slotsByKey = { slots: cache.slots, byKey: new Map(cache.slots.map(slot => [slot.block.key, slot])) };
    const byKey = slotsByKey.byKey,
      whole = held.edit !== undefined && clock - held.edit < EDIT_HOLD_MS;
    held.keys ??= new Set(held.slots.map(slot => slot.block.key));
    for (const key of held.keys) {
      const now = byKey.get(key);
      if (now && now.seen === tick && now.need && (whole ? now.unbuilt : now.gap) === tick) return false;
    }
    return true;
  };
  let visibleCount = 0,
    tick = 0,
    dirty = true;
  /** The variant the frames draw with. */
  let program: Program | undefined;
  /** The variant the look asks for. Until it is linked and warmed, `program` goes on drawing the town. */
  let inspection = false,
    studio = false;
  const matches = (made: Program | undefined): boolean => made?.inspection === inspection && made.studio === studio;
  /** The other variant: on its way to replace `program`, or kept for the next Extra / Ultra switch. */
  let alternate: Program | undefined;
  let sunMap: HouseDepth | undefined, cameraMap: HouseDepth | undefined;
  const sunMatrix = new Float32Array(16),
    /** What the sun map depends on, listed again each frame (HouseDepth.render). */
    sunInputs: unknown[] = [];
  /** The program the driver is linking (startVolumeProgram), from the first work slice on. */
  let linking: WebGLProgram | undefined;
  let linkStarted = 0;
  let scene: Building3dScene | undefined,
    heights: TerrainHeights | undefined,
    /** The appearance object last keyed and its text: the page keeps one object while it is unchanged. */
    keyedAppearance: UrbanBuildingAppearance | undefined,
    appearanceText = '',
    appearanceKey = '',
    shapeKey = '',
    night = 0;
  let paint: BuildingPaint | undefined, seat: BuildingSeat | undefined, appearance: UrbanBuildingAppearance | undefined, look: VolumeTownLook | undefined, roofSun: RoofSun | undefined;
  let structurePaint: ReturnType<NonNullable<WorldBuildingsOptions['structurePaint']>>;

  const grain = new CoverGrainTexture(gl);
  let houseSurfaces: HouseSurfaceTexture | undefined;
  /** The house drawings of the meshes the last frame chose: the only ones to load, and to wait for. */
  const drawings = drawingSet(),
    drawingsIn = (): boolean => (houseSurfaces ? houseSurfaces.has(drawings) : !drawings.some(Boolean));
  let grainFilled = false;
  /** The selected building (highlight): its colour slots marked in a mask laid out as the look table, which the vertex
   * shader reads only while a building is selected. Made again when the selection or the mesh set changes, extended by
   * rows as built levels add slots: nothing is uploaded in a frame where neither changed. */
  let selected: string | undefined,
    concealed: ReadonlySet<string> = new Set(),
    mask: WebGLTexture | undefined,
    maskData = new Uint8Array(0),
    maskSlots: BuildingColorSlots | undefined,
    maskCount = 0,
    maskRows = 0,
    maskRevision = 0;
  const maskReused = new Set<number>();
  const markOf = (index: number): number => {
    const id = slots.list[index]?.building.id;
    return id === undefined ? 0 : concealed.has(id) ? 128 : id === selected ? 255 : 0;
  };
  /** Brings the mask up to the slots of the meshes on screen; true when a building is marked and its mask is there. */
  const syncMask = (): boolean => {
    if (!selected && !concealed.size) return false;
    const count = slots.length;
    if (mask && maskSlots === slots && maskCount === count && !maskReused.size) return true;
    const rows = Math.max(1, 2 ** Math.ceil(Math.log2(Math.ceil(count / LOOK_TABLE_WIDTH)))),
      whole = !mask || maskSlots !== slots || rows !== maskRows,
      from = whole ? 0 : maskCount;
    if (whole) maskData = new Uint8Array(rows * LOOK_TABLE_WIDTH);
    for (let s = from; s < count; s++) maskData[s] = markOf(s);
    const dirtyRows = new Set<number>();
    if (!whole)
      for (const index of maskReused) {
        maskData[index] = markOf(index);
        dirtyRows.add(Math.floor(index / LOOK_TABLE_WIDTH));
      }
    maskReused.clear();
    gl.activeTexture(gl.TEXTURE3);
    if (!mask) {
      mask = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, mask);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    } else gl.bindTexture(gl.TEXTURE_2D, mask);
    if (whole) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, LOOK_TABLE_WIDTH, rows, 0, gl.RED, gl.UNSIGNED_BYTE, maskData);
    else {
      const first = Math.floor(from / LOOK_TABLE_WIDTH),
        last = Math.ceil(count / LOOK_TABLE_WIDTH);
      if (from < count) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, first, LOOK_TABLE_WIDTH, last - first, gl.RED, gl.UNSIGNED_BYTE, maskData, first * LOOK_TABLE_WIDTH);
      for (const row of dirtyRows) if (from === count || row < first || row >= last) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, LOOK_TABLE_WIDTH, 1, gl.RED, gl.UNSIGNED_BYTE, maskData, row * LOOK_TABLE_WIDTH);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    maskRevision++;
    maskSlots = slots;
    maskCount = count;
    maskRows = rows;
    return true;
  };
  const releaseHeld = (lost = false): void => {
    if (!held) return;
    let kept = held.table === lookTable.shown || held.table === table || held.table === carried;
    for (const t of tables.values()) kept ||= t === held.table;
    if (!kept) {
      if (lost) held.table.lost();
      else held.table.dispose(gl);
    }
    for (const c of held.caches) {
      if (lost) c.contextLost();
      else c.clear();
    }
    held = undefined;
    slotsByKey = undefined;
  };
  /** The grouping of a new scene into blocks, while it runs; the cache of the scene it replaces when its blocks take
   * the levels of the blocks it keeps (BuildingBlockCache.adoptBlocks). */
  let grouping: BlockGrouping | undefined;
  let adopting: { cache: BuildingBlockCache; paint: BuildingPaint } | undefined;
  /** The inputs of the page: another look of the same meshes takes its table; another geometry (meshKey) its own mesh
   * set on the same blocks; a new scene or terrain starts the blocks again (grouped in later slices). */
  const sync = (sun: RoofSun | undefined): void => {
    const nextScene = options.scene(),
      nextHeights = options.terrain(),
      nextAppearance = options.appearance(),
      nextLook = options.look?.(),
      nextStructure = options.structurePaint?.(),
      nextSun = roofSunKey(sun),
      season = `${roofSeasonKey()}|${mapSeasonKey()}`; // the roofs' snow, and the leaves of the town crowns
    const fx = visualEffects(nextAppearance.roof);
    const lit = showsCraftedHouses(nextAppearance) && !!studioChoice(nextAppearance.roof);
    const inspect = showsCraftedHouses(nextAppearance) && (lit || fx.light || fx.bump || fx.patina || fx.shadows || fx.ao || fx.culture);
    if (!fx.shadows && sunMap) {
      sunMap.dispose();
      sunMap = undefined;
    }
    if (!fx.ao && cameraMap) {
      cameraMap.dispose();
      cameraMap = undefined;
    }
    if (inspect !== inspection || lit !== studio) {
      inspection = inspect;
      studio = lit;
      if (linking) gl.deleteProgram(linking);
      linking = undefined;
      if (alternate?.warmed && matches(alternate)) swapPrograms();
      if (!inspect) {
        sunMap?.dispose();
        cameraMap?.dispose();
        sunMap = cameraMap = undefined;
      }
    }
    if (nextAppearance !== keyedAppearance) {
      keyedAppearance = nextAppearance;
      appearanceText = JSON.stringify({ ...nextAppearance, ambience: undefined, lightsOn: undefined, edges: undefined });
    }
    const key = appearanceText + season + (nextLook ? '|' + nextLook.frame.key : '') + '|' + nextSun + '|' + (nextStructure?.key ?? ''),
      shape = meshKey(nextAppearance) + ':' + fittingsKey(fx) + ':' + (nextAppearance.wear ?? '') + wearKey(nextLook?.paints);
    const isNight = ambienceLook(nextAppearance.ambience).moonlight;
    night = isNight ? ((nextAppearance.lightsOn ?? isNight) ? 1 : 2) : 0;
    if (!dirty && nextScene === scene && nextHeights === heights && key === appearanceKey && nextLook?.paints === look?.paints && shape === shapeKey && (nextScene || !adopting || options.composing?.())) {
      appearance = nextAppearance;
      look = nextLook;
      return;
    }
    const sameTown = !dirty && nextScene === scene && nextHeights === heights && !!scene && !!heights;
    appearance = nextAppearance;
    look = nextLook;
    structurePaint = nextStructure;
    roofSun = sun;
    appearanceKey = key;
    if (sameTown && shape === shapeKey) {
      // Another look of the same meshes (or a new look object with the same frame): its table, no mesh.
      if (grouped) takeLook();
      return;
    }
    // The meshes of the geometry left wait for a switch back, one geometry at a time.
    const left: MeshSet | undefined = sameTown && grouped ? { key: shapeKey, grouped, cache, slots, tables } : undefined;
    // Keep the old completed levels and their slot addresses across the empty work slices before publication.
    // The active cache is empty during that interval, including for picking. A permanent removal releases both.
    const carry = !sameTown && !dirty && !!nextHeights && !!heights && sameReliefFrame(nextHeights, heights) && shape === shapeKey && (nextScene || options.composing?.());
    if (!carry) {
      dropCarried();
      releaseHeld();
      adopting?.cache.clear();
      adopting = undefined;
      // Another detail tier of the same town starts with no mesh (its own cache and colour slots): the picture of the
      // tier left, whose meshes wait in `dormant`, stays until the new tier draws its blocks (heldCovered).
      if (left && lookTable.shown?.texture && drawTotal) held = hold(lookTable.shown);
    } else if (!adopting && grouped && paint) {
      cache.cancelPending();
      adopting = { cache, paint };
      // What the last frame drew, complete or not: a tilt that is still building its levels has its held set on screen.
      if (!held && lookTable.shown?.texture && drawTotal) held = hold(lookTable.shown);
      if (held) held.edit = clock;
    }
    if (carry) {
      carried ??= tables.get(key);
      tables.delete(key);
      if (carried && carried.key !== key) dropCarried();
    }
    if (held) for (const [key, t] of tables) if (t === held.table) tables.delete(key);
    if (!left) {
      if (cache !== adopting?.cache) cache.clear();
      // A retained face can get a new town look, material catalogue or town-wide snow altitude.
      dropTables(tables);
    }
    if (!sameTown) dropDormant();
    dirty = false;
    clearSelection();
    scene = nextScene;
    if (!sameTown && !carry) grove?.releaseTown();
    heights = nextHeights;
    shapeKey = shape;
    const back = dormant?.key === shape ? dormant : undefined;
    if (back) dormant = undefined;
    if (left) {
      dropDormant();
      dormant = left;
    }
    cache = back?.cache ?? newCache(heights);
    seat = heights && worldSeat(heights, heights.exaggeration, cache.sampledGround, !!options.displayTerrain && heights.exaggeration === 1);
    if (!adopting) {
      slots = back?.slots ?? new BuildingColorSlots();
      tables = back?.tables ?? new Map();
    }
    table = undefined;
    lookTable.reset();
    const blocks = back?.grouped ?? (sameTown ? grouped : undefined);
    if (scene && heights && blocks) {
      grouped = blocks;
      if (!back) cache.setBlocks(blocks.blocks);
      grouping = undefined;
      takeLook();
      return;
    }
    grouped = undefined;
    paint = undefined;
    if (scene && heights) countWork('volumes.group');
    grouping = scene && heights ? new BlockGrouping(scene, heights, heights.exaggeration) : undefined;
  };

  /** Work pending is returned independently of the optional slice measurement. */
  const slice = (started: number, pending: boolean): boolean => {
    diagnostics?.slice(started);
    return pending;
  };

  const swapPrograms = (): void => {
    [program, alternate] = [alternate, program];
  };
  /** The linked variant the look asks for. */
  const wanted = (): Program | undefined => (matches(program) ? program : matches(alternate) ? alternate : undefined);
  /** That variant once the driver has linked it: started in the first work slice, whatever the view (the map shows,
   * nothing tilts yet), polled in the next ones; undefined while it links. */
  const prepareProgram = (submittedByWork?: () => void): void => {
    if (wanted() || linking) return;
    linkStarted = performance.now();
    linking = startVolumeProgram(gl, WORLD_BUILDING_VS, studio ? WORLD_STUDIO_FS : inspection ? WORLD_HOUSE_FS : WORLD_BUILDING_FS, submittedByWork);
  };
  /** The studio program does not work here: the houses go on with the one they had, or link the usual one. */
  const withoutStudio = (handle: WebGLProgram, error: unknown): void => {
    gl.deleteProgram(handle);
    if (program?.program === handle) program = undefined;
    if (alternate?.program === handle) alternate = undefined;
    studio = false;
    refuseStudio(error);
  };
  const link = (): Program | undefined => {
    const ready = wanted();
    if (ready) return ready;
    prepareProgram(noteSubmission);
    const handle = linking!;
    try {
      if (!volumeProgramLinked(gl, handle, 'World buildings')) return undefined;
    } catch (error) {
      if (!studio || gl.isContextLost()) throw error;
      linking = undefined;
      withoutStudio(handle, error);
      return undefined;
    }
    const made: Program = { program: handle, inspection, studio, warmed: false, u: uniformsOf(gl, handle, UNIFORMS) };
    if (program) {
      if (alternate) gl.deleteProgram(alternate.program);
      alternate = made;
    } else program = made;
    // Samplers default to unit zero. Separate the array and 2D textures before even the warm-up draw.
    gl.useProgram(handle);
    gl.uniform1i(made.u.uCoverGrain, 0);
    gl.uniform1i(made.u.uHouseSurface, 1);
    gl.uniform1i(made.u.uLook, 2);
    gl.uniform1i(made.u.uSelection, 3);
    if (inspection) {
      gl.uniform1i(made.u.uSunDepth, 2);
      gl.uniform1i(made.u.cameraDepth, 2);
    }
    linking = undefined;
    if (traceStyle) performance.measure('v2work:building-program-link', { start: linkStarted });
    return made;
  };

  /** The built level of the block nearest to `level`, a coarser one before a finer one; -1: it has none. */
  const nearestBuilt = (slot: Slot, level: number): number => {
    const levels = slot.levels;
    for (let step = 0; step < levels.length; step++) {
      if (levels[level + step]) return level + step;
      if (step && level - step >= 0 && levels[level - step]) return level - step;
    }
    return -1;
  };
  /** Units of the frame drawn at another level than theirs while it is built (stats.standIns). */
  let standIns = 0;
  /** Adds a draw of the cell `cell` (-1: the whole block) at a level and joins contiguous ranges. A level that is not
   * built (the one the frame asked for, of a block that shows nothing yet; a shown one that was evicted) is stood in
   * for by the nearest built one, usually the boxes made first for every block: the unit is never left empty while a
   * mesh of its block exists. The stand-in is not noted as shown: the block switches once its own levels are built. */
  const addDraw = (slot: Slot, level: number, cell: number, share = 0, leaving?: Level): void => {
    let built = leaving ?? slot.levels[level];
    if (!built) {
      const near = nearestBuilt(slot, level);
      built = near < 0 ? undefined : slot.levels[near];
      if (!built) {
        slot.gap = tick;
        return;
      }
      standIns++;
    }
    built.used = tick;
    const first = cell < 0 ? 0 : built.cellFirst[cell],
      count = cell < 0 ? built.vertices : built.cellFirst[cell + 1] - first;
    if (!count) return;
    // Cells hold their shadow references in the same order: contiguous draws stay contiguous there.
    const shadow = built.shadow,
      shadowFirst = !shadow ? first : cell < 0 ? 0 : shadow.cellFirst[cell],
      shadowCount = !shadow ? count : (cell < 0 ? shadow.vertices : shadow.cellFirst[cell + 1]) - shadowFirst;
    const last = drawTotal - 1;
    if (last >= 0 && drawSlot[last] === slot && drawLevel[last] === built && !share && !drawShare[last] && drawFirst[last] + drawCount[last] === first) {
      drawCount[last] += count;
      drawShadowCount[last] += shadowCount;
    } else {
      if (drawTotal >= MAX_DRAWS) return;
      drawSlot[drawTotal] = slot;
      drawLevel[drawTotal] = built;
      drawFirst[drawTotal] = first;
      drawShare[drawTotal] = share;
      drawShadowFirst[drawTotal] = shadowFirst;
      drawShadowCount[drawTotal] = shadowCount;
      drawCount[drawTotal++] = count;
    }
  };
  /** Draws a unit at `level`; while it changes, the level it showed before (`previous`, -1: none) fades out on the samples the new one leaves free. A
   * swap in one frame made whole cells of houses blink. */
  const addChange = (slot: Slot, level: number, cell: number, previous: number): void => {
    const built = slot.levels[level]!;
    let fades = slot.fades,
      fade = fades?.find(f => f.cell === cell || f.cell < 0);
    if (fading && previous >= 0 && previous !== level && fadeCount < MAX_LEVEL_FADES) {
      const from = slot.levels[previous];
      // A second change in the first half of a fade joins it.
      const joins = fade && clock - fade.since < LEVEL_FADE_MS / 2 && fade.from !== built;
      if (!joins && from && from !== built) {
        fade = { cell, from, since: clock };
        fades = slot.fades = [fade, ...(fades ?? []).filter(f => f.cell !== cell && clock - f.since < LEVEL_FADE_MS)];
      }
    }
    const left = fade ? 1 - (clock - fade.since) / LEVEL_FADE_MS : 0;
    if (!fade || !fading || !(left > 0) || fade.from === built || fade.from.dropped || fadeCount >= MAX_LEVEL_FADES) {
      if (!fading || (fades && fades.every(f => clock - f.since >= LEVEL_FADE_MS))) slot.fades = undefined;
      addDraw(slot, level, cell);
      return;
    }
    fadeCount++;
    addDraw(slot, level, cell, -left, built);
    addDraw(slot, level, cell, left, fade.from);
  };
  /** The units of a frame (a whole block, or a cell of a near block): slot, cell (-1: whole), pixels its mean building
   * spans, the level it gets, and the triangles of that level. */
  const unitSlot: Slot[] = [],
    unitCell = new Int8Array(MAX_UNITS),
    unitPixels = new Float64Array(MAX_UNITS),
    unitLevel = new Int8Array(MAX_UNITS),
    unitCost = new Float64Array(MAX_UNITS),
    /** The level its screen size asks for, before the budget, and the level the unit showed last frame (-1: none). */
    unitWanted = new Int8Array(MAX_UNITS),
    unitPrevious = new Int8Array(MAX_UNITS),
    order = new Int32Array(MAX_UNITS);
  let unitCount = 0;
  /** The frame draws houses as Extra does, all of them or those next to the camera. */
  let crafted = false;
  // Scratch arrays hold source blocks (and their buildings) by reference. Release the previous town's selection
  // when replacing a cache, even when a smaller town would never overwrite all its entries.
  const clearSelection = (): void => {
    presented = false;
    visible.length = drawSlot.length = drawLevel.length = unitSlot.length = 0;
    visibleCount = drawTotal = unitCount = 0;
  };
  /** Triangles a unit draws at a level: the level built; else what the levels built so far say such a level weighs
   * (BuildingBlockCache.expectedTriangles), so the budget settles the far units before their meshes are made rather than
   * after; else the nearest built one, shown meanwhile; 0 hidden. */
  const costOf = (slot: Slot, level: number, cell: number): number => {
    if (level >= slot.block.levels) return 0;
    let built = slot.levels[level];
    if (!built) {
      const cells = slot.block.cells,
        expected = cache.expectedTriangles(slot, level, cell < 0 ? slot.block.buildings.length : cells[cell + 1] - cells[cell]);
      if (expected !== undefined) return expected;
    }
    for (let step = 1; step < slot.block.levels && !built; step++) built = slot.levels[level + step] ?? slot.levels[level - step];
    if (!built) return 0;
    return (cell < 0 ? built.vertices : built.cellFirst[cell + 1] - built.cellFirst[cell]) / 3;
  };
  const addUnit = (slot: Slot, cell: number, pixels: number, level: number, previous: number): void => {
    if (unitCount >= MAX_UNITS) return;
    unitSlot[unitCount] = slot;
    unitCell[unitCount] = cell;
    unitPixels[unitCount] = pixels;
    unitLevel[unitCount] = unitWanted[unitCount] = level;
    unitPrevious[unitCount] = previous;
    unitCost[unitCount++] = costOf(slot, level, cell);
  };
  /** The draws of the visible blocks: each block, or each cell of a near block, at the level its size asks for; past
   * the depth's triangle budget, the farthest units go one level coarser, round after round, until the frame fits. A unit whose
   * buildings span DETAILED_PIXELS keeps its full volumes whatever the budget: the near field never coarsens. The frame's
   * triangles. */
  const select = (tx: number, ty: number, tz: number, rise: number, scale: number, focal: number, boxed: Boxing, keepFar: boolean, flat: boolean, panelRise: number, publish: boolean, moving: boolean): void => {
    const depthSetting = detailDepth(),
      protect = DETAILED_PIXELS / detailBudget.value,
      budget = buildingTriangleBudget(depthSetting),
      wholeTown = keepFar || depthSetting >= VIEW_DEPTH_MAX;
    unitCount = 0;
    crafted = showsCraftedHouses(appearance);
    drawings.fill(0);
    drawTotal = 0;
    fadeCount = 0;
    standIns = 0;
    diagnostics?.selection();
    for (let v = 0; v < visibleCount; v++) {
      const slot = visible[v],
        b = slot.block,
        hidden = blockHidden(b),
        size = b.width * focal,
        depth = slot.depth,
        reach = visibleReach[v],
        nearPixels = size / Math.max(1, depth - reach);
      slot.need = 0;
      // The levels the block showed last frame: each choice keeps them within the hysteresis band of its threshold.
      const memo = slot.chosen && slot.chosenTick !== undefined && slot.chosenTick >= tick - 1 ? slot.chosen : undefined,
        whole = memo ? memo[0] : -1;
      const record = publish ? (slot.chosen ??= new Int8Array(CELLS + 1).fill(-1)) : undefined;
      if (record) slot.chosenTick = tick;
      // Near the zenith the face of a wooden panel projects to less than one pixel even in a close view.
      const near = b.yard ? (slot.yardLevel = yardBlockLevel(b, nearPixels, slot.yardLevel, nearPixels * panelRise, depthSetting, finePales(boxed))) : blockLevelHeld(b, nearPixels, whole, boxed, depthSetting, keepFar);
      if (near === hidden) {
        record?.fill(hidden);
        continue;
      }
      diagnostics?.block();
      // One level over the block (all yards): one unit. Otherwise each cell at its own.
      if (flat || b.yard || near === blockLevelHeld(b, size / Math.max(1, depth + reach), whole, boxed, depthSetting, keepFar)) {
        addUnit(slot, -1, b.yard ? nearPixels * YARD_HOUSE : nearPixels, near, whole);
        continue;
      }
      const cell = b.side / BLOCK_CELLS,
        // A house stands by its centre: half of it may reach out of the cell.
        half = (cell + b.width) / 2;
      for (let c = 0; c < CELLS; c++) {
        if (b.cells[c + 1] === b.cells[c]) continue;
        const cx = b.origin[0] + ((c % BLOCK_CELLS) + 0.5) * cell - tx,
          cy = b.origin[1] + (Math.floor(c / BLOCK_CELLS) + 0.5) * cell - ty;
        cellBox.low = b.cellSpan[2 * c];
        cellBox.high = b.cellSpan[2 * c + 1];
        const low = blockLow(cellBox, scale) * rise - tz,
          high = blockHigh(cellBox, scale) * rise - tz,
          z = (low + high) / 2,
          tall = (high - low) / 2;
        if (!volume.sees(cx, cy, z, Math.hypot(half * Math.SQRT2, tall))) continue;
        const cellReach = volume.reach(half, half, tall),
          pixels = size / Math.max(1, volume.depth(cx, cy, z) - cellReach),
          previous = memo ? (whole >= 0 ? whole : memo[c + 1]) : -1,
          level = blockLevelHeld(b, pixels, previous, boxed, depthSetting, keepFar);
        if (level !== hidden) addUnit(slot, c, pixels, level, previous);
        else if (record) record[c + 1] = hidden;
      }
      if (record && record[0] >= 0) record[0] = -1;
    }
    let triangles = 0,
      demoted = false;
    for (let i = 0; i < unitCount; i++) {
      // A unit the budget demoted keeps that level until the frame has room for it again: a busy frame whose triangle
      // count hovers at the budget does not swap the far houses back and forth.
      const previous = unitPrevious[i],
        slot = unitSlot[i];
      if (previous > unitLevel[i] && previous < blockHidden(slot.block) && unitPixels[i] < protect) {
        unitLevel[i] = previous;
        unitCost[i] = costOf(slot, previous, unitCell[i]);
        demoted = true;
      }
      triangles += unitCost[i];
    }
    if (triangles > budget || demoted) {
      // Farthest (smallest on screen) first.
      for (let i = 0; i < unitCount; i++) order[i] = i;
      order.subarray(0, unitCount).sort((p, q) => unitPixels[p] - unitPixels[q]);
    }
    if (triangles <= budget) {
      // Room again: the nearest held demotions come back first. While the camera moves, under the budget by a margin
      // (a wider one at the detail floor); at rest up to the whole budget, so that a still view does not depend on the
      // path that reached it.
      const room = moving ? budget * (detailBudget.value <= 1 ? 0.75 : 0.9) : budget;
      for (let k = unitCount - 1; demoted && k >= 0 && triangles < room; k--) {
        const i = order[k];
        while (unitLevel[i] > unitWanted[i]) {
          const level = unitLevel[i] - 1,
            cost = costOf(unitSlot[i], level, unitCell[i]);
          if (triangles + cost - unitCost[i] > room) break;
          triangles += cost - unitCost[i];
          unitCost[i] = cost;
          unitLevel[i] = level;
        }
      }
    } else {
      for (let round = 0; round < 4 && triangles > budget; round++)
        for (let k = 0; k < unitCount && triangles > budget; k++) {
          const i = order[k],
            slot = unitSlot[i];
          // Lot boundaries leave with the distance alone, sunk into the ground; a busy frame only thins their mesh.
          const coarsest = blockHidden(slot.block) - (wholeTown || slot.block.yard ? 1 : 0);
          if (unitPixels[i] >= protect || unitLevel[i] >= coarsest) continue;
          const level = unitLevel[i] + 1,
            cost = costOf(slot, level, unitCell[i]);
          triangles += cost - unitCost[i];
          unitCost[i] = cost;
          unitLevel[i] = level;
          diagnostics?.demoted();
        }
    }
    // Queue only the camera's chosen levels. Missing levels keep the frame unsettled even when the cache can
    // already draw a roof overview. Most blocks switch as a whole; tilted houses can refine earlier below.
    let changes = 0;
    for (let i = 0; i < unitCount; i++) {
      const slot = unitSlot[i],
        level = unitLevel[i];
      if (unitPrevious[i] >= 0 && unitPrevious[i] !== level) changes++;
      if (level >= blockHidden(slot.block)) continue;
      slot.need |= 1 << level;
      if (level < slot.block.nearest && boxed === 'nearest') crafted = true;
      const built = slot.levels[level];
      // Protect wanted meshes while the rest of the set uploads, even before their first visible draw.
      if (built) {
        built.used = tick;
        for (let k = 0; k < drawings.length; k++) drawings[k] |= built.drawings[k];
      }
      if (!publish || !built) {
        missingDraw = true;
        slot.unbuilt = tick;
      }
    }
    if (!publish) return;
    stats.levelChanges = changes;
    for (let i = 0; i < unitCount; i++) {
      const slot = unitSlot[i],
        cell = unitCell[i],
        selected = unitLevel[i],
        record = slot.chosen!;
      if (selected >= blockHidden(slot.block)) {
        if (cell < 0) record.fill(selected);
        else record[cell + 1] = selected;
        continue;
      }
      // On approach the block may still be showing the boxes of a distant view. Publish the roof immediately,
      // even while another cell waits for detail. Remember the mesh actually shown for the next moving fade.
      const nearest = slot.block.nearest,
        refining = slot.unbuilt === tick && !flat && !!nearest && selected < nearest + 2;
      let level = selected;
      while (refining && level < nearest + 1 && !slot.levels[level]) level++;
      if (!slot.levels[level]) level = selected;
      if (slot.unbuilt === tick && !(refining && slot.levels[level])) {
        // Not switched yet: the next frame weighs its hysteresis against the levels it still shows.
        const held = slot.shown;
        if (cell < 0) {
          if (held) record.set(held);
          else record.fill(-1);
        } else record[cell + 1] = held ? (held[0] >= 0 ? held[0] : held[cell + 1]) : -1;
        if (!held) addDraw(slot, level, cell);
        else if (cell >= 0 || held[0] >= 0) addDraw(slot, held[cell + 1] >= 0 ? held[cell + 1] : level, cell);
        else for (let c = 0; c < CELLS; c++) addDraw(slot, held[c + 1] >= 0 ? held[c + 1] : level, c);
      } else {
        // Hysteresis follows the requested level. Recording a temporary overview here could cancel a pending
        // detailed job for a building just above the detail threshold. Fades follow the actual visible level.
        if (cell < 0) record.fill(selected);
        else record[cell + 1] = selected;
        const held = (slot.shown ??= new Int8Array(CELLS + 1).fill(-1)),
          previous = unitPrevious[i] < 0 ? -1 : held[0] >= 0 ? held[0] : held[cell + 1];
        if (cell < 0) held.fill(level);
        else {
          held[0] = -1;
          held[cell + 1] = level;
        }
        if (slot.fades || (fading && previous >= 0 && previous !== level)) addChange(slot, level, cell, previous);
        else addDraw(slot, level, cell);
      }
    }
    stats.standIns = standIns;
  };
  /** Draws a program once into a 1 x 1 target, with nothing on it (three equal vertices), so the driver's first draw of
   * it (ANGLE builds its executable there) happens in a work slice, not in a frame. */
  const warm = (made: Program): void => {
    const started = performance.now();
    const target = gl.createFramebuffer(),
      color = gl.createRenderbuffer(),
      depth = gl.createRenderbuffer(),
      vao = gl.createVertexArray(),
      buffer = gl.createBuffer();
    try {
      if (!target || !color || !depth || !vao || !buffer) throw new Error('Could not allocate the building warm-up target.');
      gl.bindRenderbuffer(gl.RENDERBUFFER, color);
      submitted = true;
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 1, 1);
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, 1, 1);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth);
      gl.viewport(0, 0, 1, 1);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(3 * BUILDING_STRIDE), gl.STATIC_DRAW);
      const stride = BUILDING_STRIDE * 4;
      for (const [location, size, offset] of [
        [0, 3, 0],
        [1, 3, 12],
        [2, 3, 24],
        [4, 1, 36],
      ]) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
      }
      gl.useProgram(made.program);
      volumeDepth(gl);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, grain.texture ?? null);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } finally {
      if (!gl.isContextLost()) {
        volumeDepthEnd(gl);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteFramebuffer(target);
        gl.deleteRenderbuffer(color);
        gl.deleteRenderbuffer(depth);
        gl.deleteVertexArray(vao);
        gl.deleteBuffer(buffer);
      }
    }
    made.warmed = true;
    if (traceStyle) performance.measure('v2work:building-program-warm', { start: started });
  };

  // The orthographic roof-plane footprint is at least the ground metres per
  // pixel. At board fit the fragment shader therefore fades grain to zero.
  const needsGrain = (frame: LiveFrame): boolean => !!look && (frame.camera.tilted || 1 / (frame.view.scale * frame.dpr) < COVER_GRAIN_MAX_MPP);

  /** Select against the current camera as soon as the block index is ready. */
  const selectFrame = (frame: LiveFrame, keepFar: boolean, publish = false): void => {
    const camera = frame.camera,
      flat = !camera.tilted;
    visibleCount = 0;
    volume.set(camera);
    const tx = camera.target[0],
      ty = camera.target[1],
      tz = camera.target[2],
      rise = camera.rise,
      focal = flat ? frame.view.scale : camera.focal / frame.dpr,
      roof = appearance?.roof,
      detailed = showsCraftedHouses(appearance),
      boxed = lookBoxing(roof, !!options.boxed?.(), nearestHouses()),
      depthSetting = detailDepth();
    const display = options.displayTerrain?.();
    const scale = display?.unscaled ? display.exaggeration : 1;
    for (let s = 0; s < cache.slots.length && visibleCount < visibleReach.length; s++) {
      const slot = cache.slots[s],
        b = slot.block;
      // The flat town already draws antialiased fence strokes, including the gate jambs.
      if (flat && b.yard) continue;
      const low = blockLow(b, scale) * rise,
        high = blockHigh(b, scale) * rise;
      const x = (b.minX + b.maxX) / 2 - tx,
        y = (b.minY + b.maxY) / 2 - ty,
        z = (low + high) / 2 - tz,
        radius = Math.hypot(b.maxX - b.minX, b.maxY - b.minY, high - low) / 2 + (detailed && !b.yard ? CRAFTED_BLOCK_MARGIN * Math.hypot(1, rise) : 0);
      if (!volume.sees(x, y, z, radius)) continue;
      const depth = flat ? 1 : volume.depth(x, y, z);
      // The depth preference extends the subpixel cutoff; maximum depth retains every visible building block.
      // A block drawn last frame leaves 20 % later than it enters.
      const drawnBefore = slot.chosenTick !== undefined && slot.chosenTick >= tick - 1 && slot.chosen![0] !== blockHidden(b);
      if (!keepFar && depthSetting < VIEW_DEPTH_MAX && depth > radius && (radius * focal * depthSetting) / depth < (drawnBefore ? 0.28 : 0.35)) continue;
      slot.depth = depth;
      // Every block of a top view has the same depth: its meshes are made from the centre of the view outwards.
      slot.priority = flat ? x * x + y * y : depth;
      slot.seen = tick;
      visibleReach[visibleCount] = flat ? 0 : volume.reach((b.maxX - b.minX) / 2, (b.maxY - b.minY) / 2, (high - low) / 2);
      visible[visibleCount++] = slot;
    }
    // The levels by screen size, the far end coarser while the frame passes its triangle budget.
    select(tx, ty, tz, rise, scale, focal, boxed, keepFar, flat, rise * Math.abs(camera.up[2]), publish, !!frame.moving);
    cache.requested(visible, visibleCount, tick, !flat);
  };

  // Publish only whole block draws. A held scene, an unbuilt cell or a refused upload
  // leaves the flat representation of that part of the town in the drape.
  const blockCoverage = (accept: (block: BuildingBlock) => boolean): CoverageQuery => {
    let checked = -1,
      revision = 0,
      publishedScene: typeof scene,
      published = false;
    let complete = new Set<Slot>(),
      next = new Set<Slot>();
    // The blocks of the town by the BUILDING_BLOCK squares their bounds overlap, so a drape tile weighs the blocks
    // around it, not the town's; `wide`: those spanning more squares than WIDE_SQUARES (or unbounded), weighed always.
    let indexed: Slot[] | undefined,
      blocks: Slot[] = [],
      squares = new Map<number, Slot[]>(),
      wide: Slot[] = [];
    const update = () => {
      const current = !!scene && scene === options.scene() && !dirty && !drawFailure && !held && !grouping && !adopting && lookTable.current;
      if (checked === tick && published === current && publishedScene === scene) return revision;
      checked = tick;
      if (indexed !== cache.slots) {
        indexed = cache.slots;
        blocks = indexed.filter(slot => accept(slot.block));
        squares = new Map();
        wide = [];
        for (const slot of blocks) {
          const b = slot.block,
            x0 = Math.floor(b.minX / BUILDING_BLOCK),
            x1 = Math.floor(b.maxX / BUILDING_BLOCK),
            y0 = Math.floor(b.minY / BUILDING_BLOCK),
            y1 = Math.floor(b.maxY / BUILDING_BLOCK);
          if (!((x1 - x0 + 1) * (y1 - y0 + 1) <= WIDE_SQUARES)) {
            wide.push(slot);
            continue;
          }
          for (let y = y0; y <= y1; y++)
            for (let x = x0; x <= x1; x++) {
              const key = squareKey(x, y),
                list = squares.get(key);
              if (list) list.push(slot);
              else squares.set(key, [slot]);
            }
        }
      }
      next.clear();
      if (current)
        for (let i = 0; i < drawTotal; i++) {
          const slot = drawSlot[i];
          if (accept(slot.block) && slot.seen === tick && drawFirst[i] === 0 && drawCount[i] === drawLevel[i].vertices) next.add(slot);
        }
      let changed = false;
      if (complete.size === next.size)
        for (const slot of next)
          if (!complete.has(slot)) {
            changed = true;
            break;
          }
      if (changed || publishedScene !== scene || current !== published || complete.size !== next.size) revision++;
      published = current;
      publishedScene = scene;
      const previous = complete;
      complete = next;
      next = previous;
      return revision;
    };
    return {
      revision: update,
      covers(x, y, X, Y) {
        update();
        if (!published || !complete.size || x >= X || y >= Y) return false;
        // Covered: every block it meets draws whole, and it meets one. A block met in several squares is weighed again,
        // with the same answer.
        let intersects = false;
        const weigh = (list: readonly Slot[]): boolean => {
          for (const slot of list) {
            const b = slot.block;
            if (b.minX >= X || b.maxX <= x || b.minY >= Y || b.maxY <= y) continue;
            if (!complete.has(slot)) return false;
            intersects = true;
          }
          return true;
        };
        const x0 = Math.floor(x / BUILDING_BLOCK),
          x1 = Math.floor(X / BUILDING_BLOCK),
          y0 = Math.floor(y / BUILDING_BLOCK),
          y1 = Math.floor(Y / BUILDING_BLOCK);
        if (!((x1 - x0 + 1) * (y1 - y0 + 1) <= squares.size)) return weigh(blocks) && intersects;
        if (!weigh(wide)) return false;
        for (let sy = y0; sy <= y1; sy++)
          for (let sx = x0; sx <= x1; sx++) {
            const list = squares.get(squareKey(sx, sy));
            if (list && !weigh(list)) return false;
          }
        return intersects;
      },
    };
  };
  return {
    name: 'buildings',
    coverage: blockCoverage(block => !block.yard),
    yardCoverage: blockCoverage(block => block.yard),
    boardwalkCoverage: blockCoverage(block => !!block.boardwalk),
    tilts: true,
    get tiltOnly() {
      return !options.topView?.();
    },
    prepareProgram,
    awaited: () => !!grouping || cache.awaited(),
    presented: () => presented && presentedScene === options.scene() && (!!presentedScene || !options.composing?.()),
    ready: () => !drawFailure,
    failure: () => drawFailure,
    submittedWork: () => submitted,
    work(budgetMs, frame) {
      submitted = false;
      if (drawFailure) return false;
      // Each step below is bounded: the grouping and the meshes go a chunk at a time, the link is polled.
      const started = performance.now(),
        deadline = started + budgetMs,
        topView = !!options.topView?.() && !frame?.camera.tilted;
      sync(frame?.sceneSun);
      let grovePending = false;
      if (scene?.grove) {
        grove ??= new WorldGroveLayer(gl);
        if (!grove.ready(scene.grove)) {
          grovePending = grove.work(scene.grove, deadline, noteSubmission);
          if (!grovePending) options.invalidate();
        }
      }
      // The link runs in the driver's threads while the town is grouped and meshed; polled once per slice.
      const linked = link();
      if (linked && !linked.warmed && (topView || cache.slots.length)) {
        try {
          warm(linked);
        } catch (error) {
          if (linked.studio && !gl.isContextLost()) {
            withoutStudio(linked.program, error);
            return slice(started, true);
          }
          presented = false;
          drawFailure = volumeFailure(gl, 'buildings', error, 'warm');
          return slice(started, false);
        }
        if (linked !== program) {
          swapPrograms();
          options.invalidate();
        }
        return slice(started, true);
      }
      // The top view's grain tiles, one family per slice, while the town takes its look.
      if (frame && needsGrain(frame) && !grainFilled) {
        grainFilled = grain.step(noteSubmission);
        if (grainFilled && (frame?.camera.tilted || options.topView?.())) options.invalidate();
      }
      if (grouping) {
        if (!grouping.step(deadline)) return slice(started, true);
        if (adopting) {
          const previous = adopting.paint;
          const crafted = showsCraftedHouses(appearance) || nearestHouses();
          const materials = scene!.materials ?? [];
          const samePatterns = !crafted || (materials.length === previous.materials.length && materials.every((m, i) => m.id === previous.materials[i].id && m.pattern === previous.materials[i].pattern));
          cache.adoptBlocks(grouping.blocks, adopting.cache, () => samePatterns, !held);
          if (held) held.caches.push(adopting.cache);
        } else cache.setBlocks(grouping.blocks);
        if (grouping.blocks.some(block => block.nearest)) meshers.warm();
        adopting = undefined;
        grouped = grouping;
        grouping = undefined;
        takeLook();
        if (traceStyle) performance.mark('v2work:building-blocks-ready', { detail: { blocks: cache.slots.length } });
        // The blocks of the new scene take the view's requests now, in a tilted view as in the top view. Left to the
        // next frame, which nothing asked for, a tilt built the coarsest level of the whole town before any level of
        // the view, and drew none of it meanwhile.
        const keepFar = !!options.topView?.();
        if (!frame || !(keepFar || volumesDrawn(frame.camera))) return slice(started, true);
        selectFrame(frame, keepFar);
        options.invalidate();
        if (performance.now() >= deadline) return slice(started, true);
      }
      if (!cache.slots.length || !paint) return slice(started, grovePending || (topView && !linked));
      // A new look fills its table first (every mesh it paints is there); then the levels just built take their paint
      // before any frame draws them.
      const switching = !lookTable.current && colour(deadline);
      // How far each block lies from the point aimed at: the order of the levels built ahead (BuildingBlockCache.aim).
      if (frame && !switching) cache.aim(frame.camera.target[0], frame.camera.target[1], tick);
      // The coarsest level of every block is built ahead in the top view as well: a pan lands on buildings.
      cache.coverFirst = !(held?.edit !== undefined && started - held.edit < EDIT_HOLD_MS && frame && !frame.moving);
      const more =
        !switching &&
        cache.work(deadline, tick, paint, seat!, () => {
          if (frame?.camera.tilted || topView) options.invalidate();
        });
      const filling = switching || colour(deadline) || (!more && repaint(deadline));
      trimDormant();
      // One layer a slice: the heights of a whole atlas would hold the page for a long frame.
      if (inspection && houseSurfaces?.upgradeRelief(noteSubmission)) {
        options.invalidate();
        return slice(started, true);
      }
      if (crafted && !drawingsIn()) {
        houseSurfaces ??= new HouseSurfaceTexture(gl, inspection);
        const before = houseSurfaces.count;
        const caughtUp = houseSurfaces.step(noteSubmission, drawings);
        if (houseSurfaces.count > before) options.invalidate();
        return slice(started, !linked || grovePending || more || filling || !caughtUp);
      }
      return slice(started, !linked || grovePending || more || filling || (!!frame && needsGrain(frame) && !grainFilled));
    },
    draw(frame: LiveFrame) {
      if (drawFailure) return;
      try {
        const started = performance.now(),
          camera = frame.camera,
          keepFar = !!options.topView?.(),
          flat = !camera.tilted,
          drawn = keepFar || volumesDrawn(camera);
        const displayTerrain = options.displayTerrain?.();
        if (keepFar && (dirty || scene !== options.scene() || heights !== options.terrain() || appearance !== options.appearance() || look !== options.look?.())) sync(frame.sceneSun);
        missingDraw = false;
        tick++;
        clock = frame.now;
        fading = !!frame.moving && frame.quality !== 'light';
        detailBudget.note(frame.now, !!frame.moving);
        stats.detail = detailBudget.value;
        stats.drawCalls = stats.triangles = 0;
        diagnostics?.frame();
        visibleCount = 0;
        if (!drawn) cache.requested(visible, 0, tick);
        else {
          const painted = !!program?.warmed && !!lookTable.shown?.texture;
          selectFrame(frame, keepFar, painted);
          // The replaced scene's picture stays until the new one draws its blocks.
          if (held && painted && !grouping && !adopting && lookTable.current && (!missingDraw || heldCovered())) releaseHeld();
          const h = program?.warmed ? held : undefined,
            total = h ? h.total : drawTotal,
            pictured = h ? h.table : lookTable.shown;
          if (h) missingDraw = true;
          if (total && program?.warmed && pictured?.texture) {
            const u = program.u,
              [tx, ty, tz] = camera.target,
              rise = camera.rise,
              focal = flat ? frame.view.scale : camera.focal / frame.dpr,
              roof = appearance?.roof,
              detailed = crafted,
              depthSetting = detailDepth();
            try {
              gl.useProgram(program.program);
              volumeDepth(gl);
              gl.uniformMatrix4fv(u.uProjection, false, camera.targetViewProjection);
              gl.uniform1f(u.uRise, rise);
              gl.uniform1f(u.uSeatScale, displayTerrain?.unscaled ? displayTerrain.exaggeration : 1);
              gl.uniform1f(u.uStand, camera.stand);
              // The same camera ramp raises the relief over the first 14 degrees. Keep close-up material detail.
              const palette = pictured.paint.look?.frame.palette;
              const paletteLook = cityPaletteLook(palette),
                strength = paletteLook.snowBreakup ?? 0;
              gl.uniform1i(u.uAuthoredRoofs, paletteLook.roofShadeFloor === undefined ? 0 : 1);
              gl.uniform3fv(u.uSnowGrade, roofSnowGrade(palette)?.([1, 1, 1]) ?? [1, 1, 1]);
              const joinery = joineryTones(palette),
                joineryInk = parseInt(joinery.ink.slice(1), 16),
                joineryPaper = parseInt(joinery.paper.slice(1), 16);
              gl.uniform4f(u.uJoineryInk, (joineryInk >> 16) / 255, ((joineryInk >> 8) & 255) / 255, (joineryInk & 255) / 255, joinery.share);
              gl.uniform3f(u.uJoineryPaper, (joineryPaper >> 16) / 255, ((joineryPaper >> 8) & 255) / 255, (joineryPaper & 255) / 255);
              const streetScale = Math.max(0, Math.min(1, (5 - frame.view.scale) / 4));
              // The plan contrast is for little roof symbols. At street scale
              // use the same material and facet light as a tilted close-up.
              const contrast = paletteLook.naturalMaterials ? streetScale * streetScale * (3 - 2 * streetScale) : 1;
              const planRoof = night || appearance?.cave || look?.frame.cave || look?.frame.custom || appearance?.diagnostic !== 'none' ? 0 : strength * (1 - rise) * contrast;
              const groundKey = roadGroundKey();
              gl.uniform2f(u.uPlanRoof, planRoof, streetScale);
              gl.uniform1i(u.uTop, flat ? 1 : 0);
              gl.uniform1f(u.uRoofInkDpr, appearance?.edges && appearance.diagnostic === 'none' ? frame.dpr : 0);
              gl.uniform3f(u.uHouseInset, tx, ty, pictured.inset ? 1 : 0);
              const ink = paletteLook.roofInk;
              const pigment = ink ? parseInt(ink.color.slice(1), 16) : 0;
              gl.uniform4f(u.uRoofInk, (pigment >> 16) / 255, ((pigment >> 8) & 255) / 255, (pigment & 255) / 255, ink?.alpha ?? 0);
              const inkWidth = ink?.widthPx ?? 0;
              gl.uniform3f(u.uRoofInkWidth, inkWidth, ink?.outerWidthPx ?? inkWidth, ink?.innerWidthPx ?? inkWidth);
              yardRise(depthSetting, yardSizes);
              gl.uniform3f(u.uYard, focal, yardSizes[0], yardSizes[1]);
              gl.uniform3f(u.uEye, camera.eye[0] - tx, camera.eye[1] - ty, camera.eye[2] - tz);
              gl.uniform2f(u.uAir, hazeDistance(camera), rise);
              const cave = flat ? undefined : options.cave?.();
              if (cave) {
                const fog = caveFogRange(cave, camera, displayTerrain?.exaggeration ?? heights?.exaggeration ?? 1, caveFog);
                gl.uniform3f(u.uHaze, CAVE_DUSK[0], CAVE_DUSK[1], CAVE_DUSK[2]);
                gl.uniform4f(u.uCave, cave.lightsOn ? 1 : 2, cave.lightsOn ? 1.25 - 0.35 * cave.settings.darkness : 0.08, fog[0], fog[1]);
              } else {
                const haze = night ? NIGHT_HAZE : VOLUME_HAZE;
                gl.uniform3f(u.uHaze, haze[0], haze[1], haze[2]);
                gl.uniform4f(u.uCave, 0, 1, 1e9, 2e9);
              }
              gl.uniform1i(u.uNight, night);
              if (roofSun) {
                const [sx, sy, sz] = roofSun.direction,
                  [fx, fy, fz] = roofSun.fill;
                gl.uniform4f(u.uRoofSun, sx, sz, sy, roofSun.strength + 1);
                gl.uniform3f(u.uRoofFill, fx, fz, fy);
              } else gl.uniform4f(u.uRoofSun, 0, 0, 0, 0);
              if (detailed) {
                gl.activeTexture(gl.TEXTURE1);
                gl.bindTexture(gl.TEXTURE_2D_ARRAY, houseSurfaces?.texture ?? null);
              }
              gl.uniform1f(u.uHouseSurfaceReady, detailed ? (houseSurfaces?.ready ?? 0) : 0);
              gl.activeTexture(gl.TEXTURE2);
              gl.bindTexture(gl.TEXTURE_2D, pictured.texture);
              const marked = !h && syncMask();
              gl.activeTexture(gl.TEXTURE3);
              gl.bindTexture(gl.TEXTURE_2D, marked ? mask! : pictured.texture);
              gl.uniform1i(u.uSelected, marked ? 1 : 0);
              gl.activeTexture(gl.TEXTURE0);
              gl.bindTexture(gl.TEXTURE_2D_ARRAY, grain.texture ?? null);
              // A shadow pass draws only the triangles that may cast one (BuildingLevel.shadow): the shader moves every
              // other vertex out of view there, so the picture is the same.
              const drawBlocks = (shadows = false, within?: (block: BuildingBlock) => boolean): void => {
                let block: Slot | undefined;
                const slots = h ? h.slots : drawSlot,
                  levels = h ? h.levels : drawLevel,
                  firsts = shadows ? (h ? h.shadowFirst : drawShadowFirst) : h ? h.first : drawFirst,
                  counts = shadows ? (h ? h.shadowCount : drawShadowCount) : h ? h.count : drawCount,
                  shares = h ? h.share : drawShare;
                let shared = 0;
                for (let i = 0; i < total; i++) {
                  const slot = slots[i];
                  if (within && !within(slot.block)) continue;
                  if (slot !== block) {
                    block = slot;
                    const b = slot.block;
                    if (planRoof > 0 && !b.yard && slot.planGround?.key !== groundKey) slot.planGround = { key: groundKey, lightness: mapGroundLightness((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2) };
                    gl.uniform4f(u.uBlock, b.origin[0] - tx, b.origin[1] - ty, -tz, slot.planGround?.lightness ?? -1);
                  }
                  const level = levels[i],
                    subset = shadows ? level.shadow : undefined;
                  let count = counts[i],
                    first = firsts[i];
                  if (level.dropped || !count) continue;
                  if (shares[i] !== shared) {
                    shared = shares[i];
                    if (shared) {
                      gl.enable(gl.SAMPLE_COVERAGE);
                      gl.sampleCoverage(Math.abs(shared), shared < 0);
                    } else gl.disable(gl.SAMPLE_COVERAGE);
                  }
                  const panels = level.panels;
                  if (panels && !shadows) {
                    // Draws cover contiguous whole cells. Convert logical references back to each stream's range.
                    const start = level.cellFirst.indexOf(first),
                      end = level.cellFirst.indexOf(first + count);
                    const offset = panels.cellFirst[start],
                      instances = panels.cellFirst[end] - offset;
                    if (instances) {
                      drawPanels(gl, level.buffer, panels, offset, instances);
                      stats.drawCalls++;
                      stats.triangles += instances * 2;
                    }
                    first -= offset * 6;
                    count -= instances * 6;
                    if (!count) continue;
                  }
                  if (subset) {
                    gl.bindVertexArray(subset.vao!);
                    gl.drawElements(gl.TRIANGLES, count, subset.indexBytes === 2 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, first * subset.indexBytes);
                  } else {
                    gl.bindVertexArray(level.vao);
                    if (level.indexBytes) gl.drawElements(gl.TRIANGLES, count, level.indexBytes === 2 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, first * level.indexBytes);
                    else gl.drawArrays(gl.TRIANGLES, first, count);
                  }
                  stats.drawCalls++;
                  stats.triangles += count / 3;
                }
                if (shared) gl.disable(gl.SAMPLE_COVERAGE);
              };
              // The far view and Extra only use the usual ground shadows. At street
              // scale the visible houses can also shade one another and their own walls.
              if (program.inspection) {
                const fx = visualEffects(appearance?.roof);
                gl.uniform4f(u.uEffects, +fx.light, +fx.bump, +fx.patina, +fx.culture);
                if (program.studio) gl.uniform4f(u.uStudio, !cave && frame.studio?.studioSun ? 1 : 0, 0, 0, 0);
                const gain = houseDepthGain(camera.stand);
                gl.uniform2f(u.uDepthGain, 0, 0);
                gl.uniform1i(u.uSunDepth, 2);
                gl.uniform1i(u.cameraDepth, 2);
                gl.uniform2f(u.depthRange, 0, 1);
                gl.uniform2f(u.uScreenSize, frame.width, frame.height);
                if (inspection && gain > 0 && (fx.ao || fx.shadows) && !flat && !night && !cave && !h && frame.view.scale >= 7 && (roofSun?.strength ?? 1) > 0) {
                  if (fx.shadows) sunMap ??= new HouseDepth(gl);
                  if (fx.ao) cameraMap ??= new HouseDepth(gl, true);
                  const direction = roofSun?.direction ?? [-0.7, -0.36, 0.62];
                  const near = (b: BuildingBlock): boolean => !b.yard && b.minX <= tx + 96 && b.maxX >= tx - 96 && b.minY <= ty + 96 && b.maxY >= ty - 96;
                  const depthPass = (projection: Float32Array, within: (block: BuildingBlock) => boolean): void => {
                    gl.uniformMatrix4fv(u.uProjection, false, projection);
                    gl.uniform3f(u.uHouseShadow, 0, 0, -1);
                    drawBlocks(false, within);
                  };
                  let ready = false;
                  if (fx.shadows && sunMap && direction[2] > 0.05) {
                    houseSunProjection(direction, sunMatrix);
                    const scale = displayTerrain?.unscaled ? displayTerrain.exaggeration : 1;
                    const lit = (b: BuildingBlock): boolean => {
                      if (!near(b)) return false;
                      const low = blockLow(b, scale) * rise - tz,
                        // Under a lens the houses stand at their full height on a flatter ground.
                        high = blockHigh(b, scale) * rise + (b.high - b.low) * (camera.stand - rise) - tz,
                        margin = CRAFTED_BLOCK_MARGIN;
                      return inSunMap(sunMatrix, b.minX - tx - margin, b.minY - ty - margin, low - margin, b.maxX - tx + margin, b.maxY - ty + margin, high + margin);
                    };
                    sunInputs.length = 0;
                    sunInputs.push(tx, ty, tz, rise, camera.stand, scale, direction[0], direction[1], direction[2], pictured, pictured.revision, marked ? maskRevision : -1);
                    for (let i = 0; i < total; i++) if (lit(drawSlot[i].block)) sunInputs.push(drawLevel[i], drawFirst[i], drawCount[i], drawShare[i]);
                    ready = sunMap.render(frame, () => depthPass(sunMatrix, lit), sunInputs);
                  }
                  const ambient = fx.ao && cameraMap?.render(frame, () => depthPass(camera.targetViewProjection, near));
                  if (ambient) {
                    gl.uniform1i(u.cameraDepth, 5);
                    gl.uniform2f(u.depthRange, camera.near, camera.far);
                  }
                  gl.uniform3f(u.uHouseShadow, 0, 0, 0);
                  gl.uniformMatrix4fv(u.uProjection, false, camera.targetViewProjection);
                  if (ready) {
                    gl.uniformMatrix4fv(u.uSunClip, false, sunMatrix);
                    gl.uniform1i(u.uSunDepth, 4);
                  }
                  gl.uniform2f(u.uDepthGain, ready ? gain : 0, ambient ? gain : 0);
                }
              }
              // A style's house shadows show by day whether or not its ground is lit (Minimal has no relief light).
              const houseShadows = appearance?.houseShadows ?? paletteLook.houseShadows;
              if (houseShadows && !night && !cave && roofSun) {
                const shadow = houseShadows.opacity * (roofSun.strength ? Math.min(1, 0.62 + 0.38 * roofSun.strength) : 1) * Math.min(1, frame.view.scale / 0.9);
                const [sx, sy] = roofSun.direction;
                const norm = Math.hypot(sx, sy) || 1;
                const offsets = frame.view.scale >= 0.9 ? [0.83, 1.19, 1.55] : [1.19];
                const ink = 1 - (1 - shadow) ** (1 / offsets.length);
                // Each offset claims a sample once. The stepped coverage softens the penumbra without
                // darkening overlaps between roof pans or touching the other stencil bits.
                const bit = 0x80;
                gl.stencilMask(bit);
                try {
                  gl.clearStencil(0);
                  gl.enable(gl.STENCIL_TEST);
                  gl.stencilFunc(gl.EQUAL, 0, bit);
                  gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
                  gl.depthMask(false);
                  gl.enable(gl.BLEND);
                  for (const metres of offsets) {
                    gl.clear(gl.STENCIL_BUFFER_BIT);
                    const distance = metres * houseShadows.lengthScale;
                    gl.uniform3f(u.uHouseShadow, (-sx * distance) / norm, (-sy * distance) / norm, ink);
                    drawBlocks(true);
                  }
                } finally {
                  gl.disable(gl.BLEND);
                  gl.depthMask(true);
                  gl.disable(gl.STENCIL_TEST);
                  gl.clear(gl.STENCIL_BUFFER_BIT);
                  gl.stencilMask(0xff);
                  gl.uniform3f(u.uHouseShadow, 0, 0, 0);
                }
              }
              drawBlocks();
            } finally {
              gl.bindVertexArray(null);
              gl.disable(gl.SAMPLE_COVERAGE);
              if (detailed) {
                gl.activeTexture(gl.TEXTURE1);
                gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
              }
              gl.activeTexture(gl.TEXTURE2);
              gl.bindTexture(gl.TEXTURE_2D, null);
              if (program.inspection) {
                gl.activeTexture(gl.TEXTURE5);
                gl.bindTexture(gl.TEXTURE_2D, null);
                gl.activeTexture(gl.TEXTURE4);
                gl.bindTexture(gl.TEXTURE_2D, null);
              }
              gl.activeTexture(gl.TEXTURE3);
              gl.bindTexture(gl.TEXTURE_2D, null);
              gl.activeTexture(gl.TEXTURE0);
              gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
              volumeDepthEnd(gl);
            }
          }
        }
        if (drawn && scene?.grove && !grove?.draw(scene.grove, frame, displayTerrain?.exaggeration ?? heights?.exaggeration ?? 1, night, stats, flat ? undefined : options.cave?.())) missingDraw = true;
        const previousPresentation = presented;
        presented = !drawn || (!grouping && !missingDraw && (!scene || !!program) && (!drawTotal || (matches(program) && lookTable.current && (!needsGrain(frame) || grainFilled) && (!crafted || (drawingsIn() && !(inspection && houseSurfaces?.reliefPending))))));
        if (traceStyle && presented && !previousPresentation && scene) performance.mark('v2work:buildings-presented', { detail: { draws: drawTotal, tilted: camera.tilted } });
        presentedScene = scene;
        stats.bytes = cache.bytes + (grove?.bytes ?? 0);
        stats.ms = performance.now() - started;
      } catch (error) {
        presented = false;
        drawFailure = volumeFailure(gl, 'buildings', error);
      }
    },
    invalidate() {
      drawFailure = undefined;
      dirty = true;
    },
    pick(origin, direction, rise, limit, accept) {
      const display = options.displayTerrain?.(),
        terrain = display ?? heights;
      return terrain && cache.slots.length ? pickBuilding(cache.blocks, origin, direction, rise, terrain, terrain.exaggeration, limit, accept, showsCraftedHouses(appearance), display?.unscaled ? display.exaggeration : 1) : undefined;
    },
    highlight(id) {
      if (id === selected) return;
      selected = id;
      maskSlots = undefined;
      options.invalidate();
    },
    conceal(ids) {
      if (!ids.size && !concealed.size) return;
      concealed = ids;
      maskSlots = undefined;
      options.invalidate();
    },
    contextLost() {
      drawFailure = undefined;
      // Every handle is dead: forget them without deleting.
      cache.contextLost();
      grove?.clear(true);
      if (adopting) {
        adopting.cache.contextLost();
        adopting = undefined;
        slots = new BuildingColorSlots();
      }
      dropCarried(true);
      releaseHeld(true);
      // The tables keep their slots' paint: the next work slice uploads the drawn one again.
      for (const t of tables.values()) t.lost();
      lookTable.reset();
      if (table) lookTable.request(table);
      dropDormant(true);
      alternate = undefined;
      sunMap?.dispose();
      cameraMap?.dispose();
      sunMap = cameraMap = undefined;
      program = linking = undefined;
      clearSelection();
      grain.lost();
      houseSurfaces?.lost();
      grainFilled = false;
      mask = maskSlots = undefined;
    },
    stats: () => stats,
    dispose() {
      drawFailure = undefined;
      dropCarried();
      releaseHeld();
      adopting?.cache.clear();
      adopting = undefined;
      cache.clear();
      meshers.dispose();
      grove?.clear();
      dropTables(tables);
      table = undefined;
      lookTable.reset();
      dropDormant();
      clearSelection();
      if (alternate) gl.deleteProgram(alternate.program);
      alternate = undefined;
      sunMap?.dispose();
      cameraMap?.dispose();
      sunMap = cameraMap = undefined;
      if (program) gl.deleteProgram(program.program);
      if (linking) gl.deleteProgram(linking);
      program = linking = undefined;
      scene = heights = undefined;
      grouping = grouped = undefined;
      paint = seat = look = undefined;
      grain.dispose();
      houseSurfaces?.dispose();
      grainFilled = false;
      if (mask) gl.deleteTexture(mask);
      mask = maskSlots = undefined;
    },
  };
}
