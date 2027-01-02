import type { FacadePanels } from './buildingsPanels';
/**
 * The town of the world view in blocks, without GL: which buildings each world block holds, where a vertex stands on
 * the terrain (the seat), the level of detail a block wants in a frame, and its vertices at that level. buildingsCache owns the uploads and retained levels; buildingsLayer selects and draws them.
 *
 * Blocks are 256 m squares (the separate 3D view's sector size), 128 m for the houses of all but the largest towns, whose finest levels cost
 * a hundred times the coarsest: a block is built whole for the one cell the camera comes near. Lot boundaries in blocks of their own; a building
 * belongs to the block of the centre of what it covers. Levels of detail are those of that view: a building block is
 * detailed or an overview (capped bodies) by the pixels its mean building spans; a block of lot boundaries has
 * three levels (mesh, strip, top of the strip). Two further levels bound the cost of a large town:
 * boxes (each building its footprint extruded to its height under a flat roof in its roof colour, about ten
 * triangles) once a building spans a few pixels, then nothing once it spans under three pixels: the map drape carries the
 * town plan there. Small structural features are kept at the detailed levels (the 3D view drops them by metres per
 * pixel, a rebuild per zoom octave).
 *
 * A block keeps its buildings cell by cell (BLOCK_CELLS x BLOCK_CELLS cells), so every level of it holds them in
 * that order and a frame can give each part of a near block its own level: a range of the level's vertices per cell.
 *
 * Everything here runs in slices: the grouping (BlockGrouping.step) and the vertices of a block (blockPart, a range of
 * its buildings at a time), with the deadline checked between chunks.
 */
import { building3dHeight, isBuildingProjection, isYardMesh, yardLod, type Building3dScene, type Building3dVisual, type FootedProjection, type OverviewVolume } from '../urbanBuildingGeometry';
import { showsCraftedHouses, type UrbanBuildingAppearance } from '../urbanBuildingStyle';
import { Neighbourhood } from '../houseNeighbours';
import { farTreeBuilding, fungalLowBuilding } from '../craftedRoofMesh';
import { BURIED_SHARE, levelPaint, buildingBatches, buildingBounds, buildingGround, type BuildingBounds, type BuildingPaint, type BuildingSeat } from './buildingsMesh';
import type { BuildingColorSlots } from './buildingsSlots';
import type { WorldRelief } from './contract';
import { snowLine } from '../roofSnow';
import type { VolumeTownLook } from '../city/buildingLook';
import { VIEW_DEPTH_MAX } from './viewDepth';
import { craftedMode, type RoofMode } from '../roofMode';

export const BUILDING_BLOCK = 256;
/** Side of a block of houses (m), up to `SMALL_BLOCKS_TO` buildings: past them, the many draws of a whole town would weigh more. */
const HOUSE_BLOCK = 128,
  SMALL_BLOCKS_TO = 20_000;
/** Cells of a block per side: the parts of a near block that take their own level. */
export const BLOCK_CELLS = 4;

export interface BuildingBlock {
  readonly key: string;
  /** North-west corner (map metres, x east, y south): the origin of the block-local vertex positions. */
  readonly origin: [number, number];
  /** Side of its square (m). */
  readonly side: number;
  readonly buildings: Building3dVisual[];
  /** Lot boundaries only: three yard levels instead of detailed / overview. */
  readonly yard: boolean;
  readonly boardwalk?: boolean;
  /** Mean of the smaller side of the buildings (m), weighted by the ground they cover: the rails of a pen or the jambs of a
   * gate do not shrink the farm they stand around. 1 for a yard block, whose pixels are then pixels per metre. */
  width: number;
  /** Weight of `width` (m²). */
  ground: number;
  /** Extent in map metres; heights as drawn at full relief: seat + height above it. */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  low: number;
  high: number;
  /** Levels of detail that have vertices: detailed, overview, boxes, after the finer ones of houses (`nearest`); for yards every pale
   * as Extra and Ultra draw it next to the camera, then the three yard levels. The level `levels` (blockHidden) draws nothing. */
  readonly levels: number;
  /** Levels finer than the detailed one: 2 for a block of houses, first as Extra and Ultra trim them next to the camera, then as Extra
   * draws them (crafted geometry and drawn surfaces); 0 for any other. */
  readonly nearest: number;
  /** First building of each cell (row by row), and the end: the buildings are in cell order once grouped. */
  cells: Int32Array;
  /** Lowest and highest point of each cell, as `low` and `high`: on a hill a cell spans far less than its block. */
  readonly cellSpan: Float32Array;
  /** The cell of each building while the grouping runs. */
  cellOf?: number[];
}

