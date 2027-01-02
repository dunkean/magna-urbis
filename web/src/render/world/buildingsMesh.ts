import type { FacadePanels } from './buildingsPanels';
import { visualEffects } from '../visualEffects';
import { houseFittings } from './houseFittings';
import { craftedMode } from '../roofMode';
import { createUltraRoof } from '../../v2/atelier/ultraRoof';
/**
 * Vertices of town buildings, built on the CPU from the display scene (city3d meshes, farms, walls, yards): the faces
 * of each building (eachBuildingTriangle) with their paint (culture tint, cover and wall material classes, snow), in
 * groups that one program state draws.
 *
 * The map and standalone building preview share the vertex builder. `BuildingSeat` sets where each vertex stands.
 *
 * Vertex layout (BUILDING_STRIDE floats): x and y relative to the block origin in the GL frame of the 3D view
 * (x, height, y south), the normal in that frame scaled by 1 + code / 32 (material class, town grain and drawing layer),
 * then either the colour (flat program) or uv + material layer (textured program), then the seat's second value.
 *
 * The tilted world view keeps no colour in its vertices (`BuildingPaint.slots`): a face carries a colour slot, an index
 * into the look table of the style on screen (buildingsLookTable.ts), which `slotLooks` fills with the paint the colour
 * mode writes (`faceLook`, one code). Its normal's length then holds only what no look changes (lit windows, lot
 * boundary strips, crafted drawing layers), and its three colour floats are the slot (signed by the V1 roof edges) and
 * the night light of the wall, or uv + slot on a crafted face. Another style, season or ambience swaps the table.
 */
import type { HouseMaterial, MaterialPattern } from '../../../../rust/bridge/housesContract';
import { isRoofFittingMaterial, roofEdgeMasks } from '../roofEdges';
import { boundaryOf } from '../craftedBoundaries';
import { craftedMageCity } from '../craftedMageCity';
import { includeCraftedMassing } from '../craftedMassingBounds';
import { roofCourseDirection, roofGrain, coverLayer, wallLayer, layerExtent, MATERIALS, type CoverGrain } from '../buildingMaterials';
import { buildingPaintHash, houseKey } from '../buildingPalette';
import { paintedTint } from '../city/model/paint';
import { roofPlaneLight, type RoofSun } from '../roofPlaneLight';
import { buildingHeat, nightSnow, roofSnowShare, snowRoofTint } from '../roofSnow';
import { roofSnowGrade } from '../cityBuildingPalette';
import { mapGroundSnow } from '../seasonPalette';
import { townCrownColor } from '../cityGrove';
import { drawnEaves, hasGutters, renderedOver } from '../houseTypeFront';
import { underEaves } from '../houseTrim';
import { buildingPaint, showsCraftedHouses, type UrbanBuildingAppearance } from '../urbanBuildingStyle';
import { building3dHeight, eachBuildingTriangle, isBuildingProjection, isYardMesh, type Building3dVisual, type BuildingTriangle, type OverviewVolume } from '../urbanBuildingGeometry';
import type { BuildingFeatureLod } from '../urbanBuildingFeatureLod';
import { hallFronted } from '../city3d/hallFront';
import { massingLookOf, OPENING } from '../city3d/materials';
import { volumeRoofPaint, volumeWallColor, type VolumeTownLook } from '../city/buildingLook';
import type { CityBuilding } from '../city/model/contract';
import { houseWallStyle, plasteredTimber } from '../houseWallArt';
import type { BuildingColorSlots, FaceOf, PaintTier } from './buildingsSlots';
import { addDrawing, houseSurfaceLayer, HOUSE_TILE_LAYERS } from '../houseSurfaceTexture';
import { roofFaceForm } from '../houseRoofArt';
import { houseSurfaceMapper } from '../houseSurfaceUv';
import { cityPaletteLook } from '../style/cityPalette';
import { electricTown } from '../cityNight';
import { houseRecord } from '../houseTypes';
import { townOf } from '../houseNeighbours';
import { DERELICT, houseWear, PLAIN_WEAR, underRender, wearCode } from '../houseWear';
import { wornPieces } from './houseWearPieces';
import { frontGlass, frontPaint, LEAF_SHARE, openingStyle, type FrontPaint } from '../houseFrontPaint';

export type Vec3 = [number, number, number];
/** min x, min y, min z, max x, max y, max z (map metres, absolute heights). */
export type BuildingBounds = [number, number, number, number, number, number];
export const BUILDING_STRIDE = 10;
/** Slots per texture row. A look with house inset keeps its transforms in the second half of each row. */
export const LOOK_TABLE_WIDTH = 1024;

/** Bounds of a building with its foundations and structural features. */
export function buildingBounds(building: Building3dVisual, crafted = false): BuildingBounds {
  if (crafted && building.culture?.culture === 'wizard-city' && !isBuildingProjection(building)) building = craftedMageCity(building);
  const box: BuildingBounds = [Infinity, Infinity, building.ground_z_m, -Infinity, -Infinity, building.ground_z_m + building3dHeight(building)];
  const features = isBuildingProjection(building) ? [] : building.structural_features;
  for (const surface of [building.footprint, building.roof_footprint, ...features.map(f => f.surface)])
    for (const shape of surface)
      for (const p of shape.outer) {
        box[0] = Math.min(box[0], p.x);
        box[1] = Math.min(box[1], p.y);
        box[3] = Math.max(box[3], p.x);
        box[4] = Math.max(box[4], p.y);
      }
  if (!isBuildingProjection(building)) for (const foundation of [...building.volumes.map(v => v.foundation), ...(building.structural_foundations ?? [])]) if (foundation) box[2] = Math.min(box[2], foundation.z_min_m);
  for (const feature of features) {
    box[2] = Math.min(box[2], feature.z_m);
    box[5] = Math.max(box[5], feature.z_m + feature.height_m);
  }
  for (const feature of features)
    for (const p of feature.vertices3d) {
      const point = [p.x, p.y, p.z];
      for (let i = 0; i < 3; i++) {
        box[i] = Math.min(box[i], point[i]);
        box[i + 3] = Math.max(box[i + 3], point[i]);
      }
    }
  if (crafted && !isBuildingProjection(building) && building.volumes.length) {
    const boundary = boundaryOf(building);
    if (boundary) {
      for (const line of boundary.lines)
        for (const p of line.points) {
          const pad = line.half + 0.48;
          box[0] = Math.min(box[0], p.x - pad);
          box[1] = Math.min(box[1], p.y - pad);
          box[2] = Math.min(box[2], p.g - 0.2);
          box[3] = Math.max(box[3], p.x + pad);
          box[4] = Math.max(box[4], p.y + pad);
          box[5] = Math.max(box[5], p.g + line.height + Math.max(0.85, line.height * 0.22));
        }
    } else includeCraftedMassing(building, box);
  }
  return box;
}

/** Terrain structures (city walls, bridges, quays, harbours) follow the relief whole: they have no ground level of
 * their own (Infinity). A building keeps its real height above its ground. */
export const buildingGround = (building: Building3dVisual): number => (/^city3d-(wall|bridge|quay|harbour|stairs)/.test(building.id) || !Number.isFinite(building.ground_z_m) ? Infinity : building.ground_z_m);

/** Where a vertex stands: fills `out[0]` (the vertex's second float) and `out[1]` (its last float). `ground` is
 * buildingGround(building), or the one of a body standing lower; `faceGround` the ground under this point when the face follows the terrain (yards). */
export interface BuildingSeat {
  (building: Building3dVisual, ground: number, x: number, y: number, z: number, faceGround: number | undefined, out: Float64Array): void;
  /** What seats a building on its own ground, which needs no relief: another thread makes the same seat (worldSeat). */
  own?: { exaggeration: number; scaleInShader: boolean };
}
/** The separate 3D view: the absolute height, and the ground of the vertex its shader lifts with the exaggeration. */
const viewSeat: BuildingSeat = (_building, ground, _x, _y, z, faceGround, out) => {
  out[0] = z;
  out[1] = faceGround ?? Math.min(z, ground);
};

/** The building as its detail draws it: the towers of the mages are remade for Extra and Ultra. */
export const buildingPainted = (building: Building3dVisual, { appearance }: Pick<BuildingPaint, 'appearance'>): Building3dVisual =>
  building.culture?.culture === 'wizard-city' && showsCraftedHouses(appearance) && !isBuildingProjection(building) ? craftedMageCity(building) : building;

