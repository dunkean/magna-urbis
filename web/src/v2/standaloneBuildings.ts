/**
 * Standalone buildings (backlog E30): one building, intact or in ruins, placed by hand outside the towns without
 * creating a settlement. The project keeps them in the recipe (`settings.standaloneBuildings`, saved with the project
 * and its autosave); the displayed world carries them as tagged land-use farmsteads (`landuse.farmsteads`, tag
 * `standalone`), so the 2D and 3D farm passes draw them with the rest of the countryside and the saved map holds them
 * too. `withStandaloneBuildings` rebuilds that projection from the recipe: idempotent, it returns the same world when
 * nothing changed, and drops the projection of a removed building. No DOM, no page state.
 */
import type { Farmstead, FarmBuilding, RoofKind, Vec2, World } from '../gen/types';
import type { FreePlotBuilding } from '../../../rust/bridge/urbanFreePlot';
import type { MassingPiece } from '../render/cityMassing';
import { transformMassing } from './nativeSceneEdits';
import { pointInRing } from '../gen/geo/poly';
import { checkPlacement, footprintsOverlap } from './buildingPlacement';
import { CASTLE, castlePart } from './standaloneCastle';
import { inMap } from './mapDimensions';
import { damagedWing, ruinFinish } from './townRuin';
import { townUrban } from './edits';

export interface StandaloneBuilding {
  /** Stable identity: `standalone-<n>`. */
  id: string;
  culture: string;
  /** Building type id (urban role) the building was generated for. */
  role: string;
  ruin: boolean;
  neglected?: boolean;
  /** Seed of the generated building: the window generates the same building again from it. */
  seed: string;
  /** Lot size the building was generated on, in metres. */
  lot: [number, number];
  /** Position of the footprint origin on the map, in metres. */
  center: Vec2;
  /** Rotation about `center`, in degrees (counterclockwise in map coordinates). */
  angle: number;
  /** Footprint rings relative to `center`, before rotation (one ring per building piece). */
  rings: Vec2[][];
  /** One local city volume per ring, retained even while ruined. */
  pieces?: { label: string; holes: Vec2[][]; massing: MassingPiece }[];
  /** Main entrance relative to `center`, before rotation. */
  entrance?: Vec2;
  roof?: RoofKind;
  storeys?: number;
  height?: number;
  /** Original workshop document, in its own coordinates. Never transform or regenerate it on a map edit. */
  atelier?: { name: string; source: string };
  /** Its way to the nearest road, laid again when it moves. */
  road?: 'road' | 'path';
}

export type StandaloneSettings = { standaloneBuildings?: StandaloneBuilding[] };

export const STANDALONE_TAG = 'standalone';
export const RUIN_TAG = 'ruin';
const MAX_BUILDINGS = 2000;
const MAX_RINGS = 64;
const MAX_VERTICES = 512;
export const MAX_WORKSHOP_BYTES = 8_000_000;
/** A generated building stays within this distance of its origin (the largest lots are 200 m). */
const MAX_REACH = 400;
const ROOFS: readonly RoofKind[] = ['gable', 'hip', 'flat', 'dome', 'pyramidal', 'pagoda', 'thatch-round', 'none', 'tiled-hip', 'conical', 'barrel', 'terraced'];

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown, limit: number): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;
const point = (value: unknown, limit: number): Vec2 => {
  if (!isRecord(value) || !finite(value.x, limit) || !finite(value.y, limit)) throw new Error('Invalid standalone building point.');
  return { x: value.x, y: value.y };
};

function checkedRing(ring: unknown): Vec2[] {
  if (!Array.isArray(ring) || ring.length < 3 || ring.length > MAX_VERTICES) throw new Error('Invalid standalone building footprint.');
  return ring.map(p => point(p, MAX_REACH));
}

