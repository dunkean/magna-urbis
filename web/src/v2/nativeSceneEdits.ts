/**
 * Building edits (backlog E19) carried to the native 3D scene. The 2D town layer shows moved, rotated, deleted,
 * copied and reinstated (protected) houses through edits.ts; the volumes of the tilted map read the engine's retained
 * scene (`world.debug.v2RustCities[key].scene`), which the edits never touch. This module derives, for display only,
 * the scene with the same edits, so no house stays at its old place (ghost) or is missing in 3D.
 *
 * The retained native products are never modified: the edited scene is a memoized derivation, and unchanged buildings
 * keep their object identity (the 3D mesh reuse and the ground shaping key on it).
 */
import type { Polygon, UrbanBuilding, UrbanLayer, Vec2, World } from '../gen/types';
import type { PlacementBatch, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import type { RustTownSnapshot } from './rustUrban';
import { pointInRing } from '../gen/geo/poly';
import { ringCentroid, transformMatrix, type BuildingTransform } from './buildingPlacement';
import type { MassingPiece } from '../render/cityMassing';
import { movedRecord, type HouseRecord } from '../render/houseTypes';
import { movedPlan, shapePlan } from '../render/shapes/planRecord';
import { massingRoof, patchedPiece, plainRoof } from './plainMassing';
import { nativeCitiesOf, nativeCityRecords } from './nativeProducts';

/** One rigid move, as edits.ts applied it to the 2D footprint: `t` about `pivot`. */
export interface NativeMove {
  t: BuildingTransform;
  pivot: Vec2;
  /** The body of the house it was given to. */
  body?: number;
  outline?: Polygon;
}
/** The building edits of one town, by native building id (rustTownProjection.ts `nativeId`). */
export interface NativeSceneEdits {
  /** Rigid moves of native buildings, in the order they were applied. */
  moves: Map<string, NativeMove[]>;
  /** Footprint rings (generated geometry) of removed projected pieces: deleted, or displaced by a reinstated house. */
  removed: Map<string, Polygon[]>;
  /** Copies: the source native building moved by `move`, with a new id; `shown` is the 2D copy (stand-in source). `alone`:
   * no run draws the source as it was copied any more. `patch`: storeys, height or roof of the copy alone. */
  copies: { nativeId?: string; copyId: string; paletteSource?: string; move: NativeMove; shown: UrbanBuilding; alone?: boolean; patch?: { before: UrbanBuilding; after: UrbanBuilding } }[];
  /** Protected houses a regeneration removed or reshaped, reinstated in 2D: `shown` is their final 2D building. */
  reinstated: { nativeId?: string; key: string; shown: UrbanBuilding }[];
  /** Ids of protected houses still generated: their native model is remembered to reinstate it after a regeneration. */
  protectedIds: Set<string>;
  /** Footprints reshaped by a patch: the native model no longer fits, a stand-in volume is drawn from the 2D shape. */
  reshaped: Map<string, UrbanBuilding>;
  /** Storeys, height or roof changed on the same footprint: the building before and after. */
  patched: Map<string, { before: UrbanBuilding; after: UrbanBuilding }[]>;
}
export const emptyNativeSceneEdits = (): NativeSceneEdits => ({ moves: new Map(), removed: new Map(), copies: [], reinstated: [], protectedIds: new Set(), reshaped: new Map(), patched: new Map() });
export const hasNativeSceneEdits = (e: NativeSceneEdits): boolean => !!(e.moves.size || e.removed.size || e.copies.length || e.reinstated.length || e.protectedIds.size || e.reshaped.size || e.patched.size);

/** Edited town layer -> the edits its native scene must show. Set by edits.ts applyBuildingEdits. */
const layerEdits = new WeakMap<UrbanLayer, NativeSceneEdits>();
export function setNativeSceneEdits(layer: UrbanLayer, edits: NativeSceneEdits): void {
  if (hasNativeSceneEdits(edits)) layerEdits.set(layer, edits);
  else layerEdits.delete(layer);
}
export function nativeSceneEditsOf(layer: UrbanLayer | undefined): NativeSceneEdits | undefined {
  return layer ? layerEdits.get(layer) : undefined;
}

/** Native models of protected houses, by `town|id`, as last generated: reinstated after a regeneration that lost them.
 * Session memory only; a reopened project falls back to a stand-in volume from the protected footprint. */
const protectedModels = new Map<string, PlacedBuilding>();
const PROTECTED_MODELS_MAX = 4096;
function rememberProtected(key: string, building: PlacedBuilding): void {
  protectedModels.delete(key);
  protectedModels.set(key, building);
  if (protectedModels.size > PROTECTED_MODELS_MAX) protectedModels.delete(protectedModels.keys().next().value!);
}

// ------------------------------------------------------------------------------------------------ rigid geometry

/** Keys whose values are opaque or not world-space geometry: kept as they are. */
const OPAQUE_KEYS = new Set(['resolved', 'materials', 'diagnostics', 'programme_outcome', 'massing']);
const isPoint = (v: object): v is Vec2 => typeof (v as Vec2).x === 'number' && typeof (v as Vec2).y === 'number';

type WithMassing = PlacedBuilding & { programme?: { massing?: unknown } };
/** The city volumes of a building, one per footprint piece; undefined when it has none or they no longer match. */
const massingOf = (building: PlacedBuilding): MassingPiece[] | undefined => {
  const massing = (building as WithMassing).programme?.massing;
  return Array.isArray(massing) && massing.length === building.footprint.length ? massing : undefined;
};
const withMassing = (building: PlacedBuilding, massing: MassingPiece[]): PlacedBuilding => ({ ...building, programme: { ...(building as WithMassing).programme, massing } }) as PlacedBuilding;

/** The city volumes of one piece under a transform. They hold plan points as bare numbers (rings, ridges, roof faces),
 * which the walk over `{x, y}` points does not see: left out, the roof stayed at its generated size and place. */
export function transformMassing(piece: MassingPiece, t: BuildingTransform, point: (x: number, y: number) => [number, number]): MassingPiece {
  const pairs = (ring: [number, number][]) => ring.map(([x, y]) => point(x, y));
  const ridge = ([x0, y0, x1, y1]: [number, number, number, number]): [number, number, number, number] => [...point(x0, y0), ...point(x1, y1)];
  const face = (flat: number[]) => {
    const out = flat.slice();
    for (let i = 0; i + 2 < flat.length; i += 3) [out[i], out[i + 1]] = point(flat[i], flat[i + 1]);
    return out;
  };
  // Roof-top features (domes, stair heads, sails) turn with the house and never outgrow a smaller roof.
  const scale = t.stretch ? Math.min(1, t.stretch.along, t.stretch.across) : 1,
    turn = (t.angle * Math.PI) / 180,
    record = (piece as { front?: HouseRecord }).front,
    shape = (value: unknown) => {
      const plan = shapePlan(value);
      return plan && movedPlan(plan, point, turn, t.stretch && { along: t.stretch.along, across: t.stretch.across, axis: (t.stretch.axis * Math.PI) / 180 });
    };
  return {
    ...piece,
    ...(piece.ridges && { ridges: piece.ridges.map(ridge) }),
    ...(record && { front: movedRecord(record, point) }),
    ...(piece.footing?.terrace && { footing: { ...piece.footing, terrace: { ...piece.footing.terrace, ring: pairs(piece.footing.terrace.ring) } } }),
    ...(piece.volumes && {
      volumes: piece.volumes.map(v => ({
        ...v,
        ring: pairs(v.ring),
        ...(v.ridges && { ridges: v.ridges.map(ridge) }),
        ...(v.plan !== undefined && { plan: shape(v.plan) }),
        ...(v.pans && { pans: v.pans.map(face) }),
        ...(v.gables && { gables: v.gables.map(face) }),
        ...(v.pan_snow_sources && { pan_snow_sources: v.pan_snow_sources.map(source => source && face(source)) }),
        ...(v.features && {
          features: v.features.map(f => {
            const [x, y] = point(f.x, f.y);
            return { ...f, x, y, w: f.w * scale, d: f.d * scale, angle: f.angle + turn };
          }),
        }),
      })),
    }),
  };
}

/**
 * The building moved, turned and resized as one body: every world-space point (footprints, volumes, levels, roof meshes, features,
 * foundations, ridges, entrance, origin) turns by `t.angle` about `pivot` then shifts by (dx, dy); face normals turn;
 * heights stay. `id` renames it (a copy). The opaque retained plan (`resolved`) is kept as it is.
 */
export function transformPlacedBuilding(building: PlacedBuilding, t: BuildingTransform, pivot: Vec2, id?: string): PlacedBuilding {
  const [a, b, c, d] = transformMatrix(t),
    det = a * d - b * c;
  const point = (x: number, y: number): [number, number] => {
    const u = x - pivot.x,
      v = y - pivot.y;
    return [pivot.x + u * a + v * b + t.dx, pivot.y + u * c + v * d + t.dy];
  };
  // Heights stay: a slope turns with the plan and flattens as the house grows (inverse transpose of the plan part).
  const normal = ([x, y, z]: number[]): number[] => {
    const nx = (d * x - c * y) / det,
      ny = (a * y - b * x) / det,
      length = Math.hypot(nx, ny, z) || 1;
    return [nx / length, ny / length, z / length];
  };
  const walk = (value: unknown, key?: string): unknown => {
    if (value === null || typeof value !== 'object' || ArrayBuffer.isView(value)) return value;
    if (Array.isArray(value)) {
      if (key === 'normal' && value.length === 3 && value.every(n => typeof n === 'number')) return t.stretch ? normal(value) : [value[0] * a + value[1] * b, value[0] * c + value[1] * d, value[2]];
      return value.map(item => walk(item));
    }
    if (isPoint(value)) {
      const [x, y] = point(value.x, value.y);
      return { ...value, x, y };
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (OPAQUE_KEYS.has(k)) out[k] = v;
      // A drawing of the workshop keeps its scale: a stretched building has a plan of its own shape again.
      else if (k.startsWith('workshop') && t.stretch) continue;
      else if (k === 'workshopFrame') out[k] = { ...(walk(v) as object), angle: (v as { angle: number }).angle + t.angle };
      else if (k === 'orientation_deg' && typeof v === 'number') out[k] = v + t.angle;
      else out[k] = walk(v, k);
    }
    return out;
  };
  const massing = massingOf(building);
  let moved = walk(building) as PlacedBuilding;
  if (massing)
    moved = withMassing(
      moved,
      massing.map(piece => transformMassing(piece, t, point)),
    );
  if (id !== undefined) moved.id = id;
  return moved;
}

// Projected outlines originally share the native points. A saved copy can start
// on another vertex or run in the opposite direction.
function sameOutline(a: readonly Vec2[], b: readonly Vec2[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length || a.length < 3) return false;
  const near = (p: Vec2, q: Vec2) => Math.abs(p.x - q.x) < 1e-4 && Math.abs(p.y - q.y) < 1e-4;
  return b.some((p, start) => near(a[0], p) && [1, -1].some(step => a.every((q, i) => near(q, b[(start + step * i + b.length) % b.length]))));
}

export function withoutPieces(building: PlacedBuilding, rings: readonly Polygon[]): PlacedBuilding | undefined {
  const drop = building.footprint.map(piece => rings.some(ring => sameOutline(piece.outer, ring)));
  if (!drop.some(Boolean)) return building;
  const keep = (_: unknown, i: number) => !drop[i];
  const footprint = building.footprint.filter(keep);
  if (!footprint.length) return undefined;
  // Plan volumes and overhangs need not be paired with footprint indices.
  const survives = (outer?: Vec2[]): boolean => {
    if (!outer?.length) return true;
    if (footprint.some(piece => sameOutline(piece.outer, outer))) return true;
    const c = ringCentroid(outer);
    return !building.footprint.some((piece, i) => drop[i] && (sameOutline(piece.outer, outer) || (pointInRing(piece.outer, c) && !piece.holes.some(hole => pointInRing(hole, c)))));
  };
  const roofs = building.roof_footprint;
  const kept = { ...building, footprint, roof_footprint: roofs.length === drop.length ? roofs.filter(keep) : roofs.filter(piece => survives(piece.outer)), volumes: building.volumes.filter(volume => survives(volume.footprint[0]?.outer)) };
  const massing = massingOf(building);
  return massing ? withMassing(kept, massing.filter(keep)) : kept;
}

/** Whether its model is one piece, whatever the number of bodies on the map. */
const movesWhole = (building: PlacedBuilding): boolean => (massingOf(building)?.length ?? 0) < 2 || !!building.volumes.length;
/** The transform applied to the native building. The map edits one footprint piece at a time: with city volumes of
 * several pieces, only the piece standing at the pivot follows; a retained plan is one body. */
function moveNative(building: PlacedBuilding, { t, pivot, outline }: NativeMove, original: PlacedBuilding): PlacedBuilding {
  const massing = massingOf(building);
  if (!massing || movesWhole(building)) return transformPlacedBuilding(building, t, pivot);
  // A turn can put one wing on the old outline of another. Match the unmoved pieces first.
  const exact = outline ? original.footprint.findIndex(piece => sameOutline(piece.outer, outline)) : -1;
  const at =
    exact >= 0
      ? exact
      : building.footprint.findIndex(piece => {
          const c = ringCentroid(piece.outer);
          return Math.hypot(c.x - pivot.x, c.y - pivot.y) < 0.05;
        });
  if (at < 0) return transformPlacedBuilding(building, t, pivot);
  const roofs = building.roof_footprint.length === building.footprint.length ? building.roof_footprint : building.footprint,
    put = <T>(list: readonly T[], item: T): T[] => list.map((other, i) => (i === at ? item : other)),
    alone = transformPlacedBuilding(withMassing({ ...building, footprint: [building.footprint[at]], roof_footprint: [roofs[at]] }, [massing[at]]), t, pivot);
  return withMassing({ ...building, footprint: put(building.footprint, alone.footprint[0]), roof_footprint: put(roofs, alone.roof_footprint[0]) }, put(massing, massingOf(alone)![0]));
}

/** The native building with the storeys, height and roof given to some of its pieces; the pieces stand where they were
 * generated: a move comes after. */
function patchNative(building: PlacedBuilding, patches: readonly { before: UrbanBuilding; after: UrbanBuilding }[] | undefined): PlacedBuilding {
  const massing = patches && massingOf(building);
  if (!massing) return building;
  return withMassing(
    building,
    massing.map((piece, i) => {
      const ring = building.footprint[i].outer;
      const patch = patches.find(({ before }) => sameOutline(ring, before.poly));
      return patch ? patchedPiece(piece, ring, patch.before, patch.after) : piece;
    }),
  );
}

/** A plain volume standing on a 2D footprint, for an edited house whose native model is unknown or no longer fits. */
export function standInPlacedBuilding(shown: UrbanBuilding, id: string, template?: PlacedBuilding): PlacedBuilding {
  const ring = (r: Vec2[]) => r.map(p => ({ x: p.x, y: p.y }));
  const footprint = [{ outer: ring(shown.poly), holes: (shown.courtyards ?? []).map(ring) }];
  const centre = ringCentroid(shown.poly);
  const programme = (template as (PlacedBuilding & { programme?: { role?: string; wealth?: number; landmark?: boolean } }) | undefined)?.programme;
  const out: PlacedBuilding & { programme?: { role?: string; wealth?: number; landmark?: boolean } } = {
    id,
    parcel_id: template?.parcel_id ?? '',
    function: template?.function ?? 'domestic',
    culture: template?.culture ?? ({ culture: shown.arch ?? '', pack: '', mode: 'historical', borrowing: null } as unknown as PlacedBuilding['culture']),
    recipe_id: 'silhouette',
    variant_id: 'edited',
    transform: { origin: centre, orientation_deg: ((shown.orientation ?? 0) * 180) / Math.PI },
    ground_z_m: template?.ground_z_m ?? 0,
    footprint,
    roof_footprint: footprint,
    courtyards: [],
    circulation: [],
    entrance: centre,
    access_id: template?.access_id ?? '',
    volumes: [],
    useful_area_m2: 0,
    domestic_units: 0,
    structural_features: [],
    simplification: 'recipe_volumes',
    diagnostics: ['edited house: stand-in volume'],
    ...(shown.height ? { cartographic: { height_m: shown.height, ridges: [], validation: 'plan_only' as const } } : {}),
    resolved: null,
  };
  if (programme) out.programme = { role: programme.role, wealth: programme.wealth, landmark: programme.landmark };
  const source = template && massingOf(template)?.[0];
  const floors = shown.storeys ?? source?.floors ?? 1;
  const height = shown.height ?? (source ? source.eave_m + source.rise_m : floors * 3);
  const roof = shown.roof ? massingRoof(shown.roof) : (source?.roof ?? 'flat');
  return withMassing(out, [{ ...plainRoof(shown.poly, shown.orientation ?? 0, height, roof, 35, shown.courtyards), floors, wall: source?.wall ?? 'stone', cover: source?.cover ?? 'tile', tone: source?.tone, tint: source?.tint }]);
}

/** A model of one piece takes the moves of one body: the others were given the same. */
const moveAll = (building: PlacedBuilding, moves: readonly NativeMove[] = []): PlacedBuilding => (movesWhole(building) ? moves.filter(move => move.body === moves[0].body) : moves).reduce((current, move) => moveNative(current, move, building), building);
export const copyBuildingId = (sourceId: string, copyId: string): string => `${sourceId}~copy~${copyId}`;

/** The native scene of town `town` with its building edits. Unchanged buildings are the scene's own objects. */
export function applyNativeSceneEdits(scene: PlacementBatch, edits: NativeSceneEdits, town: string): PlacementBatch {
  const byId = new Map(scene.buildings.map(b => [b.id, b]));
  const reinstatedIds = new Set(edits.reinstated.map(r => r.nativeId).filter((id): id is string => !!id));
  const template = scene.buildings.find(b => b.recipe_id !== 'silhouette') ?? scene.buildings[0];
  const buildings: PlacedBuilding[] = [];
  for (const b of scene.buildings) {
    if (edits.protectedIds.has(b.id)) rememberProtected(`${town}|${b.id}`, b);
    // A reinstated protected house replaces the regenerated building of the same id.
    if (reinstatedIds.has(b.id)) continue;
    const reshaped = edits.reshaped.get(b.id);
    if (reshaped) {
      buildings.push(standInPlacedBuilding(reshaped, b.id, b));
      continue;
    }
    const gone = edits.removed.get(b.id);
    const changed = patchNative(b, edits.patched.get(b.id)),
      kept = gone ? withoutPieces(changed, gone) : changed;
    if (kept) buildings.push(moveAll(kept, edits.moves.get(b.id)));
  }
  for (const r of edits.reinstated) {
    const model = r.nativeId ? protectedModels.get(`${town}|${r.nativeId}`) : undefined;
    // The remembered native model follows the later moves; a stand-in already stands where the 2D house is.
    buildings.push(model ? moveAll(model, edits.moves.get(model.id)) : standInPlacedBuilding(r.shown, r.nativeId ?? r.key, (r.nativeId && byId.get(r.nativeId)) || template));
  }
  // The map stores one edit per footprint. A hall and its wings still make just one native model.
  const copies = new Map<string, NativeSceneEdits['copies']>();
  for (const part of edits.copies) {
    const id = copyBuildingId(part.nativeId ?? 'house', part.copyId);
    const parts = copies.get(id) ?? [];
    parts.push(part);
    copies.set(id, parts);
  }
  for (const [id, parts] of copies) {
    const copy = parts[0];
    const source = copy.nativeId ? ((parts.some(part => part.alone) ? undefined : byId.get(copy.nativeId)) ?? protectedModels.get(`${town}|${copy.nativeId}`)) : undefined;
    if (source) {
      const patches = parts.flatMap(part => (part.patch ? [part.patch] : []));
      const patched = patchNative(source, patches.length ? [...patches, ...(edits.patched.get(source.id) ?? [])] : edits.patched.get(source.id));
      buildings.push(
        parts.length === 1
          ? transformPlacedBuilding(patched, copy.move.t, copy.move.pivot, id)
          : {
              ...moveAll(
                patched,
                parts.map(part => part.move),
              ),
              id,
            },
      );
    } else {
      const models = parts.map(part => standInPlacedBuilding(part.shown, id, template));
      const footprint = models.flatMap(model => model.footprint);
      buildings.push(
        withMassing(
          { ...models[0], footprint, roof_footprint: footprint },
          models.flatMap(model => massingOf(model)!),
        ),
      );
    }
  }
  return { ...scene, buildings };
}

// ------------------------------------------------------------------------------------------------ display wiring

const sceneMemo = new WeakMap<PlacementBatch, { edits: NativeSceneEdits; scene: PlacementBatch }>();
const snapshotMemo = new WeakMap<RustTownSnapshot, { scene: PlacementBatch; snapshot: RustTownSnapshot }>();
function townLayer(world: World, key: string): UrbanLayer | undefined {
  const place = world.settlements?.find(s => s.key === key);
  return key === 'main' || place?.main ? (world.urban ?? place?.urban) : place?.urban;
}

/**
 * The native towns of `world` as the 3D volumes must draw them: each town scene with the building edits of its
 * displayed layer. The same array when no town is edited; the same snapshot and scene objects for the same edits.
 */
export function editedNativeCities(world: World | undefined, cities: readonly RustTownSnapshot[], records: Readonly<Record<string, RustTownSnapshot>> | undefined): readonly RustTownSnapshot[] {
  if (!world || !cities.length || !records) return cities;
  let keyOfScene: Map<PlacementBatch, string> | undefined;
  let changed = false;
  const out = cities.map(city => {
    const scene = city.scene;
    if (!scene) return city;
    keyOfScene ??= new Map(Object.entries(records).flatMap(([key, record]) => (record.scene ? [[record.scene, key] as const] : [])));
    const key = keyOfScene.get(scene);
    const edits = key !== undefined ? nativeSceneEditsOf(townLayer(world, key)) : undefined;
    if (!edits) return city;
    let memo = sceneMemo.get(scene);
    if (memo?.edits !== edits) sceneMemo.set(scene, (memo = { edits, scene: applyNativeSceneEdits(scene, edits, key!) }));
    let held = snapshotMemo.get(city);
    if (held?.scene !== memo.scene) snapshotMemo.set(city, (held = { scene: memo.scene, snapshot: { ...city, scene: memo.scene } }));
    changed = true;
    return held.snapshot;
  });
  return changed ? out : cities;
}

/** A scene of town `key` that is not on the map yet, with the edits made by hand on the houses of the town. */
export function withHandEdits(world: World, key: string, scene: PlacementBatch): PlacementBatch {
  const edits = nativeSceneEditsOf(townLayer(world, key));
  return edits ? applyNativeSceneEdits(scene, edits, key) : scene;
}

/** The native towns of `world` with the houses moved, removed, copied or reshaped by hand: what the map shows, for the
 * ground under them, the exports and the battlemaps. */
export const drawnNativeCities = (world: World | undefined): readonly RustTownSnapshot[] => editedNativeCities(world, nativeCitiesOf(world), nativeCityRecords(world));

/** Buildings present in one list of town scenes and not in the other (object identity): where the ground under the
 * towns must be shaped again after a building edit. */
export function changedSceneBuildings(before: readonly RustTownSnapshot[], after: readonly RustTownSnapshot[]): PlacedBuilding[] {
  const set = (cities: readonly RustTownSnapshot[]) => new Set(cities.flatMap(city => city.scene?.buildings ?? []));
  const a = set(before),
    b = set(after);
  const out: PlacedBuilding[] = [];
  for (const x of a) if (!b.has(x)) out.push(x);
  for (const x of b) if (!a.has(x)) out.push(x);
  return out;
}
