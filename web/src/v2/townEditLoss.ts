/** Hand edits of lots and houses that the plan drawn again has no lot for. */
import type { World } from '../gen/types';
import type { V2Settings } from './contracts';
import { nativeCityRecords } from './nativeProducts';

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
    for (const [id, edit] of Object.entries(settings.urban?.buildings ?? {})) {
      if (!id.startsWith(key + '/') || !Object.keys(edit).length) continue;
      const lot = id.slice(key.length + 1).replace(/\/[^/]*$/, '');
      if (!lots[lot]) edited.add(lot);
    }
    if (!edited.size) continue;
    const now = lotsOf(city);
    if (!now.size) continue;
    const was = lotsOf(old?.[key]);
    for (const id of edited) if (!now.has(id) && (!was.size || was.has(id))) lost++;
  }
  return lost;
}