/** What paints the faces: the appearance, the scene's material catalogue, the town altitudes that set the snow. */
export interface BuildingPaint {
  /** Workshop viewer can switch detail independently of the active town. */
  ultra?: boolean;
  /** Houses next to the camera: at High as Extra draws them farther off, at Extra and Ultra with their trim (houseTrim.ts). */
  near?: 'plain' | 'rich' | 'full';
  /** Whose paint a level takes (levelPaint): the houses of Extra at the default detail, or those of High far off at Extra and Ultra. */
  tier?: PaintTier;
  /** A cutaway viewer needs the very same painted exterior, in its pickable
   * vertex format. Consume the face here before the static GPU packing. */
  onFace?: (face: BuildingTriangle, color: Vec3, cls: number, layer: number, uv: ReturnType<ReturnType<typeof houseSurfaceMapper>> | undefined) => void;
  appearance: UrbanBuildingAppearance;
  sun?: RoofSun;
  materials: readonly HouseMaterial[];
  /** Keep the separate 3D viewer's inspectable list of distinct face colours. */
  collectPalette?: boolean;
  /** Mark house roof materials for the world plan shader. */
  planRoofs?: boolean;
  /** The world shader reads V1 roof edge coordinates from the sign bits of vertex colours. */
  roofInk?: boolean;
  /** The coarse levels of lot boundaries are strips that WORLD_BUILDING_VS widens (urbanBuildingGeometry.ts yardStrip). */
  yardStrips?: boolean;
  /** Mean ground of the town of a building (by id), which sets its snow (roofSnow.ts townRoofAltitudes). */
  snowAltitudes: { get(id: string): number | undefined };
  /** The tilted world view: the top view's town look. A massing roof face of a building the town draws takes the
   * colour of its pan there, light of its slope included (volumeRoofPaint), and is marked painted (its grain gain on
   * the normal's length, see `faceCode`); its walls take the town's wall colour and keep the volume's light. */
  look?: VolumeTownLook;
  structureColor?: (id: string, material: string) => string | undefined;
  /** The world view: faces carry colour slots gathered here instead of colours (see the header). */
  slots?: BuildingColorSlots;
}
/** What rides on the normal's length, 1 + code / 32: the material class (0 to 32), plus 64 times the grain gain of a
 * face painted by the town look in sixteenths (1 to 15; 0: not painted). Decoded by WORLD_BUILDING_VS. */
const faceCode = (cls: number, gain: number | undefined): number => cls + (gain === undefined ? 0 : 64 * Math.max(1, Math.min(15, Math.round(gain * 15))));
/** One group of faces drawn with one program state. `palette`: distinct colours of its faces (inspection). */
export interface BuildingBatchData {
  color: Vec3;
  tint: Vec3;
  recolored: boolean;
  vcolor: boolean;
  palette: Vec3[];
  stride: number;
  data: Float32Array;
}

function rgb(color: string): Vec3 {
  if (color.startsWith('rgb'))
    return color
      .match(/[\d.]+/g)!
      .slice(0, 3)
      .map(Number)
      .map(v => v / 255) as Vec3;
  return [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255) as Vec3;
}
/** Material layer of a display material id `city3d:<cover|wall|road>:<key>` (city3d/materials.ts). Returns -1 for any other material. */
function materialLayer(id: string | undefined): number {
  const m = /^city3d:(cover|wall|road):(.+)$/.exec(id ?? '');
  if (!m) return -1;
  return m[1] === 'cover' ? coverLayer(m[2]) : m[1] === 'wall' ? wallLayer(m[2]) : (MATERIALS.road[m[2]] ?? -1);
}
/** Procedural grain classes of the flat-colour program (materialGrain, buildingsShader.ts). Roof covers take the class
 * of the family the 2D plan gives the same pan (`roofGrain`: cover, flatness, culture), so both views show one cover;
 * wall materials follow. At most 31 (all in use): the class is stored in thirty-seconds on the normal's length. */
const ROOF_CLASS: Record<CoverGrain, number> = { tile: 1, pantile: 2, glazed: 3, slate: 4, slab: 5, paving: 6, thatch: 7, reed: 8, palm: 9, turf: 10, shingle: 11, bark: 12, bamboo: 13, earth: 14, lime: 15, metal: 16, felt: 17, hide: 18 };
/** Walls: lime plaster (rain streaks), timber frame (posts and rails under the plaster), boards and logs, brick, stone
 * courses, adobe and rammed earth, wattle and daub, upright bamboo, coral rag, hide (the stitched skins of the tent roof). */
const WALL_CLASS: Record<string, number> = {
  plaster: 19,
  timber: 20,
  wood: 21,
  brick: 22,
  stone: 23,
  earth: 24,
  wattle: 25,
  bamboo: 26,
  coral: 27,
  hide: 18,
  // Modern walls: cut limestone in large dressed courses, board-marked concrete (formwork panels, stains), curtain
  // wall (a regular grid of mullions on a smooth surface), steel cladding (the standing-seam class: upright joints).
  ashlar: 29,
  concrete: 30,
  glass: 31,
  steel: 16,
};
/** What a flat-coloured face carries above its colour, on the integer part of its red channel (red + 2 x extra, decoded
 * by FACE_EXTRA_GLSL): 1 to 15, the share of a full snow mantle on a roof face in fifteenths, which the shader lays over
 * the cover; 16 + 1 to 15, the light that falls at night on a wall from a lit door or window of it, whose place then rides
 * the same way on green (along the wall, half metres modulo 32 m) and blue (height above the ground, half metres). */
const GLOW_EXTRA = 16;
const snowExtra = (snow: number): number => Math.max(1, Math.min(15, Math.round(snow * 15)));
/** Walls lit by electric light: their cities burn brighter than hearths and lanterns. Their levels, 11 to 15, stand above every
 * lantern's (nightGlow): the shader lights their storeys from afar (cityWindows). */
const ELECTRIC_WALLS = new Set(['concrete', 'glass', 'steel']);
/** Tall buildings without storeys of rooms. */
const WINDOWLESS = /church|cathedral|temple|mosque|minaret|shrine|pagoda|worship|religious|monument|stadium|arena|silo|tank|chimney|wall|gate|beacon|lighthouse|defensive|castle/;
/** Night light of the doors and windows of a house, 0 (dark) to 10: whether its people are up (its use and its own draw),
 * and its size. Nobody lives in monuments, halls and stores: their walls stay dark. */
function nightGlow(fn: string | undefined, height: number, draw: number, monument: boolean): number {
  const up = monument ? 0 : fn === 'mixed' ? 0.9 : fn === 'domestic' ? 0.85 : fn === 'workshop' ? 0.45 : 0;
  return draw < up ? Math.round(10 * Math.min(1, 0.55 + 0.04 * height) * (0.6 + (0.4 * draw) / up)) : 0;
}
/** A wall triangle written this building, waiting for the lit opening nearest it, and those openings. */
interface LitWall {
  batch: BuildingBatchData;
  at: number;
  normal: readonly number[];
  plane: number;
  low: number;
  high: number;
  level: number;
  /** Bays and window of its storeys, for the shader. */
  bays: number;
}
interface LitOpening {
  normal: readonly number[];
  plane: number;
  along: number;
  height: number;
}
/** Place along a wall, in the metres of the block (FACE_EXTRA_GLSL reads the same from the face normal). */
const alongWall = (x: number, y: number, normal: readonly number[]): number => (y * normal[0] - x * normal[1]) / (Math.hypot(normal[0], normal[1]) || 1);
/** Writes the light of the lit opening of its plane on each wall triangle, the lowest one (a door) first: both triangles
 * of a wall take the same. Boxes and overviews draw no opening: one stands every 32 m of their walls, in its own place. */