const farmRoof: Record<MassingPiece['roof'], RoofKind> = { gable: 'gable', hip: 'hip', shed: 'gable', pyramid: 'pyramidal', cone: 'conical', dome: 'dome', barrel: 'barrel', ring: 'hip', tent: 'conical', flat: 'flat' };
function checkedPieces(value: unknown, count: number): StandaloneBuilding['pieces'] {
  const invalid = (where = '') => new Error(`Invalid standalone building volumes${where && ` (${where})`}.`);
  if (!Array.isArray(value) || value.length !== count) throw invalid();
  // Bound the whole building, including optional roof data, before copying.
  let remaining = 120000;
  // The plan of a home with a shape of its own lists its bodies and their openings, and its seed is any whole number.
  function bound(data: unknown, depth = 0, limit = 1000, where = ''): void {
    if (data === undefined) return;
    if (--remaining < 0 || depth > 14) throw invalid(where);
    if (Array.isArray(data)) {
      if (data.length > 3 * MAX_VERTICES) throw invalid(where);
      for (const child of data) bound(child, depth + 1, limit, where);
    } else if (isRecord(data)) {
      for (const [key, child] of Object.entries(data)) {
        if (key.length > 48) throw invalid(where);
        bound(child, depth + 1, key === 'seed' ? Number.MAX_SAFE_INTEGER : limit, `${where}.${key}`);
      }
    } else if (typeof data === 'string' ? data.length > 1024 : data !== null && typeof data !== 'boolean' && !finite(data, limit)) throw invalid(`${where} ${String(data).slice(0, 40)}`);
  }
  const tuple = (p: unknown, n: number) => Array.isArray(p) && p.length === n && p.every(x => finite(x, MAX_REACH));
  const face = (f: unknown) => Array.isArray(f) && f.length >= 9 && f.length % 3 === 0 && f.every((x, i) => finite(x, i % 3 === 2 ? 1000 : MAX_REACH));
  function body(m: unknown): asserts m is Record<string, unknown> {
    if (!isRecord(m) || !finite(m.eave_m, 1000) || !finite(m.rise_m, 1000) || typeof m.roof !== 'string' || !Object.hasOwn(farmRoof, m.roof) || !Array.isArray(m.ridges) || !m.ridges.every(r => tuple(r, 4))) throw invalid();
    if (m.eave_m < 0 || m.rise_m < 0) throw invalid();
    for (const key of ['tone', 'base_m', 'parapet_m', 'overhang_m', 'stilts_m', 'body_scale', 'openness']) if (m[key] !== undefined && !finite(m[key], 1000)) throw invalid();
    if (m.floors !== undefined && (!finite(m.floors, 200) || !Number.isInteger(m.floors) || m.floors < 0)) throw invalid();
    for (const key of ['wall', 'cover', 'form', 'trim', 'tint', 'roof_form']) if (m[key] !== undefined && !text(m[key], 80)) throw invalid();
  }
  bound(value);
  return value.map(part => {
    if (!isRecord(part) || !text(part.label, 100) || !Array.isArray(part.holes) || part.holes.length > MAX_RINGS) throw invalid();
    const m = part.massing;
    body(m);
    if (!m.wall || !m.cover || m.floors === undefined || m.footing !== undefined) throw invalid();
    if (m.volumes !== undefined) {
      if (!Array.isArray(m.volumes) || !m.volumes.length || m.volumes.length > 256) throw invalid();
      for (const v of m.volumes) {
        body(v);
        if (!Array.isArray(v.ring) || v.ring.length < 3 || v.ring.length > MAX_VERTICES || !v.ring.every(p => tuple(p, 2))) throw invalid();
        for (const key of ['pans', 'gables', 'pan_snow_sources']) {
          const faces = v[key];
          if (faces !== undefined && (!Array.isArray(faces) || !faces.every(f => (key === 'pan_snow_sources' && f === null) || face(f)))) throw invalid();
        }
        if (v.features !== undefined && (!Array.isArray(v.features) || v.features.length > 128 || !v.features.every(f => isRecord(f) && text(f.kind, 32) && ['x', 'y', 'w', 'd', 'h', 'angle'].every(k => finite(f[k], MAX_REACH))))) throw invalid();
      }
    }
    return { label: part.label, holes: part.holes.map(checkedRing), massing: structuredClone(m) as unknown as MassingPiece };
  });
}

export function standaloneVolume(building: FreePlotBuilding): Pick<StandaloneBuilding, 'rings' | 'pieces' | 'height' | 'storeys'> {
  return { rings: building.parts.map(p => p.shape.outer), pieces: building.parts.map(p => ({ label: p.label, holes: p.shape.holes, massing: p.massing })), storeys: building.floors, height: building.height };
}