/** Longest side a building weighs with in its block's mean width (m): a wall or a quay does not stand for the houses. */
const MAX_WEIGHED_SIDE = 12;
/** Width (m) a chunk of walkways or limbs counts for where a block holds nothing else. */
const CANOPY_WIDTH = 6;
/** Buildings grouped between two looks at the clock. */
const GROUP_CHUNK = 64;

const span: [number, number] = [0, 0];
/** The heights a building covers as drawn at full relief (worldSeat), into `out` (low, high): a building on its own
 * ground, exaggerated as the terrain is; a structure or a yard on the terrain under the corners of its box. */
export function buildingSpan(building: Building3dVisual, box: BuildingBounds, relief: WorldRelief, exaggeration: number, out: [number, number]): void {
  const ground = buildingGround(building);
  if (Number.isFinite(ground)) {
    out[0] = (ground + Math.min(0, box[2] - ground)) * exaggeration;
    out[1] = ground * exaggeration + Math.max(0, box[5] - ground);
    return;
  }
  out[0] = Infinity;
  out[1] = -Infinity;
  for (let i = 0; i < 4; i++) {
    const t = relief.heightAt(box[i & 1 ? 3 : 0], box[i & 2 ? 4 : 1]);
    out[0] = Math.min(out[0], t - 1);
    out[1] = Math.max(out[1], t + (box[5] - box[2]));
  }
}

/** Groups the buildings of a scene into blocks, a chunk at a time: the grouping of a large town is spread over work
 * slices. */
export class BlockGrouping {
  readonly blocks: BuildingBlock[] = [];
  /** Town altitudes (TownAltitudes), gathered with the blocks. */
  readonly altitudes = new TownAltitudes();
  private readonly byKey = new Map<string, BuildingBlock>();
  private readonly neighbours = new Neighbourhood();
  private next = 0;

  constructor(
    private readonly scene: Building3dScene,
    private readonly relief: WorldRelief,
    private readonly exaggeration: number,
  ) {}