function lightWalls(walls: readonly LitWall[], openings: readonly LitOpening[], drawn: boolean, crafted: boolean, slotted: boolean): void {
  // `at` is the place in a batch that may have grown since: its data is read from the batch.
  for (const wall of walls) {
    let lit: LitOpening | undefined;
    for (const o of openings)
      if (o.along > wall.low - 0.5 && o.along < wall.high + 0.5 && Math.abs(o.plane - wall.plane) < 0.35 && o.normal[0] * wall.normal[0] + o.normal[1] * wall.normal[1] > 0.95 && (!lit || o.height < lit.height - 0.1 || (o.height < lit.height + 0.1 && o.along < lit.along)))
        lit = o;
    const place = !drawn || crafted ? (wall.level > 10 && slotted ? wall.low : undefined) : wall.bays;
    if (!lit && place === undefined) continue;
    const along = lit ? lit.along : place!,
      height = lit ? lit.height : 1.4,
      data = wall.batch.data,
      q = Math.floor((((along % 32) + 32) % 32) * 2) % 64,
      h = Math.max(0, Math.min(63, Math.round(height * 2)));
    for (let i = 0; i < 3; i++) {
      const at = wall.at + i * BUILDING_STRIDE;
      const add = (k: number, v: number): void => {
        const c = data[at + k];
        data[at + k] = c < 0 || Object.is(c, -0) ? c - v : c + v;
      };
      // A slotted face keeps its slot on the first float: the light and its place ride on the other two.
      if (slotted) {
        add(7, GLOW_EXTRA + wall.level + 32 * q);
        add(8, h);
        continue;
      }
      add(6, 2 * (GLOW_EXTRA + wall.level));
      add(7, 2 * q);
      add(8, 2 * h);
    }
  }
}
/** Class of a window lit at night (city3d/materials.ts `LIT_WINDOW`), in every appearance and in both programs: past the
 * grain classes, it only tells the shaders which faces glow (buildingNight). */
const LIT_CLASS = 32;
/** `door`, `window`: an opening of the crafted drawings. `entry`, `light`: the plain rectangle of the other details, whose
 * joinery the shader draws (OPENING_GLSL). */
type Aperture = 'door' | 'window' | 'entry' | 'light';
/** The uses whose windows may have shutters. */
const SHUTTERED = /^(?!.*mill).*(dwelling|house|lodging|inn|shop|craft|workshop)/;
/** Added to the style of an opening on its third paint channel, which no other vertical face takes this high. */
const OPENING_MARK = 64;
const DOOR_COLOR = rgb('#826549');
const GER_CLOTH = { roof: rgb('#e7ddca'), wall: rgb('#e4d8bf') };
/** Classes of a lot boundary strip, whose normal holds the side of the line of each vertex: a side face, the level top. */
const STRIP_SIDE_CLASS = 33,
  STRIP_TOP_CLASS = 34;
/** What a material id says, read once per id: a town has a few thousand of them and millions of triangles. */
interface MaterialRead {
  /** The `@rrggbb` / `@rgb` tint at its end, and the id without it. */
  tint: RegExpExecArray | null;
  id: string;
  /** Kind and name of a display material `city3d:<cover|wall>:<key>`, without its tint. */
  display: RegExpExecArray | null;
  /** A door or a window, lit or not; the same, unlit. */
  opening: boolean;
  unlit: string;
  /** The cover a roof face has for the snow; undefined where no snow lies. */
  cover?: string;
  /** Snow may lie on it. */
  snowy: boolean;
  fitting: boolean;
}
const materialReads = new Map<string, MaterialRead>();
let lastRaw: string | undefined, lastRead: MaterialRead | undefined;
function readMaterial(raw: string): MaterialRead {
  if (raw === lastRaw) return lastRead!;
  let read = materialReads.get(raw);
  if (!read) {
    if (materialReads.size > 8192) materialReads.clear();
    const tint = /@([0-9a-f]{6}|[0-9a-f]{3})$/.exec(raw),
      id = tint ? raw.slice(0, tint.index) : raw;
    materialReads.set(
      raw,
      (read = {
        tint,
        id,
        display: /^city3d:(cover|wall):([a-z]+)$/.exec(id),
        opening: id === 'city3d:wall:opening' || id === 'city3d:wall:lit',
        unlit: raw.replace(/^city3d:wall:lit(?=@|$)/, 'city3d:wall:opening'),
        cover: /^city3d:cover:([a-z]+)/.exec(raw)?.[1],
        snowy: !/^city3d:(wall|tree|road|water)/.test(raw),
        fitting: isRoofFittingMaterial(raw),
      }),
    );
  }
  lastRaw = raw;
  return (lastRead = read);
}
const displayMaterial = (id: string): RegExpExecArray | null => readMaterial(id).display;
const materialTint = (raw: string | undefined): RegExpExecArray | null => readMaterial(raw ?? '').tint;
/** Math.hypot costs ten times this. */
const length2 = (x: number, y: number): number => Math.sqrt(x * x + y * y);
const length3 = (v: readonly number[]): number => Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
/** Grain class of a face from its display material id `city3d:<cover|wall>:<key>`; 0 (no grain) for openings, roads,
 * trees, snow huts, ruins and native materials. */
function materialClass(id: string | undefined, normal: readonly number[], culture: string, crafted = false): number {
  const m = displayMaterial(id ?? '');
  if (!m) return 0;
  // Close up, the timber walls of these towns are render between posts: the boards are drawn by their own faces.
  if (crafted && m[2] === 'timber' && plasteredTimber.has(culture)) return WALL_CLASS.plaster;
  if (m[1] === 'wall') return WALL_CLASS[m[2]] ?? 0;
  const grain = roofGrain(m[2], Math.abs(normal[2]) > 0.995 * (length3(normal) || 1), culture);
  return grain ? ROOF_CLASS[grain] : 0;
}

const roofPatterns: Record<MaterialPattern, string> = { tile: 'tile', thatch: 'thatch', wood: 'shingle', stone: 'slab', earth: 'earth', fabric: 'felt', snow: 'snow', plain: 'lime' };
const wallPatterns: Record<MaterialPattern, string> = { tile: 'brick', thatch: 'wattle', wood: 'wood', stone: 'stone', earth: 'earth', fabric: 'hide', snow: 'snow', plain: 'plaster' };
/** Native plans use catalogue IDs. Massing plans also distinguish covers with the same grain, such as zinc and lead. */
export function craftedLayer(face: BuildingTriangle, id: string, culture: string, patterns: Map<string, MaterialPattern>, role: string): number {
  // An ornament can tint an already-painted material again (mushroom caps, gills and skirts).
  // The face colour keeps that last tint; the drawing follows the underlying construction.
  const tint = id.indexOf('@');
  if (tint >= 0 && id.startsWith('city3d:')) id = id.slice(0, tint);
  if (id === 'city3d:tree:trunk') return houseSurfaceLayer('wall', culture, 'trunk');
  if (id === 'city3d:tree:crown') return houseSurfaceLayer('roof', culture, 'canopy');
  const m = displayMaterial(id);
  // A porch post is a single upright, even where façades are built
  // from horizontal logs. Both triangles span the whole rectangular post.
  if (m?.[1] === 'wall' && (m[2] === 'wood' || m[2] === 'timber') && houseWallStyle(culture, m[2]) === 'logs') {
    const [a, b, c] = face.points;
    const span = Math.max(length2(a[0] - b[0], a[1] - b[1]), length2(a[0] - c[0], a[1] - c[1]), length2(b[0] - c[0], b[1] - c[1]));
    const height = Math.max(a[2], b[2], c[2]) - Math.min(a[2], b[2], c[2]);
    // The thin boards and raking braces are also cut from a single piece.
    if (span < 0.42 || height < 0.24 || (face.material && Math.abs(face.normal[2]) > 0.1)) return houseSurfaceLayer('wall', culture, 'joinery');
  }
  if (m?.[1] === 'wall') return m[2] in WALL_CLASS ? houseSurfaceLayer('wall', culture, m[2]) : 0;
  if (m?.[1] === 'cover') return houseSurfaceLayer('roof', culture, m[2], roofFaceForm(face.normal, role));
  if (id && id !== face.materials.coating && id !== face.materials.cladding) return 0;
  const pattern = patterns.get(id);
  const roof = face.surface === 'roof';
  if (id && !pattern) return 0;
  return roof ? houseSurfaceLayer('roof', culture, id, roofFaceForm(face.normal, role), roofPatterns[pattern ?? 'plain']) : houseSurfaceLayer('wall', culture, wallPatterns[pattern ?? 'plain']);
}
/** Texture coordinates (in tiles) of a point of a face, in world metres: vertical faces along the face and down (image upright),
 * pitched faces u along the ridge and v down the slope (stretched by the slope), flat faces on the plan. */
function faceUv(p: readonly number[], normal: readonly number[], layer: number, flatDirection: number): [number, number] {
  if (layer < 0) return [0, 0];
  const e = layerExtent(layer),
    nx = normal[0],
    ny = normal[1],
    nz = Math.abs(normal[2]),
    h = Math.hypot(nx, ny);
  if (nz < 0.3 && h > 1e-6) return [(p[0] * -ny + p[1] * nx) / h / e, -p[2] / e];
  const dx = h < 0.02 ? Math.cos(flatDirection) : nx / h,
    dy = h < 0.02 ? Math.sin(flatDirection) : ny / h;
  return [(p[0] * dy - p[1] * dx) / e, (p[0] * dx + p[1] * dy) / Math.max(nz, 0.2) / e];
}