/** A checked copy of one saved standalone building; throws on a malformed entry. */
export function validateStandaloneBuilding(input: unknown): StandaloneBuilding {
  if (!isRecord(input)) throw new Error('Invalid standalone building.');
  const { id, culture, role, seed, ruin, angle, lot, rings, roof, storeys, height } = input;
  if (!text(id, 80) || !/^standalone-[\w-]+$/.test(id)) throw new Error('Invalid standalone building id.');
  if (!text(culture, 200) || !text(role, 200) || typeof seed !== 'string' || seed.length > 1000) throw new Error('Invalid standalone building type.');
  if (typeof ruin !== 'boolean' || !finite(angle, 3600)) throw new Error('Invalid standalone building state.');
  if (!Array.isArray(lot) || lot.length !== 2 || !lot.every(v => finite(v, 1000) && v > 0)) throw new Error('Invalid standalone building lot.');
  if (!Array.isArray(rings) || !rings.length || rings.length > MAX_RINGS) throw new Error('Invalid standalone building footprint.');
  const out: StandaloneBuilding = { id, culture, role, ruin, seed, lot: [lot[0] as number, lot[1] as number], center: point(input.center, 1e7), angle: angle as number, rings: rings.map(checkedRing) };
  if (input.neglected === true) out.neglected = true;
  if (input.pieces !== undefined) out.pieces = checkedPieces(input.pieces, rings.length);
  if (input.atelier !== undefined) {
    // The full document is checked by readDesign on import and before use. Keep
    // cursor motion and project loading independent of the workshop modules.
    const doc = input.atelier;
    if (!isRecord(doc) || !text(doc.name, 256) || !text(doc.source, MAX_WORKSHOP_BYTES)) throw new Error('Invalid workshop document.');
    out.atelier = { name: doc.name, source: doc.source };
  }
  if (input.road === 'road' || input.road === 'path') out.road = input.road;
  if (input.entrance !== undefined) out.entrance = point(input.entrance, MAX_REACH);
  if (roof !== undefined) {
    if (!ROOFS.includes(roof as RoofKind)) throw new Error('Invalid standalone building roof.');
    out.roof = roof as RoofKind;
  }
  if (storeys !== undefined) {
    if (!finite(storeys, 200) || storeys < 0) throw new Error('Invalid standalone building storeys.');
    out.storeys = storeys;
  }
  if (height !== undefined) {
    if (!finite(height, 1000) || height < 0) throw new Error('Invalid standalone building height.');
    out.height = height;
  }
  return out;
}

/** The well-formed standalone buildings of a recipe. A malformed entry is left in the recipe (never deleted) but not drawn. */
export function standaloneBuildingsOf(settings: object): StandaloneBuilding[] {
  const list = (settings as StandaloneSettings).standaloneBuildings;
  if (!Array.isArray(list)) return [];
  const out: StandaloneBuilding[] = [];
  for (const entry of list.slice(0, MAX_BUILDINGS)) {
    try {
      out.push(validateStandaloneBuilding(entry));
    } catch {
      // Kept as saved: a later version may read it.
    }
  }
  return out;
}

/** A new identity, unused by the recipe. */
export function nextStandaloneId(settings: object): string {
  const taken = new Set(((settings as StandaloneSettings).standaloneBuildings ?? []).map(b => (isRecord(b) ? b.id : undefined)));
  let n = taken.size + 1;
  while (taken.has(`standalone-${n}`)) n++;
  return `standalone-${n}`;
}

/** Adds `building`, or replaces the entry with its id (a move, a rotation, a ruin toggle). Throws on an invalid building. */
export function putStandaloneBuilding(settings: object, building: StandaloneBuilding): void {
  const checked = validateStandaloneBuilding(building);
  const own = settings as StandaloneSettings;
  const list = Array.isArray(own.standaloneBuildings) ? own.standaloneBuildings : [];
  const index = list.findIndex(b => isRecord(b) && b.id === checked.id);
  if (index < 0 && list.length >= MAX_BUILDINGS) throw new Error('Too many standalone buildings.');
  own.standaloneBuildings = index >= 0 ? list.map((b, i) => (i === index ? checked : b)) : [...list, checked];
}

/** Removes one standalone building. Returns the removed entry (for an undo), undefined when absent. */
export function removeStandaloneBuilding(settings: object, id: string): StandaloneBuilding | undefined {
  const own = settings as StandaloneSettings;
  const list = Array.isArray(own.standaloneBuildings) ? own.standaloneBuildings : [];
  const index = list.findIndex(b => isRecord(b) && b.id === id);
  if (index < 0) return;
  const [removed] = list.splice(index, 1);
  own.standaloneBuildings = [...list];
  if (!own.standaloneBuildings.length) delete own.standaloneBuildings;
  return removed;
}

function rotate(p: Vec2, angle: number): Vec2 {
  const r = (angle * Math.PI) / 180,
    c = Math.cos(r),
    s = Math.sin(r);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}
