/**
 * Where a local edit (a house, parcel, block or quarter changed in one town, `updateLocalTown`) changed the map: the
 * boxes of the buildings, parcels, blocks, streets and enclosures that differ between the previous and the new world,
 * their old and new geometry, grown by the reach of the ground shaping. The shaped ground (render/world/groundShape.ts)
 * and the forest occupation (displayForest.ts) update only inside them and keep the rest of the map as it was.
 *
 * Cheap by identity: localEditIntern.ts gives back the previous objects of the towns and buildings the edit kept, so
 * only the edited town is compared element by element.
 */
import type { World } from '../gen/types';
import { buildingOccupationSurfaces } from '../ui/urbanBuildingProjection';
import { productOwner } from '../render/displayProduct';
import { heightPatch, patchBetween } from '../render/heightPatch';
import { nativeCitiesOf, nativeCityRecords, nativeTerrainOf } from './nativeProducts';
import { drawnNativeCities } from './nativeSceneEdits';
import { sameContent } from './terrainIntern';
import type { RustTownSnapshot } from './rustUrban';

/** A box of the map, metres. */
export interface EditRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** Reach of a changed element on the shaped ground: the bank of a sunk building (16 m), a lot's bank (4 m) and a
 * street's levelled margin (3 m), rounded up. */
const EDIT_MARGIN = 24;
/** Beyond this share of the map the region is no saving: the products are made again whole. */
const MAX_SHARE = 0.25;

type Building = NonNullable<NonNullable<RustTownSnapshot['scene']>['buildings']>[number];
/** Both scopes of one edit: `rects` every changed element (volumes, plans, shaped ground), `occupation` only the
 * elements whose ground occupation changed (footprints, circulation, structural surfaces, streets, parcels). A roof,
 * storey or material variant on a kept footprint changes `rects` but leaves `occupation` empty, so the ground bake and
 * the forest field keep their products. */
export interface LocalEditScopes {
  rects: readonly EditRect[] | undefined;
  occupation: readonly EditRect[] | undefined;
}
/** Cells beyond the brushed ones where the drawn relief (a cubic spline of the grid) moves too. */
const RELIEF_REACH = 3;
/** Where a noted stroke of the relief brush (sculpt/session.ts) moved the ground, all else kept. */
export function reliefPatch(previous: World, next: World): EditRect | undefined {
  if (previous.terrain === next.terrain || productOwner(previous.terrain) !== productOwner(next.terrain)) return undefined;
  const a = nativeTerrainOf(previous),
    b = nativeTerrainOf(next),
    rect = heightPatch(a?.field?.data ?? a?.height, b?.field?.data ?? b?.height);
  if (!rect) return undefined;
  const cell = b!.width / (b!.field?.n ?? b!.resolution);
  return { x0: (rect.x0 - RELIEF_REACH) * cell, y0: (rect.y0 - RELIEF_REACH) * cell, x1: (rect.x1 + 1 + RELIEF_REACH) * cell, y1: (rect.y1 + 1 + RELIEF_REACH) * cell };
}
/** Side (cells) of the squares a moved ground is told in, and the move told (m): a house does not show less. */
const MOVED_SQUARE = 8,
  MOVED = 0.01;
/** The shaped ground is still made again faster in places than whole under this share of the map. */
const MAX_MOVED = 0.6;
/** Where the ground, or a farm on it, differs between two reliefs of one map: water computed again after a stroke moves
 * the banks of its rivers a little, all along. Undefined when the reliefs cannot be compared or differ nearly everywhere. */
