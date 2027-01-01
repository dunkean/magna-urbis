/** Hand edits of lots and houses when a town's plan is drawn again: those that follow their ground, those it has no lot for. */
import type { Vec2, World } from '../gen/types';
import { polygonArea } from '../gen/core/geom';
import type { V2Settings } from './contracts';
import { editedHouseLots, moveHouseRecords } from './houseRecords';
import { nativeCityRecords } from './nativeProducts';
import { pointInRing } from './zoneLayers';

type City = NonNullable<ReturnType<typeof nativeCityRecords>>[string];
const lotsOf = (city: City | undefined): Set<string> => new Set((city?.partitions ?? []).flatMap(partition => partition.parcels.flatMap(({ id }) => (id ? [id] : []))));

/** How many edited lots the towns drawn again in `after` no longer have. A loss is counted once: not when `before` had
 * already drawn the town without them. */
export function lostLotEdits(settings: V2Settings, before: World | undefined, after: World): number {
  const cities = nativeCityRecords(after) ?? {},
    old = nativeCityRecords(before);
  let lost = 0;
  for (const [key, city] of Object.entries(cities)) {
    if (city === old?.[key] || city.compositionKey === old?.[key]?.compositionKey) continue;
    const lots = settings.urban?.local?.[key]?.parcels?.overrides?.parcels ?? {},
      edited = new Set(Object.entries(lots).flatMap(([id, edit]) => (edit.deleted || edit.parts ? [] : [id])));
    for (const lot of editedHouseLots(settings, key)) if (!lots[lot]) edited.add(lot);
    if (!edited.size) continue;
    const now = lotsOf(city);
    if (!now.size) continue;
    const was = lotsOf(old?.[key]);
    for (const id of edited) if (!now.has(id) && (!was.size || was.has(id))) lost++;
  }
  return lost;
}

const centreOf = (ring: readonly Vec2[]): Vec2 => ring.reduce((sum, p) => ({ x: sum.x + p.x / ring.length, y: sum.y + p.y / ring.length }), { x: 0, y: 0 });
/** The least of two areas over the greatest for a lot to count as the same one, cut again. */
const SAME_LOT = 0.5;

/** The settings of a town drawn again, with the use, the style and the house of each edited lot moved to the lot that took
 * its place: a wall or a street cuts the lots beside it again under other names. A lot with an outline of its own is not
 * moved, its geometry belongs to the old plan. Undefined when nothing moves. */
export function carryLotEdits(settings: V2Settings, before: World | undefined, after: World, town: string): V2Settings | undefined {
  const old = nativeCityRecords(before)?.[town],
    city = nativeCityRecords(after)?.[town],
    lots = settings.urban?.local?.[town]?.parcels?.overrides?.parcels ?? {};
  if (!old || !city || old === city) return;
  const now = lotsOf(city),
    edited = new Set([...Object.entries(lots).flatMap(([id, edit]) => (Object.keys(edit).length && !edit.shape && !edit.parts && !edit.deleted ? [id] : [])), ...editedHouseLots(settings, town)]),
    lost = new Set([...edited].filter(id => !now.has(id)));
  if (!lost.size || !now.size) return;
  const parcels = (city.partitions ?? []).flatMap(partition => partition.parcels),
    moves = new Map<string, string>();
  for (const lot of (old.partitions ?? []).flatMap(partition => partition.parcels)) {
    if (!lot.id || !lost.has(lot.id)) continue;
    const ring = lot.shape.outer,
      centre = centreOf(ring),
      area = Math.abs(polygonArea(ring));
    const heir = parcels.find(({ id, shape: { outer } }) => {
      if (!id || edited.has(id) || !pointInRing(centre, outer) || !pointInRing(centreOf(outer), ring)) return false;
      const other = Math.abs(polygonArea(outer));
      return Math.min(area, other) >= SAME_LOT * Math.max(area, other);
    });
    if (heir?.id) moves.set(lot.id, heir.id);
  }
  if (!moves.size) return;
  const next = structuredClone(settings);
  const nextLots = next.urban?.local?.[town]?.parcels?.overrides?.parcels;
  for (const [from, to] of moves) {
    if (!nextLots?.[from]) continue;
    nextLots[to] = nextLots[from];
    delete nextLots[from];
  }
  moveHouseRecords(next, town, moves);
  return next;
}