const place = (b: Pick<StandaloneBuilding, 'center' | 'angle'>, p: Vec2): Vec2 => {
  const q = rotate(p, b.angle);
  return { x: b.center.x + q.x, y: b.center.y + q.y };
};

/** The footprint rings on the map. */
export function placedRings(b: Pick<StandaloneBuilding, 'center' | 'angle' | 'rings'>): Vec2[][] {
  return b.rings.map(ring => ring.map(p => place(b, p)));
}
/** The entrance on the map, when known. */
export function placedEntrance(b: Pick<StandaloneBuilding, 'center' | 'angle' | 'entrance'>): Vec2 | undefined {
  return b.entrance && place(b, b.entrance);
}

/** Centre of the footprint's bounding box, relative to the origin (the entrance marker points away from it). */
function relativeMiddle(rings: readonly Vec2[][]): Vec2 {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const ring of rings)
    for (const p of ring) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  return Number.isFinite(x0) ? { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } : { x: 0, y: 0 };
}

/** Preview outlines on the map: the footprint rings, then an arrow at the entrance pointing out of the building (its
 * orientation). Without a known entrance, the arrow marks the front (the generated lot's street side, +y). */
export function previewRings(b: Pick<StandaloneBuilding, 'center' | 'angle' | 'rings' | 'entrance' | 'pieces'>): Vec2[][] {
  const rings = placedRings(b),
    middle = relativeMiddle(b.rings);
  for (const piece of b.pieces ?? []) for (const hole of piece.holes) rings.push(hole.map(p => place(b, p)));
  let front = b.entrance;
  if (!front) {
    let y = -Infinity;
    for (const ring of b.rings) for (const p of ring) y = Math.max(y, p.y);
    front = { x: middle.x, y: Number.isFinite(y) ? y : 0 };
  }
  let dx = front.x - middle.x,
    dy = front.y - middle.y;
  const length = Math.hypot(dx, dy) || 1;
  dx /= length;
  dy /= length;
  const size = 3;
  const tip = { x: front.x + dx * size * 1.6, y: front.y + dy * size * 1.6 },
    left = { x: front.x - dy * size, y: front.y + dx * size },
    right = { x: front.x + dy * size, y: front.y - dx * size };
  rings.push([left, tip, right].map(p => place(b, p)));
  return rings;
}

/** The record of a building generated on a lot centred at `origin` (the window's lot): footprint pieces and entrance
 * relative to that origin. Undefined when the building has no footprint. */
export function standaloneShape(building: { footprint: readonly { outer: readonly Vec2[] }[]; entrance?: Vec2 | null }, origin: Vec2): Pick<StandaloneBuilding, 'rings' | 'entrance'> | undefined {
  const rings = building.footprint
    .map(piece => piece.outer.map(p => ({ x: p.x - origin.x, y: p.y - origin.y })))
    .filter(ring => ring.length >= 3 && ring.every(p => Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) <= MAX_REACH && Math.abs(p.y) <= MAX_REACH))
    .slice(0, MAX_RINGS)
    .map(ring => ring.slice(0, MAX_VERTICES));
  if (!rings.length) return;
  const e = building.entrance;
  return { rings, ...(e && Number.isFinite(e.x) && Number.isFinite(e.y) ? { entrance: { x: e.x - origin.x, y: e.y - origin.y } } : {}) };
}

/** Half the width a farm's drive keeps free, in metres. */
const FARM_DRIVE_HALF = 1.5;
export type StandaloneConflict = 'no-land-use' | 'outside' | 'town' | 'building' | 'farm' | 'standalone' | 'road' | 'water';
export interface StandaloneCheck {
  ok: boolean;
  conflicts: StandaloneConflict[];
}

function segmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l = dx * dx + dy * dy,
    t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
function segmentsCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const o = (p: Vec2, q: Vec2, r: Vec2) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}
/** True when a road of half-width `half` along `path` touches the footprint `ring`. */
export function roadTouchesRing(path: readonly Vec2[], half: number, ring: readonly Vec2[]): boolean {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    if (pointInRing(ring as Vec2[], a) || pointInRing(ring as Vec2[], b)) return true;
    for (let k = 0, l = ring.length - 1; k < ring.length; l = k++) {
      if (segmentsCross(a, b, ring[l], ring[k])) return true;
      if (segmentDistance(ring[k], a, b) < half) return true;
    }
  }
  return false;
}