export function movedGround(previous: World, next: World): readonly EditRect[] | undefined {
  const a = nativeTerrainOf(previous),
    b = nativeTerrainOf(next),
    from = a?.field?.data ?? a?.height,
    to = b?.field?.data ?? b?.height;
  if (!a || !b || !from || !to || from.length !== to.length || a.width !== b.width || previous.mapSize !== next.mapSize) return undefined;
  const n = b.field?.n ?? b.resolution,
    cell = b.width / n,
    side = Math.ceil(n / MOVED_SQUARE),
    moved = new Uint8Array(side * side),
    rects: EditRect[] = [];
  let count = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (Math.abs(from[y * n + x] - to[y * n + x]) > MOVED) moved[Math.floor(y / MOVED_SQUARE) * side + Math.floor(x / MOVED_SQUARE)] = 1;
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      if (!moved[y * side + x]) continue;
      const start = x;
      while (x + 1 < side && moved[y * side + x + 1]) x++;
      count += x + 1 - start;
      rects.push({ x0: (start * MOVED_SQUARE - RELIEF_REACH) * cell, y0: (y * MOVED_SQUARE - RELIEF_REACH) * cell, x1: ((x + 1) * MOVED_SQUARE + RELIEF_REACH) * cell, y1: ((y + 1) * MOVED_SQUARE + RELIEF_REACH) * cell });
    }
  if (count > MAX_MOVED * side * side) return undefined;
  const farms = new Set(previous.landuse?.farmsteads);
  for (const farm of next.landuse?.farmsteads ?? []) if (!farms.delete(farm)) farms.add(farm);
  for (const farm of farms) pushBox(pointsBox([farm.pos, farm.yard, farm.lot, farm.buildings]), rects);
  return rects.map(rect => grow(rect, EDIT_MARGIN));
}
const memo = new WeakMap<World, { previous: World; scopes: LocalEditScopes }>();
const received = new WeakMap<object, { previous: object; scopes: LocalEditScopes }>();

/** Derived display worlds share these records with the reconstructed worker result. Without an occupation scope
 * (older callers), the occupation is taken as wide as every changed element. */
export function rememberLocalEditRegions(previous: World, next: World, rects: readonly EditRect[] | undefined, occupation: readonly EditRect[] | undefined = rects): void {
  const before = nativeCityRecords(previous),
    after = nativeCityRecords(next);
  // An occupation scope is never wider than the edit itself, and never defined when the edit is not local.
  if (before && after && before !== after) received.set(after, { previous: before, scopes: { rects, occupation: rects ? occupation : undefined } });
}

/** The boxes where `next` differs from `previous` when `next` is a local edit of it (a town, the land use or the relief;
 * same roads and region): [] when no element changed; undefined when it is no local edit or the region covers too much of
 * the map, and the products are made again whole. */
export function localEditRegions(previous: World | undefined, next: World | undefined): readonly EditRect[] | undefined {
  return localEditScopes(previous, next)?.rects;
}

/** Where the plan of the towns changed, a road or a river edited around them included: those move no house of their own,
 * and the ground they moved is told apart by its heights. Undefined when the towns are to be drawn again whole. */
export function localTownRegions(previous: World, next: World): readonly EditRect[] | undefined {
  const local = localEditRegions(previous, next);
  if (local) return local;
  const moved = previous.terrain === next.terrain ? [] : movedGround(previous, next);
  if (!moved) return undefined;
  const debug = next.debug && { ...next.debug, v2RustRegion: previous.debug?.v2RustRegion },
    towns = localEditRegions(previous, { ...next, terrain: previous.terrain, roads: previous.roads, debug });
  return towns && [...towns, ...moved];
}

/** The boxes where the ground occupation of `next` differs from `previous` (same contract as localEditRegions): [] when
 * the edit kept every footprint, street and parcel, so the ground and forest occupation stay as they are. */
export function localOccupationRegions(previous: World | undefined, next: World | undefined): readonly EditRect[] | undefined {
  return localEditScopes(previous, next)?.occupation;
}

function localEditScopes(previous: World | undefined, next: World | undefined): LocalEditScopes | undefined {
  if (!previous || !next || previous === next) return undefined;
  const held = memo.get(next);
  if (held?.previous === previous) return held.scopes;
  const scopes = regions(previous, next);
  memo.set(next, { previous, scopes });
  return scopes;
}

const WHOLE: LocalEditScopes = Object.freeze({ rects: undefined, occupation: undefined });
const NONE: LocalEditScopes = Object.freeze({ rects: Object.freeze([]) as readonly EditRect[], occupation: Object.freeze([]) as readonly EditRect[] });

