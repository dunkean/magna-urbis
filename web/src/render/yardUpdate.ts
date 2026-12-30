/**
 * The house yards of a plan, made again after an edit in the blocks it reached only. A fence depends on the lots of its
 * block, on the houses, streets and walls beside it, and on the bank across a lane: the blocks next to a change are
 * traced again with their own neighbours around them, every other fence is the object it was. A whole town and an edit go
 * through the same builder (cityLotEnclosures.ts).
 */
import type { Point, Shape } from '../../../rust/bridge/urban';
import type { CityParcel, CityScene } from './city/model/contract';
import { runSteps } from './runSteps';
import { buildYardEnclosureSteps, type YardBoundary, type YardGeometry, type YardHouse } from './cityLotEnclosures';
import { countWork } from './workCount';

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
interface Yards {
  scene: CityScene;
  houses: readonly YardHouse[];
  result: Pick<YardGeometry, 'enclosures' | 'owners' | 'yards'>;
}
/** The last yards that hold each house: a local edit gives back the records it did not change (v2/localEditIntern.ts). */
const lastYards = new WeakMap<YardHouse, Yards>();
const applied = new WeakMap<CityScene, object>();
/** Two blocks this close (m) can share a limit or a lane (cityLotEnclosures.ts LANE), whose one bank keeps the fence. */
const REACH = 6;
/** Beyond this share of the houses, the town is traced whole. */
const MAX_SHARE = 0.5;