const boxOf = (rings: readonly (readonly Vec2[])[]) => {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const ring of rings)
    for (const p of ring) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  return { x0, y0, x1, y1 };
};
const near = (box: ReturnType<typeof boxOf>, p: Vec2, margin: number) => p.x >= box.x0 - margin && p.x <= box.x1 + margin && p.y >= box.y0 - margin && p.y <= box.y1 + margin;

/** The water code of the terrain cell under `p` (0: dry land), undefined without a water mask. */
function waterAt(world: World, p: Vec2): number | undefined {
  const grid = world.terrain?.height,
    water = world.terrain?.water;
  if (!grid || !water || !(grid.cell > 0)) return;
  const x = Math.floor(p.x / grid.cell),
    y = Math.floor(p.y / grid.cell);
  if (x < 0 || y < 0 || x >= grid.w || y >= grid.h) return;
  return water[y * grid.w + x];
}

/**
 * Checks a candidate standalone building on the displayed map: inside the map, outside every town footprint, clear of
 * every town building, farm building, other standalone building and regional road, and not standing in water.
 * `ignoreId`: the building being moved (its own previous footprint is not an obstacle).
 */
export function checkStandalonePlacement(world: World, others: readonly StandaloneBuilding[], candidate: Pick<StandaloneBuilding, 'center' | 'angle' | 'rings'>, ignoreId?: string): StandaloneCheck {
  const conflicts = new Set<StandaloneConflict>();
  const rings = placedRings(candidate),
    box = boxOf(rings);
  if (!world.landuse) conflicts.add('no-land-use');
  if (!inMap(world, { x: box.x0, y: box.y0 }) || !inMap(world, { x: box.x1, y: box.y1 })) conflicts.add('outside');
  const layers = new Set<NonNullable<World['urban']>>();
  if (world.urban) layers.add(world.urban);
  for (const town of world.settlements ?? []) {
    const layer = townUrban(world, town.key);
    if (layer) layers.add(layer);
  }
  const probe = candidate.center;
  for (const layer of layers) {
    if (layer.footprint?.some(ring => ring.length >= 3 && rings.some(r => r.some(p => pointInRing(ring, p)) || pointInRing(ring, probe)))) conflicts.add('town');
    for (const ring of rings) if (checkPlacement({ buildings: layer.buildings ?? [], parcels: [] }, { poly: ring, kind: 'standalone' }, []).collisions.length) conflicts.add('building');
  }
  for (const farm of world.landuse?.farmsteads ?? []) {
    if (farm.tags?.includes(STANDALONE_TAG) || !near(box, farm.pos, 250)) continue;
    if (farm.buildings.some(poly => poly.length >= 3 && rings.some(ring => footprintsOverlap(ring, poly)))) conflicts.add('farm');
    if (farm.drive.length > 1 && rings.some(ring => roadTouchesRing(farm.drive, FARM_DRIVE_HALF, ring))) conflicts.add('road');
  }
  for (const other of others) {
    if (other.id === ignoreId) continue;
    const theirs = placedRings(other);
    if (!near(box, other.center, MAX_REACH)) continue;
    if (theirs.some(poly => rings.some(ring => footprintsOverlap(ring, poly)))) conflicts.add('standalone');
  }
  for (const road of world.roads ?? []) {
    // The private access is rerouted from the new door on confirmation.
    if (ignoreId && !road.urban && road.editorSource === `draw:${ignoreId}`) continue;
    if (road.path.length < 2) continue;
    const roadBox = boxOf([road.path]),
      half = Math.max(0, road.width) / 2;
    if (roadBox.x0 > box.x1 + half || roadBox.x1 < box.x0 - half || roadBox.y0 > box.y1 + half || roadBox.y1 < box.y0 - half) continue;
    if (rings.some(ring => roadTouchesRing(road.path, half, ring))) {
      conflicts.add('road');
      break;
    }
  }
  const wet = waterAt(world, probe);
  if ((wet !== undefined && wet > 0) || rings.some(ring => ring.some(p => (waterAt(world, p) ?? 0) > 0))) conflicts.add('water');
  return { ok: !conflicts.size, conflicts: [...conflicts] };
}

const signatureTag = (b: StandaloneBuilding): string => {
  let h = 2166136261;
  // Only the projection travels in the world. The potentially large interiors stay in the recipe.
  const s = JSON.stringify(b.atelier ? { ...b, atelier: undefined } : b);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `standalone-sig:${(h >>> 0).toString(36)}`;
};

