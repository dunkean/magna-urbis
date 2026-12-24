import type { UrbanBuilding, Vec2, World } from '../gen/types';
import { presentName } from '../gen/names/displayNames';
import { functionLabel, roleLabel, type RoleLocale } from '../render/cityRoles';
import type { V2Settings } from './contracts';
import { townUrban } from './edits';
import { translate } from './i18n';
import { namePresentation } from './mapPresentation';
import { nativeCitiesOf, nativeCityRecords } from './nativeProducts';
import { urbanLabelAddress } from './urbanLabelInspector';

export interface BuildingPlace {
  index: number;
  building: UrbanBuilding;
  center: Vec2;
  title: string;
  type: string;
  search: string;
}

const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const types: Record<string, readonly [string, string]> = {
  inn: ['Inn', 'Auberge'],
  tavern: ['Tavern', 'Taverne'],
  temple: ['Temple', 'Temple'],
  palace: ['Palace', 'Palais'],
  house: ['House', 'Maison'],
  church: ['Church', 'Église'],
  farm: ['Farm', 'Ferme'],
  castle: ['Castle', 'Château'],
};

/** Index only the active settlement. A native building can project multiple footprint components. */
export function buildingPlaces(world: World, town: string, settings: V2Settings | undefined, locale: RoleLocale): BuildingPlace[] {
  const urban = townUrban(world, town);
  if (!urban?.buildings.length) return [];
  const main = world.settlements?.find(place => place.main)?.key ?? 'main';
  const native = nativeCityRecords(world)?.[town];
  const allocations = new Map((native?.partitions?.[0]?.programme?.allocations ?? []).map(allocation => [allocation.parcelId, allocation]));
  const names = new Map<string, string>();
  const presentation = namePresentation(settings);
  for (const entry of world.names?.entries ?? []) {
    if (!entry.text.trim() && !entry.parts) continue;
    const address = urbanLabelAddress(entry.id);
    if (address?.kind !== 'building' || (address.town === 'main' ? main : address.town) !== town) continue;
    const byIndex = address.source !== 'urban' && /^\d+$/.test(address.identity);
    const name = entry.parts && (!entry.manual || entry.generated) ? presentName(entry.parts, presentation) : entry.text;
    if (name.trim()) names.set(`${byIndex ? 'index' : 'native'}:${address.identity}`, name);
  }
  // A real place gives some of its buildings their own names.
  for (const building of nativeCitiesOf(world).flatMap(city => city.scene?.buildings ?? [])) {
    const { programme } = building as typeof building & { programme?: { label?: string; named?: boolean } };
    if (programme?.named && programme.label && !names.has(`native:${building.id}`)) names.set(`native:${building.id}`, programme.label);
  }
  const places: BuildingPlace[] = [],
    seen = new Set<string>();
  for (const [index, building] of urban.buildings.entries()) {
    if (building.poly.length < 3) continue;
    const projected = building as UrbanBuilding & { nativeId?: string; nativeParcelId?: string };
    const nativeId = projected.nativeId ?? native?.buildingIds?.[index];
    if (nativeId && seen.has(nativeId)) continue;
    if (nativeId) seen.add(nativeId);
    const allocation = projected.nativeParcelId ? allocations.get(projected.nativeParcelId) : undefined;
    const kind = building.kind;
    const role = allocation?.role;
    const keywords = normalize(`${kind} ${role ?? ''}`)
      .split(' ')
      .flatMap(word => types[word] ?? []);
    const known = types[kind];
    const type = role ? roleLabel(role, locale, allocation?.culture) : (known?.[locale === 'fr' ? 1 : 0] ?? functionLabel(kind, locale) ?? kind);
    const name = (nativeId && names.get(`native:${nativeId}`)) || names.get(`index:${index}`);
    const title = name ?? `${type || kind} ${index + 1}`;
    const search = normalize([name, type, kind, role, role && roleLabel(role, 'en'), role && roleLabel(role, 'fr'), building.arch, ...keywords].filter(Boolean).join(' '));
    const center = { x: 0, y: 0 };
    for (const point of building.poly) {
      center.x += point.x / building.poly.length;
      center.y += point.y / building.poly.length;
    }
    places.push({ index, building, center, title, type: type || translate('Building'), search });
  }
  return places;
}

export function filterBuildingPlaces(places: readonly BuildingPlace[], query: string): readonly BuildingPlace[] {
  const words = normalize(query).split(' ').filter(Boolean);
  return words.length ? places.filter(place => words.every(word => place.search.includes(word))) : places;
}