/** The paint of one building's faces, whatever writes it (buildingBatches in colour mode, slotLooks for a look table). */
interface BuildingInk {
  building: Building3dVisual;
  culture: string;
  tone: number;
  role: string;
  house: boolean;
  /** Drawn from its own plan (shapes/solid.ts), which chose its covers: they keep their colour at every level and distance. */
  planned: boolean;
  /** A crafted house (showsCraftedHouses): its detail paint stays its own. */
  crafted: boolean;
  /** A timber house without posts on its walls. */
  rendered: boolean;
  buildingValue?: number;
  /** Value factors of the painted roof fittings on their roof's colour (CityPaletteLook.roofFittings). */
  fittings?: Readonly<{ chimney: number; skylight: number }>;
  inset?: [number, number, number];
  /** Its town item, when its faces take the top view's look. */
  item?: CityBuilding;
  catalogue: { materials: HouseMaterial[] };
  /** The colour of each surface and material, read for its first face. */
  colors: Map<string, Vec3>;
  colorSlots?: BuildingTriangle['materials'];
  /** Its ground snow (mapGroundSnow), which its roof faces hold a share of. */
  snow: number;
  /** Its age, as the look table carries it (houseWear.ts). */
  wear: number;
  /** Its panes, read for its first window. */
  glass?: Vec3;
  /** The paint of its joinery, read for its first opening. */
  front?: FrontPaint;
  /** The colours of its plain door and windows. */
  entry?: Vec3;
  light?: Vec3;
  /** The last roof face painted by the town look (the triangles of one face come in a row, with the same normal and slots). */
  lastNormal?: BuildingTriangle['normal'];
  lastSlots?: BuildingTriangle['materials'];
  lastRoof?: { color: Vec3; gain: number; family: number };
}
/** Its age: the one chosen for it or its town, else that of its own life. */
const wearOf = (building: Building3dVisual, paint: BuildingPaint): number => houseWear(building, paint.appearance.wear ? { wear: paint.appearance.wear, ownWear: true } : paint.look?.item(building.id)?.paint);
function buildingInk(building: Building3dVisual, paint: BuildingPaint): BuildingInk {
  const appearance = paint.appearance,
    ground = buildingGround(building),
    house = Number.isFinite(ground) && !building.id.startsWith('city3d-') && !isYardMesh(building),
    programme = (building as unknown as { programme?: { role?: string; landmark?: boolean } }).programme,
    textured = !!appearance.textured && !craftedMode(appearance.roof);
  const look = cityPaletteLook(paint.look?.frame.palette);
  const paintedHouse = house && appearance.diagnostic === 'none';
  let inset: BuildingInk['inset'];
  if (look.houseInset && paintedHouse && !programme?.landmark) {
    const [x0, y0, , x1, y1] = buildingBounds(building);
    if (x1 > x0 && y1 > y0) inset = [(x0 + x1) / 2, (y0 + y1) / 2, Math.min(0.065, (2 * look.houseInset) / Math.max(x1 - x0, y1 - y0))];
  }
  return {
    building,
    culture: building.culture?.culture ?? '',
    tone: Math.round((buildingPaintHash(houseKey(building)) / 0xffffffff) * 15) / 15,
    role: `${programme?.role ?? ''}${programme?.landmark ? ' monument' : ''}`,
    house,
    crafted: house && showsCraftedHouses(appearance),
    planned: paintedHouse && appearance.style !== 'silhouette' && !!(building.volumes as OverviewVolume[] | undefined)?.some(v => v.shapePlan),
    rendered: house && renderedOver(building as Parameters<typeof renderedOver>[0]),
    buildingValue: paintedHouse ? look.buildingValue : undefined,
    fittings: paintedHouse ? look.roofFittings : undefined,
    inset,
    item: paint.look && (!textured || paint.look.paints?.has(building.id)) && appearance.diagnostic === 'none' ? paint.look.item(building.id) : undefined,
    catalogue: { materials: paint.materials as HouseMaterial[] },
    colors: new Map(),
    snow: appearance.style !== 'silhouette' && appearance.diagnostic === 'none' ? mapGroundSnow(paint.snowAltitudes.get(building.id) ?? building.ground_z_m, appearance.roofSnow) : 0,
    wear: paintedHouse && appearance.style === 'cartographic' ? wearCode(wearOf(building, paint), appearance.roof === 'flat' ? PLAIN_WEAR : underRender(building.culture?.culture ?? '')) : 0,
  };
}
/** The colour of a face before its snow (aperture joinery included), the town look's paint of its pan, and its grain
 * class: what both the vertex colours and the look tables write. */
