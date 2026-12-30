import modern from '../../../../rust/crates/core/src/urban/forms/styles_modern.json';
import type { CityBuilding, CityParcel, CityScene } from './model/contract';

// Ground is allocated to the parcel, never to an entire block or district.
// Reserve full paving for built courts. Keep soft or working ground intact.
export function courtFinish(parcel: Pick<CityParcel, 'allocation' | 'district' | 'use' | 'ruined'>): 'setts' | 'slabs' | undefined {
  const a = parcel.allocation;
  // A reserved plot is often occupied by the keep, town hall or monastery.
  // Empty land reserves must keep their ground.
  if (parcel.ruined || !a || (parcel.use !== 'plot' && parcel.use !== 'compound' && parcel.use !== 'court' && !(parcel.use === 'reserve' && a.landmark))) return;
  const role = a.role ?? '';
  if (/^(open|funerary|farm|agriculture|rural|water|harbour|port|industry|craft|storage|resource)\./.test(role) || /(?:farm|platform|camp$|garden|cemetery|graveyard|pasture|mill|shipyard|stable|kiln|orchard|field|corral|ruin)/.test(role)) return;
  if (/^(elven|myconid|tree-|nomad|underwater|aquatic)/.test(a.culture)) return;
  const residence = a.function === 'domestic' || a.function === 'mixed' || role.startsWith('dwelling.');
  const affluent = role === 'dwelling.mansion' || (a.wealth ?? parcel.district?.wealth ?? 0) >= 0.7;
  const formal = /^(civic|worship|palace|royal|education)\.|^defence\.(castle|keep|fortress)|^commerce\.(inn|caravanserai|guild|exchange|bank|hotel|market)/.test(role);
  if (!a.landmark && !formal && !(residence && affluent)) return;
  const slab = Object.hasOwn(modern.cultures, a.culture) && !/^(industrial-victorian|haussmannian|belle-epoque|garden-city|art-deco-metropolis)$/.test(a.culture);
  return slab ? 'slabs' : 'setts';
}

type CourtBuilding = Pick<CityBuilding, 'parcel' | 'ruins' | 'role'> & {
  building: Pick<CityBuilding['building'], 'historicalCondition'> & { programme?: { state?: string | null } | null };
};

/** Layouts are shared by multiple snapshots. A collapsed building must not
 * leave a permanent mark on the original plan when the user restores it. */
export function withRuinedCourts(plan: CityScene, items: readonly CourtBuilding[]): CityScene {
  let parcels: CityParcel[] | undefined;
  for (const item of items) {
    const index = item.parcel;
    if (index === undefined || !plan.parcels[index] || parcels?.[index].ruined) continue;
    const state = item.building.historicalCondition ?? item.building.programme?.state;
    if (!item.ruins?.length && !item.role?.endsWith('.ruin') && state !== 'ruined' && state !== 'partial-ruin') continue;
    parcels ??= plan.parcels.slice();
    parcels[index] = { ...parcels[index], ruined: true };
  }
  return parcels ? { ...plan, parcels } : plan;
}
