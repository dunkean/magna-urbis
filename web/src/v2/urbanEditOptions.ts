import servicesJson from '../../../rust/crates/core/src/urban/services.json';
import { urbanRoleChoices } from './urbanRoleNames';
import { translate } from './i18n';
import { netPolygonArea, type Vec2 } from '../gen/core/geom';
import { contributorCultureBase } from '../gen/contributorCultures';
import { engineRuntimeTemplates } from './engineRuntimeMessages';

type Service = { role: string; function: string; area: number[]; requires?: string };
const services = servicesJson as unknown as { cultures: Record<string, string>; families: Record<string, Service[]>; cultureServices: Record<string, Service[]>; rural: Service[]; harbour: Service[]; isolated: Record<string, { role: string; function: string }> };
/** Storeys a forced use may stack on its lot: the catalogue areas are useful floor areas, not land. */
export const USEFUL_FLOORS = 3;
/** Whether the catalogue has buildings for it: the 'site' sentinel has none. */
export const isCatalogueCulture = (culture: string): boolean => !!(services.cultures[culture] || services.cultureServices[culture]);
/** Smallest useful floor area each role declares anywhere (cultures, rural, harbour). */
const minimumArea = new Map<string, number>();
for (const entry of [...Object.values(services.families).flat(), ...Object.values(services.cultureServices).flat(), ...services.rural, ...services.harbour]) {
  const area = entry.area[0];
  if (Number.isFinite(area)) minimumArea.set(entry.role, Math.min(minimumArea.get(entry.role) ?? Infinity, area));
}
/** A culture's service entries as the programme stage reads them (roles/service_needs.rs): its family's and the rural
 * ones, its own entries replacing the family entry of the same role, then the harbour ones on navigable water. */
function cultureServices(culture: string, navigableAccess = false): Service[] {
  const base = contributorCultureBase(culture),
    entries = [...(services.families[services.cultures[culture] ?? services.cultures[base]] ?? []), ...services.rural];
  for (const own of services.cultureServices[base] ?? []) {
    const at = entries.findIndex(entry => entry.role === own.role);
    if (at >= 0) entries[at] = own;
    else entries.push(own);
  }
  return [...entries, ...(navigableAccess ? services.harbour : [])].filter(entry => entry.requires !== 'navigable' || navigableAccess);
}
/** The building types a culture declares as its own. */
export const cultureRoles = (culture: string): string[] => cultureServices(culture, true).map(entry => entry.role);
/** The function of each role in a culture that does not declare it: its first declaration in the catalogue order of
 * roles.rs `role_function` (families, culture services, rural, harbour, isolated sites; maps by sorted key). */
const sorted = <T>(table: Record<string, T>): T[] =>
  Object.keys(table)
    .sort()
    .map(key => table[key]);
const catalogueFunction = new Map<string, string>();
for (const entry of [...sorted(services.families).flat(), ...sorted(services.cultureServices).flat(), ...services.rural, ...services.harbour, ...sorted(services.isolated)]) if (!catalogueFunction.has(entry.role)) catalogueFunction.set(entry.role, entry.function);
/** What a building type forced on a lot is in a culture, as the programme stage reads it (programme/services.rs): the
 * culture's own entry, else the role's catalogue function, else its family of roles; `area` is the useful floor area
 * the type declares (the culture's own, else its smallest anywhere), undefined for housing and gardens. */
export function buildingTypeOf(culture: string, role: string): { function: string; area?: number } {
  const own = cultureServices(culture).find(entry => entry.role === role),
    area = own?.area[0] ?? minimumArea.get(role);
  const fallback = role.startsWith('dwelling.shop') ? 'mixed' : role.startsWith('dwelling') ? 'domestic' : role.startsWith('open.') ? 'common' : role.startsWith('craft.') ? 'workshop' : role.startsWith('storage.') ? 'warehouse' : 'collective';
  return { function: own?.function ?? catalogueFunction.get(role) ?? fallback, ...(Number.isFinite(area) ? { area } : {}) };
}
/** The native outcome of a forced use: a lot left open for its size, slope or a missing model, worded for the person. */
export function forcedUseRefusal(cause: string | undefined, role: string): string | undefined {
  if (!cause) return undefined;
  const label = translate(urbanRoleChoices().find(choice => choice.value === role)?.label ?? role);
  const template = cause === 'pente' ? 'This lot is too steep for {type}. Choose a flatter lot or another type.' : 'This lot is too small for {type}. Enlarge it by merging it with a neighbour.';
  return translate(template).replace('{type}', label);
}

// A valid local request can have no solution in the remaining space.
export class HouseFitError extends Error {}

/** Why the engine refused an edit, worded for the person; undefined for any other failure. */
export function editRefusal(message: string): string | undefined {
  const at = message.indexOf('forced_use_refused:');
  if (at < 0) return undefined;
  const [, cause, role] = message.slice(at).split(':');
  return forcedUseRefusal(cause, role);
}

export function polygonArea(shape: { outer: readonly Vec2[]; holes?: readonly (readonly Vec2[])[] }): number {
  return Math.max(0, netPolygonArea(shape.outer, shape.holes));
}
/** The quarter role that asks the engine for a walled garrison court (`urban/kinds/fort/urban.rs` ROLE). */
export const GARRISON_FORT_ROLE = 'fortified-garrison';
/** The engine's `garrison_no_site` warning of a quarter (native index): why its requested fort was not built. */
export function garrisonWarning(warnings: readonly string[], quarter: number): string | undefined {
  const noSite = engineRuntimeTemplates.find(([, english]) => english.startsWith('No buildable block with a street frontage can fit a garrison fort'))!;
  const texts = noSite.map(text => text.replace('{quarter}', String(quarter + 1)));
  return warnings.find(warning => texts.includes(warning));
}
/** Storeys that reach a height, at the building's own storey height (3 m when unknown): the plan uses whole floors. */
export function floorsForHeight(height: number, building: { height?: number; storeys?: number }): number {
  const storey = building.height && building.storeys ? building.height / building.storeys : 3;
  return Math.max(1, Math.round(height / storey));
}
