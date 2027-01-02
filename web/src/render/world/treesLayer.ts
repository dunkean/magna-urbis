/** Trees for the tilted world view. A streamed block uploads one instance buffer, shared by all three indexed
 * silhouettes. Camera motion changes the lengths of its nested instance ranges. Each tree is drawn once.
 * Hidden views retain their cache. New map terrain retires all blocks before the next draw. */
import { DetailBudget } from './detailBudget';
import { smoothstep } from '../util';
import type { LiveFrame, LiveLayerStats, CoverageQuery } from '../live/contract';
import { BLADES_ANGLE, crownFreeWanted } from '../live/crownMode';
import type { RoofMode } from '../roofMode';
import { TreeDiagnostics, layerDiagnosticsEnabled } from '../live/layerDiagnostics';
import { speciesOf, TREE_LEAFLESS, TREE_STRIDE, clampTreeDistance, treeBiomeKey, treeClimateKind, treeLimits, treeSeasonUniforms, V2_ZONE_FOREST, type TreeInputs, type TreeLimits, type TreeSeason } from '../terrain3dTrees';
import { TREE_PLAN_ANGLE } from '../../../../rust/bridge/treeOwnership';
import type { TerrainHeights } from './heights';
import { BlockHeights } from './blockHeights';
import type { GroundShape } from './groundShape';
import type { Building3dScene } from '../urbanBuildingGeometry';
import { treeBuildings, type TreeBuildings } from './treesBuildings';
import { TreeContent, treeSamplesMatch, type TreeSamples } from './treesContent';
import { TREES_BLOCK, TREE_SIZE_M, treeBlockSteps, treeCloseShare, treeInputsKey, treeSolidShare, type TreeBlock } from './treesBlocks';
import { bareTreeMesh, bareMiddleMesh, bareDistantMesh } from '../../../../rust/bridge/bareTree';
import type { TreeModel } from '../displayQuality';
import { BILLBOARD_TREE_FS, PICTURED_TREE_VS, SATELLITE_TREES, SHEET_TREE_FS, SHEET_TREE_VS, TREE_MESHES, WORLD_TREE_FS, WORLD_TREE_VS, type TreePalette } from './treesShader';
import { TREE_MAX_BLOCKS, TREE_TIERS, canopyReach, treeMemoryBudget, treeQuota, treeTriangleBudget, treeWeight } from './treesRange';
import { CanopyScratch, treeCanopy } from './treesCanopy';
import { BROAD_TUFTS, FIR_WHORLS } from './treeCrown';
import { TreeShadows } from './treeShadows';
import { ForestAtlas } from './forestAtlas';
import { SprayTable } from './forestSprays';
import { NearTrees, standingShare } from './treesNear';
import { TREE_PROFILES } from './treeProfiles';
import { FOREST_MESHES, FOREST_NEAR } from './forestSheets';
import { CANOPY_PIXELS, FOREST_MAP_PIXELS, TREE_FULL_PIXELS, TREE_GRASS_RANGE, TREE_HOLD_RANGE, TREE_HOLD_SIZE, TREE_LEAST_PIXELS } from './treesFade';
import { TreeCoverage, TreeRise } from './treesVisibility';
import { PAINTED_TREE_FS, PAINTED_TREE_VS } from './paintedTreesShader';
import { SNOW_TOP, type PaintedTreePalette, type PaintedTreePlacement, type TreeAtlas, type TreeYards } from './paintedTrees3d';
import { VEGETATION_BILLBOARD_SCALE, loadVegetationSprites } from '../ground/modules/vegetationAtlas';
import { VOLUME_LIGHT, ViewVolume, hazeDistance, startVolumeProgram, volumeProgramLinked, uniformsOf, volumeDepth, volumeDepthEnd, volumeFailure, volumesDrawn, type VolumeLayer } from './volumes';
import { treeRoots, type RootBlock } from '../vegetation/rootCache';
import { seatedTrees, treeRootSource, type TreeRootSource } from '../vegetation/rootSource';
import { RootWorkers, type RootJob } from '../vegetation/rootWorkers';
import { gpuContext } from '../gpu/context';
import { woodColours } from '../ground/modules/climate';
import type { Allocation } from '../gpu/allocation';

export interface WorldTreesOptions {
  /** The inputs of the near trees of the satellite looks (render/terrain3dTrees.ts TreeInputs, made by v2/display/worldVolumes.ts),
   * without `height` (the trees stand on `terrain`); undefined: no modelled trees (another look, or switched off). A
   * publication triggers local content checks in work slices (TreeContent), without dropping installed blocks. */
  inputs(): Omit<TreeInputs, 'height'> | undefined;
  terrain(): TerrainHeights | undefined;
  /** Identity of the published map terrain. Replacing a map retires its entire forest, even while trees are hidden. */
  terrainSource?(): object | undefined;
  /** Published town footprints; indexed once per scene, queried only while building a tree block. */
  buildings?(): Building3dScene | undefined;
  /** The towns' yard, court, park and square trees, standing in 3D with the woods (paintedTrees3d.ts TreeYards). */
  yardTrees?(): TreeYards | undefined;
  /** Tree distance (m), the 3D view's slider (clampTreeDistance): a horizontal radius around the target. */
  distance(): number;
  /** "Always 3D trees": the modelled trees stand at every pitch, the plan view included (not the billboards, slivers from above). */
  locked?(): boolean;
  /** The "3D trees" switch: off, nothing is drawn or built, and the blocks already built are kept for the next time. */
  shown(): boolean;
  /** The building detail level. Extra uses the High tree budget. */
  detail?(): Exclude<RoofMode, 'ultra'>;
  treeModel?(): TreeModel;
  /** Ultra: more of the near trees keep their own boughs and sprays. */
  ultra?(): boolean;
  /** Night ambience: the trees take the night tint. */
  night?(): boolean;
  /** The colours of the look (SATELLITE_TREES when absent): uniforms, so a change of look rebuilds no block. */
  palette?(): TreePalette;
  paintedPalette?(): PaintedTreePalette | undefined;
  /** GPU memory the blocks may use, in bytes. */
  budgetBytes?: number;
  /** CPU memory the blocks' validation samples and instance copies may use, in bytes (treeSampleBudget when absent). */
  sampleBudgetBytes?: number;
  /** Asks for a frame (a wanted block was built). */
  invalidate(): void;
}
export interface WorldTreesLayer extends VolumeLayer {
  /** Modelled trees stand, or are about to, in a plan view seen from `distance` metres: it is composed as a tilted one. */
  standInPlan(distance: number): boolean;
  /** This view still owes a streamed block or the end of its on-screen fade. */
  pendingPresentation(): boolean;
  /** Full individual coverage, needed by draped stamps with specific roots. */
  readonly coverage: CoverageQuery;
  /** The material's forest floor replaces its flat crowns under both individuals and the dominant canopy. */
  readonly groundCoverage: CoverageQuery;
  readonly yardCoverage: CoverageQuery;
  readonly grassCoverage: CoverageQuery;
  readonly sheetTreeCoverage: CoverageQuery;
}

