/**
 * What a project keeps about one building of a town, whatever made it: its form edit (`urban.buildings`), its workshop
 * drawing (`workshopBuildings`) and the draw of its rooms (`interiors`). The first two are kept under
 * `<town>/<building>`, the last one under `<building>`, and a building is named after its lot, `<lot>/<name>`. Whoever
 * moves, counts or removes the edits of a building goes through here, so that none of them is forgotten.
 */
import type { V2Settings } from './contracts';

export type WorkshopEdit = NonNullable<V2Settings['workshopBuildings']>[string];
export const houseKey = (town: string, building: string): string => `${town}/${building}`;
const lotOf = (building: string): string => building.replace(/\/[^/]*$/, '');
const inTown = (key: string, town: string): string | undefined => (key.startsWith(town + '/') ? key.slice(town.length + 1) : undefined);

/** The settings with the form edit of a building: those of the run that applies it. */
export const withHouseEdit = (settings: V2Settings, key: string, value: unknown): V2Settings =>
  ({ ...settings, urban: { ...settings.urban, backend: settings.urban?.backend ?? settings.runtime?.backend ?? ('rust' as const), buildings: { ...settings.urban?.buildings, [key]: value } } }) as V2Settings;
export const withWorkshop = (settings: V2Settings, key: string, edit: WorkshopEdit): V2Settings => ({ ...settings, workshopBuildings: { ...settings.workshopBuildings, [key]: edit } });
export function withoutWorkshop(settings: V2Settings, key: string): V2Settings {
  if (!settings.workshopBuildings?.[key]) return settings;
  const { [key]: _removed, ...workshopBuildings } = settings.workshopBuildings;
  return { ...settings, workshopBuildings };
}

/** The lots of a town with a building changed by hand. */
export function editedHouseLots(settings: V2Settings, town: string): Set<string> {
  const lots = new Set<string>();
  for (const [key, edit] of Object.entries(settings.urban?.buildings ?? {})) {
    const building = inTown(key, town);
    if (building && Object.keys(edit).length) lots.add(lotOf(building));
  }
  for (const [key, edit] of Object.entries(settings.workshopBuildings ?? {})) if (inTown(key, town)) lots.add(edit.parcel);
  return lots;
}

/** Gives the buildings of the lots that changed name (`moves`: old lot -> new lot) their records under the new one. */
export function moveHouseRecords(settings: V2Settings, town: string, moves: ReadonlyMap<string, string>): void {
  const renamed = (building: string | undefined): string | undefined => {
    const to = building && moves.get(lotOf(building));
    return to && to + building.slice(lotOf(building).length);
  };
  const move = <T>(records: Record<string, T> | undefined, name: (key: string) => string | undefined, change = (record: T): T => record): void => {
    for (const [key, record] of Object.entries(records ?? {})) {
      const to = name(key);
      if (!to) continue;
      delete records![key];
      records![to] = change(record);
    }
  };
  const own = (key: string): string | undefined => {
    const to = renamed(inTown(key, town));
    return to && houseKey(town, to);
  };
  move(settings.urban?.buildings, own);
  move(settings.workshopBuildings, own, edit => ({ ...edit, parcel: moves.get(edit.parcel) ?? edit.parcel }));
  move(settings.interiors, renamed);
}