const meets = (a: Box, b: Box): boolean => a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
const grown = (b: Box, d: number): Box => ({ minX: b.minX - d, minY: b.minY - d, maxX: b.maxX + d, maxY: b.maxY + d });
const emptyBox = (): Box => ({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
function extend(box: Box, points: readonly Point[]): Box {
  for (const p of points) {
    if (p.x < box.minX) box.minX = p.x;
    if (p.x > box.maxX) box.maxX = p.x;
    if (p.y < box.minY) box.minY = p.y;
    if (p.y > box.maxY) box.maxY = p.y;
  }
  return box;
}
const ringsBox = (shapes: readonly Shape[]): Box => shapes.reduce((box, shape) => extend(box, shape.outer), emptyBox());
const parcelBox = (p: CityParcel): Box => ringsBox([p.shape, ...(p.ground ?? [])]);

const samePoints = (a: readonly Point[], b: readonly Point[]): boolean => a === b || (a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y));
const sameShapes = (a: readonly Shape[] = [], b: readonly Shape[] = []): boolean => a === b || (a.length === b.length && a.every((s, i) => samePoints(s.outer, b[i].outer) && s.holes.length === b[i].holes.length && s.holes.every((h, k) => samePoints(h, b[i].holes[k]))));
const sameParcel = (a: CityParcel, b: CityParcel): boolean =>
  a === b ||
  (a.layout === b.layout &&
    a.block === b.block &&
    a.use === b.use &&
    a.zone === b.zone &&
    a.peripheral === b.peripheral &&
    a.allocation?.role === b.allocation?.role &&
    sameShapes([a.shape], [b.shape]) &&
    sameShapes(a.ground, b.ground) &&
    (a.source === b.source || JSON.stringify([a.source.front, a.source.contacts, a.source.axis]) === JSON.stringify([b.source.front, b.source.contacts, b.source.axis])));
/** Whether two records of one house shape the same yard: a new roof, storey or colour leaves every fence where it is. */
const yardInputs = (house: YardHouse): string => JSON.stringify([house.parcel_id, house.farm, house.enclosure, house.cluster, house.programme?.farmstead, house.footprint]);

/** The items only one of the two lists has, by identity, then by `key`. */
function changedItems<T>(before: readonly T[], after: readonly T[], key: (item: T) => string): T[] {
  if (before === after) return [];
  const gone = new Set(before),
    fresh = after.filter(item => !gone.delete(item));
  if (!fresh.length && !gone.size) return [];
  const left = new Map<string, T[]>();
  for (const item of gone) {
    const k = key(item),
      list = left.get(k);
    if (list) list.push(item);
    else left.set(k, [item]);
  }
  const added = fresh.filter(item => !left.get(key(item))?.pop());
  return [...added, ...[...left.values()].flat()];
}

/** The boxes of the ground where the yards of two plans can differ; undefined when the plans have no common measure. */
function changedBoxes(before: Yards, scene: CityScene, houses: readonly YardHouse[]): Box[] | undefined {
  const old = before.scene;
  if (old.layouts.length !== scene.layouts.length || old.layouts.some((l, i) => l.key !== scene.layouts[i].key || l.culture !== scene.layouts[i].culture)) return undefined;
  if (JSON.stringify(old.enclosureProfiles) !== JSON.stringify(scene.enclosureProfiles)) return undefined;
  const boxes: Box[] = [];
  for (const house of changedItems(before.houses, houses, yardInputs)) {
    boxes.push(ringsBox(house.footprint));
    for (const plan of [old, scene]) {
      const pi = plan.parcelById.get(house.parcel_id);
      if (pi !== undefined) boxes.push(parcelBox(plan.parcels[pi]));
    }
  }
  if (old.parcels !== scene.parcels) {
    for (const p of scene.parcels) {
      if (!p.id) return undefined;
      const was = old.parcels[old.parcelById.get(p.id) ?? -1];
      if (was && sameParcel(was, p)) continue;
      boxes.push(parcelBox(p));
      if (was) boxes.push(parcelBox(was));
    }
    for (const p of old.parcels) {
      if (!p.id) return undefined;
      if (!scene.parcelById.has(p.id)) boxes.push(parcelBox(p));
    }
  }
  if (old.streets !== scene.streets)
    for (const s of changedItems(
      old.streets.map(s => s.street),
      scene.streets.map(s => s.street),
      s => JSON.stringify([s.path, s.widths, s.role]),
    ))
      boxes.push(grown(extend(emptyBox(), s.path), Math.max(4, ...s.widths) / 2 + 3));
  if (old.walls !== scene.walls) for (const wall of changedItems(old.walls, scene.walls, w => JSON.stringify(w.pieces))) for (const piece of wall.pieces) boxes.push(grown(extend(emptyBox(), piece), 4));
  if (old.blocks !== scene.blocks) {
    const holes = (plan: CityScene): Shape[] => plan.blocks.flatMap(b => (b.shape.holes?.length ? [b.shape] : []));
    for (const shape of changedItems(holes(old), holes(scene), s => JSON.stringify(s.holes))) boxes.push(ringsBox([shape]));
  }
  return boxes;
}

/** The blocks that hold houses, a farm cluster's joined into one. */
function blocksOf(scene: CityScene, houses: readonly YardHouse[]): { of: (parcel: number) => string; boxes: Map<string, Box>; houses: Map<string, YardHouse[]> } {
  const joined = new Map<string, string>(),
    root = (block: string): string => {
      while (joined.has(block)) block = joined.get(block)!;
      return block;
    },
    blockOf = (parcel: number): string => `${scene.parcels[parcel].layout}/${scene.parcels[parcel].block}`,
    clusters = new Map<string, string>();
  for (const house of houses) {
    const pi = scene.parcelById.get(house.parcel_id);
    if (pi === undefined || !house.cluster) continue;
    const block = root(blockOf(pi)),
      first = clusters.get(house.cluster);
    if (first === undefined) clusters.set(house.cluster, block);
    else if (root(first) !== block) joined.set(block, root(first));
  }
  const of = (parcel: number): string => root(blockOf(parcel)),
    boxes = new Map<string, Box>(),
    held = new Map<string, YardHouse[]>();
  for (const house of houses) {
    const pi = scene.parcelById.get(house.parcel_id);
    if (pi === undefined) continue;
    const block = of(pi),
      list = held.get(block);
    if (list) list.push(house);
    else held.set(block, [house]);
  }
  scene.parcels.forEach((p, pi) => {
    const block = of(pi);
    if (p.use === 'reserve' || !held.has(block)) return;
    const box = boxes.get(block) ?? emptyBox();
    for (const s of [p.shape, ...(p.ground ?? [])]) extend(box, s.outer);
    boxes.set(block, box);
  });
  return { of, boxes, houses: held };
}

function* updated(before: Yards, scene: CityScene, houses: readonly YardHouse[]): Generator<void, Yards['result'] | undefined> {
  const changes = changedBoxes(before, scene, houses);
  if (!changes) return undefined;
  if (!changes.length && before.scene.parcels === scene.parcels) return before.result;
  const blocks = blocksOf(scene, houses),
    near = (boxes: readonly Box[]): Set<string> => {
      const reach = boxes.map(box => grown(box, REACH));
      return new Set([...blocks.boxes].flatMap(([block, box]) => (reach.some(r => meets(r, box)) ? [block] : [])));
    },
    boxesOf = (some: Set<string>): Box[] => [...some].map(block => blocks.boxes.get(block)!);
  const redone = near([...changes, ...boxesOf(near(changes))]),
    around = near(boxesOf(redone));
  const some = houses.filter(house => {
    const pi = scene.parcelById.get(house.parcel_id);
    return pi !== undefined && around.has(blocks.of(pi));
  });
  if (some.length > MAX_SHARE * houses.length) return undefined;
  const boxes = boxesOf(around).map(box => grown(box, REACH)),
    box = boxes.reduce<Box>((all, b) => ({ minX: Math.min(all.minX, b.minX), minY: Math.min(all.minY, b.minY), maxX: Math.max(all.maxX, b.maxX), maxY: Math.max(all.maxY, b.maxY) }), emptyBox());
  const part = some.length
    ? yield* buildYardEnclosureSteps(
        { ...scene, streets: scene.streets.filter(s => meets(grown(extend(emptyBox(), s.street.path), s.width + REACH), box)), walls: scene.walls.map(w => ({ ...w, pieces: w.pieces.filter(piece => meets(grown(extend(emptyBox(), piece), REACH), box)) })) },
        some,
        true,
      )
    : { enclosures: [], owners: [], yards: [] };
  // The parcels of an edited plan can have other indices: a kept yard is found by the id of its lot.
  const sameIndices = before.scene.parcels === scene.parcels,
    indexOf = (parcel: number): number | undefined => (sameIndices ? parcel : scene.parcelById.get(before.scene.parcels[parcel].id!)),
    // A block that lost its last house has no fence left.
    kept = (parcel: number | undefined): parcel is number => parcel !== undefined && blocks.boxes.has(blocks.of(parcel)) && !redone.has(blocks.of(parcel));
  const result: Yards['result'] = { enclosures: [] as YardBoundary[], owners: [], yards: [] };
  before.result.owners.forEach((owner, i) => {
    const parcel = indexOf(owner);
    if (!kept(parcel)) return;
    result.enclosures.push(before.result.enclosures[i]);
    result.owners.push(parcel);
  });
  part.owners.forEach((owner, i) => {
    if (!redone.has(blocks.of(owner))) return;
    result.enclosures.push(part.enclosures[i]);
    result.owners.push(owner);
  });
  for (const yard of before.result.yards) {
    const parcel = indexOf(yard.parcel);
    if (kept(parcel)) result.yards.push(parcel === yard.parcel ? yard : { ...yard, parcel });
  }
  for (const yard of part.yards) if (redone.has(blocks.of(yard.parcel))) result.yards.push(yard);
  countWork('town.yardsUpdated');
  return result;
}

function* yardsOf(scene: CityScene, houses: readonly YardHouse[]): Generator<void, Yards['result']> {
  let before: Yards | undefined;
  for (let i = 0; !before && i < houses.length; i++) before = lastYards.get(houses[i]);
  const result = (before && (yield* updated(before, scene, houses))) ?? (yield* buildYardEnclosureSteps(scene, houses)),
    yards = { scene, houses, result };
  for (const house of houses) lastYards.set(house, yards);
  return result;
}

/** Source identity changes only with retained buildings, not on camera/colour updates. */
export function updateYardEnclosures(scene: CityScene, source: object, houses: () => readonly YardHouse[]): void {
  runSteps(updateYardEnclosureSteps(scene, source, houses));
}

export function* updateYardEnclosureSteps(scene: CityScene, source: object, houses: () => readonly YardHouse[]): Generator<void, void> {
  if (applied.get(scene) === source) return;
  const result = yield* yardsOf(scene, houses());
  if (applied.get(scene) === source) return;
  scene.lotEnclosures = scene.fixedLotEnclosures?.length ? [...scene.fixedLotEnclosures, ...result.enclosures] : result.enclosures;
  scene.lotYards = result.yards;
  applied.set(scene, source);
}