function regions(previous: World, next: World): LocalEditScopes {
  const land = landPatch(previous, next);
  if (land) {
    const towns = regions(previous, { ...next, landuse: previous.landuse });
    return towns.rects ? scopesOf([...towns.rects, land], [...(towns.occupation ?? towns.rects), land], next.mapSize) : WHOLE;
  }
  const relief = reliefPatch(previous, next);
  if (relief) {
    // The ground moved under what stands there; it occupies the same surfaces.
    const towns = regions(previous, { ...next, terrain: previous.terrain });
    return towns.rects ? scopesOf([...towns.rects, relief], [...(towns.occupation ?? towns.rects)], next.mapSize) : WHOLE;
  }
  if (!sameRegion(previous, next)) return WHOLE;
  const before = nativeCityRecords(previous),
    after = nativeCityRecords(next);
  if (!before && !after) return previous.urban === next.urban && previous.settlements === next.settlements ? NONE : WHOLE;
  const wire = after && received.get(after);
  const boxes: EditRect[] = [],
    occupation: EditRect[] = [];
  handEdits(previous, next, boxes, occupation);
  if (wire && wire.previous === before) {
    const { scopes } = wire;
    return !boxes.length || !scopes.rects ? scopes : scopesOf([...scopes.rects, ...boxes], [...(scopes.occupation ?? scopes.rects), ...occupation], next.mapSize);
  }
  for (const town of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
    const a = before?.[town],
      b = after?.[town];
    if (a !== b) townChanges(a, b, boxes, occupation);
  }
  return scopesOf(boxes, occupation, next.mapSize);
}

function scopesOf(boxes: EditRect[], occupation: EditRect[], mapSize: number): LocalEditScopes {
  const rects = boundedRegions(boxes, mapSize);
  return { rects, occupation: rects ? boundedRegions(occupation, mapSize) : undefined };
}

/** The houses of a map changed by hand (moved, removed, copied, reshaped): the generated ones no longer drawn (`-`) and
 * the drawn ones that were not generated (`+`), by id. */
function editedHouses(world: World): Map<string, Building> {
  const out = new Map<string, Building>(),
    drawn = drawnNativeCities(world);
  nativeCitiesOf(world).forEach((city, i) => {
    if (drawn[i] === city) return;
    const before = city.scene?.buildings ?? [],
      after = drawn[i].scene?.buildings ?? [],
      generated = new Set(before),
      shown = new Set(after);
    for (const item of before) if (!shown.has(item)) out.set(`${i}-${item.id}`, item);
    for (const item of after) if (!generated.has(item)) out.set(`${i}+${item.id}`, item);
  });
  return out;
}
/** The boxes of the houses changed by hand between two maps: the towns' own records never see those edits. */
function handEdits(previous: World, next: World, out: EditRect[], occupation: EditRect[]): void {
  const before = editedHouses(previous),
    after = editedHouses(next);
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(key),
      b = after.get(key);
    if (a === b || (a && b && sameContent(a, b) && sameContent(b, a))) continue;
    const box = union(a && buildingBox(a), b && buildingBox(b));
    pushBox(box, out);
    if (!a || !b || !sameOccupation(a, b)) pushBox(box, occupation);
  }
}

/** Where a noted edit of the land use (page/landEditing.ts) changed it. */
export function landPatch(previous: World, next: World): EditRect | undefined {
  return previous.landuse && next.landuse && previous.landuse !== next.landuse ? patchBetween(productOwner(previous.landuse), productOwner(next.landuse)) : undefined;
}
const sameRegion = (previous: World, next: World): boolean =>
  previous.terrain === next.terrain &&
  sameHoldings(previous.landuse, next.landuse) &&
  previous.roads === next.roads &&
  previous.mapSize === next.mapSize &&
  previous.debug?.v2RustRegion === next.debug?.v2RustRegion &&
  previous.stats['v2.cityOutput'] === next.stats['v2.cityOutput'] &&
  previous.stats['v2.cityOutputKeys'] === next.stats['v2.cityOutputKeys'];

/** One land use, the clearances of its roads aside: a road edit copies the layer for those alone (networkEdits.ts). */
export function sameHoldings(a: World['landuse'], b: World['landuse']): boolean {
  if (a === b || !a || !b) return a === b;
  const { forestCorridors: _before, ...before } = a,
    { forestCorridors: _after, ...after } = b,
    keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof typeof before>;
  for (const key of keys) if (before[key] !== after[key]) return false;
  return true;
}