function faceLook(ink: BuildingInk, face: FaceOf, raw: string, aperture: Aperture | undefined, paint: BuildingPaint): { color: Vec3; townRoof?: { color: Vec3; gain: number; family: number }; cls: number } {
  const appearance = paint.appearance,
    building = ink.building,
    culture = ink.culture,
    tm = materialTint(raw),
    id = tm ? raw.slice(0, tm.index) : raw,
    item = ink.item;
  const massing = item && face.surface !== 'yard' ? massingLookOf(face.materials) : undefined;
  if (ink.fittings && massing && face.surface === 'roof' && isRoofFittingMaterial(id)) {
    // A painted fitting is its roof's paint, a little lighter or darker, outlined by the roof ink like a pan.
    const value = id.startsWith('city3d:detail:skylight') ? ink.fittings.skylight : ink.fittings.chimney;
    return { color: rgb(volumeRoofPaint(paint.look!.frame, item!, { ...massing, normal: face.normal }).color).map(v => Math.min(1, v * value)) as Vec3, cls: 0 };
  }
  // A face of the volume's cover takes its pan's paint; one of its walls (not an opening) the town's wall colour.
  let townRoof: { color: Vec3; gain: number; family: number } | undefined;
  const mushroomCap = face.surface === 'roof' && tm?.[1].length === 6 && (raw.startsWith('city3d:cover:cuticle@') || raw.startsWith('city3d:cover:pores@'));
  const explicitDetailPaint = mushroomCap || ((ink.crafted || ink.planned) && !!tm && (id?.includes('@') || (raw !== face.materials.cladding && raw !== face.materials.coating)));
  if (massing && face.surface === 'roof' && id?.startsWith('city3d:cover:') && !explicitDetailPaint) {
    if (face.normal !== ink.lastNormal || face.materials !== ink.lastSlots) {
      const p = volumeRoofPaint(paint.look!.frame, item!, { ...massing, normal: face.normal });
      ink.lastRoof = { color: rgb(p.color), gain: p.gain, family: p.family };
      ink.lastNormal = face.normal;
      ink.lastSlots = face.materials;
    }
    townRoof = ink.lastRoof;
  }
  // Two volumes can have the same encoded wall material and different town tints. A recycled slot can
  // put their faces in either order when a look is filled.
  if (ink.colorSlots !== face.materials) {
    ink.colors.clear();
    ink.colorSlots = face.materials;
  }
  const townWall = !!massing && raw === face.materials.coating,
    key = face.surface + '|' + raw;
  let c = townRoof?.color ?? ink.colors.get(key);
  if (!c && townWall) {
    c = rgb(volumeWallColor(paint.look!.frame, item!, massing!));
    ink.colors.set(key, c);
  }
  if (!c) {
    // The paint is read for the first face of each material and surface only.
    const p = buildingPaint(face.materials, building.function, building3dHeight(building), appearance, id, ink.catalogue);
    c = rgb(face.surface === 'roof' ? p.roof : p.wall);
    if (appearance.diagnostic === 'none' || face.surface === 'yard') {
      if (tm?.[1].length === 6) c = rgb(`#${tm[1]}`);
      else if (tm) c = c.map((v, i) => Math.min(1, (v * parseInt(tm[1][i], 16)) / 8)) as Vec3;
      else if (culture && !building.id.startsWith('city3d-')) {
        const material = (s: string): string => /(?:^|[:/_-])(timber|wood|brick|stone|earth|plaster|bamboo|wattle|hide|coral|tile|slate|thatch|reed|palm|shingle|bark|turf|felt|snow|metal|lead)(?:$|[:/_-])/.exec(s)?.[1] ?? '';
        const w = material(face.materials.coating || face.materials.infill),
          r = material(face.materials.cladding);
        const t = paintedTint(item?.paint, culture, w, r, ink.tone, ink.role + (/tower|minaret|stone/.test(id) ? ' monument' : ''));
        c = face.surface === 'roof' ? t.roof : t.wall;
      }
    }
    const stone = appearance.diagnostic === 'none' && building.id.startsWith('city3d-wall:') ? appearance.stoneWall : undefined;
    if (stone && id === 'city3d:wall:stone') c = rgb(face.surface !== 'roof' ? stone.fill : building.id.includes(':tower:') ? stone.tower : building.id.includes(':gate:') ? stone.gate : stone.fill);
    else if (stone && face.surface === 'roof' && id === 'city3d:cover:tile') c = rgb(building.id.includes(':tower:') ? stone.tower : stone.gate);
    else if (face.surface === 'roof' && appearance.diagnostic === 'none' && appearance.colors?.building && !(ink.crafted && (id?.startsWith('city3d:detail:') || explicitDetailPaint))) c = rgb(appearance.colors.building);
    const tree = /^city3d:tree:(crown|trunk)$/.exec(id ?? ''); // switch treeHouseGreens: forest greens, whatever the colour mode
    if (tree) c = rgb(tm?.[1].length === 6 ? `#${tm[1]}` : tree[1] === 'crown' ? '#5f8247' : '#4b5a36'); // a canopy layer may carry its own green
    if (tree?.[1] === 'crown' && appearance.style !== 'silhouette' && appearance.diagnostic === 'none') c = townCrownColor(c);
    if (id === 'city3d:water') c = rgb('#' + (tm?.[1] ?? '8aaeb8'));
    const structure = !ink.house && paint.structureColor?.(building.id, raw);
    if (structure) c = rgb(structure);
    const value = ink.buildingValue;
    if (value !== undefined) c = c.map(v => v * value) as Vec3;
    ink.colors.set(key, c);
  }
  if (ink.crafted && culture === 'mongol-ordu' && !appearance.colors?.building) {
    const cloth = id === 'city3d:cover:felt' ? GER_CLOTH.roof : id === 'city3d:wall:hide' ? GER_CLOTH.wall : undefined;
    if (cloth) c = c.map((v, i) => (v + cloth[i]) * 0.5) as Vec3;
  }
  // The original aperture is almost black; leave enough daylight for glazing and joinery to read.
  if (aperture === 'door') c = DOOR_COLOR;
  else if (aperture === 'window') c = ink.glass ??= rgb(frontGlass(houseKey(building), !!houseRecord(building)));
  else if (aperture && appearance.style === 'cartographic' && appearance.diagnostic === 'none') {
    const front = (ink.front ??= frontPaint(houseKey(building), culture));
    const color = aperture === 'entry' ? (ink.entry ??= rgb('#' + front.door)) : (ink.light ??= rgb('#' + (shuttered(front, ink.role) ? front.shutter! : front.jamb)));
    return { color, cls: 1 };
  }
  // Flat-colour program only: the material class rides on the normal's length (see materialGrain).
  // A face painted by the town look takes the grain family of its pan (the top view's grain marks, COVER_GRAIN_GLSL).
  const textured = !!appearance.textured && !craftedMode(appearance.roof),
    solid = ink.house && (appearance.roof === 'minimal' || (appearance.roof === 'flat' && face.surface === 'roof'));
  const cls =
    !textured && !solid && face.surface !== 'yard' && appearance.style === 'cartographic' && appearance.diagnostic === 'none'
      ? townRoof
        ? townRoof.family
        : materialClass(townWall && item!.paint?.wall ? `city3d:wall:${item!.paint.wall}` : id, face.normal, culture, ink.crafted || ink.rendered)
      : 0;
  return { color: c, townRoof, cls };
}
/** Code 35 + class marks a house roof for the world plan shader (planRoofs), up to class 28. */
const roofCode = (paint: BuildingPaint, ink: BuildingInk, surface: BuildingTriangle['surface'], cls: number): number => (paint.planRoofs && ink.house && surface === 'roof' && cls <= 28 ? 35 + cls : cls);

const shuttered = (front: FrontPaint, role: string): boolean => !!front.shutter && SHUTTERED.test(role) && !role.includes('monument');

const tiers = new WeakMap<BuildingPaint, Partial<Record<PaintTier | 'trimmed', BuildingPaint>>>();
function tierPaint(paint: BuildingPaint, tier: PaintTier | 'trimmed'): BuildingPaint {
  let made = tiers.get(paint);
  if (!made) tiers.set(paint, (made = {}));
  return (made[tier] ??= tier === 'trimmed' ? { ...paint, near: paint.appearance.roof === 'ultra' ? 'full' : 'rich' } : { ...paint, tier, ...(tier === 'near' ? { near: 'plain' } : {}), appearance: { ...paint.appearance, roof: tier === 'near' ? 'crafted' : 'v2' } });
}
/** The paint of a level of houses, counted from the detailed one. Finer: Extra's houses at the default detail; at Extra and Ultra their own, then
 * trimmed next to the camera. The detailed one is High's at all three. */
export function levelPaint(paint: BuildingPaint, level: number): BuildingPaint {
  if (!craftedMode(paint.appearance.roof)) return level < 0 ? tierPaint(paint, 'near') : paint;
  return level === 0 ? tierPaint(paint, 'far') : level < -1 ? tierPaint(paint, 'trimmed') : paint;
}

/** The look table entries of slots `from` to `to` in `paint` (its appearance, season and town look), four floats each
 * at 4 x slot of `out`: the colour (a crafted face's under its snow tint), then the snow (fifteenths of a mantle the
 * shader lays) + 16 x the face code (faceCode: class and grain gain) + BARE_EDGES on a face left without edge ink + the
 * age of its building (houseWear.ts wearCode),
 * which WORLD_BUILDING_VS reads. */
export function slotLooks(slots: BuildingColorSlots, from: number, to: number, paint: BuildingPaint, out: Float32Array, inset = false): void {
  let ink: BuildingInk | undefined,
    own = paint;
  const organicInk = !!cityPaletteLook(paint.look?.frame.palette).organicInk;
  for (let s = from; s < to; s++) {
    const slot = slots.list[s];
    if (!slot) continue;
    const tier = slot.tier ? tierPaint(paint, slot.tier) : paint;
    if (ink?.building !== slot.building || own !== tier) ink = buildingInk(slot.building, (own = tier));
    const at = (s + (inset ? s & ~(LOOK_TABLE_WIDTH - 1) : 0)) * 4;
    if (inset) {
      const shift = at + LOOK_TABLE_WIDTH * 4;
      out[shift] = ink.inset?.[0] ?? 0;
      out[shift + 1] = ink.inset?.[1] ?? 0;
      out[shift + 2] = ink.inset?.[2] ?? 0;
    }
    // The compact fittings are resident with the roof. Their paint slot hides them in styles that omit them.
    if (ink.house && !ink.crafted && !ink.fittings && isRoofFittingMaterial(slot.raw)) {
      out[at + 3] = -1;
      continue;
    }
    const look = faceLook(ink, slot, slot.raw, slot.aperture, own);
    let slopeLight = -(slot.normal[0] + slot.normal[1]) * 0.4,
      snow = (ink.snow * slot.share) / 8;
    if (paint.sun && snow) {
      slopeLight = roofPlaneLight(slot.normal, paint.sun) - 1;
      const cover = /^city3d:cover:([a-z]+)/.exec(slot.raw)?.[1];
      snow = ink.snow * roofSnowShare(slot.normal, slopeLight, buildingHeat(slot.building.function, slot.building.historicalCondition), cover);
    }
    // Heavy snow covers the authored swatch. Leave its UVs installed so the next season can show them again.
    const showSwatch = slot.project && snow < 0.4;
    const color = showSwatch && snow ? snowRoofTint(look.color, snow, slopeLight, look.townRoof && paint.look!.frame.night ? nightSnow : roofSnowGrade(paint.look?.frame.palette ?? paint.appearance.palette)) : look.color;
    out[at] = color[0];
    out[at + 1] = color[1];
    out[at + 2] = color[2];
    out[at + 3] = (snow > 0 && !showSwatch ? snowExtra(snow) : 0) + 16 * faceCode(roofCode(paint, ink, slot.surface, look.cls), look.townRoof?.gain) + (!organicInk && /^city3d:tree:/.test(slot.raw) ? BARE_EDGES : 0) + (/^city3d:(tree|water)/.test(slot.raw) ? 0 : ink.wear);
  }
}
/** Added to a look table entry whose face keeps no roof edge ink (WORLD_BUILDING_VS): the crowns and trunks of tree
 * dwellings, outside the styles that outline living surfaces (CityPaletteLook.organicInk). */