  /** Groups buildings until `deadline` (performance.now()); true once every building has its block. */
  step(deadline: number): boolean {
    const buildings = this.scene.buildings,
      relief = this.relief,
      exaggeration = this.exaggeration;
    while (this.next < buildings.length) {
      const building = buildings[this.next++],
        box = buildingBounds(building),
        // The centre of what the building covers (the placement origin of a silhouette is the map's corner).
        cx = (box[0] + box[3]) / 2,
        cy = (box[1] + box[4]) / 2,
        yard = isYardMesh(building),
        // Changes to a retaining wall or a moat reach must leave the neighbouring house blocks intact.
        kind = yard ? 'yard' : (/^city3d-(wall|bridge|quay|harbour|stairs|canal|canopy|boardwalk):/.exec(building.id)?.[1] ?? 'building'),
        side = (kind === 'building' || yard) && buildings.length <= SMALL_BLOCKS_TO ? HOUSE_BLOCK : BUILDING_BLOCK,
        cellSide = side / BLOCK_CELLS,
        origin: [number, number] = [Math.floor(cx / side) * side, Math.floor(cy / side) * side],
        key = `${origin}/${kind}`;
      let block = this.byKey.get(key);
      if (!block) {
        this.byKey.set(
          key,
          (block = {
            key,
            origin,
            side,
            buildings: [],
            yard,
            boardwalk: kind === 'boardwalk',
            width: 0,
            ground: 0,
            minX: Infinity,
            minY: Infinity,
            maxX: -Infinity,
            maxY: -Infinity,
            low: Infinity,
            high: -Infinity,
            levels: kind === 'boardwalk' ? 1 : kind === 'building' ? 5 : yard ? 4 : 3,
            nearest: kind === 'building' ? 2 : 0,
            cells: new Int32Array(BLOCK_CELLS * BLOCK_CELLS + 1),
            cellSpan: new Float32Array(2 * BLOCK_CELLS * BLOCK_CELLS).map((_, i) => (i % 2 ? -Infinity : Infinity)),
            cellOf: [],
          }),
        );
        this.blocks.push(block);
      }
      block.buildings.push(building);
      if (kind === 'building') this.neighbours.add(building, [box[0], box[1], box[3], box[4]]);
      const cell = Math.min(BLOCK_CELLS - 1, Math.floor((cx - origin[0]) / cellSide)) + BLOCK_CELLS * Math.min(BLOCK_CELLS - 1, Math.floor((cy - origin[1]) / cellSide));
      block.cellOf!.push(cell);
      this.altitudes.add(building);
      // The walkways and limbs of a tree town come in chunks of 48 m: they say nothing of the size of its houses.
      const canopy = isCanopy(building),
        thin = canopy ? CANOPY_WIDTH : Math.min(box[3] - box[0], box[4] - box[1]) / Math.sqrt(treeCount(building)),
        weight = yard ? 1 : canopy ? 0.25 : Math.max(0.25, thin * Math.min(MAX_WEIGHED_SIDE, Math.max(box[3] - box[0], box[4] - box[1])));
      block.width += (yard ? 1 : Math.max(1, thin)) * weight;
      block.ground += weight;
      block.minX = Math.min(block.minX, box[0]);
      block.minY = Math.min(block.minY, box[1]);
      block.maxX = Math.max(block.maxX, box[3]);
      block.maxY = Math.max(block.maxY, box[4]);
      buildingSpan(building, box, relief, exaggeration, span);
      block.low = Math.min(block.low, span[0]);
      block.high = Math.max(block.high, span[1]);
      block.cellSpan[2 * cell] = Math.min(block.cellSpan[2 * cell], span[0]);
      block.cellSpan[2 * cell + 1] = Math.max(block.cellSpan[2 * cell + 1], span[1]);
      if (this.next % GROUP_CHUNK === 0 && performance.now() > deadline) return false;
    }
    if (this.next === buildings.length) {
      // The cell sort of every block takes a slice of its own when the last chunk used this one up.
      if (performance.now() > deadline) return false;
      for (const block of this.blocks) {
        block.width /= block.ground;
        // Cell order (counting sort): each level then holds a cell's buildings as one range of its vertices.
        const cellOf = block.cellOf!,
          cells = block.cells,
          sorted = new Array<Building3dVisual>(cellOf.length);
        for (const c of cellOf) cells[c + 1]++;
        for (let c = 0; c < BLOCK_CELLS * BLOCK_CELLS; c++) cells[c + 1] += cells[c];
        const fill = cells.slice(0, BLOCK_CELLS * BLOCK_CELLS);
        for (let i = 0; i < cellOf.length; i++) sorted[fill[cellOf[i]]++] = block.buildings[i];
        for (let i = 0; i < sorted.length; i++) block.buildings[i] = sorted[i];
        block.cellOf = undefined;
      }
      this.next++;
    }
    return true;
  }
}

/** Where a vertex stands in the world view: `out[0]` its height above its seat (m), `out[1]` the seat (metres as drawn
 * at full relief). A building stands rigid on its ground, exaggerated as the terrain is: the display scene of the world
 * view is seated on TerrainHeights (v2/display/worldVolumes.ts), so that ground is the drawn surface's. Its walls keep
 * their real height; its footing below the ground is exaggerated with the slope it fills, as the 3D view does. A lot
 * boundary follows the terrain under each of its points; a terrain structure (wall, bridge, quay) keeps its height
 * above the terrain drawn there. */
export function worldSeat(relief: WorldRelief, exaggeration: number, sampledGround?: (x: number, y: number) => void, scaleInShader = false): BuildingSeat {
  const unit = exaggeration > 0 ? 1 / exaggeration : 1;
  const seat: BuildingSeat = (_building, ground, x, y, z, faceGround, out) => {
    if (faceGround === undefined && Number.isFinite(ground)) {
      // In the live map a footing follows the slope, while the walls above
      // grade retain their height. Put the buried part in the scaled channel; the
      // other one carries its depth, in thousandths, for the courses of its stones.
      if (scaleInShader && z < ground) {
        out[0] = (z - ground) * BURIED_SHARE;
        out[1] = z;
        return;
      }
      out[0] = z >= ground ? z - ground : (z - ground) * exaggeration;
      out[1] = ground * exaggeration;
      return;
    }
    sampledGround?.(x, y);
    const t = relief.groundAt ? relief.groundAt(x, y) : relief.heightAt(x, y);
    out[0] = z - (faceGround ?? t * unit);
    out[1] = t;
  };
  seat.own = { exaggeration, scaleInShader };
  return seat;
}