/** Length (m) of the pieces a changed way is boxed in: a long one is no single box across the map. */
const WAY_PIECE = 120;
interface Way {
  path: readonly { x: number; y: number }[];
  half: number | readonly number[];
  covered?: boolean;
  crownSetback?: boolean;
}
/** Where the cleared ways of a map (roads, streets) and its other clearings differ, by content; a way that kept its
 * ends counts from the first point that moved to the last one. Undefined when they cover too much of the map. */
export function changedClearings(before: { ways: readonly Way[]; clearings: readonly unknown[] }, after: { ways: readonly Way[]; clearings: readonly unknown[] }, mapSize: number): readonly EditRect[] | undefined {
  const out: EditRect[] = [],
    old = new Map<string, Way[]>(),
    changed: Way[] = [],
    points = new Map<Way, string[]>();
  const pointsOf = (way: Way): string[] => {
    let keys = points.get(way);
    if (!keys) points.set(way, (keys = way.path.map((p, i) => `${p.x},${p.y},${typeof way.half === 'number' ? way.half : way.half[i]},${!!way.covered},${!!way.crownSetback}`)));
    return keys;
  };
  for (const way of before.ways) {
    const key = pointsOf(way).join(';'),
      list = old.get(key);
    if (list) list.push(way);
    else old.set(key, [way]);
  }
  for (const way of after.ways) if (!old.get(pointsOf(way).join(';'))?.pop()) changed.push(way);
  const left = new Set([...old.values()].flat());
  const box = (way: Way, from: number, to: number): void => {
    for (let start = Math.max(0, from), last = Math.min(way.path.length - 1, to); start < last;) {
      let end = start + 1;
      while (end < last && Math.hypot(way.path[end].x - way.path[start].x, way.path[end].y - way.path[start].y) < WAY_PIECE) end++;
      const half = typeof way.half === 'number' ? way.half : Math.max(...way.half.slice(start, end + 1)),
        piece = pointsBox(way.path.slice(start, end + 1));
      if (piece) out.push(grow(piece, half));
      start = end;
    }
  };
  for (const way of changed) {
    const keys = pointsOf(way);
    let twin: Way | undefined;
    for (const other of left) {
      const was = pointsOf(other);
      if (was[0] !== keys[0] && was.at(-1) !== keys.at(-1)) continue;
      twin = other;
      break;
    }
    if (!twin) {
      box(way, 0, way.path.length - 1);
      continue;
    }
    left.delete(twin);
    const was = pointsOf(twin),
      least = Math.min(was.length, keys.length);
    let head = 0,
      tail = 0;
    while (head < least && was[head] === keys[head]) head++;
    while (tail < least - head && was[was.length - 1 - tail] === keys[keys.length - 1 - tail]) tail++;
    box(way, head - 1, keys.length - tail);
    box(twin, head - 1, was.length - tail);
  }
  for (const way of left) box(way, 0, way.path.length - 1);
  changedGeometry([...before.clearings], [...after.clearings], value => value, out);
  return boundedRegions(out, mapSize);
}

/** The engine knows which town it edited. Compute the bounds there, before crossing the worker boundary. */
export function editedTownRegions(previous: World, next: World, key: string): readonly EditRect[] | undefined {
  return editedTownScopes(previous, next, key).rects;
}

/** Both scopes of the edited town (LocalEditScopes), computed once in the worker. */
export function editedTownScopes(previous: World, next: World, key: string): LocalEditScopes {
  if (!sameRegion(previous, next)) return WHOLE;
  const before = nativeCityRecords(previous)?.[key],
    after = nativeCityRecords(next)?.[key];
  if (!before || !after) return WHOLE;
  if (before === after) return NONE;
  const boxes: EditRect[] = [],
    occupation: EditRect[] = [];
  townChanges(before, after, boxes, occupation);
  return scopesOf(boxes, occupation, next.mapSize);
}

function boundedRegions(boxes: EditRect[], mapSize: number): readonly EditRect[] | undefined {
  const merged = mergeRects(boxes.map(box => grow(box, EDIT_MARGIN)));
  let area = 0;
  for (const r of merged) area += (r.x1 - r.x0) * (r.y1 - r.y0);
  return area > MAX_SHARE * mapSize * mapSize ? undefined : merged;
}