export const BARE_EDGES = 16384;

const NO_PATTERNS = new Map<string, MaterialPattern>();
/** The chart of a boundary face, in the form of the house mapper's. */
function boundaryChart(face: BuildingTriangle): ReturnType<ReturnType<typeof houseSurfaceMapper>> {
  return p => face.chart![face.points.indexOf(p as BuildingTriangle['points'][number])];
}
/** A vertex under its building's ground stands at its own altitude: its height keeps this share of its depth, which the shader reads back for the grain alone. */
export const BURIED_SHARE = 0.001;
const seatOut = new Float64Array(2);
/** The roof ink of a building by detail: an edit makes the block of 256 m around it again, with the houses it kept. The ink goes by the place of a
 * triangle in its list, which changes with the windows that the buildings beside it close. */
const edgeMasks = new WeakMap<Building3dVisual, { beside: string; masks: Map<string, Uint8Array> }>();
/** The vertex groups of `buildings` around `origin` (map metres), at one level of detail: `overview` (capped bodies),
 * `featureLod` (small structural features dropped), `yardLevel` (lot boundaries as ribbons). */
export function buildingBatches(
  buildings: Iterable<Building3dVisual>,
  origin: readonly [number, number],
  paint: BuildingPaint,
  overview: boolean,
  featureLod?: BuildingFeatureLod,
  yardLevel?: number,
  seat: BuildingSeat = viewSeat,
  visualOf?: (source: Building3dVisual) => Building3dVisual,
  panels?: FacadePanels,
  /** Takes the house drawings these meshes show. */
  drawings?: Uint32Array,
): BuildingBatchData[] {
  // Vertices go straight into one growing Float32Array per group. `seen` holds the colour objects already checked
  // against the palette (a building's faces share a few of them), so the palette is scanned once per colour, not once
  // per triangle.
  const appearance = paint.appearance,
    groups = new Map<string, { batch: BuildingBatchData; length: number; seen?: Set<Vec3> }>(),
    crafted = craftedMode(appearance.roof),
    trimmed = paint.near === 'full' ? 2 : paint.near === 'rich' ? 1 : 0,
    fx = visualEffects(paint.near === 'plain' ? 'v2' : appearance.roof),
    ultra = paint.ultra ?? appearance.roof === 'ultra',
    ruinDetail = overview || appearance.roof === 'minimal' ? 0 : !crafted ? 1 : ultra ? 3 : 2,
    textured = !!appearance.textured && !crafted,
    slots = textured ? undefined : paint.slots;
  const { houseInset: inset, roofFittings } = cityPaletteLook(paint.look?.frame.palette);
  const patterns = showsCraftedHouses(appearance) ? new Map(paint.materials.map(m => [m.id, m.pattern])) : undefined;
  const litWalls: LitWall[] = [],
    litOpenings: LitOpening[] = [];
  let panelStart = 0;
  for (const source of buildings) {
    // Box and crafted projections keep their own paint inputs, but their slots belong to the scene object.
    const original = visualOf ? visualOf(source) : source;
    const building = buildingPainted(original, paint);
    const culture = building.culture?.culture ?? '';
    const h = buildingPaintHash(houseKey(building));
    // Four lots can share one texture while retaining different course offsets and patinas.
    const finishOffset = (h >>> 30) * HOUSE_TILE_LAYERS;
    const programme = (building as unknown as { programme?: { role?: string; landmark?: boolean; massing?: unknown } }).programme;
    const ground = buildingGround(building);
    const house = Number.isFinite(ground) && !building.id.startsWith('city3d-') && !isYardMesh(building);
    const parcel = slots && isYardMesh(building) ? building.variant_id : '';
    let houseScale = 1,
      cx = 0,
      cy = 0;
    if (!slots && inset && house && !programme?.landmark) {
      const [x0, y0, , x1, y1] = buildingBounds(building);
      if (x1 > x0 && y1 > y0) {
        cx = (x0 + x1) / 2;
        cy = (y0 + y1) / 2;
        houseScale -= Math.min(0.065, (2 * inset) / Math.max(x1 - x0, y1 - y0));
      }
    }
    const flatDirection = roofCourseDirection([0, 0], building.footprint[0]?.outer ?? []);
    const craftedHouse = house ? patterns : undefined;
    const mapper = craftedHouse ? houseSurfaceMapper(building) : undefined;
    const condition = building.historicalCondition;
    const age = slots && house && appearance.diagnostic === 'none' && appearance.style === 'cartographic' ? wearOf(building, paint) : 0;
    // Nobody lights a lamp nor waters a flower in a house about to fall.
    const inhabited = culture !== 'necropolis' && age < DERELICT && (!condition || condition === 'occupied' || condition === 'underoccupied');
    const finishProfile = slots && craftedHouse ? (culture === 'medina' || culture === 'maghreb' ? 1 : electricTown(culture) ? 2 : 0) + (inhabited ? 0 : 4) : 0;
    const glow = house && !textured && inhabited ? nightGlow(building.function, building3dHeight(building), ((h >>> 8) & 255) / 256, !!programme?.landmark) : 0;
    // Modern towns light nearly every building, offices too; a tall one has its storeys of windows drawn by the shader.
    const electricCulture = electricTown(culture),
      rise = house && !textured && inhabited && culture !== 'post-apocalyptic-ruins' ? building3dHeight(building) : 0,
      storeyed = rise > 13 && !WINDOWLESS.test(`${programme?.role ?? ''} ${building.function}`),
      // A documented house or a public hall seen close has the windows of its own plan; from afar the shader gives it plain ones, one by one.
      documented = storeyed && (!!houseRecord(building) || hallFronted(programme?.massing)),
      electric = storeyed && !(documented && !overview) ? 13 + (h & 1) + (rise > 25 ? 1 : 0) : rise > 0 && ((h >>> 20) & 15) < 14 ? 11 + (h & 1) : 0,
      tower = storeyed && electricCulture && !paint.onFace && !(documented && !overview),
      // In half metres for the shader (storeyBays, storeyPane): the width of a bay by fours, then the window; 0, a strip from
      // end to end, is for concrete and glass.
      bays = ((h >>> 16) % 64) / 2,
      punched = (((h >>> 16) % 16) * 4 + 1 + ((h >>> 20) & 1)) / 2;
    litWalls.length = litOpenings.length = 0;
    const role = `${programme?.role ?? ''}${programme?.landmark ? ' monument' : ''}`;
    let front: FrontPaint | undefined;
    const wall = building.id.startsWith('city3d-wall:');
    const canInk = (slots || (paint.roofInk && appearance.diagnostic === 'none')) && (house || (wall && (slots || appearance.stoneWall)));
    // Colour mode: the paint of the building's faces. The world view writes colour slots instead.
    const ink = slots ? undefined : buildingInk(building, paint);
    const paintFace = (face: BuildingTriangle, edges = 0, snow = 0, share = 0): void => {
      const sourceMaterial = face.material ?? (face.surface === 'roof' ? face.materials.cladding : face.materials.coating);
      if (culture === 'necropolis' && /^city3d:wall:(opening|lit|door|window)(@|$)/.test(sourceMaterial)) return;
      const raw = inhabited ? sourceMaterial : readMaterial(sourceMaterial).unlit,
        { tint: tm, id, display, opening: isOpening } = readMaterial(raw),
        normal = face.normal,
        steep = normal[2];
      // The massing uses the same aperture ID for ordinary windows and entry doors. Both
      // triangles of the door reach its threshold, including volumes on a lower terrace. A tipi's flap, up the slope of its
      // cover, is no joinery: it keeps its plain colour.
      let aperture: 'door' | 'window' | undefined;
      if (craftedHouse && isOpening && Math.abs(steep) < 0.5 * length3(normal)) {
        const threshold = (face.seat ?? ground) + 0.3;
        aperture = face.entrance || face.points.some(p => p[2] <= threshold) ? 'door' : 'window';
      }
      // The other details keep one flat rectangle per opening: its place on the rectangle and its style go with each vertex.
      let opening: { points: BuildingTriangle['points']; end: boolean[]; low: number; style: number } | undefined;
      if (slots && house && !craftedHouse && inhabited && appearance.roof !== 'minimal' && isOpening && Math.abs(steep) < 0.02) {
        let left = Infinity,
          right = -Infinity,
          low = Infinity;
        for (const p of face.points) {
          const at = p[1] * face.normal[0] - p[0] * face.normal[1];
          if (at < left) left = at;
          if (at > right) right = at;
          if (p[2] < low) low = p[2];
        }
        const level = Math.hypot(face.normal[0], face.normal[1]) || 1,
          middle = (left + right) / 2,
          wide = (right - left) / level;
        if (wide > 0.45 && wide < 3) {
          const door = !!face.entrance || low <= (face.seat ?? ground) + 0.3,
            leaves = !door && shuttered((front ??= frontPaint(houseKey(building), culture)), role),
            end = face.points.map(p => p[1] * face.normal[0] - p[0] * face.normal[1] > middle),
            flat = leaves ? (LEAF_SHARE * wide) / level : 0;
          const points = leaves ? (face.points.map((p, i) => [p[0] - (end[i] ? 1 : -1) * flat * face.normal[1], p[1] + (end[i] ? 1 : -1) * flat * face.normal[0], p[2]]) as BuildingTriangle['points']) : face.points;
          opening = { points, end, low, style: openingStyle(houseKey(building), door, leaves) };
        }
      }
      // Keep lot boundaries matte. Only the near mesh carries metric grain,
      // never a house atlas or reflective normal map.
      // The shader draws the windows of a tower: the mesh keeps its doors.
      if (tower && isOpening && face.points.every(p => p[2] > ground + 2.6)) return;
      const solid = house && (appearance.roof === 'minimal' || (appearance.roof === 'flat' && face.surface === 'roof'));
      const layer = textured && !solid && !snow && face.surface !== 'yard' ? materialLayer(id ?? (face.surface === 'roof' ? face.materials.cladding : face.materials.coating)) : -1;
      // A boundary wall brings its own place in the house drawings; where they are not loaded, its grain takes the same one.
      const boundary = slots && face.chart;
      const drawing =
        tower && !aperture && face.surface !== 'roof' && display?.[1] === 'wall'
          ? 0
          : aperture
            ? face.sheet
              ? 0
              : houseSurfaceLayer('wall', culture, aperture)
            : boundary || (craftedHouse && (slots || snow < 0.4) && face.surface !== 'yard')
              ? craftedLayer(face, id ?? '', culture, patterns ?? NO_PATTERNS, programme?.role ?? '')
              : 0;
      if (drawing && drawings) addDrawing(drawings, drawing);
      const finish = drawing && !aperture ? drawing + finishOffset : drawing;
      const project = drawing && boundary ? boundaryChart(face) : drawing && mapper ? mapper(face, id ?? '', !!aperture) : undefined;
      const lateral = face.lateral,
        grain = boundary && face.surface === 'yard' ? materialClass(id, face.normal, culture) : slots && !overview && id === 'city3d:yard:hedge' ? 17 : parcel === 'yard:fence' && !id.includes('ironwork') ? (id.endsWith(':wattle') ? WALL_CLASS.wattle : WALL_CLASS.wood) : -1,
        // Codes 32 to 34 belong to the face whatever its look: a lit window, the side and top of a lot boundary strip.
        fixed = lateral ? (face.normal[2] > 0.5 ? STRIP_TOP_CLASS : STRIP_SIDE_CLASS) : id === 'city3d:wall:lit' ? LIT_CLASS : grain;
      let c: Vec3 | undefined,
        recolored = false,
        gain: number | undefined,
        code: number,
        key: string,
        red: number,
        green = 0,
        blue = 0,
        color24 = 0;
      if (slots) {
        // The world view: the slot whose paint the look table holds; the snow share rides in it, whatever the season.
        red = slots.slot(building, face, opening ? OPENING : raw, opening ? (opening.style % 2 ? 'entry' : 'light') : aperture, share, !!project, source);
        // Roofs use the otherwise empty wall-light channel for their three seam bits.
        green = edges >> 3;
        // A roof has no glow position. Its third channel can carry the flat cover's direction without enlarging the mesh.
        if (!project && face.surface === 'roof' && length2(normal[0], normal[1]) < 0.02) blue = flatDirection;
        code = Math.max(0, fixed);
        key = 'slot';
      } else {
        const look = faceLook(ink!, face, raw, aperture, paint);
        c = look.color;
        gain = look.townRoof?.gain;
        recolored = appearance.diagnostic === 'none' && ((!!appearance.colors?.building && face.surface === 'roof') || tm?.[1].length === 6 || (!!culture && !building.id.startsWith('city3d-')));
        // The shader lays the snow of a flat-coloured face over its cover. The other programs take it in the colour, under
        // the light the top view's look painted the pan with.
        const bare = c;
        if (snow) c = snowRoofTint(c, snow, -(face.normal[0] + face.normal[1]) * 0.4, look.townRoof && paint.look!.frame.night ? nightSnow : roofSnowGrade(paint.look?.frame.palette ?? paint.appearance.palette));
        const laid = snow > 0 && !textured && !project,
          extra = laid ? snowExtra(snow) : 0;
        red = (laid ? bare[0] : c[0]) + 2 * extra;
        green = laid ? bare[1] : c[1];
        blue = laid ? bare[2] : c[2];
        // A complete sRGB8 colour fits exactly in one float. The two released channels carry
        // real per-vertex UVs on the crafted faces only. Plain and PBR meshes retain their original layout.
        color24 = project ? (Math.round(c[0] * 255) << 16) | (Math.round(c[1] * 255) << 8) | Math.round(c[2] * 255) : 0;
        // Codes 35..63 carry a roof and its underlying grain class.
        code = fixed >= 0 ? fixed : roofCode(paint, ink!, face.surface, look.cls);
        key = textured ? `${c.join(',')}|${layer}|${recolored}|${!!snow}` : snow ? 'vertex-colour|true' : 'vertex-colour|false';
      }
      if (paint.onFace && c) {
        paint.onFace(face, c, code, finish, project);
        return;
      }
      // The material occupies 4 banks of 128 tiles. Keep the local finish
      // separate for lookups and pack only the GPU copy of its index.
      const packed = finish ? finish + finishProfile * 512 : 0;
      const unit = (1 + (faceCode(code, gain) + packed * 1024) / 32) / (lateral ? 1 : length3(normal) || 1);
      let group = groups.get(key);
      if (!group) {
        const mean = MATERIALS.layers[layer]?.mean_rgb;
        const tint = mean && recolored && c ? (c.map((v, i) => v / Math.max(0.04, mean[i] / 255)) as Vec3) : tm?.[1].length === 3 ? ([...tm[1]].map(v => parseInt(v, 16) / 8) as Vec3) : ([1, 1, 1] as Vec3);
        group = { batch: { color: textured && c ? c : [1, 1, 1], tint, recolored, vcolor: !textured, palette: [], stride: BUILDING_STRIDE, data: new Float32Array(4096) }, length: 0, seen: paint.collectPalette === false || slots ? undefined : new Set() };
        groups.set(key, group);
      }
      const batch = group.batch,
        points = face.points;
      // A snowed face has a colour of its own (never seen before): it is compared by value, as every colour was.
      if (c && group.seen && (snow || !group.seen.has(c))) {
        const seen = c;
        if (!snow) group.seen.add(seen);
        if (!batch.palette.some(q => q[0] === seen[0] && q[1] === seen[1] && q[2] === seen[2])) batch.palette.push(seen);
      }
      if (group.length + points.length * BUILDING_STRIDE > batch.data.length) {
        const grown = new Float32Array(Math.max(batch.data.length * 2, group.length + points.length * BUILDING_STRIDE));
        grown.set(batch.data.subarray(0, group.length));
        batch.data = grown;
      }
      const data = batch.data,
        faceGround = face.seat ?? ground,
        sides = edges & 7,
        nx = normal[0] * unit,
        ny = normal[1] * unit,
        nz = lateral ? 0 : steep * unit;
      let at = group.length;
      if ((glow || electric) && !project && !lateral && Math.abs(face.normal[2]) < 0.3) {
        const n = face.normal,
          flat = Math.hypot(n[0], n[1]) || 1,
          plane = (points[0][0] * n[0] + points[0][1] * n[1]) / flat;
        if (code === LIT_CLASS) {
          // One record per opening: the facade quads come as two triangles.
          const along = alongWall((points[0][0] + points[1][0] + points[2][0]) / 3 - origin[0], (points[0][1] + points[1][1] + points[2][1]) / 3 - origin[1], n),
            height = (Math.min(points[0][2], points[1][2], points[2][2]) + Math.max(points[0][2], points[1][2], points[2][2])) / 2 - ground,
            twin = litOpenings.at(-1);
          if (twin && twin.plane === plane && Math.abs(twin.along - along) < 1 && Math.abs(twin.height - height) < 0.2) twin.along = (twin.along + along) / 2;
          else litOpenings.push({ normal: n, plane, along, height });
        } else if (face.surface === 'wall' || display?.[1] === 'wall') {
          let low = Infinity,
            high = -Infinity;
          for (let i = 0; i < points.length; i++) {
            const along = ((points[i][1] - origin[1]) * n[0] - (points[i][0] - origin[0]) * n[1]) / flat;
            if (along < low) low = along;
            if (along > high) high = along;
          }
          const framed = ELECTRIC_WALLS.has(display?.[2] ?? ''),
            level = electricCulture || framed ? electric : glow;
          if (level) litWalls.push({ batch, at, normal: n, plane, low, high, level, bays: framed && !documented ? bays : punched });
        }
      }
      for (let i = 0; i < points.length; i++) {
        const p = opening ? opening.points[i] : points[i];
        seat(building, faceGround, p[0], p[1], p[2], face.ground?.[i], seatOut);
        data[at++] = (houseScale === 1 ? p[0] : cx + (p[0] - cx) * houseScale) - origin[0];
        data[at++] = seatOut[0];
        data[at++] = (houseScale === 1 ? p[1] : cy + (p[1] - cy) * houseScale) - origin[1];
        data[at++] = lateral ? lateral[i].x * unit : nx;
        data[at++] = nz;
        data[at++] = lateral ? lateral[i].y * unit : ny;
        const on = sides & ~(1 << i);
        if (textured) {
          const [u, v] = faceUv(p, face.normal, layer, flatDirection);
          data[at++] = u;
          data[at++] = v;
          // The material layer is integral; carry V1's mask in its fractional part.
          data[at++] = layer + on / 8;
        } else if (project) {
          const uv = project(p),
            packed = slots ? red + on / 8 : color24;
          data[at++] = uv[0];
          data[at++] = uv[1];
          data[at++] = project.underEave ? -(packed + 1) : packed;
        } else if (opening) {
          // The half of the slot's channel tells the end of the rectangle, the second channel its foot (1) or its head (2).
          data[at++] = red + (opening.end[i] ? 0.5 : 0);
          data[at++] = p[2] > opening.low + 0.01 ? 2 : 1;
          data[at++] = OPENING_MARK + opening.style;
        } else {
          // A negative channel is zero on that roof edge, positive is one. Interpolation in the
          // shader supplies distance to the side. All wall and interior triangle coordinates stay one.
          data[at++] = on & 1 ? -red : red;
          data[at++] = on & 2 ? -green : green;
          data[at++] = on & 4 ? -blue : blue;
        }
        data[at++] = seatOut[1];
      }
      group.length = at;
    };
    const snow = appearance.style !== 'silhouette' && appearance.diagnostic === 'none' ? mapGroundSnow(paint.snowAltitudes.get(building.id) ?? building.ground_z_m, appearance.roofSnow) : 0;
    // Slots keep the share of every roof face, whatever the season: the look table lays the snow.
    const structure = building.id.startsWith('city3d-');
    const heat = snow || slots ? buildingHeat(building.function, building.historicalCondition) : 0;
    const paintTriangle = (face: BuildingTriangle, edges = 0): void => {
      // Tint each pan directly so the snow does not add seams or depth bias.
      const { snowy, fitting, cover } = readMaterial(face.material ?? face.materials.cladding);
      const covered = (snow || slots) && face.surface === 'roof' && snowy && !structure && !((slots || roofFittings) && fitting);
      const share = covered ? Math.round(roofSnowShare(face.normal, -(face.normal[0] + face.normal[1]) * 0.4, heat, cover) * 8) : 0;
      paintFace(face, edges, (snow * share) / 8, share);
    };
    const detailed = !!craftedHouse || (!!patterns && !isBuildingProjection(building) && !!boundaryOf(building));
    if (canInk) {
      const triangles: BuildingTriangle[] = [];
      eachBuildingTriangle(building, face => triangles.push(face), overview, featureLod, yardLevel, paint.yardStrips, detailed, !!(slots || roofFittings) && house, ruinDetail, trimmed);
      // The world view inks living surfaces too; its look table leaves the crowns bare in the styles without that ink (slotLooks).
      const seed = (programme as { atelierSeed?: number } | undefined)?.atelierSeed;

      const ink = (): Uint8Array => roofEdgeMasks(triangles, wall, !!slots && house, !!slots && house);
      let masks: Uint8Array | undefined;
      // The meshes of the world view alone: their detail is one of a few, not a scale.
      if (slots && !featureLod) {
        let kept = edgeMasks.get(building);
        const beside = isBuildingProjection(building) || !houseRecord(building) ? '' : (townOf(building)?.beside(building) ?? '');
        if (kept?.beside !== beside) edgeMasks.set(building, (kept = { beside, masks: new Map() }));
        const detail = `${overview}|${detailed}|${ruinDetail}|${trimmed}`;
        masks = kept.masks.get(detail);
        if (!masks) kept.masks.set(detail, (masks = ink()));
      } else masks = ink();
      if (slots && craftedHouse && !overview && triangles.length && ruinDetail >= 2 && !wall) {
        if (trimmed && !isBuildingProjection(building)) underEaves(triangles, hasGutters(building), drawnEaves(building), trimmed > 1);
        if (fx.roofTrim && (trimmed || seed !== undefined || programme?.landmark)) appendRoofDetails(triangles, seed ?? h);
        if (inhabited && !isBuildingProjection(building)) {
          const wealth = (programme as { wealth?: number } | undefined)?.wealth ?? 0.5;
          const props = houseFittings(triangles, building.footprint, culture, programme?.role ?? '', seed ?? h, ground, wealth, fx);
          if (props) appendDetails(triangles, props, triangles[0].materials, 'wall');
        }
        if (trimmed && !isBuildingProjection(building)) wornPieces(triangles, age, h, ground, trimmed > 1);
      }
      for (let i = 0; i < triangles.length; i++) paintTriangle(triangles[i], masks[i] ?? 0);
    } else eachBuildingTriangle(building, paintTriangle, overview, featureLod, yardLevel, paint.yardStrips, detailed, false, ruinDetail);
    if (litWalls.length) lightWalls(litWalls, tower ? [] : litOpenings, overview || tower, !!craftedHouse && !tower, !!slots);
    // Night lighting writes to the original triangle offsets. Once it is done, reclaim
    // the space taken by rectangular faces before painting the next house.
    if (panels && slots) {
      const group = groups.get('slot');
      if (group) group.length = panelStart = panels.compact(group.batch.data, panelStart, group.length);
    }
  }
  const batches: BuildingBatchData[] = [];
  for (const { batch, length } of groups.values()) {
    if (!length) continue;
    batch.data = batch.data.slice(0, length);
    batches.push(batch);
  }
  return batches;
}