/** The land-use farmstead that carries one standalone building on the map. */
export function standaloneFarmstead(b: StandaloneBuilding): Farmstead {
  const rings = placedRings(b),
    roof: RoofKind = b.ruin ? 'none' : (b.roof ?? 'gable');
  const parts: FarmBuilding[] = rings.map((poly, i) => {
    // The legacy castle infers roofs by ring index. A preview already has
    // exact pieces even before an editable source is attached for placement.
    if (b.role === CASTLE && !b.atelier && !b.pieces?.[i]) return castlePart(poly, i, b.ruin, b.seed);
    const piece = b.pieces?.[i];
    const massing =
      !b.ruin && piece
        ? transformMassing(piece.massing, { dx: b.center.x, dy: b.center.y, angle: b.angle }, (x, y) => {
            const p = place(b, { x, y });
            return [p.x, p.y];
          })
        : undefined;
    return {
      poly,
      ...(piece && { holes: piece.holes.map(ring => ring.map(p => place(b, p))) }),
      ...(massing && { massing: [massing] }),
      use: b.role,
      arch: b.ruin ? `${b.role}.ruin` : (piece?.label ?? b.role),
      roof: massing ? farmRoof[massing.roof] : roof,
      storeys: b.ruin ? 1 : (massing?.floors ?? b.storeys),
      ...(b.ruin ? { material: RUIN_TAG, ruin: { seed: b.seed + '/wall/' + i, eave: piece?.massing.eave_m ?? b.height ?? 3.1 * (b.storeys ?? 1), ...ruinFinish(piece?.massing, b.culture) } } : {}),
    };
  });
  const entrance = placedEntrance(b);
  if (b.neglected && !b.ruin && b.pieces && parts.every(p => p.massing?.length === 1)) {
    const damage = damagedWing(
      parts.map(p => ({ shape: { outer: p.poly, holes: p.holes ?? [] }, massing: p.massing![0] as MassingPiece })),
      entrance,
      b.seed,
      b.culture,
    );
    if (damage) {
      const original = parts[damage.index];
      parts.splice(damage.index, 1, ...damage.remains.map(({ shape, massing }): FarmBuilding => ({ ...original, poly: shape.outer, holes: shape.holes, massing: [massing], roof: massing.cover === 'ruin' ? 'none' : farmRoof[massing.roof] })));
    }
  }
  return {
    pos: { ...b.center },
    angle: (b.angle * Math.PI) / 180,
    buildings: rings,
    yard: rings[0],
    drive: [],
    culture: b.culture,
    parts,
    enclosure: 'none',
    ...(entrance ? { entry: entrance, gate: entrance } : {}),
    tags: [STANDALONE_TAG, `${STANDALONE_TAG}:${b.id}`, signatureTag(b), ...(b.ruin ? [RUIN_TAG] : [])],
  };
}

/** The id of the standalone building a farmstead carries, undefined for a generated farm. */
export function standaloneIdOf(farm: Pick<Farmstead, 'tags'>): string | undefined {
  const tag = farm.tags?.find(t => t.startsWith(`${STANDALONE_TAG}:`));
  return tag?.slice(STANDALONE_TAG.length + 1);
}

/** The standalone building whose footprint holds `p`, if any. */
export function standaloneAt(list: readonly StandaloneBuilding[], p: Vec2): StandaloneBuilding | undefined {
  for (let i = list.length - 1; i >= 0; i--) if (placedRings(list[i]).some(ring => pointInRing(ring, p))) return list[i];
}

/**
 * The world showing exactly the recipe's standalone buildings: the generated farms stay as they are (same objects),
 * the previous projection is replaced. Returns `world` itself when it already shows them, or when it has no land use
 * to carry them (a map without its land-use stage).
 */
export function withStandaloneBuildings(world: World, list: readonly StandaloneBuilding[]): World {
  const landuse = world.landuse;
  if (!landuse) return world;
  const current = landuse.farmsteads ?? [];
  const shown = current.filter(farm => farm.tags?.includes(STANDALONE_TAG));
  const wanted = list.map(signatureTag);
  if (shown.length === wanted.length && shown.every((farm, i) => farm.tags?.includes(wanted[i]))) return world;
  const kept = shown.length ? current.filter(farm => !farm.tags?.includes(STANDALONE_TAG)) : current;
  return { ...world, landuse: { ...landuse, farmsteads: [...kept, ...list.map(standaloneFarmstead)] } };
}

/** True when the world does not show the recipe's standalone buildings as they are. */
export function standaloneOutOfSync(world: World, list: readonly StandaloneBuilding[]): boolean {
  return !!world.landuse && withStandaloneBuildings(world, list) !== world;
}