/** The boxes of the elements of a town that differ between two snapshots (either may be absent). */
function townChanges(a: RustTownSnapshot | undefined, b: RustTownSnapshot | undefined, out: EditRect[], occupation: EditRect[]): void {
  // Buildings by object: the edit gives back the objects of those it kept.
  if (a?.scene?.buildings !== b?.scene?.buildings) {
    const before = a?.scene?.buildings ?? [],
      after = b?.scene?.buildings ?? [];
    const kept = new Set<Building>(after);
    // A fresh native site pack can project the same building as a fresh object. Match the content of those records
    // before widening a tile edit to every footprint in the town. Only the records that left are indexed: a local edit
    // keeps the objects of almost every building, so the town costs one pass over identities.
    const oldById = new Map<string, Building | null>();
    const gone = new Set<Building>();
    for (const item of before) {
      if (kept.delete(item)) continue;
      gone.add(item);
      // Repeated IDs (several components of one building) never pair by ID.
      oldById.set(item.id, oldById.has(item.id) ? null : item);
    }
    for (const item of kept) {
      const old = oldById.get(item.id);
      if (old && gone.has(old)) {
        gone.delete(old);
        if (sameLook(old, item)) continue;
        // A quarter reroll can reuse a site id on the far side of the district.
        // Invalidate both footprints. Nothing moved across the ground in between.
        const from = buildingBox(old),
          to = buildingBox(item);
        pushBox(from, out);
        pushBox(to, out);
        // Same occupation surfaces: a roof, storey, material or variant change. Volumes redraw, the ground keeps.
        if (!sameOccupation(old, item)) {
          pushBox(from, occupation);
          pushBox(to, occupation);
        }
        continue;
      }
      const box = buildingBox(item);
      pushBox(box, out);
      pushBox(box, occupation);
    }
    for (const item of gone) {
      const box = buildingBox(item);
      pushBox(box, out);
      pushBox(box, occupation);
    }
  }
  if (a?.layouts !== b?.layouts) {
    const layouts = (town: RustTownSnapshot | undefined): unknown[] => (town?.layouts ?? []).flatMap(layout => [...layout.streets, ...layout.blocks.map(block => block.shape), ...(layout.enclosures ?? []), ...(layout.structure?.quays ?? [])]);
    const start = out.length;
    changedGeometry(layouts(a), layouts(b), value => value, out);
    // Streets clear the woods and enclosures cut clearings: every layout change is an occupation change.
    for (let i = start; i < out.length; i++) occupation.push(out[i]);
  }
  if (a?.partitions !== b?.partitions) {
    type Parcel = NonNullable<RustTownSnapshot['partitions']>[number]['parcels'][number];
    const parcels = (town: RustTownSnapshot | undefined): Parcel[] => (town?.partitions ?? []).flatMap(partition => partition.parcels);
    const start = out.length;
    changedGeometry(parcels(a), parcels(b), parcel => [parcel.use, parcel.shape], out);
    for (let i = start; i < out.length; i++) occupation.push(out[i]);
  }
}

/** The quarters whose use or wealth changed: the plan tints the earth of their blocks by them, nothing else of what
 * stands there is drawn from them. */
export function dealtQuarterRects(previous: World, next: World): EditRect[] {
  const before = nativeCityRecords(previous),
    after = nativeCityRecords(next),
    out: EditRect[] = [];
  const dealt = (layout: RustTownSnapshot['layouts'][number] | undefined): Map<number, string> => new Map((layout?.structure?.districts ?? []).flatMap(d => d.quarters.map(q => [q, JSON.stringify([d.role, d.wealth, d.label])] as const)));
  for (const [key, town] of Object.entries(after ?? {}))
    town.layouts?.forEach((layout, i) => {
      const old = before?.[key]?.layouts?.[i];
      if (!old || old.structure?.districts === layout.structure?.districts) return;
      const was = dealt(old);
      for (const [q, use] of dealt(layout)) if (was.get(q) !== use) pushBox(pointsBox(layout.quarters[q]?.shape), out);
    });
  return out;
}

/** Whether two records of one building are drawn alike: the use and the wealth of its quarter are read on its card, not
 * on the map, once the engine has drawn its volumes. */