// The atelier's measured caps belong to the nearest retained level only.
// Feed them back through the usual world material, seating and light slots.
export function appendRoofDetails(triangles: BuildingTriangle[], seed: number) {
  const roof = createUltraRoof({ seed });
  let slots: BuildingTriangle['materials'] | undefined;
  for (const face of triangles) {
    if (face.surface !== 'roof') continue;
    slots = face.materials;
    const hex = materialTint(face.material ?? slots.cladding)?.[1];
    const rgb = hex?.length === 6 ? parseInt(hex, 16) : 0x997256;
    roof.face(face, [(rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255]);
  }
  if (!slots) return;
  appendDetails(triangles, roof.finish(), slots, 'roof');
}

function appendDetails(triangles: BuildingTriangle[], mesh: ReturnType<ReturnType<typeof createUltraRoof>['finish']>, slots: BuildingTriangle['materials'], surface: 'wall' | 'roof') {
  const point = (i: number): [number, number, number] => {
    const v = mesh.vertices[i];
    return [v.x, v.y, v.z];
  };
  for (const face of mesh.faces) {
    const { vertices, normal, material } = face;
    for (let i = 2; i < vertices.length; i++) triangles.push({ points: [point(vertices[0]), point(vertices[i - 1]), point(vertices[i])], normal: [...normal], material, materials: slots, surface });
  }
}