const UNIFORMS = [
  'uProjection',
  'uBlock',
  'uRelief',
  'uSegments',
  'uExtraFoliage',
  'uForest',
  'uSpeciesRow[0]',
  'uSprays',
  'uSpray',
  'uCrownCounts',
  'uProfileCounts',
  'uModelledCrown',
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
/** Roots share an upload but have individual start times within this interval. */
const APPEAR_MS = 480;
/** About this share of a painted wood, at the distances where it meets the standing one, is its resolved crowns (measured on eleven biomes); the rest is the mean of the stand, which
 * does not carry their tints. */
const RESOLVED_SHARE = 0.36;
/** What the painted woods of the map show from afar (ground/modules): the tints of their broadleaves and firs (crownShade.glsl resolvedColor), the floor
 * between them (forestTypes.glsl forestFloor of the zone's sward, brighter by the share of light the measured woods return from it), and the open sward
 * with its share in the thin woods of a dry or cold zone. */
interface WoodLook {
  sheet: readonly number[];
  tint: number[];
  needle: number[];
  floor: number[];
  open: number[];
}
function woodLook({ climate, climateZone, calendar, season, renderV2, zone }: Omit<TreeInputs, 'height'>): WoodLook {
  const { canopy, open } = woodColours(climateZone, calendar, renderV2 > 0 ? season : 0.5),
    { dry, kind } = treeClimateKind(climate.temperature, climate.precipitation),
    toward = (from: readonly number[], to: readonly number[], share: number) => from.map((v, i) => v + (to[i] - v) * share);
  const litter = toward(toward([0.25, 0.21, 0.15], [0.15, 0.24, 0.1], kind[1]), [0.6, 0.54, 0.42], kind[0] + kind[2]);
  const [cover, needle, weight] = V2_ZONE_FOREST[Math.min(10, Math.max(0, zone - 1))],
    firs = 0.3 + (needle - 0.3) * weight,
    lift = [1.22, 1.36, 1.1].map(v => v + (1 - v) * firs);
  return { sheet: canopy, tint: canopy.map(v => 1 + RESOLVED_SHARE * (v - 1)), needle: canopy.map((v, i) => 1 + RESOLVED_SHARE * (v * lift[i] - 1)), floor: toward(open, litter, 0.65 * (1 - 0.6 * dry)).map((v, i) => [1.35, 1.29, 1.22][i] * v), open: [...open, 0.5 * (1 - cover)] };
}
/** The season uniforms of the last inputs drawn: the season is a draw input only (terrain3dTrees.ts treeSeasonUniforms). */
let seasonHeld: { key: string; season: TreeSeason & { wood: WoodLook } } | undefined;
function seasonOf(inputs: Omit<TreeInputs, 'height'>): TreeSeason & { wood: WoodLook } {
  const key = JSON.stringify([inputs.season, inputs.renderV2, inputs.climateZone, inputs.calendar, inputs.crownSnow, inputs.climate.temperature, inputs.climate.precipitation]);
  if (seasonHeld?.key !== key) seasonHeld = { key, season: { ...treeSeasonUniforms(inputs), wood: woodLook(inputs) } };
  return seasonHeld.season;
}
/** The analytic crowns, the atlas, and the atlas' sheets alone. */
type Model = 'stylised' | 'atlas' | 'sheets';
const MODEL_SHADERS: Record<Model, [vertex: string, fragment: string]> = { stylised: [WORLD_TREE_VS, WORLD_TREE_FS], atlas: [PICTURED_TREE_VS, BILLBOARD_TREE_FS], sheets: [SHEET_TREE_VS, SHEET_TREE_FS] };
type Program = { program: WebGLProgram; u: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null> };
type TreeBuffers = { indices: WebGLBuffer; vertices: WebGLBuffer; charge?: Allocation };
// The illustrated woods share the modelled trees' stream and budgets. Their skeletons and
// their distant profiles read the same instance and brush atlas (drawSprites).
const SPRITE_UNIFORMS = [
  'uProjection',
  'uBlock',
  'uRelief',
  'uFacing',
  'eye',
  'fogDistance',
  'uMasks',
  'uFocal',
  'uInk',
  'uPaper',
  'uCrownTints[0]',
  'uWood',
  'uSeason',
  'uTownSeason',
  'uFall[0]',
  'uSpring',
  'uSnow[0]',
  'uSnowTop',
  'uSnowColor',
  'uNight',
  'uTreeFade',
  'uCanopy',
  'uSheet',
  'uShadow',
  'uShadowInk',
] as const;
type Sprites = { program: WebGLProgram; u: Record<(typeof SPRITE_UNIFORMS)[number], WebGLUniformLocation | null>; atlases: Map<TreeAtlas, WebGLTexture>; charges: (Allocation | undefined)[] };
/** Stale empty blocks remembered at most (their metadata only), beyond what a view can want. */
const EMPTY_SLOTS_KEPT = 2 * TREE_MAX_BLOCKS;
/** Over a budget, reclaim down to this share of it: one ordering then serves the next uploads instead of one per block. */
const LOW_WATER = 0.875;
const MIB = 1024 * 1024;
/** CPU bytes both caches keep, in validation samples (TreeSamples) and in copies for the near trees (Slot.data), apart from the GPU instance budget: twice its scale
 * (a dense block records about 2.5 times its instance bytes), 32 MiB at the default range, never past 256 MiB. */
export const treeSampleBudget = (metres: number): number => Math.min(256 * MIB, 2 * treeMemoryBudget(metres));
const sampleBytesOf = (samples: TreeSamples | undefined): number => (samples ? samples.water.byteLength + samples.height.byteLength + (samples.slope?.byteLength ?? 0) : 0);
const BRANCH_LEVEL = TREE_MESHES.length;
const FOREST_LEVEL = BRANCH_LEVEL + 3;
const PROFILE_LEVEL = FOREST_LEVEL + FOREST_MESHES.length;
const meshes = [...TREE_MESHES, bareTreeMesh, bareMiddleMesh, bareDistantMesh, ...FOREST_MESHES, ...TREE_PROFILES];
const MESH_VERTICES = Float32Array.from(meshes.flatMap(mesh => mesh.vertices));
const INDICES = Uint16Array.from(
  meshes.flatMap((mesh, i) => {
    const first = meshes.slice(0, i).reduce((n, earlier) => n + earlier.vertices.length / 4, 0);
    return mesh.indices.map(index => first + index);
  }),
);
const INDEX_OFFSETS = meshes.map((_, i) => meshes.slice(0, i).reduce((n, mesh) => n + mesh.indices.length * Uint16Array.BYTES_PER_ELEMENT, 0));
const TRIANGLES = meshes.map(mesh => mesh.indices.length / 3);
const NEAR_LEVEL = FOREST_LEVEL + FOREST_NEAR;
/** A block gets its copy back this far (m) before its trees can be near, and keeps it for twice as long. */
const COPY_SPARE = TREES_BLOCK;
/** Triangles the near trees of a view may take: High keeps its two dozen nearest. */
const NEAR_TRIANGLES = { high: 15000, extra: 60000, ultra: 360000 };

/** Pictures turned to the eye, and the crowns modelled in both styles (firs). */
const KIND_PICTURE = 1,
  KIND_SOLID = 2;
const kindOf = (form: number, flags: number): number => (form === 1 && speciesOf(flags) === 0 ? KIND_SOLID : KIND_PICTURE);

/** Largest share of an established prefix that changes per frame, including the last frames after the camera stops. */
const THIN_STEP = 0.05;
/** Blocks this far (m) outside the frustum are built at rest after the visible ones, so that a pan finds them ready. */
const PREFETCH_M = 1.5 * TREES_BLOCK;
/** While blocks keep arriving, the frames that show them are asked no closer than this. */
const REDRAW_EVERY_MS = 100;

/** Horizontal distance from a point to the block whose north-west corner is (minX, minY). */
const gapSquared = (minX: number, minY: number, x: number, y: number): number => Math.max(minX - x, 0, x - minX - TREES_BLOCK) ** 2 + Math.max(minY - y, 0, y - minY - TREES_BLOCK) ** 2;

/** Farthest point of a rectangle from a disc centre. Convexity makes the four corners sufficient. */
const farthestSquared = (x0: number, y0: number, x1: number, y1: number, x: number, y: number): number => Math.max((x0 - x) ** 2, (x1 - x) ** 2) + Math.max((y0 - y) ** 2, (y1 - y) ** 2);
/** Nearest point of a rectangle to a disc centre. */
const nearestSquared = (x0: number, y0: number, x1: number, y1: number, x: number, y: number): number => Math.max(x0 - x, 0, x - x1) ** 2 + Math.max(y0 - y, 0, y - y1) ** 2;

interface Slot {
  content: string;
  checked: number;
  /** The footprints its trees keep off (TreeBuildings.blockKey). */
  town: number;
  /** The callback queries that validate the block against a new publication. Reclaimed over the sample budget: the block
   * then rebuilds at the next publication instead of revalidating, and draws meanwhile as it is. */
  samples?: TreeSamples;
  drawn?: number;
  range?: { view: number; all: number; solid: number; close: number; detail: number };
  /** Projected LOD measure at the last change outside the dead band. */
  lodPixels?: number;
  /** Number of true trees, excluding the grass suffix, and their mean height weighted by crown area: the size of the crowns
   * that make the stand. Judged by its smallest shrub, one hedge kept a whole block's flat crowns under its standing trees. */
  trees: number;
  /** First roots in the stable stream: dominant crowns of its occupied cells. */
  canopy: number;
  standHeight: number;
  inView: boolean;
  /** The view revision `inView` was measured at (locateStand). */
  located?: number;
  fullSize: boolean;
  /** At least the tallest tree can clear the shader's subpixel cutoff at this pose. */
  projects: boolean;
  sizeBoost: number;
  fullRange: boolean;
  /** Prefix counts of the roots that may stand bare (TREE_LEAFLESS), packed after the others: in a leafless season they
   * draw the branch meshes, otherwise the leafy ones. */
  barePrefix?: Uint32Array;
  /** frame.now when the block was installed over no drawn trees (its fade-in), -Infinity when it replaced drawn ones. */
  installed: number;
  vao?: WebGLVertexArrayObject;
  /** The same bindings from the first root that may stand bare on: a leafless season draws both parts of every block. */
  bareVao?: WebGLVertexArrayObject;
  bareFirst?: number;
  buffer?: WebGLBuffer;
  /** Its instances in buffer order, which the near trees are gathered from (treesNear.ts): kept in the realistic style alone. Over the
   * sample budget the blocks out of reach lose theirs, and are made again from their cached roots before they come near. */
  data?: Float32Array;
  /** What its trees are drawn from (KIND_*), together. */
  kinds: number;
  /** The ledger's charge of `buffer` (render/gpu/allocation.ts). */
  charge?: Allocation;
  count: number;
  /** GPU bytes of `buffer`; the CPU-side bare prefix is metadata of that same resident block. */
  bytes: number;
  used: number;
  /** Ground height range of its trees (m, before exaggeration) and its tallest tree. */
  low: number;
  high: number;
  top: number;
  /** Ground under the block centre, used by the streamer's coarse visibility test. */
  centreHeight: number;
  centreRevision: number;

  /** Base instance currently bound in the VAO. */
  first: number;
  radius: number;
}
interface Building {
  key: number;
  content: string;
  steps: Generator<void, TreeBlock>;
  block?: TreeBlock;
}
interface Candidate {
  key: number;
  distance2: number;
  depth: number;
  pixels: number;
  weight: number;
  demand: number;
  collective: boolean;
  tufts: boolean;
}

// Paper grass follows the tree instances in the buffer. Do not spend the stand's quota on
// tufts which the vertex shader rejects beyond their own much shorter range.
const prefixDemand = (slot: Slot, collective: boolean, tufts: boolean): number => (collective ? slot.canopy : tufts ? slot.count : slot.trees);

// Reserve the leafy cost even in winter. Both silhouettes then fit when a season change restores the leaves.
const SOLID_UPGRADE = TRIANGLES[1] - TRIANGLES[2];
const CLOSE_UPGRADE = TRIANGLES[0] - TRIANGLES[1];
/** Share of their height the trees keep where the relief is flat (FrameCamera.rise 0): a crown of no height has no surface to shade and drew as a dark
 * box. Low enough not to lean, high enough for one crown to pass over the next. */
const LEAST_STAND = 0.05;
/** The compositor changes over this much (of the tree distance) before the trees may stand (TreeCoverage.opacity). */
const PLAN_REACH = 1.25;

export function createWorldTreesLayer(gl: WebGL2RenderingContext, options: WorldTreesOptions): WorldTreesLayer {
  let drawFailure: ReturnType<typeof volumeFailure> | undefined;
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, instances: 0, bytes: 0 };
  const diagnostics = layerDiagnosticsEnabled() ? new TreeDiagnostics(stats) : undefined;
  const volume = new ViewVolume();
  const forest = new ForestAtlas();
  const sprays = new SprayTable(),
    near = new NearTrees(gl);
  let nearStale = false;
  /** The style gathers near trees: its blocks keep a copy of their instances. */
  let copies = false;
  const nearPlace = { eye: [0, 0, 0] as [number, number, number], relief: 0, focal: 0, standing: false };
  const forestWanted = (frame: LiveFrame) => frame.quality === 'full' && (options.treeModel ? options.treeModel() === 'realistic' : options.detail?.() === 'crafted');
  const coverage = new TreeCoverage(),
    standUp = new TreeRise(),
    shadows = new TreeShadows(gl);
  const meshSlots = new Map<number, Slot>(),
    spriteSlots = new Map<number, Slot>();
  let slots = meshSlots;
  let biome = '',
    spriteStand = '';
  // Plan scratch, reused by every pose: candidate and prefetch records come from pools.
  const candidates: Candidate[] = [],
    candidatePool: Candidate[] = [],
    byDepth: Candidate[] = [],
    quotas: Candidate[] = [];
  let cursor = 0;
  /** The visible stream and the lower-priority ring just beyond the frustum and range. The ring is ordered only once the
   * visible stream is done with (orderPrefetch): a moving camera replans long before it gets there. */
  const wanted = new Set<number>(),
    residentRing: Slot[] = [],
    prefetch: { key: number; distance2: number }[] = [],
    prefetchPool: { key: number; distance2: number }[] = [];
  let prefetchCursor = 0,
    prefetchOrdered = true;
  /** The detail tier of the building level, and the frame-time factor within its bounds. */
  let tierName: RoofMode | undefined,
    tier = TREE_TIERS.v2,
    detail = new DetailBudget(tier.floor, tier.max, 1);
  /** The plan the coverage answers for: its disc centres, and whether the flat crowns may leave under drawn trees. */
  let coverageRevision = 0,
    crownsAway = false,
    groundAway = false;
  /** The crown mode is established: since groundAway last turned on, its view once stood whole (`standsWhole`). From then
   * on a block merely on its way (wanted and not built yet, or fading in) no longer hands its square back to the flat
   * crowns (coverageFor): a zoom-out or a pan that brings new blocks into view keeps the stand wash under them until they
   * stand. The first handover still waits for whole trees; a biome change, a new terrain or leaving the mode ends it. */
  let established = false;
  /** The plan's disc centres, and the camera height and rise its frustum test of a block uses (coverage: whether a block
   * without drawn trees can show at all). */
  const planned = { tx: 0, ty: 0, tz: 0, rise: 1, gx: 0, gy: 0, eye: false };
  // Counts are nested prefixes of one stable order: close trees, all solid trees, then all visible trees.
  const visible: Slot[] = [],
    visibleKey = new Float64Array(TREE_MAX_BLOCKS),
    visibleDemand = new Int32Array(TREE_MAX_BLOCKS),
    visibleAll = new Int32Array(TREE_MAX_BLOCKS),
    visibleHeld = new Int32Array(TREE_MAX_BLOCKS),
    visibleSolid = new Int32Array(TREE_MAX_BLOCKS),
    visibleCards = new Int32Array(TREE_MAX_BLOCKS),
    visibleClose = new Int32Array(TREE_MAX_BLOCKS),
    /** Blocks whose near trees were gathered at the last selection: they alone leave them out. */
    lentAtSelection = new Uint8Array(TREE_MAX_BLOCKS);
  let viewRevision = 0;
  let lastPose: readonly number[] = [],
    plannedRelief = -1,
    /** How near the view is to standing trees (TreeCoverage.opacity): blocks are streamed from the first percent on. */
    approach = 0,
    opacity = 0,
    prepared = false,
    wasStanding = false,
    wasSheets = false,
    wasBudget = 0;
  let quota = 0,
    silhouetteLimit = 0,
    profileSaving = 0,
    provisionalQuota = false,
    shadowReserve = 0,
    shadowTriangles = 0,
    reliefPixels = 0,
    canopyFar = 0,
    canopy = 0,
    individual = 1;
  let coverageChangedAfterDraw = false;
  /** The view is tilted enough for the sheet's grass to stand. */
  let blades = false;
  let coverageAt = -Infinity;
  let visibleCount = 0;
  /** Some blocks are still on their way to their share of the tree budget. */
  let thinning = false;
  let tick = 0,
    bytes = 0,
    sampleBytes = 0,
    presentationPending = false;
  /** The tick whose stale blocks were all reclaimed: until the next tick, no other block can go. */
  let gpuReclaimed = -1;
  type Reclaim = { cache: Map<number, Slot>; key: number; slot: Slot; used: number };
  const stale: Reclaim[] = [];
  let orderedAt = -1;
  let program: Program | undefined;
  /** Per-model programs share the uploaded meshes and roots. */
  const linking = new Map<Model, WebGLProgram>();
  const programs = new Map<Model, Program>();
  let buffers: TreeBuffers | undefined;
  let sprites: Sprites | undefined, spriteLinking: WebGLProgram | undefined;
  /** The program of the current source: sprites for the Painted map, the modelled meshes otherwise. */
  const drawable = (): boolean => (source?.painted ? !!sprites?.atlases.has(source.painted.atlas) : !!program);
  /** "Always 3D trees", for the looks that model them. */
  const always = (): boolean => !!options.locked?.() && !!source && !source.painted;
  // Near Satellite plans use the same roots and horizontal projections as the orbit.
  // Printed maps retain their own stamps. Only the V2 compositor exposes a model selector.
  const projectedPlan = (trees = source): boolean => !!options.treeModel && !!trees && !trees.painted;
  // Satellite billboards already supply their overhead images to the ground
  // and town passes. Switching to a posed camera on zoom alone replaces both
  // tile pyramids and starts a second forest (including its 600 ms rise).
  const atlasPlan = (): boolean => options.treeModel?.() === 'realistic' && !options.locked?.();
  const overheadAtlas = (frame: LiveFrame): boolean => !frame.camera.free && frame.camera.pitch === 0 && options.treeModel?.() === 'realistic' && projectedPlan();
  const flatAtlas = (frame: LiveFrame): boolean => overheadAtlas(frame) && !options.locked?.();
  // A free eye can look straight down through a canopy. It never switches to a flat map.
  const allPitches = (frame: LiveFrame): boolean => always() || (projectedPlan() && !flatAtlas(frame)) || (frame.camera.free && !source?.painted);
  /** Pitch at or below which this look's trees stay flat. */
  const planAngle = (frame: LiveFrame): number => (allPitches(frame) ? -Infinity : TREE_PLAN_ANGLE);
  let source: Omit<TreeInputs, 'height'> | undefined,
    sourceKey = '',
    heights: TerrainHeights | undefined,
    shape: GroundShape | undefined,
    inputs: TreeInputs | undefined;
  let building: Building | undefined;
  /** The blocks of the physical looks are made by workers. The page makes them itself where there is no Worker (tests) or theirs
   * failed, and for the brushed woods, whose placement does not travel (rootSource.ts): `workerSource` is then undefined. */
  const workers = typeof Worker === 'undefined' ? undefined : new RootWorkers();
  let workerSource: TreeRootSource | undefined;
  /** Blocks asked of the workers for this publication, in the order asked. A new publication forgets them: their answers are dropped. */
  const flights = new Map<number, { content: string; job: RootJob }>();
  let scene: Building3dScene | undefined, buildings: TreeBuildings | undefined, yards: TreeYards | undefined;
  let revision = 0,
    reliefRevision = 0,
    content: TreeContent | undefined;
  const centres = new BlockHeights(TREES_BLOCK, 128);
  let terrainSource: object | undefined;
  let distance = NaN,
    limits: TreeLimits = treeLimits(600);
  let submitted = false;
  const noteSubmission = (): void => {
    submitted = true;
  };

  const forgetSamples = (slot: Slot): void => {
    sampleBytes -= sampleBytesOf(slot.samples);
    slot.samples = undefined;
  };
  const forgetCopy = (slot: Slot): void => {
    sampleBytes -= slot.data?.byteLength ?? 0;
    slot.data = undefined;
  };
  /** Its trees are about to be near, and it has no copy to gather them from. */
  const wantsCopy = (key: number, slot: Slot | undefined): boolean => copies && nearPlace.standing && !!slot?.bytes && !slot.data && NearTrees.reaches(slot, key, nearPlace, COPY_SPARE);
  const drop = (slot: Slot): void => {
    coverageRevision++;
    if (slot.buffer) gl.deleteBuffer(slot.buffer);
    if (slot.vao) gl.deleteVertexArray(slot.vao);
    if (slot.bareVao) gl.deleteVertexArray(slot.bareVao);
    slot.charge?.release();
    bytes -= slot.bytes;
    forgetSamples(slot);
    forgetCopy(slot);
  };
  const dropAll = (): void => {
    established = false;
    for (const cache of [meshSlots, spriteSlots]) {
      for (const slot of cache.values()) drop(slot);
      cache.clear();
    }
    building = undefined;
    flights.clear();
    residentRing.length = stale.length = 0;
    cursor = visibleCount = 0;
    visible.length = 0;
    presentationPending = false;
    prepared = false;
  };

  /** A new publication checks local content in work slices. Installed blocks remain visible until replaced, except those
   * whose footprints changed: their trees would stand on the new town until a slice reaches them. */
  const sync = (): void => {
    const next = options.inputs(),
      nextHeights = options.terrain(),
      nextShape = nextHeights?.shape,
      nextScene = options.buildings?.(),
      nextYards = next && options.yardTrees?.(),
      nextSource = options.terrainSource?.();
    if (nextSource !== terrainSource) {
      dropAll();
      terrainSource = nextSource;
    }
    // Sprites and meshes have different placements and bindings. Retain the inactive look within the same budget.
    const nextSlots = next ? (next.painted ? spriteSlots : meshSlots) : slots;
    if (nextSlots !== slots) {
      slots = nextSlots;
      biome = '';
      established = false;
      plannedRelief = -1;
    }
    const key = next ? treeInputsKey(next) : '';
    // A brush stroke invalidates temporary samples. Installed stands
    // retain their seat until the edited ground is published.
    centres.sync(nextHeights);
    const reliefChanged = nextHeights !== heights || nextShape !== shape;
    if (next === source && key === sourceKey && !reliefChanged && nextScene === scene && nextYards === yards) return;
    if (next) {
      const nextBiome = treeBiomeKey(next);
      // A new biome changes every tree of the cache: its stands go at once. Kept as a bridge until each block was rebuilt,
      // the old species stood for seconds over a ground already showing the new biome's flat crowns (they never covered
      // it: a stale block does not). The ground's crowns stand in until each new block is built and has faded in over them.
      // The sprite cache is shared by the brushed woods, the parchment and the engraving. Never
      // draw its old roots through another atlas or at a different stamp density during streaming.
      if ((biome && nextBiome !== biome) || (next.painted && spriteStand !== next.painted.standKey)) {
        for (const slot of slots.values()) drop(slot);
        slots.clear();
        established = false;
      }
      if (next.painted) spriteStand = next.painted.standKey;
      biome = nextBiome;
    }
    building = undefined;
    flights.clear();
    workerSource = undefined;
    content = undefined;
    cursor = prefetchCursor = 0;
    prepared = false;
    revision++;
    plannedRelief = -1;
    coverageRevision++;
    if (reliefChanged) reliefRevision++;
    source = next;
    sourceKey = key;
    heights = nextHeights;
    shape = nextShape;
    scene = nextScene;
    yards = nextYards;
    buildings = treeBuildings(scene);
    options.invalidate();
    if (!next || !nextHeights) {
      inputs = undefined;
      return;
    }
    // Instance heights are stored in metres. Capture the shaped ground published for this build.
    inputs = seatedTrees(next, nextHeights, nextShape);
    if (workers && !workers.failed) workerSource = treeRootSource(next, nextHeights, nextShape);
  };

  /** The GPU tests the fine size and radius of each root. Changes of view never repack a resident block. */
  function writeInstances(slot: Slot, ordered: Float32Array, bareFirst?: number): void {
    const vao = gl.createVertexArray(),
      buffer = gl.createBuffer(),
      bareVao = bareFirst === undefined ? null : gl.createVertexArray();
    try {
      if (!vao || !buffer) throw new Error('World trees: no vertex array or buffer for a block');
      submitted = true;
      for (const target of [vao, bareVao]) {
        if (!target) continue;
        gl.bindVertexArray(target);
        if (buffers && !source?.painted) {
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.indices);
          gl.bindBuffer(gl.ARRAY_BUFFER, buffers.vertices);
          gl.enableVertexAttribArray(3);
          gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        if (target === vao) gl.bufferData(gl.ARRAY_BUFFER, ordered, gl.STATIC_DRAW);
        for (let i = 0; i < 3; i++) {
          gl.enableVertexAttribArray(i);
          gl.vertexAttribPointer(i, 4, gl.FLOAT, false, TREE_STRIDE * 4, i * 16 + (target === vao ? 0 : bareFirst! * TREE_STRIDE * 4));
          gl.vertexAttribDivisor(i, 1);
        }
      }
      slot.vao = vao;
      if (bareVao) {
        slot.bareVao = bareVao;
        slot.bareFirst = bareFirst;
      }
      slot.buffer = buffer;
    } finally {
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      if (!slot.buffer) {
        if (vao) gl.deleteVertexArray(vao);
        if (bareVao) gl.deleteVertexArray(bareVao);
        if (buffer) gl.deleteBuffer(buffer);
      }
    }
  }

  /** Bound the uploaded roots and their largest possible silhouette, including a billboard pulled towards
   * the eye. Use the same test on the first upload and on a replan so publication alone changes no draws. */
  function locateStand(slot: Slot, minX: number, minY: number, frame: LiveFrame, retain = crownsAway && slot.drawn === tick): void {
    const camera = frame.camera,
      rise = camera.rise,
      [tx, ty, tz] = camera.target,
      [gx, gy] = camera.eye;
    const zScale = heights!.exaggeration * rise;
    const z = (slot.low + slot.high) * 0.5 * zScale - tz;
    const x = minX + TREES_BLOCK / 2 - tx,
      y = minY + TREES_BLOCK / 2 - ty;
    const rootRadius = Math.hypot(TREES_BLOCK * 0.71, (slot.high - slot.low) * 0.5 * zScale);
    // A billboard's side is the instance's times its specimen's size correction (vegetationAtlas.ts billboardScale).
    const reach = source?.painted ? 2 * VEGETATION_BILLBOARD_SCALE.max * slot.top : 1.5 * slot.radius + slot.top * rise;
    slot.inView = volume.sees(x, y, z, rootRadius + reach);
    slot.located = viewRevision;
    // A stand that has already replaced the flat crowns holds its ownership across a small size or range reversal.
    // The full-block draw uses those same flags, so holding coverage keeps the upright trees opaque at the boundary.
    const depth = volume.depth(x, y, z);
    const pixels = (slot.standHeight * (source?.painted ? VEGETATION_BILLBOARD_SCALE.min : 1) * reliefPixels) / Math.max(0.5, depth + rootRadius);
    slot.projects = slot.top * (source?.painted ? VEGETATION_BILLBOARD_SCALE.max : 1) * reliefPixels > TREE_LEAST_PIXELS * Math.max(0.5, depth - rootRadius);
    slot.fullSize = pixels >= TREE_FULL_PIXELS * (retain && slot.fullSize ? TREE_HOLD_SIZE : 1);
    slot.sizeBoost = smoothstep(0.5 * TREE_FULL_PIXELS, TREE_HOLD_SIZE * TREE_FULL_PIXELS, pixels);
    const fullReach = limits.near + (retain && slot.fullRange ? TREE_HOLD_RANGE * (limits.far - limits.near) : 0);
    slot.fullRange = Math.min(farthestSquared(minX, minY, minX + TREES_BLOCK, minY + TREES_BLOCK, tx, ty), farthestSquared(minX, minY, minX + TREES_BLOCK, minY + TREES_BLOCK, gx, gy)) <= fullReach ** 2;
  }

  const canopyScratch = new CanopyScratch();
  const upload = (key: number, block: TreeBlock, signature: string, frame: LiveFrame): boolean => {
    const previous = slots.get(key);
    const bx = key % 65536,
      by = Math.floor(key / 65536),
      grouped = treeCanopy(block.data, inputs!, bx * TREES_BLOCK, by * TREES_BLOCK, canopyScratch),
      data = grouped.data,
      count = block.count,
      centreHeight = centres.at(bx, by),
      slot: Slot = {
        content: signature,
        checked: revision,
        town: buildings?.blockKey(bx, by) ?? 0,
        samples: block.samples,
        count,
        bytes: data.byteLength,
        used: tick,
        low: Infinity,
        high: -Infinity,
        top: 0,
        centreHeight,
        centreRevision: reliefRevision,
        radius: 0,
        trees: 0,
        canopy: grouped.count,
        kinds: 0,
        standHeight: 0,
        inView: false,
        fullSize: false,
        projects: false,
        sizeBoost: 0,
        fullRange: false,
        first: 0,
        installed: previous?.drawn !== undefined ? previous.installed : (frame.now ?? performance.now()),
      };
    let bare = 0,
      crownArea = 0;
    for (let i = 0; i < count * TREE_STRIDE; i += TREE_STRIDE) {
      if (!source?.painted && data[i + 11] & TREE_LEAFLESS) bare++;
      if (data[i + 7] >= 0) {
        slot.trees++;
        const area = data[i + 3] ** 2;
        crownArea += area;
        slot.standHeight += (data[i + 4] - slot.standHeight) * (crownArea && area / crownArea);
      }
      slot.low = Math.min(slot.low, data[i + 2]);
      slot.high = Math.max(slot.high, data[i + 2]);
      slot.top = Math.max(slot.top, data[i + 4]);
      slot.radius = Math.max(slot.radius, data[i + 3]);
    }
    if (count) {
      let ordered = data;
      if (bare === count) {
        // A purely deciduous block already has the right order for every
        // season. Its winter range starts at zero, on the ordinary VAO.
        const prefix = (slot.barePrefix = new Uint32Array(count + 1));
        for (let i = 1; i <= count; i++) prefix[i] = i;
      } else if (bare) {
        const prefix = (slot.barePrefix = new Uint32Array(count + 1));
        ordered = new Float32Array(data.length);
        let leafAt = 0,
          bareAt = count - bare;
        for (let root = 0; root < count; root++) {
          const start = root * TREE_STRIDE,
            leafless = !!(data[start + 11] & TREE_LEAFLESS);
          prefix[root + 1] = prefix[root] + Number(leafless);
          const dest = (leafless ? bareAt++ : leafAt++) * TREE_STRIDE;
          for (let k = 0; k < TREE_STRIDE; k++) ordered[dest + k] = data[start + k];
        }
      }
      writeInstances(slot, ordered, bare && bare < count ? count - bare : undefined);
      if (!source?.painted) {
        if (copies) slot.data = ordered;
        for (let i = 0; i < ordered.length; i += TREE_STRIDE) slot.kinds |= kindOf(ordered[i + 6], Math.floor(ordered[i + 11] + 0.5));
      }
      slot.charge = gpuContext(gl).ledger.charge({ owner: 'trees:blocks', bytes: slot.bytes, priority: 'required' });
      // A block rebuilt in place (a publication it failed to revalidate) keeps the size and range hysteresis of the stand
      // it replaces: judged afresh at the strict thresholds, a stand holding the crowns near the boundary handed them back.
      const replaced = previous?.drawn === tick ? previous : undefined;
      if (replaced) {
        slot.fullSize = replaced.fullSize;
        slot.fullRange = replaced.fullRange;
      }
      locateStand(slot, bx * TREES_BLOCK, by * TREES_BLOCK, frame, crownsAway && !!replaced);
      bytes += slot.bytes;
    }
    if (previous) drop(previous);
    sampleBytes += sampleBytesOf(slot.samples) + (slot.data?.byteLength ?? 0);
    slots.set(key, slot);
    coverageRevision++;
    if (previous && count !== previous.count) plannedRelief = -1;
    const changed = wanted.has(key) && (provisionalQuota || !!count || !!previous?.range?.all);
    if (changed) prepared = false;
    return changed;
  };

  /** Over budget: the blocks drawn least recently go, never one of the last frame, down to the low-water mark. */
  const evict = (deadline: number): boolean => {
    // Empty blocks hold no GPU storage, only their metadata: beyond a bound the stale ones are forgotten too.
    for (const cache of [meshSlots, spriteSlots])
      if (cache.size > EMPTY_SLOTS_KEPT)
        for (const [key, slot] of cache)
          if (!slot.bytes && slot.used < tick) {
            forgetSamples(slot);
            cache.delete(key);
            if (cache.size <= EMPTY_SLOTS_KEPT) break;
          }
    reclaimSamples();
    const budget = options.budgetBytes ?? treeMemoryBudget(distance);
    if (bytes <= budget || gpuReclaimed === tick) {
      stale.length = 0;
      return false;
    }
    // A sort alone can exceed the remaining time. Keep that order across
    // slices, but never reclaim a block since replaced or brought back into view.
    if (!stale.length) {
      orderedAt = tick;
      for (const cache of [meshSlots, spriteSlots]) {
        for (const [key, slot] of cache) {
          if (slot.bytes && slot.used < tick) stale.push({ cache, key, slot, used: slot.used });
        }
      }
      stale.sort((a, b) => b.used - a.used);
    }
    const target = budget * LOW_WATER;
    while (stale.length && bytes > target) {
      if (performance.now() >= deadline) return true;
      const { cache, key, slot, used } = stale.pop()!;
      if (cache.get(key) !== slot || slot.used !== used) continue;
      drop(slot);
      cache.delete(key);
    }
    stale.length = 0;
    if (bytes > target) {
      if (orderedAt !== tick) return bytes > budget;
      gpuReclaimed = tick;
    }
    return false;
  };
  /** Over the CPU sample budget (both caches), the copies of the blocks out of reach go, then the samples of the blocks used least recently go first, the last frame's
   * last. Such a block keeps drawing; at the next publication it is rebuilt, never revalidated. A stale empty block keeps
   * nothing else worth its entry and is forgotten. */
  const reclaimSamples = (): void => {
    const budget = options.sampleBudgetBytes ?? treeSampleBudget(distance);
    if (sampleBytes <= budget) return;
    const target = budget * LOW_WATER;
    for (const [key, slot] of meshSlots) {
      if (sampleBytes <= target) return;
      if (slot.data && !NearTrees.reaches(slot, key, nearPlace, 2 * COPY_SPARE)) forgetCopy(slot);
    }
    const held: Reclaim[] = [];
    for (const cache of [meshSlots, spriteSlots]) {
      for (const [key, slot] of cache) if (slot.samples) held.push({ cache, key, slot, used: slot.used });
    }
    held.sort((a, b) => a.used - b.used);
    for (const { cache, key, slot } of held) {
      if (sampleBytes <= target) return;
      forgetSamples(slot);
      if (!slot.bytes && slot.used < tick) cache.delete(key);
    }
  };

  function uploadMeshes(): TreeBuffers {
    const indices = gl.createBuffer()!,
      vertices = gl.createBuffer()!;
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    submitted = true;
    gl.bufferData(gl.ARRAY_BUFFER, MESH_VERTICES, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, INDICES, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    const charge = gpuContext(gl).ledger.charge({ owner: 'trees:meshes', bytes: MESH_VERTICES.byteLength + INDICES.byteLength, priority: 'required' });
    return { indices, vertices, charge };
  }

  // Both renderers use the same VAOs. Keep drawing the previous program while
  // switching and never block root uploads on fragment shader compilation.
  const linkModel = (model: Model): Program | undefined => {
    const ready = programs.get(model);
    if (ready) return ready;
    buffers ??= uploadMeshes();
    let next = linking.get(model);
    if (!next) linking.set(model, (next = startVolumeProgram(gl, ...MODEL_SHADERS[model], noteSubmission)));
    if (!volumeProgramLinked(gl, next, 'World trees')) return undefined;
    const linked = { program: next, u: uniformsOf(gl, next, UNIFORMS) };
    programs.set(model, linked);
    linking.delete(model);
    prepared = false;
    options.invalidate();
    return linked;
  };
  const link = (atlas: boolean): boolean => {
    if (source?.painted) return linkSprites(source.painted.atlas);
    const ready = linkModel(atlas ? 'atlas' : 'stylised');
    if (!ready) return false;
    if (ready !== program) {
      program = ready;
      prepared = false;
      coverageRevision++;
      options.invalidate();
    }
    return !atlas || !!linkModel('sheets');
  };
  /** The billboard pictures asked for: undefined while they load, an error when they could not. */
  const spriteArt = new Map<TreeAtlas, Awaited<ReturnType<typeof loadVegetationSprites>> | Error | undefined>();
  /** The painted profiles carry their own prefiltered levels, with bark coverage and colour metadata. */
  const linkSprites = (kind: TreeAtlas): boolean => {
    if (sprites?.atlases.has(kind)) return true;
    if (!sprites) spriteLinking ??= startVolumeProgram(gl, PAINTED_TREE_VS, PAINTED_TREE_FS, noteSubmission);
    if (!sprites && !volumeProgramLinked(gl, spriteLinking!, 'Billboard trees')) return false;
    const atlas = spriteArt.get(kind);
    if (atlas instanceof Error) throw atlas;
    if (!atlas) {
      if (!spriteArt.has(kind)) {
        spriteArt.set(kind, undefined);
        loadVegetationSprites(kind)
          .then(
            art => spriteArt.set(kind, art),
            error => spriteArt.set(kind, error instanceof Error ? error : new Error(String(error))),
          )
          .finally(options.invalidate);
      }
      return false;
    }
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, atlas.width, atlas.height);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, atlas.width, atlas.height, gl.RGBA, gl.UNSIGNED_BYTE, atlas.data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, null);
    submitted = true;
    sprites ??= { program: spriteLinking!, u: uniformsOf(gl, spriteLinking!, SPRITE_UNIFORMS), atlases: new Map(), charges: [] };
    sprites.atlases.set(kind, texture);
    sprites.charges.push(gpuContext(gl).ledger.charge({ owner: 'trees:atlas', format: 'RGBA8', width: atlas.width, height: atlas.height, priority: 'required' }));
    spriteLinking = undefined;
    prepared = false;
    coverageRevision++;
    options.invalidate();
    return true;
  };
  /** Blocks installed since the last frame asked for: a frame per slice drew millions of trees again for a few hundred new ones, and the preparation waited for each. */
  let redrawOwed = false,
    redrawnAt = -Infinity;
  const slice = (started: number, pending: boolean, redraw: boolean): boolean => {
    redrawOwed ||= redraw;
    if (redrawOwed && (!pending || started - redrawnAt >= REDRAW_EVERY_MS)) {
      redrawOwed = false;
      redrawnAt = started;
      options.invalidate();
    }
    diagnostics?.slice(started);
    return pending;
  };
  /** The next frame of a fade-in. While blocks still arrive one always fades: the slices ask for that frame, together with the new blocks (REDRAW_EVERY_MS). */
  const fadeOn = (): void => {
    if (cursor < candidates.length || building || flights.size) redrawOwed = true;
    else queueMicrotask(options.invalidate);
  };

  /** Installs `roots` when the caller has them, else makes them on this thread, step by step. */
  const build = (key: number, signature: string, roots?: RootBlock): Building => ({ key, content: signature, steps: treeBlockSteps(inputs!, key % 65536, Math.floor(key / 65536), buildings, yards, content, roots) });
  /** The first block asked that a worker has finished, its roots kept for the other readers of the family. */
  const landed = (): Building | undefined => {
    for (const [key, { content: signature, job }] of flights) {
      if (!job.block) continue;
      flights.delete(key);
      treeRoots.keep(inputs!, content!, key % 65536, Math.floor(key / 65536), job.block);
      diagnostics?.startBlock(job.ms);
      return build(key, signature, job.block);
    }
    return undefined;
  };
  /** Has a worker make this block. False when none takes it in this slice: its source is still being sent, or they have enough to do. */
  const ask = (source: TreeRootSource, key: number, signature: string, deadline: number, wide: boolean): boolean => {
    if (!workers!.publish(source, deadline)) return false;
    const bx = key % 65536,
      by = Math.floor(key / 65536),
      x = bx * TREES_BLOCK,
      y = by * TREES_BLOCK,
      farms = inputs!.farms && [...inputs!.farms.in(x, y, x + TREES_BLOCK, y + TREES_BLOCK)];
    const job = workers!.request(bx, by, farms, yards?.modelled(bx, by), wide);
    if (job) flights.set(key, { content: signature, job });
    return !!job;
  };

  /** The stream plan depends on the view and terrain. Installing a block only advances its cursor. */
  function plan(frame: LiveFrame, relief: TerrainHeights): void {
    const camera = frame.camera,
      overhead = camera.pitch <= planAngle(frame),
      [tx, ty, tz] = camera.target,
      [gx, gy, gz] = camera.eye,
      rise = camera.rise,
      focal = camera.focal / frame.dpr,
      closest = Math.max(camera.near, 0.5),
      detailMode = options.detail?.() ?? 'v2',
      nextTier = detailMode === 'crafted' ? 'v2' : detailMode;
    if (nextTier !== tierName) {
      tierName = nextTier;
      tier = TREE_TIERS[nextTier];
      detail = new DetailBudget(tier.floor, tier.max, 1);
    }
    const everyPitch = allPitches(frame),
      nextDistance = clampTreeDistance(options.distance()),
      sun = frame.sceneSun ?? frame.materialLight,
      shadowsOn = !source?.painted && tierName === 'v2' && frame.quality === 'full' && !options.night?.() && !!sun && sun.strength > 0 && sun.direction[2] > 0 && rise >= 0.55,
      compact = projectedPlan() && !seasonOf(source!).leafless,
      cardCost = compact ? TRIANGLES[PROFILE_LEVEL] : source?.painted ? ((options.paintedPalette?.() ?? source.painted.palette).shadow[3] > 0 ? 4 : 2) : TRIANGLES[2];
    const factor = detail.value;
    const pose = [
      factor,
      tier.budget,
      tier.solid,
      tier.close,
      ...camera.targetViewProjection,
      tx,
      ty,
      tz,
      gx,
      gy,
      gz,
      rise,
      focal,
      closest,
      camera.pitch,
      camera.distance,
      frame.cssW,
      frame.cssH,
      Number(Number.isFinite(frame.view.eye)),
      relief.exaggeration,
      Number(everyPitch),
      Number(shadowsOn),
      cardCost,
    ];
    const poseChanged = distance !== nextDistance || pose.some((v, i) => v !== lastPose[i]);
    if (plannedRelief === reliefRevision && !poseChanged) return;
    lastPose = pose;
    plannedRelief = reliefRevision;
    if (poseChanged) viewRevision++;
    nearPlace.eye = [gx, gy, gz];
    nearPlace.relief = relief.exaggeration * rise;
    nearPlace.focal = focal;
    nearPlace.standing = standingShare(camera.pitch) > 0.01;
    coverageRevision++;
    prepared = false;
    cursor = prefetchCursor = 0;
    candidates.length = byDepth.length = quotas.length = residentRing.length = prefetch.length = 0;
    prefetchOrdered = true;
    wanted.clear();
    let pooled = 0,
      prefetchPooled = 0,
      buildingPrefetched = false;
    const sameCentre = gx === tx && gy === ty;
    planned.tx = tx;
    planned.ty = ty;
    planned.tz = tz;
    planned.rise = rise;
    planned.gx = gx;
    planned.gy = gy;
    planned.eye = !overhead && !sameCentre;
    if (nextDistance !== distance) {
      distance = nextDistance;
      limits = treeLimits(distance);
    }
    // Tilt controls the rise of the whole stand. Applying it again to each tree's range shrank the
    // lower storey while the flat marks were leaving, creating a persistent thin band on the slope.
    const local = overhead ? 0 : coverage.opacity(frame, relief, distance, everyPitch),
      skyline = overhead ? 0 : coverage.canopy(frame);
    canopy = smoothstep(0, 0.5, skyline);
    canopyFar = distance + (canopyReach(distance) - distance) * canopy;
    // Let the lower crowns give way while the skyline is still whole. Outside the canopy band keep the
    // established overhead/free-camera transition and the user's always-standing setting.
    individual = source?.painted ? 1 - smoothstep(0.65, 1, canopy) * (1 - smoothstep(0, 0.45, local)) : 1 - smoothstep(0.45, 0.65, camera.pitch) * (1 - smoothstep(0, 0.65, local));
    approach = Math.max(local, skyline);
    // Trees still lying down keep their blocks although the view has left their range.
    const showing = approach > 0 || opacity > 0;
    if (!showing && !overhead && camera.distance > 1.6 * distance) return;
    volume.set(camera);
    // Trees standing at every pitch go by their crowns, as wide from above. So do the drawn ones, which lie on the map until then.
    reliefPixels = everyPitch || source?.painted ? focal : focal * rise * Math.abs(Math.sin(camera.pitch));
    // Warm a small stand around an overhead or approaching view before the first visible frame.
    const far = !showing ? Math.min(limits.far, TREES_BLOCK * 1.5) : canopyFar,
      far2 = far * far,
      streamFar = showing ? far + PREFETCH_M : far,
      streamFar2 = streamFar * streamFar,
      streamRadius = Math.hypot(TREES_BLOCK * 0.71 + 16, 80 * rise),
      last = Math.ceil(relief.width / TREES_BLOCK) - 1;
    // Enumerate the two independent discs in the block grid. A low camera can put kilometres between them.
    // Each row walks only the columns its chord of the disc can reach (one block of slack each side); the exact test stays.
    const disc = (atX: number, atY: number, atEye: boolean): void => {
      const bx0 = Math.max(0, Math.floor((atX - streamFar) / TREES_BLOCK)),
        bx1 = Math.min(last, Math.floor((atX + streamFar) / TREES_BLOCK)),
        by0 = Math.max(0, Math.floor((atY - streamFar) / TREES_BLOCK)),
        by1 = Math.min(last, Math.floor((atY + streamFar) / TREES_BLOCK));
      for (let by = by0; by <= by1; by++) {
        const rowGap = Math.max(by * TREES_BLOCK - atY, 0, atY - by * TREES_BLOCK - TREES_BLOCK) ** 2;
        if (rowGap > streamFar2) continue;
        const chord = Math.sqrt(streamFar2 - rowGap),
          rx0 = Math.max(bx0, Math.floor((atX - chord) / TREES_BLOCK) - 1),
          rx1 = Math.min(bx1, Math.floor((atX + chord) / TREES_BLOCK) + 1);
        for (let bx = rx0; bx <= rx1; bx++) {
          const minX = bx * TREES_BLOCK,
            minY = by * TREES_BLOCK;
          const gap = gapSquared(minX, minY, atX, atY);
          if (gap > streamFar2 || (atEye && gapSquared(minX, minY, tx, ty) <= streamFar2)) continue;
          const key = by * 65536 + bx,
            slot = slots.get(key),
            centreX = minX + TREES_BLOCK / 2,
            centreY = minY + TREES_BLOCK / 2,
            x = centreX - tx,
            y = centreY - ty,
            z = (slot?.centreRevision === reliefRevision ? slot.centreHeight : centres.at(bx, by)) * rise - tz;
          // The eye-only disc already excluded blocks nearer to the target.
          const gapToDisc = atEye || sameCentre ? gap : Math.min(gap, gapSquared(minX, minY, gx, gy));
          const depth = volume.depth(x, y, z);
          // Keep the ground's distant forest past the projected-size fade. Account
          // for every corner of the block so no individual can still be visible.
          const wide = !source?.painted && everyPitch && distance >= 2000;
          if (wide && TREE_SIZE_M * reliefPixels <= FOREST_MAP_PIXELS * (depth - streamRadius)) continue;
          if (slot?.count) locateStand(slot, minX, minY, frame);
          if (gapToDisc > far2 || (!slot?.inView && !volume.sees(x, y, z, streamRadius))) {
            if (showing && volume.sees(x, y, z, streamRadius + PREFETCH_M)) {
              // Keep a resident neighbour warm without sorting or queuing it again.
              if (slot?.checked === revision) {
                residentRing.push(slot);
                continue;
              }
              const ring = (prefetchPool[prefetchPooled++] ??= { key: 0, distance2: 0 });
              ring.key = key;
              ring.distance2 = x * x + y * y;
              prefetch.push(ring);
              if (key === building?.key) buildingPrefetched = true;
            }
            continue;
          }
          const ex = centreX - gx,
            ey = centreY - gy,
            candidate = (candidatePool[pooled++] ??= { key: 0, distance2: 0, depth: 0, pixels: 0, weight: 0, demand: 0, collective: false, tufts: true });
          candidate.key = key;
          candidate.distance2 = Math.min(x * x + y * y, ex * ex + ey * ey);
          candidate.depth = depth;
          candidate.pixels = (TREE_SIZE_M * focal) / Math.max(depth, closest);
          // Only omit lower roots once the entire block has faded to its
          // dominant crowns in both the tree and shadow shaders.
          const distant = wide && TREE_SIZE_M * reliefPixels <= CANOPY_PIXELS * (depth - streamRadius);
          candidate.collective = distant || !individual || gapToDisc > limits.far ** 2;
          candidate.tufts = source?.painted?.atlas !== 'paper' || gapToDisc <= TREE_GRASS_RANGE ** 2;
          // Keep the triangle budget centred on the foreground. The extension draws only the canopy prefix.
          const outer = smoothstep(limits.near, limits.far, Math.sqrt(gapToDisc));
          candidate.weight = treeWeight(candidate.pixels) * (1 - 0.72 * outer * individual * canopy);
          candidate.demand = slot?.checked === revision ? Math.max(0, prefixDemand(slot, candidate.collective, candidate.tufts) - 1) : Infinity;
          candidates.push(candidate);
        }
      }
    };
    disc(tx, ty, false);
    if (!overhead && !sameCentre) disc(gx, gy, true);
    // A low orbit sees the camera-side blocks first. The overhead prewarm still follows the target.
    const foregroundFirst = showing && camera.pitch >= Math.PI / 3;
    candidates.sort((a, b) => (foregroundFirst ? Math.max(closest, a.depth) - Math.max(closest, b.depth) : 0) || a.distance2 - b.distance2 || a.key - b.key);
    if (candidates.length > TREE_MAX_BLOCKS) candidates.length = TREE_MAX_BLOCKS;
    for (const candidate of candidates) {
      wanted.add(candidate.key);
      byDepth.push(candidate);
      quotas.push(candidate);
    }
    prefetchOrdered = prefetch.length < 2;
    byDepth.sort((a, b) => a.depth - b.depth || a.key - b.key);
    // Keep silhouettes in every visible block. A large projected crown gets more of the budget, with unused
    // shares from sparse blocks returned to the rest of the view.
    const baseShare = 1 - 0.25 * Math.max(1, factor * tier.budget) - (shadowsOn && individual > 0 ? 0.08 : 0);
    // Reserve a complete silhouette per root before budgeting volume. When space permits
    // we promote distant quads back to ordinary meshes, starting with the nearest block.
    profileSaving = compact ? TRIANGLES[2] - cardCost : 0;
    shadowReserve = shadowsOn && individual > 0 ? Math.ceil(treeTriangleBudget(distance) * 0.08) : 0;
    silhouetteLimit = Math.floor((treeTriangleBudget(distance) * baseShare) / cardCost);
    quota = treeQuota(quotas, silhouetteLimit - candidates.length);
    provisionalQuota = compact && Number.isFinite(quota) && quotas.some(block => !Number.isFinite(block.demand));
    // The block being built is kept while the new view still wants it: a pose change does not throw its work away.
    if (building && !wanted.has(building.key) && !buildingPrefetched) building = undefined;
  }

  /** The prefetch ring, nearest the target first, ordered when the visible stream first reaches it at this pose. */
  const orderPrefetch = (): void => {
    if (prefetchOrdered) return;
    prefetch.sort((a, b) => a.distance2 - b.distance2 || a.key - b.key);
    prefetchOrdered = true;
  };

  /** The view stands whole: every block it wants is built for this publication and every drawn one has faded in. */
  const standsWhole = (): boolean => {
    if (!visibleCount) return false;
    for (const { key } of candidates) if (slots.get(key)?.checked !== revision) return false;
    for (let i = 0; i < visibleCount; i++) if (visible[i].installed !== -Infinity) return false;
    return true;
  };

  /** Reuse the draw ranges until the view or its installed blocks change. */
  function prepare(frame: LiveFrame): void {
    const camera = frame.camera;
    const standing = volumesDrawn(camera) && options.shown();
    if (standing) sync();
    const relief = heights;
    if (standing && relief) {
      detail.note(frame.now, !!frame.moving);
      plan(frame, relief);
    }
    const shownBefore = opacity;
    // A rapid return overhead should never leave upright profiles over the fully painted plan for
    // the remainder of the timed fade: the drawn trees lie down at once, as the map draws the same crowns.
    const angular = flatAtlas(frame) || (source?.painted && camera.pitch <= planAngle(frame)) ? 0 : 1;
    const overhead = overheadAtlas(frame);
    opacity = standing && relief && inputs && angular ? standUp.at(approach, frame, overhead) * angular : standUp.reset(frame.now ?? performance.now());
    if (opacity !== shownBefore) prepared = false;
    // The last tree is down: the next plan is that of a view without trees.
    if (!opacity && shownBefore) plannedRelief = -1;
    // Checked on every query: the last fade ends in a draw (appearance), which leaves the prepared ranges as they are.
    if (groundAway && !established && standsWhole()) {
      established = true;
      coverageRevision++;
    }
    // Unknown blocks initially reserve full shares. Return unused shares once,
    // when the visible stream settles, without waiting for another camera move.
    // Existing prefixes can only grow, through the ordinary per-frame easing.
    if (provisionalQuota && standing && cursor >= candidates.length && !frame.moving && quotas.every(block => slots.get(block.key)?.checked === revision)) {
      provisionalQuota = false;
      for (const block of quotas) {
        const slot = slots.get(block.key)!;
        block.demand = slot.inView ? Math.max(0, prefixDemand(slot, block.collective, block.tufts) - 1) : 0;
      }
      const updated = treeQuota(quotas, silhouetteLimit - candidates.length);
      if (updated > quota) {
        quota = updated;
        for (const block of quotas) {
          const range = slots.get(block.key)?.range;
          if (range && range.all < 1 + Math.min(block.demand, Math.floor(block.weight * quota))) {
            range.view = -1;
            thinning = true;
          }
        }
      }
    }
    // The pictures of the atlas land after the frame that asked for them: the near trees are chosen again with them.
    const sheets = !source?.painted && !!forest.side && sprays.ready && forestWanted(frame);
    const nearBudget = NEAR_TRIANGLES[options.ultra?.() ? 'ultra' : options.detail?.() === 'crafted' ? 'extra' : 'high'];
    if (prepared && standing === wasStanding && sheets === wasSheets && nearBudget === wasBudget && !thinning && !near.moving && !nearStale) return;
    const ease = (frame.moving || thinning) && frame.exportBackground === undefined;
    if (thinning) coverageRevision++;
    prepared = true;
    wasStanding = standing;
    wasSheets = sheets;
    wasBudget = nearBudget;
    tick++;
    thinning = nearStale = false;
    visibleCount = 0;
    let cut = 0,
      leaders = 0;
    shadowTriangles = treeTriangleBudget(limits.far);
    stats.opacity = opacity;
    presentationPending = stats.opacity > 0 && !drawable();
    // The material follows the stand's timed rise. Individual stamps and grass also require the lower
    // trees to be fully present, which can cease to be true while the skyline is still opaque.
    const away = drawable() && crownFreeWanted(camera.pitch, stats.opacity * individual, crownsAway, planAngle(frame));
    // At a shallow tilt the trees can finish rising inside the stamps' angle margin. TreeRise
    // already holds the transition, so the floor can follow the same plan angle as the draw.
    // Flat stamps are high contrast. Exchange them once most of the sprite area is present,
    // before the very last branches unfold, and hold the mode through a small reversal.
    // At 70% of the rise, most crowns already occupy their cells. Waiting
    // for the last root left a complete second stand through almost the
    // entire 600 ms transition. Keep the floor a bit longer on reversal.
    // The atlas transition starts on top of its matching plan projection.
    // Keep that projection until every root has its full area, in both directions.
    const threshold = overhead ? 1 : source?.painted ? (groundAway ? 0.65 : 0.8) : groundAway ? 0.53 : 0.7;
    const floor = drawable() && camera.pitch > planAngle(frame) && stats.opacity >= threshold;
    if (floor !== groundAway) {
      groundAway = floor;
      established = false;
      coverageRevision++;
    }
    if (away !== crownsAway || blades !== camera.pitch >= BLADES_ANGLE) {
      crownsAway = away;
      blades = camera.pitch >= BLADES_ANGLE;
      coverageRevision++;
    }
    stats.crownsAway = groundAway ? 1 : 0;
    for (const slot of residentRing) slot.used = tick;
    for (const { key } of prefetch) {
      const slot = slots.get(key);
      if (slot) slot.used = tick;
    }
    if (stats.opacity > 0 && relief && drawable()) {
      for (const { key, pixels, weight, collective, tufts } of byDepth) {
        const slot = slots.get(key);
        if (!slot) continue;
        slot.used = tick;
        if (!slot.count || !slot.inView) continue;
        if (slot.checked !== revision && buildings && slot.town !== buildings.blockKey(key % 65536, Math.floor(key / 65536))) continue;
        const demand = prefixDemand(slot, collective, tufts),
          all = Math.min(1 + Math.floor(quota * weight), demand);
        if (!all) continue;
        visible[visibleCount] = slot;
        visibleKey[visibleCount] = key;
        visibleDemand[visibleCount] = demand;
        visibleAll[visibleCount] = all;
        if (!source?.painted && !collective) {
          if (!slot.lodPixels || pixels > slot.lodPixels * 1.08 || pixels < slot.lodPixels * 0.92) slot.lodPixels = pixels;
          const size = slot.lodPixels * detail.value;
          visibleSolid[visibleCount] = Math.round(all * treeSolidShare(size * tier.solid));
          visibleClose[visibleCount] = sheets ? 0 : Math.round(all * treeCloseShare(size * tier.close));
        } else visibleSolid[visibleCount] = visibleClose[visibleCount] = 0;
        visibleCount++;
      }
      visible.length = visibleCount;
      const budget = treeTriangleBudget(limits.far) * 0.25 * detail.value * tier.budget;
      const solidUpgrade = SOLID_UPGRADE + profileSaving;
      let detailLeft = budget;
      let baseLeft = silhouetteLimit - candidates.length;
      // Preserve already presented LODs as other blocks arrive at this pose.
      for (const { range } of visible)
        if (range?.view === viewRevision) {
          detailLeft -= range.detail;
          baseLeft -= Math.max(0, range.all - 1);
        }
      // Reserve the surviving prefixes before expanding any of them. A shrinking block still costs triangles
      // during its transition. Charging only its final count let nearer blocks spend those triangles twice.
      let releasing = false;
      for (let i = 0; i < visibleCount; i++) {
        const slot = visible[i],
          range = slot.range;
        visibleHeld[i] = 1;
        if (!ease || !range || range.view === viewRevision || slot.drawn !== tick - 1) continue;
        const target = visibleAll[i],
          step = Math.ceil(THIN_STEP * range.all),
          held = Math.min(Math.max(1, baseLeft + 1), Math.max(range.all - step, Math.min(range.all, target)));
        releasing ||= held > target;
        visibleHeld[i] = held;
        baseLeft -= held - 1;
      }
      for (let i = 0; i < visibleCount; i++) {
        const slot = visible[i];
        let range = slot.range;
        if (range?.view !== viewRevision) {
          const target = visibleAll[i],
            held = visibleHeld[i];
          const cap = ease && range && slot.drawn === tick - 1 ? range.all + Math.ceil(THIN_STEP * target) : target;
          const all = Math.max(held, Math.min(target, cap, held + baseLeft));
          baseLeft -= all - held;
          // A replacement may need more than the static neighbours leave it. Stop requesting frames when
          // no further triangle can become available at this pose.
          const changing = ease && all !== target && (releasing || baseLeft > 0);
          thinning ||= changing;
          const solid = Math.min(all, visibleSolid[i]),
            close = Math.min(solid, visibleClose[i]);
          const extra = solid * solidUpgrade + close * CLOSE_UPGRADE;
          const allowance = Math.min(detailLeft, budget * 0.26);
          const n = extra <= allowance ? solid : Math.floor((solid * allowance) / extra);
          const c = Math.floor((n * close) / Math.max(1, solid));
          const detail = n * solidUpgrade + c * CLOSE_UPGRADE;
          detailLeft -= detail;
          slot.range = range = { view: changing ? -1 : viewRevision, all, solid: n, close: c, detail };
        }
        // Account the full leafy prefix even in winter. The shadow pass may spend only what is left.
        shadowTriangles -= range.all * (TRIANGLES[2] - profileSaving) + range.detail;
        leaders += Math.min(slot.canopy, range.all);
        cut += Math.max(0, visibleDemand[i] - range.all);
        visibleCards[i] = visibleAll[i] = range.all;
        visibleSolid[i] = range.solid;
        visibleClose[i] = range.close;
        if (!range.all) continue;
        slot.drawn = tick;
        // A block built while off screen (the prefetch ring, a pan ahead) has faded in unseen by the time it enters the
        // view: it stands whole at once, so the coverage does not hand its square back to the flat crowns for a frame.
        if (slot.installed !== -Infinity && (frame.now ?? performance.now()) - slot.installed >= APPEAR_MS) {
          slot.installed = -Infinity;
          coverageRevision++;
        }
      }
    } else visible.length = 0;
    const upright = standingShare(camera.pitch);
    if (sheets && upright > 0.01 && programs.has('sheets') && relief && visibleCount) {
      near.select(
        visible,
        visibleKey,
        visibleAll,
        visibleCount,
        {
          eye: [camera.eye[0], camera.eye[1], camera.eye[2]],
          target: [camera.target[0], camera.target[1], camera.target[2]],
          projection: camera.targetViewProjection,
          relief: relief.exaggeration * camera.rise,
          focal: camera.focal / frame.dpr,
          leafless: seasonOf(source!).leafless,
          standing: upright,
          budget: nearBudget * detail.value,
          ease: !!ease || near.moving,
        },
        TRIANGLES[NEAR_LEVEL],
      );
      for (let i = 0; i < visibleCount; i++) lentAtSelection[i] = Number(NearTrees.lends(visible[i]));
    } else near.none();
    let profiles = 0;
    if (profileSaving && visibleCount) {
      let upgrades = Math.max(0, Math.floor((shadowTriangles - shadowReserve) / profileSaving));
      for (let i = 0; i < visibleCount; i++) {
        const count = Math.min(visibleAll[i] - visibleSolid[i], upgrades);
        visibleCards[i] = visibleSolid[i] + count;
        upgrades -= count;
        shadowTriangles -= count * profileSaving;
        profiles += visibleAll[i] - visibleCards[i];
      }
    }
    stats.profileTrees = profiles;
    stats.budgetCut = cut;
    stats.canopyRoots = canopy > 0 ? leaders : 0;
    stats.canopyReach = opacity > 0 && canopy > 0 ? canopyFar : 0;
    stats.individual = opacity > 0 ? individual : 0;
  }

  /** The block's streaming fade. Projected size and range remain continuous when ownership switches. */
  function appearance(slot: Slot, frame: LiveFrame): number {
    if (slot.installed === -Infinity) return 1;
    const alpha = Math.min(1, Math.max(0, ((frame.now ?? performance.now()) - slot.installed) / APPEAR_MS));
    if (alpha === 1) {
      slot.installed = -Infinity;
      coverageChangedAfterDraw = nearStale = true;
    }
    return alpha;
  }

  /** The side views, over a soft spot of shadow at each foot. */
  function drawSprites(frame: LiveFrame, relief: TerrainHeights, s: Sprites, painted: PaintedTreePlacement, palette: PaintedTreePalette): boolean {
    const camera = frame.camera,
      [tx, ty, tz] = camera.target,
      u = s.u;
    let fading = false;
    try {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.atlases.get(painted.atlas)!);
      volumeDepth(gl);
      gl.useProgram(s.program);
      gl.uniformMatrix4fv(u.uProjection, false, camera.targetViewProjection);
      gl.uniform3f(u.uRelief, relief.exaggeration * camera.rise, camera.rise, -tz);
      gl.uniform3f(u.eye, camera.eye[0] - tx, camera.eye[1] - ty, camera.eye[2] - tz);
      gl.uniform1f(u.fogDistance, hazeDistance(camera));
      gl.uniform1i(u.uNight, options.night?.() ? 1 : 0);
      gl.uniform3f(u.uFacing, camera.right[0], camera.right[1], -camera.forward[2]);
      gl.uniform4f(u.uTreeFade, limits.near, limits.far, reliefPixels, opacity);
      gl.uniform3f(u.uCanopy, canopyFar, canopy, individual);
      gl.uniform1i(u.uMasks, 0);
      gl.uniform1f(u.uFocal, camera.focal);
      gl.uniform3fv(u.uInk, palette.ink);
      gl.uniform1i(u.uPaper, painted.engraved ? 2 : painted.atlas === 'paper' ? 1 : 0);
      gl.uniform3fv(u['uCrownTints[0]'], palette.tints);
      gl.uniform3fv(u.uWood, palette.wood);
      gl.uniform4fv(u.uSeason, palette.season);
      gl.uniform3fv(u.uTownSeason, palette.townSeason);
      gl.uniform3fv(u['uFall[0]'], palette.fall);
      gl.uniform3fv(u.uSpring, palette.spring);
      gl.uniform1fv(u['uSnow[0]'], palette.snow);
      gl.uniform1f(u.uSnowTop, SNOW_TOP);
      gl.uniform3fv(u.uSnowColor, palette.snowColor);
      gl.uniform3fv(u.uSheet, palette.sheet);
      gl.uniform4fv(u.uShadowInk, palette.shadow);
      // Pass 0 lays the soft shadows at the trees' feet (blended, no depth write), pass 1 stands the trees on them.
      for (let pass = palette.shadow[3] > 0 ? 0 : 1; pass < 2; pass++) {
        const shadow = pass === 0;
        gl.uniform1i(u.uShadow, shadow ? 1 : 0);
        if (shadow) gl.enable(gl.BLEND);
        else gl.disable(gl.BLEND);
        gl.depthMask(!shadow);
        for (let i = 0; i < visibleCount; i++) {
          const slot = visible[i],
            key = visibleKey[i],
            all = visibleAll[i];
          if (!all) continue;
          const appear = appearance(slot, frame);
          if (appear < 1) fading = true;
          gl.uniform4f(u.uBlock, (key % 65536) * TREES_BLOCK - tx, Math.floor(key / 65536) * TREES_BLOCK - ty, slot.sizeBoost, appear);
          gl.bindVertexArray(slot.vao!);
          if (slot.first !== 0) {
            gl.bindBuffer(gl.ARRAY_BUFFER, slot.buffer!);
            for (let a = 0; a < 3; a++) gl.vertexAttribPointer(a, 4, gl.FLOAT, false, TREE_STRIDE * 4, a * 16);
            slot.first = 0;
          }
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, all);
          stats.drawCalls++;
          if (!shadow) stats.instances += all;
          stats.triangles += 2 * all;
        }
      }
    } finally {
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      volumeDepthEnd(gl);
    }
    return fading;
  }

  /** Full-opacity range of Parchment grass around the planned target and eye. */
  const grassReach = (): number => (crownsAway && blades && !drawFailure && options.shown() && source?.painted?.atlas === 'paper' ? Math.min(limits.near, (TREE_GRASS_RANGE * 2) / 3) : 0);
  const queryRevision: CoverageQuery['revision'] = frame => {
    if (frame && !drawFailure && coverageAt !== frame.now) {
      const start = performance.now();
      prepare(frame);
      coverageAt = frame.now;
      stats.coverageMs = performance.now() - start;
    }
    return coverageRevision;
  };
  /** Whether any of block (bx, by) can show at the planned pose: the bound of its drawn stand when it holds trees located
   * at this pose (locateStand), else the plan's own test of a block's ground (`streamRadius`, which spans its trees too). */
  const blockSeen = (slot: Slot | undefined, bx: number, by: number): boolean => {
    if (slot?.count && slot.located === viewRevision) return slot.inView;
    if (!heights) return true;
    const x = (bx + 0.5) * TREES_BLOCK,
      y = (by + 0.5) * TREES_BLOCK,
      z = (slot?.centreRevision === reliefRevision ? slot.centreHeight : centres.at(bx, by)) * planned.rise - planned.tz;
    return volume.sees(x - planned.tx, y - planned.ty, z, Math.hypot(TREES_BLOCK * 0.71 + 16, 80 * planned.rise));
  };
  // Return the material to the map inside the shader's outer fade (treesFade.ts). Ordinary crowns
  // start shrinking at 22–45% of that band, dominant crowns at 48–72% of their longer band.
  const floorReach = (): number => limits.near + (0.55 + 0.2 * canopy) * (canopyFar - limits.near);
  type Floor = 'map' | 'soon' | 'cut' | 'bare';
  /** One drawn prefix already replaces the material's flat stand, even if the triangle budget omitted
   * some lower trees. A neighbouring block still being streamed cannot put the flat stand back under it.
   * Skip empty blocks and grass-only blocks: their tiles have no second forest drawing to bake. */
  const forestFloor = (x: number, y: number, X: number, Y: number): Floor => {
    if (x >= X || y >= Y || (!groundAway && (!approach || !drawable()))) return 'map';
    const r2 = floorReach() ** 2;
    if (nearestSquared(x, y, X, Y, planned.tx, planned.ty) > r2 && (!planned.eye || nearestSquared(x, y, X, Y, planned.gx, planned.gy) > r2)) return 'map';
    // Include overhanging crowns at the edge of a block, using the same margin as the streamer's bound.
    const left = Math.max(0, Math.floor((x - 16) / TREES_BLOCK)),
      right = Math.ceil((X + 16) / TREES_BLOCK),
      bottom = Math.ceil((Y + 16) / TREES_BLOCK);
    let result: Floor = 'map';
    for (let by = Math.max(0, Math.floor((y - 16) / TREES_BLOCK)); by < bottom; by++)
      for (let bx = left; bx < right; bx++) {
        const key = by * 65536 + bx,
          slot = slots.get(key);
        if (slot?.drawn === tick) {
          // treeCanopy puts dominant trees first in every nonempty prefix, before any painted grass.
          if (!slot.canopy || !slot.projects) continue;
        } else if (!groundAway || !established || slot || !wanted.has(key)) continue;
        const sx = bx * TREES_BLOCK,
          sy = by * TREES_BLOCK;
        if (gapSquared(sx, sy, planned.tx, planned.ty) > r2 && (!planned.eye || gapSquared(sx, sy, planned.gx, planned.gy) > r2)) continue;
        if (!groundAway || (!established && slot?.installed !== -Infinity)) {
          result = 'soon';
          continue;
        }
        return farthestSquared(x, y, X, Y, planned.tx, planned.ty) <= r2 || (planned.eye && farthestSquared(x, y, X, Y, planned.gx, planned.gy) <= r2) ? 'bare' : 'cut';
      }
    return result;
  };
  // Ground asks covers, coversPart and soon in succession for one square. Walk its blocks only once.
  let lastFloorRevision = -1,
    lastX = 0,
    lastY = 0,
    lastRight = 0,
    lastBottom = 0,
    lastFloor: Floor = 'map';
  const floorAt = (x: number, y: number, X: number, Y: number): Floor => {
    if (drawFailure || !options.shown()) return 'map';
    if (lastFloorRevision !== coverageRevision || x !== lastX || y !== lastY || X !== lastRight || Y !== lastBottom) {
      lastFloorRevision = coverageRevision;
      lastX = x;
      lastY = y;
      lastRight = X;
      lastBottom = Y;
      lastFloor = forestFloor(x, y, X, Y);
    }
    return lastFloor;
  };
  /** Individual stamps: with `ahead`, where the blocks fading in will stand whole.
   * Every block a square touches must agree. A block is current when built for this publication, or still drawn while a
   * publication revalidates it: the ground then stays crown-free under the trees that bridge it, rather than showing its
   * crowns under them until the check reaches the block. A block that cannot show holds nothing back (neither its trees
   * nor its ground are on screen): a square at the frame's edge or reaching off screen keeps no crowns under the trees in
   * view. A block with no trees has no crowns to keep.
   * Once the crown mode is established, a block on its way (wanted by this view, not built or still fading in) holds
   * nothing back either. Vetoing, it handed its whole square back to the flat crowns at the end of each zoom-out or pan:
   * the ground baked those crowned tiles at rest, before the new blocks stood, then dropped them again.
   * Only real reasons bring the crowns back: trees too small or out of range, a budget cut, the mode left.
   * The range is an area, not a square: a square reaching past it is covered in part (`coversPart`, 2 here) when the
   * blocks within reach agree, and the terrain cuts it at `reach` (terrainShader.ts), the radius of the trees' own fade.
   * Deciding by the farthest corner left whole squares at the sides of a zoomed-out view crowned under standing trees,
   * and their colour jumped each time the terrain split or merged them. */
  const coverageFor = (grass: boolean, ahead = false): CoverageQuery => {
    const reachOf = (): number => (grass ? grassReach() : limits.near);
    const cover = (minX: number, minY: number, maxX: number, maxY: number): 0 | 1 | 2 => {
      const reach = reachOf();
      if (!reach || !(crownsAway || (ahead && approach > 0 && drawable())) || drawFailure || !options.shown() || minX >= maxX || minY >= maxY) return 0;
      const reach2 = reach ** 2;
      let beyond = false,
        within = false;
      for (let by = Math.floor(minY / TREES_BLOCK); by < Math.ceil(maxY / TREES_BLOCK); by++)
        for (let bx = Math.floor(minX / TREES_BLOCK); bx < Math.ceil(maxX / TREES_BLOCK); bx++) {
          const key = by * 65536 + bx,
            slot = slots.get(key),
            coming = established && !grass && wanted.has(key);
          if (grass || !slot?.fullRange) {
            const x0 = Math.max(minX, bx * TREES_BLOCK),
              x1 = Math.min(maxX, (bx + 1) * TREES_BLOCK),
              y0 = Math.max(minY, by * TREES_BLOCK),
              y1 = Math.min(maxY, (by + 1) * TREES_BLOCK);
            if (farthestSquared(x0, y0, x1, y1, planned.tx, planned.ty) > reach2 && !(planned.eye && farthestSquared(x0, y0, x1, y1, planned.gx, planned.gy) <= reach2)) {
              beyond = true;
              // Wholly out of reach: no standing tree there, nothing to agree on.
              if (nearestSquared(x0, y0, x1, y1, planned.tx, planned.ty) > reach2 && !(planned.eye && nearestSquared(x0, y0, x1, y1, planned.gx, planned.gy) <= reach2)) continue;
            }
          }
          within = true;
          if (!slot || (slot.checked !== revision && slot.drawn !== tick)) {
            if (!coming && blockSeen(slot, bx, by)) return 0;
            continue;
          }
          const relevant = grass ? slot.count > slot.trees : slot.trees > 0;
          if (relevant && !blockSeen(slot, bx, by)) continue;
          if (relevant && (slot.drawn !== tick || (!ahead && !coming && slot.installed !== -Infinity) || (!grass && !slot.fullSize) || (slot.range?.all ?? 0) < (grass ? slot.count : slot.trees))) return 0;
        }
      return !beyond ? 1 : within ? 2 : 0;
    };
    return { revision: queryRevision, covers: (minX, minY, maxX, maxY) => cover(minX, minY, maxX, maxY) === 1, coversPart: (minX, minY, maxX, maxY) => cover(minX, minY, maxX, maxY) === 2, reach: () => (crownsAway && !drawFailure && options.shown() ? reachOf() : 0) };
  };
  const standingSoon = coverageFor(false, true).covers;
  const sheetTrees = (minX: number, minY: number, maxX: number, maxY: number): boolean => source?.painted?.atlas === 'paper' || !!source?.farms?.meets(minX, minY, maxX, maxY);
  const coverageQuery: CoverageQuery = { ...coverageFor(false), soon: standingSoon };
  // The town and farm stamps belong to the same stand as the material
  // crowns. Requiring every understory instance to fit the triangle budget
  // put all the stamps back under a thinned or collective stand. A vector
  // tile cannot be cut per pixel, so use its centre for small edge tiles
  // only. Never erase the distant map on behalf of a single near corner.
  const stampCoverage = (present: CoverageQuery['covers']): CoverageQuery => ({
    revision: queryRevision,
    covers(x, y, X, Y) {
      if (!groundAway || !present(x, y, X, Y)) return false;
      const floor = floorAt(x, y, X, Y);
      if (floor !== 'cut') return floor === 'bare';
      if (Math.max(X - x, Y - y) > Math.max(TREES_BLOCK, floorReach() - limits.near)) return false;
      const cx = (x + X) * 0.5,
        cy = (y + Y) * 0.5;
      return floorAt(cx - 0.1, cy - 0.1, cx + 0.1, cy + 0.1) === 'bare';
    },
    soon: (x, y, X, Y) => present(x, y, X, Y) && floorAt(x, y, X, Y) === 'soon',
  });
  return {
    name: 'trees',
    coverage: coverageQuery,
    groundCoverage: {
      revision: queryRevision,
      covers: (x, y, X, Y) => floorAt(x, y, X, Y) === 'bare',
      coversPart: (x, y, X, Y) => floorAt(x, y, X, Y) === 'cut',
      soon: (x, y, X, Y) => floorAt(x, y, X, Y) === 'soon',
      reach: () => (groundAway && !drawFailure && options.shown() ? floorReach() : 0),
    },
    yardCoverage: stampCoverage(() => !!yards),
    grassCoverage: coverageFor(true),
    // Only the tiles that show such trees have a second drawing: the engraved ones of the paper sheet, the farms' of every look.
    sheetTreeCoverage: stampCoverage(sheetTrees),
    tilts: true,
    tiltOnly: true,
    ready: () => !drawFailure,
    failure: () => drawFailure,
    pendingPresentation: () => !drawFailure && (presentationPending || (wasStanding && !!stats.opacity && (cursor < candidates.length || (!!building && wanted.has(building.key)) || [...flights.keys()].some(key => wanted.has(key))))) && options.shown(),
    changing: () => standUp.moving || presentationPending,
    standInPlan: distance => !drawFailure && options.shown() && !atlasPlan() && (opacity > 0 || distance <= PLAN_REACH * clampTreeDistance(options.distance())) && (always() || projectedPlan(options.inputs())),
    submittedWork: () => submitted,
    work(budgetMs, frame) {
      submitted = false;
      if (drawFailure) return false;
      const started = performance.now();
      const terrain = options.terrain();
      // Keep both the installed blocks and any partially built block while hidden. Even a stale wanted list must
      // not build after the camera zooms out or the switch turns off, before the next draw clears that list.
      if (!options.shown() || !frame || !terrain) return false;
      sync();
      if (!inputs) return false;
      const overhead = frame.camera.pitch <= planAngle(frame);
      if (overhead && frame.moving) return false;
      plan(frame, terrain);
      const gathers = !source?.painted && forestWanted(frame);
      if (gathers !== copies) {
        copies = gathers;
        cursor = prefetchCursor = 0;
        if (!copies) for (const slot of meshSlots.values()) forgetCopy(slot);
      }
      // Nothing is built for trees that are lying down.
      if ((!approach && opacity > 0) || (!candidates.length && !prefetch.length)) return slice(started, false, false);
      const atlas = forestWanted(frame);
      const linked = link(atlas);
      if (!source?.painted && atlas && (approach > 0 || opacity > 0)) {
        forest.prepare(gl, Math.min(10, Math.max(0, source!.zone - 1)), options.invalidate);
        sprays.prepare(gl, options.invalidate);
      } else if (source?.painted || !atlas) {
        forest.reset(gl, false);
        sprays.reset(gl, false);
      }
      if (workerSource && workers!.failed) {
        workerSource = undefined;
        flights.clear();
        cursor = prefetchCursor = 0;
      }
      const settled = (key: number): boolean => (slots.get(key)?.checked === revision && !wantsCopy(key, slots.get(key))) || flights.has(key);
      let redraw = false;
      for (;;) {
        if (performance.now() - started > budgetMs) return slice(started, true, redraw);
        building ??= landed();
        if (!building) {
          while (cursor < candidates.length && settled(candidates[cursor].key)) cursor++;
          // A moving camera can use spare work time to prepare the next stand once its visible queue is empty.
          if (cursor === candidates.length) {
            orderPrefetch();
            while (prefetchCursor < prefetch.length && settled(prefetch[prefetchCursor].key)) prefetchCursor++;
          }
          if (cursor === candidates.length && prefetchCursor === prefetch.length) {
            if (flights.size) return slice(started, true, redraw);
            break;
          }
          if (cursor === candidates.length && frame.moving && performance.now() - started > Math.min(0.5, budgetMs)) return slice(started, true, redraw);
          // Passed only once it is checked, asked of a worker or begun here: a block no worker takes yet is still the next one, unless the camera moves first.
          const key = cursor < candidates.length ? candidates[cursor].key : prefetch[prefetchCursor].key;
          content ??= new TreeContent(inputs, buildings, yards);
          const bx = key % 65536,
            by = Math.floor(key / 65536),
            signature = content.key(bx, by),
            slot = slots.get(key);
          // A block whose samples were reclaimed cannot prove its roots unchanged: it is rebuilt.
          if (slot?.samples && !wantsCopy(key, slot) && slot.content === signature && treeSamplesMatch(slot.samples, inputs)) {
            slot.checked = revision;
            coverageRevision++;
            if (slot.centreRevision !== reliefRevision) {
              slot.centreRevision = reliefRevision;
              slot.centreHeight = centres.at(bx, by);
            }
            stats.reused = (stats.reused ?? 0) + 1;
            continue;
          }
          const roots = workerSource && treeRoots.held(inputs, content, bx, by);
          if (workerSource && !roots) {
            if (ask(workerSource, key, signature, started + budgetMs, !frame.moving && candidates.length - cursor > 256)) continue;
            return slice(started, true, redraw);
          }
          if (cursor < candidates.length) cursor++;
          else prefetchCursor++;
          building = build(key, signature, roots);
          diagnostics?.startBlock();
        }
        if (performance.now() - started > budgetMs) return slice(started, true, redraw);
        if (!building.block) {
          const step = diagnostics ? diagnostics.step(building.steps) : building.steps.next();
          if (!step.done) continue;
          building.block = step.value;
        }
        // Only the Billboard path overlaps uploads with linking. The other
        // paths hold the first block until their program is ready.
        if (!linked && (source?.painted || !atlas) && building.block.count) return slice(started, true, redraw);
        redraw = upload(building.key, building.block, building.content, frame) || redraw;
        diagnostics?.built();
        building = undefined;
        // Reclaim as blocks arrive, not only once the queue is empty: a camera that keeps moving resets the queue.
        if (evict(started + budgetMs)) return slice(started, true, redraw);
      }
      return slice(started, !linked || evict(started + budgetMs), redraw);
    },
    draw(frame: LiveFrame) {
      if (drawFailure) return;
      try {
        const started = performance.now();
        if (!prepared || coverageAt !== frame.now || !Number.isFinite(frame.now)) {
          stats.coverageMs = 0;
          prepare(frame);
        }
        stats.drawCalls = stats.triangles = stats.instances = 0;
        stats.forestAtlas = stats.atlasSide = 0;
        stats.detail = detail.value;
        diagnostics?.selection();
        const camera = frame.camera,
          relief = heights;
        if (relief && source?.painted && sprites?.atlases.has(source.painted.atlas) && visibleCount) {
          // The fade needs the next frames, at rest too: asked after this draw, not from inside it.
          presentationPending = drawSprites(frame, relief, sprites, source.painted, options.paintedPalette?.() ?? source.painted.palette);
          if (presentationPending) fadeOn();
        } else if (relief && program) {
          const tx = camera.target[0],
            ty = camera.target[1],
            tz = camera.target[2],
            rise = camera.rise,
            // A locked stand keeps its depth. The unlocked plan has only enough thickness for
            // correct overlap, and rises continuously with the terrain on the first orbit.
            // In a locked overhead view bring the models onto their plan
            // footprints before exchanging them with the ground. Otherwise
            // perspective exposes side slices through the fading canopy.
            lockedRise = !camera.free && options.treeModel?.() === 'realistic' ? Math.max(rise, smoothstep(0.75, 1, approach)) : 1,
            stand = projectedPlan() ? LEAST_STAND + (1 - LEAST_STAND) * (always() ? lockedRise : rise) : always() ? Math.max(LEAST_STAND, rise) : rise,
            drawnPerMetre = relief.exaggeration * rise,
            far = limits.far;
          if (visibleCount) {
            try {
              if (frame.quality === 'full' && !options.night?.() && tierName === 'v2')
                shadows.draw(
                  frame,
                  relief,
                  visible,
                  visibleKey,
                  visibleAll,
                  visibleCount,
                  limits.near,
                  limits.far,
                  reliefPixels,
                  opacity,
                  appearance,
                  seasonOf(source!).colour[0],
                  stats,
                  canopyFar,
                  canopy,
                  individual,
                  Math.max(0, shadowTriangles),
                  options.detail?.() === 'crafted',
                  !!forest.side && forestWanted(frame),
                );
              volumeDepth(gl);
              const layered = !!forest.side && forestWanted(frame),
                sheetProgram = layered ? programs.get('sheets') : undefined;
              let u = program.u,
                previousLevel = -1,
                spraysFrom: number | undefined;
              // Only the hand-off is translucent. Atlas cutouts still discard
              // empty pixels and use the compositor's premultiplied blend.
              if (layered) gl.enable(gl.BLEND);
              stats.forestAtlas = Number(layered);
              stats.atlasSide = layered ? forest.side : 0;
              const season = seasonOf(source!),
                branches = season.leafless ? BRANCH_LEVEL : 0;
              const use = (next: Program): boolean => {
                u = next.u;
                previousLevel = -1;
                spraysFrom = undefined;
                gl.useProgram(next.program);
                forest.bind(gl, u.uForest, u['uSpeciesRow[0]']);
                gl.uniformMatrix4fv(u.uProjection, false, camera.targetViewProjection);
                gl.uniform3f(u.uRelief, drawnPerMetre, stand, -tz);
                // Trees standing at every pitch keep the light of their full height while the relief rises.
                gl.uniform1f(u.uFlattened, always() || projectedPlan() ? stand : 1);
                gl.uniform3f(u.eye, camera.eye[0] - tx, camera.eye[1] - ty, camera.eye[2] - tz);
                const sun = frame.sceneSun ?? frame.materialLight;
                gl.uniform3f(u.treeLight, ...(sun?.direction ?? VOLUME_LIGHT));
                gl.uniform1f(u.treeStrength, sun?.strength ?? 1);
                gl.uniform1f(u.fogDistance, hazeDistance(camera));
                gl.uniform1f(u.uFocal, camera.focal / frame.dpr);
                gl.uniform4f(u.uTreeFade, limits.near, far, reliefPixels, opacity);
                gl.uniform3f(u.uCanopy, canopyFar, canopy, individual);
                gl.uniform1i(u.uNight, options.night?.() ? 1 : 0);
                gl.uniform1i(u.uExtraFoliage, frame.quality === 'full' && options.detail?.() === 'crafted' ? 1 : 0);
                // Uniform loop bounds keep ANGLE from unrolling all the ray tests into one large shader.
                gl.uniform4i(u.uCrownCounts, BROAD_TUFTS.length, FIR_WHORLS.length, 19, options.ultra?.() ? 8 : 5);
                gl.uniform3i(u.uProfileCounts, 5, 8, 6);
                // At Low and Medium the firs among the pictures keep their plain cone.
                gl.uniform1i(u.uModelledCrown, tierName === 'v2' || options.treeModel?.() === 'stylised' ? 1 : 0);
                const { trunk } = options.palette?.() ?? SATELLITE_TREES;
                gl.uniform3f(u.uTrunk, trunk[0], trunk[1], trunk[2]);
                gl.uniform3f(u.uTreeUp, camera.up[0], camera.up[1], camera.up[2]);
                gl.uniform3f(u.uFacing, camera.right[0], camera.right[1], -camera.forward[2]);
                gl.uniform4fv(u.uSeasonColour, season.colour);
                gl.uniform4fv(u.uFruitSnow, season.fruitSnow);
                gl.uniform3fv(u.uWoodTint, season.wood.tint);
                gl.uniform3f(u.uSheetTint, season.wood.sheet[0], season.wood.sheet[1], season.wood.sheet[2]);
                gl.uniform3fv(u.uWoodNeedle, season.wood.needle);
                gl.uniform3fv(u.uWoodFloor, season.wood.floor);
                gl.uniform4fv(u.uWoodOpen, season.wood.open);
                gl.uniform2fv(u.uSnowBand, season.snowBand);
                gl.uniform1fv(u['uSnowLut[0]'], season.snowLut);
                return next === sheetProgram && sprays.bind(gl, u.uSprays);
              };
              let lends = false,
                leastDensity = 1,
                fading = false;
              let bound: WebGLVertexArrayObject | undefined;
              const draw = (slot: Slot, level: number, first: number, count: number) => {
                // The light program draws the pictures, the whole one what is modelled.
                const limb = level >= BRANCH_LEVEL && level !== PROFILE_LEVEL;
                if (!count || (sheetProgram && (sheetPass ? limb || !(slot.kinds & ~KIND_SOLID) : !limb && !(slot.kinds & KIND_SOLID)))) return;
                const from = sheetProgram && !sheetPass ? -1 : lends ? near.start : 1e9;
                if (from !== spraysFrom) gl.uniform2f(u.uSpray, (spraysFrom = from), 0);
                if (layered && level === PROFILE_LEVEL) level++;
                else if (layered && level < BRANCH_LEVEL) level += FOREST_LEVEL;
                const mesh = meshes[level];
                if (level !== previousLevel) {
                  gl.uniform1i(u.uSegments, mesh.segments);
                  previousLevel = level;
                }
                // Select the actual prefix before binding. In a mixed wood
                // the default range was rebound once per block and per band.
                const bare = first !== 0 && slot.bareFirst === first;
                const vao = bare ? slot.bareVao! : slot.vao!;
                if (bound !== vao) gl.bindVertexArray((bound = vao));
                if (!bare && slot.first !== first) {
                  gl.bindBuffer(gl.ARRAY_BUFFER, slot.buffer!);
                  for (let a = 0; a < 3; a++) gl.vertexAttribPointer(a, 4, gl.FLOAT, false, TREE_STRIDE * 4, first * TREE_STRIDE * 4 + a * 16);
                  slot.first = first;
                }
                gl.drawElementsInstanced(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, INDEX_OFFSETS[level], count);
                stats.drawCalls++;
                stats.instances += count;
                stats.triangles += count * TRIANGLES[level];
              };
              let sheetPass = !!sheetProgram;
              const gathered = use(sheetProgram ?? program);
              stats.nearTrees = gathered ? near.count : 0;
              if (gathered && near.count) {
                gl.uniform2f(u.uSpray, near.start, 1);
                gl.uniform4f(u.uBlock, near.originX - tx, near.originY - ty, 1, 1);
                gl.uniform1i(u.uSegments, 0);
                near.bind(buffers!);
                gl.drawElementsInstanced(gl.TRIANGLES, meshes[NEAR_LEVEL].indices.length, gl.UNSIGNED_SHORT, INDEX_OFFSETS[NEAR_LEVEL], near.count);
                stats.drawCalls++;
                stats.triangles += near.count * TRIANGLES[NEAR_LEVEL];
              }
              for (let step = sheetPass ? 0 : visibleCount; step < 2 * visibleCount; step++) {
                // The pictures first, then what only the whole program draws: firs, bare limbs.
                const i = step % visibleCount,
                  slot = visible[i],
                  key = visibleKey[i],
                  minX = (key % 65536) * TREES_BLOCK,
                  minY = Math.floor(key / 65536) * TREES_BLOCK;
                if (step === visibleCount && sheetPass) {
                  sheetPass = false;
                  use(program);
                }
                const all = visibleAll[i];
                if (diagnostics) leastDensity = Math.min(leastDensity, all / Math.max(slot.count, 1));
                if (diagnostics && !sheetPass) {
                  diagnostics.block(visibleAll, i, i + 1, minX, minY, TREES_BLOCK, tx, ty, camera.eye[0], camera.eye[1], far);
                }
                if (!all || (sheetPass ? !(slot.kinds & ~KIND_SOLID) : sheetProgram && !(slot.kinds & KIND_SOLID) && !(branches && slot.barePrefix))) continue;
                const appear = appearance(slot, frame);
                gl.uniform4f(u.uBlock, minX - tx, minY - ty, slot.sizeBoost, appear);
                if (appear < 1) fading = true;
                lends = gathered && lentAtSelection[i] === 1;
                let first = 0;
                for (let band = 0; first < all; band++) {
                  const level = band === 3 ? PROFILE_LEVEL : band;
                  const end = band === 0 ? visibleClose[i] : band === 1 ? visibleSolid[i] : band === 2 ? visibleCards[i] : all;
                  const prefix = slot.barePrefix;
                  if (prefix) {
                    const lo = prefix[first],
                      hi = prefix[end];
                    const bareAt = slot.count - prefix[slot.count] + lo;
                    if (!branches && end - hi === bareAt) draw(slot, level, first - lo, end - first);
                    else {
                      draw(slot, level, first - lo, end - first - (hi - lo));
                      draw(slot, branches + level, bareAt, hi - lo);
                    }
                  } else draw(slot, level, first, end - first);
                  first = end;
                }
              }
              diagnostics?.levels(1, 1 / Math.max(0.01, leastDensity));
              // The fade needs the next frames, at rest too: asked after this draw, not from inside it.
              presentationPending = fading;
              if (fading) fadeOn();
            } finally {
              gl.bindVertexArray(null);
              gl.bindBuffer(gl.ARRAY_BUFFER, null);
              gl.activeTexture(gl.TEXTURE0);
              volumeDepthEnd(gl);
            }
          }
        }
        if (standUp.moving || thinning || near.moving || nearStale) {
          presentationPending = true;
          queueMicrotask(options.invalidate);
        }
        if (coverageChangedAfterDraw) {
          coverageChangedAfterDraw = false;
          coverageRevision++;
          queueMicrotask(options.invalidate);
        }
        coverageAt = -Infinity;
        stats.bytes = bytes;
        stats.ms = performance.now() - started;
      } catch (error) {
        presentationPending = false;
        drawFailure = volumeFailure(gl, 'trees', error);
        crownsAway = groundAway = established = false;
        coverageRevision++;
        queueMicrotask(options.invalidate);
      }
    },
    invalidate() {
      drawFailure = undefined;
      sourceKey = '\0';
    },
    contextLost() {
      drawFailure = undefined;
      shadows.dispose(true);
      forest.reset(gl, true);
      sprays.reset(gl, true);
      near.reset(true);
      // Every handle is dead: forget them without deleting (the block being built goes on). Their charges go back to the
      // ledger (nothing once it was cleared for the lost generation), and the samples go with their blocks.
      for (const cache of [meshSlots, spriteSlots]) {
        for (const slot of cache.values()) slot.charge?.release();
        cache.clear();
      }
      buffers?.charge?.release();
      for (const charge of sprites?.charges ?? []) charge?.release();
      bytes = sampleBytes = 0;
      gpuReclaimed = -1;
      stale.length = residentRing.length = 0;
      crownsAway = groundAway = established = false;
      coverageRevision++;
      program = buffers = undefined;
      programs.clear();
      linking.clear();
      sprites = spriteLinking = undefined;
      visibleCount = 0;
      visible.length = 0;
      presentationPending = false;
      wasStanding = false;
      opacity = standUp.reset();
      plannedRelief = -1;
      prepared = false;
    },
    stats: () => stats,
    dispose() {
      drawFailure = undefined;
      shadows.dispose();
      forest.reset(gl, false);
      sprays.reset(gl, false);
      near.reset(false);
      workers?.dispose();
      dropAll();
      if (buffers) {
        gl.deleteBuffer(buffers.indices);
        gl.deleteBuffer(buffers.vertices);
        buffers.charge?.release();
      }
      for (const ready of programs.values()) gl.deleteProgram(ready.program);
      for (const next of linking.values()) gl.deleteProgram(next);
      if (sprites) {
        for (const texture of sprites.atlases.values()) gl.deleteTexture(texture);
        for (const charge of sprites.charges) charge?.release();
        gl.deleteProgram(sprites.program);
      }
      if (spriteLinking) gl.deleteProgram(spriteLinking);
      program = buffers = undefined;
      programs.clear();
      linking.clear();
      sprites = spriteLinking = undefined;
      centres.sync();
      source = heights = inputs = undefined;
      shape = undefined;
    },
  };
}