function sameLook(a: Building, b: Building): boolean {
  const drawn = (building: Building): Building => {
    const programme = (building as Building & { programme?: Record<string, unknown> }).programme;
    if (!programme?.massing) return building;
    const { district_role: _role, wealth: _wealth, ...rest } = programme;
    return { ...building, programme: rest } as Building;
  };
  const x = drawn(a),
    y = drawn(b);
  return sameContent(x, y) && sameContent(y, x);
}

/** Whether two records of one building occupy the same ground (forestOccupation.ts buildingOccupationShapes reads only
 * these surfaces). */
function sameOccupation(a: Building, b: Building): boolean {
  const x = buildingOccupationSurfaces(a),
    y = buildingOccupationSurfaces(b);
  return x.length === y.length && sameContent(x, y) && sameContent(y, x);
}

function changedGeometry<T>(before: T[], after: T[], geometry: (value: T) => unknown, out: EditRect[]): void {
  // Retained objects need no content hash. The counts also handle repeated shapes and re-ordered elements.
  const identities = new Map<T, number>();
  for (const item of after) identities.set(item, (identities.get(item) ?? 0) + 1);
  const counts = new Map<string, { value: unknown; count: number }>();
  const add = (item: T, delta: number): void => {
    const value = geometry(item),
      key = JSON.stringify(value),
      entry = counts.get(key);
    if (entry) entry.count += delta;
    else counts.set(key, { value, count: delta });
  };
  for (const item of before) {
    const n = identities.get(item);
    if (n) identities.set(item, n - 1);
    else add(item, 1);
  }
  for (const [item, n] of identities) if (n) add(item, -n);
  for (const { value, count } of counts.values()) if (count) pushBox(pointsBox(value), out);
}

function buildingBox(building: Building): EditRect | undefined {
  let box: EditRect | undefined;
  for (const surface of buildingOccupationSurfaces(building)) box = union(box, pointsBox(surface));
  return box;
}
/** The box of every {x, y} point in a value (rings, paths, shapes), with the half width of a street. */
function pointsBox(value: unknown): EditRect | undefined {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  let pad = 0;
  const visit = (v: unknown): void => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      for (const item of v) visit(item);
      return;
    }
    const o = v as Record<string, unknown>;
    if (typeof o.x === 'number' && typeof o.y === 'number') {
      box.x0 = Math.min(box.x0, o.x);
      box.y0 = Math.min(box.y0, o.y);
      box.x1 = Math.max(box.x1, o.x);
      box.y1 = Math.max(box.y1, o.y);
      return;
    }
    if (Array.isArray(o.widths)) for (const w of o.widths) if (typeof w === 'number') pad = Math.max(pad, w / 2);
    for (const child of Object.values(o)) visit(child);
  };
  visit(value);
  return box.x0 <= box.x1 && box.y0 <= box.y1 ? grow(box, pad) : undefined;
}
function pushBox(box: EditRect | undefined, out: EditRect[]): void {
  if (box) out.push(box);
}
const grow = (r: EditRect, d: number): EditRect => ({ x0: r.x0 - d, y0: r.y0 - d, x1: r.x1 + d, y1: r.y1 + d });
const union = (a: EditRect | undefined, b: EditRect | undefined): EditRect | undefined => (!a ? b : !b ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
const rectsOverlap = (a: EditRect, b: EditRect): boolean => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;
/** Whether a box meets any of the rectangles. */
export const meetsRects = (box: EditRect, rects: readonly EditRect[]): boolean => rects.some(r => rectsOverlap(box, r));

/** The accumulated boxes are disjoint. Only the incoming box can introduce
 * an overlap. On growth it can reach an earlier box, so start its scan over.
 * Keep the first contributing position to preserve the order of invalidation. */
function mergeRects(boxes: readonly EditRect[]): EditRect[] {
  const out: EditRect[] = [];
  for (const box of boxes) {
    let next = box,
      first = out.length;
    for (let i = 0; i < out.length;) {
      if (!rectsOverlap(next, out[i])) {
        i++;
        continue;
      }
      next = union(next, out[i])!;
      first = Math.min(first, i);
      out.splice(i, 1);
      i = 0;
    }
    out.splice(first, 0, next);
  }
  return out;
}