/** Conservative vertical bounds of a block stored in physical metres.
 * A vertex at z moves by (scale - 1) times its seat. Include a seat
 * anywhere in the block, also for downhill sites and scale below one. */
export function blockLow(block: Pick<BuildingBlock, 'low' | 'high'>, scale: number): number {
  return block.low + (scale - 1) * (scale >= 1 ? block.low : block.high);
}
export function blockHigh(block: Pick<BuildingBlock, 'low' | 'high'>, scale: number): number {
  return block.high + (scale - 1) * (scale >= 1 ? block.high : block.low);
}

/** The mean ground of each town, which sets the snow of its roofs: townRoofAltitudes (roofSnow.ts) gathered one
 * building at a time with the grouping, rather than in one pass over the scene (20 ms for 10,000 buildings). A
 * building of a layout (parcel id `layout-.../...`) belongs to that town, any other building is its own. */
export class TownAltitudes {
  private readonly towns = new Map<string, { sum: number; count: number }>();
  private readonly owners = new Map<string, string>();
  add(building: Building3dVisual): void {
    const prefix = building.parcel_id?.split('/')[0],
      owner = prefix?.startsWith('layout-') ? prefix : building.id;
    let town = this.towns.get(owner);
    if (!town) this.towns.set(owner, (town = { sum: 0, count: 0 }));
    if (Number.isFinite(building.ground_z_m)) {
      town.sum += building.ground_z_m;
      town.count++;
    }
    this.owners.set(building.id, owner);
  }
  get(id: string): number | undefined {
    const owner = this.owners.get(id),
      town = owner === undefined ? undefined : this.towns.get(owner);
    return town ? (town.count ? snowLine(town.sum / town.count) : 0) : undefined;
  }
}

/** What paints a scene's buildings in the world view: the flat-colour program and the optional top-view town look. With `slots`, the meshes carry colour slots and the look goes to
 * the look table (buildingsLookTable.ts). */
export function worldPaint(scene: Building3dScene, appearance: UrbanBuildingAppearance, altitudes: TownAltitudes, look?: VolumeTownLook, slots?: BuildingColorSlots): BuildingPaint {
  return {
    appearance: { ...appearance, textured: false, ambience: undefined, lightsOn: undefined },
    materials: scene.materials ?? [],
    collectPalette: false,
    // Edge ink is drawn over the pans (roofInk); it does not change how the overhead plan roofs are coded.
    planRoofs: !!look,
    roofInk: !!slots || !!appearance.edges,
    yardStrips: true,
    snowAltitudes: altitudes,
    look,
    slots,
  };
}
/** Only boxes and crafted house details change the retained meshes. */
export const meshKey = (appearance: UrbanBuildingAppearance): string => (appearance.roof === 'minimal' ? 'boxes' : showsCraftedHouses(appearance) ? appearance.roof! : 'massing');

/** The vertices of the buildings `from` to `to` of a block at a level, all groups in one array: a block of a dense town
 * is built in parts over several work slices, then copied part by part into one buffer (one draw). */
export function blockPart(block: BuildingBlock, level: number, paint: BuildingPaint, seat: BuildingSeat, from: number, to: number, panels?: FacadePanels, drawings?: Uint32Array): Float32Array {
  const finer = block.yard ? 1 : block.nearest,
    drawn = finer ? levelPaint(paint, level - finer) : paint;
  paint.slots?.at(level, drawn.tier);
  paint = drawn;
  level = Math.max(0, level - finer);
  // From afar a flight of steps is the painted street alone.
  const buildings = block.buildings.slice(from, to).filter(b => level === 0 || !b.id.startsWith('city3d-stairs'));
  if (block.yard) return joinParts(buildingBatches(buildings, block.origin, paint, level > 0, undefined, level, seat, undefined, undefined, drawings).map(batch => batch.data));
  const extra = showsCraftedHouses(paint.appearance),
    farTree = (b: Building3dVisual): Building3dVisual => (isBuildingProjection(b) ? b : farTreeBuilding(b, extra));
  if (level !== BOX_LEVEL) return joinParts(buildingBatches(buildings, block.origin, paint, level > 0, undefined, undefined, seat, level > 0 ? farTree : undefined, panels, drawings).map(batch => batch.data));
  // An open volume (a tree dwelling's trunk and crown, a hall on posts) has no body a box could stand for: its box was a
  // solid column and its overview a floating cap, so it keeps its own mesh, or its far one (farTreeBuilding).
  const minimal = paint.appearance.roof === 'minimal';
  // A wall piece (curtain, gate, moat, moat bridge) has no levels: its overview is one cap in one colour, which drew the
  // water, its facing, the bridge and the gate alike. Light quality draws this level up close, so it keeps their faces.
  const keepOpen = (b: Building3dVisual): boolean => (minimal ? b.id.startsWith('city3d-wall:') || (b.id.startsWith('city3d-') && hasOpenVolume(b)) : hasOpenVolume(b));
  const open = buildings.filter(keepOpen),
    boxes = open.length ? buildings.filter(b => !keepOpen(b)) : buildings;
  // The decks of a tree town's walkways are their overview: rails and posts are centimetres wide.
  const decks = open.filter(isCanopy),
    others = decks.length ? open.filter(b => !isCanopy(b)) : open;
  const batches = [
    ...buildingBatches(boxes, block.origin, paint, true, undefined, undefined, seat, b => buildingBox(b, minimal), undefined, drawings),
    ...(decks.length ? buildingBatches(decks, block.origin, paint, true, undefined, undefined, seat, undefined, undefined, drawings) : []),
    ...(others.length ? buildingBatches(others, block.origin, paint, false, undefined, undefined, seat, minimal ? undefined : farTree, undefined, drawings) : []),
  ];
  return joinParts(batches.map(batch => batch.data));
}
function joinParts(parts: readonly Float32Array[]): Float32Array {
  if (parts.length === 1) return parts[0];
  let length = 0;
  for (const part of parts) length += part.length;
  const out = new Float32Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** The level of a building block drawn as boxes, counted from its detailed one. */
const BOX_LEVEL = 2;
/** The level that draws nothing: `block.levels`. */
export const blockHidden = (block: BuildingBlock): number => block.levels;

/** Trees an elven house is made of, side by side: its detail is theirs, not the clump's (1 for any other building). */
const treeCount = (building: Building3dVisual): number =>
  isBuildingProjection(building)
    ? 1
    : Math.max(
        1,
        (building.volumes as OverviewVolume[]).reduce((n, volume) => n + (volume.displayTree ? 1 : 0), 0),
      );
const isCanopy = (building: Building3dVisual): boolean => building.id.startsWith('city3d-canopy:');
const hasOpenVolume = (building: Building3dVisual): boolean => !isBuildingProjection(building) && building.volumes.some((volume: OverviewVolume) => volume.envelope === 'open' && !volume.ruin && !volume.shapePlan);

/** A building as a box: its footprint extruded from the bottom of its footing to its height, with a flat roof of its roof
 * cover (a cartographic projection, which eachBuildingTriangle draws so, with the same id, culture and use, so the same
 * paint): on a slope the box reaches the ground downhill as the full mesh does.
 * Terrain structures (walls, bridges, quays) and projections stay as they are at their overview. */
export function buildingBox(building: Building3dVisual, minimal = false): Building3dVisual {
  if (!Number.isFinite(buildingGround(building)) || (minimal && building.id.startsWith('city3d-'))) return building;
  const roof_footprint = minimal || !building.roof_footprint.length ? building.footprint : building.roof_footprint;
  if (isBuildingProjection(building)) return roof_footprint === building.roof_footprint ? building : { ...building, roof_footprint };
  // The iterator has a cheap breached-wall overview. A projection would
  // fill in every opening and put a roof over the entire ruin in Low.
  // So has a home built from a plan.
  if (!building.volumes.length || building.volumes.some((v: OverviewVolume) => v.ruin || v.shapePlan)) return building;
  // The lowest detail keeps a myconid dwelling's fruiting bodies, simplified (craftedRoofMesh.ts fungalLowBuilding).
  const fungal = minimal ? fungalLowBuilding(building) : undefined;
  if (fungal) return fungal;
  const base_z_m = [...building.volumes.map(v => v.foundation), ...(building.structural_foundations ?? [])].reduce((low, f) => (f ? Math.min(low, f.z_min_m) : low), building.ground_z_m),
    footed: FootedProjection = { base_z_m };
  return {
    ...building,
    ...footed,
    roof_footprint,
    projection: 'native-building-visual-1',
    height_m: building3dHeight(building),
    materials: building.volumes[0].materials,
    volumes: undefined,
    structural_features: undefined,
    structural_foundations: undefined,
  } as unknown as Building3dVisual;
}

/** Pixels a building spans (its smaller side, the block's mean) from which it is drawn detailed, as an overview (capped
 * bodies), as a box; under the last, nothing (the drape's town plan carries it). */
const LEVEL_PIXELS = [10, 6, 3];
/** Pixels per metre from which the houses next to the camera take their finest level, whatever the view depth: frames, rafter ends and ridge
 * tiles, a decimetre or two wide, are then a pixel or more. It goes by the metre: a large building holds no larger details than a hut. */
const NEAREST_SCALE = 10;
/** Pixels per metre from which Extra and Ultra draw their own houses. Farther off, those of High have their doors and windows at a tenth of the vertices. */
const CRAFTED_SCALE = 4;
/** The view depth divides these sizes, but no farther than this: windows and dormers of a house four pixels wide are smaller than a pixel. Meshed all the same at the greatest depth,
 * those of a town of 250,000 people kept a zoom out busy for half a minute per view and filled the page's memory. */
const LEAST_PIXELS = [4, 1.5, 0];
const levelPixels = (block: BuildingBlock, level: number, depth: number, boxed: Boxing): number =>
  level < 0 ? block.width * (level === -1 && boxed !== 'nearest' ? CRAFTED_SCALE : NEAREST_SCALE) : Math.max(LEVEL_PIXELS[level] / depth, Math.min(LEVEL_PIXELS[level], LEAST_PIXELS[level]));
/** Yards (pixels per metre): no lot boundary past where the houses are three-pixel boxes (a 10 m house spans three pixels at
 * 0.3); until then it is a line. The depth setting moves both. */
const YARD_HIDDEN = 0.15;
/** Over this many times the hidden size a boundary stands at its full height; under it, it sinks (WORLD_BUILDING_VS). */
const YARD_SINKS = 2;
/** Pixels per metre between which the boundaries rise from the ground at a depth setting, into `out`. */
export function yardRise(depth: number, out: [number, number]): [number, number] {
  out[0] = YARD_HIDDEN / depth;
  out[1] = YARD_SINKS * out[0];
  return out;
}
/** Side of the house a boundary is weighed with in the triangle budget (m): both coarsen together. */
export const YARD_HOUSE = 9;

/** Keep the current detail near a threshold, including where an overhead fence panel becomes edge-on. `fine`: the look draws every pale of
 * the boundaries next to the camera (level 0). */
export function yardBlockLevel(block: BuildingBlock, pixels: number, previous = 0, projectedHeight = Infinity, depth = 1, fine = false): number {
  const hidden = blockHidden(block);
  if (pixels * depth < YARD_HIDDEN * (previous === hidden ? 1.15 : 1)) return hidden;
  const flat = projectedHeight < (previous <= 1 ? 0.85 : 1);
  if (fine && !flat && pixels >= NEAREST_SCALE * (previous === 0 ? 1 - LEVEL_HYSTERESIS : 1)) return 0;
  return 1 + Math.max(flat ? 1 : 0, yardLod(pixels, Math.max(0, previous - 1)));
}

/** Level of buildings of a block whose mean building spans `pixels` CSS px (per metre for yards), `blockHidden` for
 * nothing. `boxed`: the buildings are boxes however near (a fast look); yards keep their levels. The layer adds hysteresis
 * (blockLevelHeld) and keeps budget demotions until the frame has room again (buildingsLayer.ts select).
 * Depth extends the projected-size thresholds; at maximum every building remains at least a box. */
export function blockLevel(block: BuildingBlock, pixels: number, boxed: Boxing = false, depth = 1, keepFar = false): number {
  const hidden = blockHidden(block);
  if (block.yard) return yardBlockLevel(block, pixels, 0, Infinity, depth, finePales(boxed));
  if (block.boardwalk) return keepFar || depth >= VIEW_DEPTH_MAX || pixels * depth >= 3 ? 0 : hidden;
  for (let i = finest(block, boxed); i < LEVEL_PIXELS.length; i++) if (pixels >= levelPixels(block, i, depth, boxed)) return block.nearest + i;
  return keepFar || depth >= VIEW_DEPTH_MAX ? block.nearest + BOX_LEVEL : hidden;
}
/** The look draws every pale of the boundaries next to the camera. */
export const finePales = (boxed: Boxing): boolean => boxed === 'rich' || boxed === 'crafted';
/** The finest level of a block in a look, counted from its detailed one. */
const finest = (block: BuildingBlock, boxed: Boxing): number => (boxed === 'rich' ? -block.nearest : boxed === 'nearest' || boxed === 'crafted' ? -Math.min(1, block.nearest) : boxed === 'overview' ? 1 : boxed ? BOX_LEVEL : 0);
/** Relative band around each LEVEL_PIXELS threshold inside which a block keeps the level it showed last frame. */
export const LEVEL_HYSTERESIS = 0.2;
/** blockLevel with hysteresis: `previous` (the level the unit showed last frame, `blockHidden` for nothing, -1 none) is
 * kept while the size stays within LEVEL_HYSTERESIS of its band, so a gesture that hovers at a threshold does not swap
 * meshes back and forth. */
export function blockLevelHeld(block: BuildingBlock, pixels: number, previous: number, boxed: Boxing = false, depth = 1, keepFar = false): number {
  const raw = blockLevel(block, pixels, boxed, depth, keepFar);
  if (previous < 0 || previous === raw || block.yard) return raw;
  if (block.boardwalk) {
    const threshold = 3 * (previous === 0 ? 1 - LEVEL_HYSTERESIS : 1 + LEVEL_HYSTERESIS);
    return keepFar || depth >= VIEW_DEPTH_MAX || pixels * depth >= threshold ? 0 : blockHidden(block);
  }
  const hidden = blockHidden(block),
    min = finest(block, boxed),
    held = previous - block.nearest,
    low = 1 - LEVEL_HYSTERESIS,
    high = 1 + LEVEL_HYSTERESIS;
  if (previous === hidden) return raw !== hidden && !keepFar && depth < VIEW_DEPTH_MAX && pixels < levelPixels(block, BOX_LEVEL, depth, boxed) * high ? hidden : raw;
  if (held < min || held >= LEVEL_PIXELS.length) return raw;
  const above = held === min || pixels < levelPixels(block, held - 1, depth, boxed) * high,
    below = pixels >= levelPixels(block, held, depth, boxed) * low || (held === BOX_LEVEL && (keepFar || depth >= VIEW_DEPTH_MAX));
  return above && below ? previous : raw;
}
/** blockLevel's `boxed` for a roof mode and a look: minimal roofs are always boxes; a fast look (`light`) draws boxes, or
 * overviews for the roofs a box would flatten (flat, crafted). It changes how buildings are drawn, never which:
 * blockLevel hides a block at the same size in every look, and open volumes keep their mesh at the box level (blockPart). */
export const lookBoxing = (roof: RoofMode | undefined, light: boolean, near = false): Boxing =>
  roof === 'minimal' || (light ? (roof === 'flat' || craftedMode(roof) ? 'overview' : true) : near && roof === 'v2' ? 'nearest' : craftedMode(roof) ? (near ? 'rich' : 'crafted') : false);
/** The finest level a look draws: boxes (true), overviews, the detailed houses (false), next to the camera those of Extra (`nearest`), or those
 * of Extra on without (`crafted`) or with (`rich`) their trim. */
export type Boxing = boolean | 'overview' | 'nearest' | 'crafted' | 'rich';
