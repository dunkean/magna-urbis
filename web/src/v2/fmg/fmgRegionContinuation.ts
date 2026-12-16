import type { TownGrowth, V2Settings } from '../contracts';
import { validTownGrowth } from '../townGrowth';
import { appendLeg, endpoints, historyAt, withEvent } from '../townTimeline';
import { fmgBurgsInCrop, type FmgMap } from './fmgMap';
import type { FmgBurgSource, FmgRegionSource } from './fmgRegionSource';

export const FMG_ORIGINAL_REGION = 'Open a generated Azgaar region with a saved source identity first.';
export const FMG_WORLD_MISMATCH = 'This .map belongs to a different Azgaar world or has a different coordinate frame.';
export const FMG_REGION_UPDATE_FAILED = 'The regional update could not be applied.';

export interface FmgExistingTown {
  key: string;
  population: number;
  culture: string;
  /** Regular city circuits only. Undefined until a layout exists. */
  walls?: readonly { edit_key?: string }[];
}

export interface FmgTownUpdate {
  key: string;
  name: string;
  from: number;
  to: number;
  recipe: TownGrowth;
  culture?: string;
  wall?: 'build' | 'remove';
}

export const FMG_UPDATE_ISSUES = {
  ambiguous: 'Duplicate burg ID in the source map',
  missing: 'Burg missing from the new map',
  moved: 'Burg has moved on the source map',
  added: 'New burg outside the saved town list',
  notPlaced: 'Burg absent from the open region',
  noCensus: 'Burg has no usable population in the source map',
  earlier: 'Apply the latest stage of this burg first',
  history: 'A new history needs two different population values',
  wall: 'The current wall could not be matched',
  invalid: 'The burg would exceed the limits of its history',
} as const;

export interface FmgRegionUpdate {
  source: FmgRegionSource;
  updates: FmgTownUpdate[];
  issues: { name: string; reason: keyof typeof FMG_UPDATE_ISSUES }[];
}

/** Prepare a census against the open crop. Changing ranks, names or cultures never
 * changes the identity of a town or adds a new settlement to the saved terrain. */
export function continueFmgRegion(settings: V2Settings, map: FmgMap, places: readonly FmgExistingTown[]): FmgRegionUpdate {
  const source = settings.region?.fmgSource;
  if (!source || !places.length) throw new Error(FMG_ORIGINAL_REGION);
  if (!map.worldId || map.worldId !== source.worldId || map.seed !== source.seed || map.width !== source.width || map.height !== source.height) throw new Error(FMG_WORLD_MISMATCH);
  const byKey = new Map(places.map(place => [place.key, place]));
  const incoming = new Map(map.burgs.map(burg => [burg.id, burg]));
  const duplicates = new Set(map.duplicateBurgIds);
  const matchedIds = new Set(source.burgs.map(burg => burg.id));
  const updates: FmgTownUpdate[] = [];
  const issues: FmgRegionUpdate['issues'] = [];

  const nextBurgs = source.burgs.map((former): FmgBurgSource => {
    const burg = incoming.get(former.id);
    const name = burg?.name ?? settings.region?.placement?.list?.find(spec => spec.key === former.key)?.name ?? `#${former.id}`;
    const skip = (reason: keyof typeof FMG_UPDATE_ISSUES) => {
      issues.push({ name, reason });
      return former;
    };
    if (duplicates.has(former.id)) return skip('ambiguous');
    if (!burg) return skip('missing');
    // Saving a map can round marker coordinates. A relocation or reused ID needs a new import.
    if (Math.hypot(burg.x - former.x, burg.y - former.y) > 0.1) return skip('moved');
    const place = byKey.get(former.key);
    if (!place) return skip('notPlaced');
    if (burg.populationKnown === false) return skip('noCensus');
    const saved = settings.urban?.local?.[former.key]?.growth;
    const from = place.population;
    const to = burg.population;
    if (saved && ((saved.leg ?? 0) !== (saved.legs?.length ?? 0) || historyAt(saved).population !== from || from !== endpoints(saved).at(-1))) return skip('earlier');
    const culture = former.sourceCulture && burg.sourceCulture && former.sourceCulture !== burg.sourceCulture && burg.culture !== place.culture ? burg.culture : undefined;
    const wallsChanged = former.walls !== undefined && burg.walls !== undefined && former.walls !== burg.walls;
    const unmatchedWall = wallsChanged && burg.walls === false && (!place.walls || place.walls.some(wall => !wall.edit_key));
    const wall = wallsChanged && !unmatchedWall ? (burg.walls ? (place.walls?.length ? undefined : 'build') : place.walls?.length ? 'remove' : undefined) : undefined;
    if (unmatchedWall) issues.push({ name, reason: 'wall' });
    const next = { ...former, sourceCulture: burg.sourceCulture ?? former.sourceCulture, walls: unmatchedWall ? former.walls : (burg.walls ?? former.walls) };
    if (to === from && !culture && !wall) return next;
    if (!saved && from === to) return skip('history');
    let recipe: TownGrowth = saved ? (from === to ? saved : appendLeg(saved, to)) : { from, target: to };
    const leg = recipe.leg ?? 0;
    if (culture) recipe = withEvent(recipe, { kind: 'culture', culture, leg, population: from });
    if (wall === 'build') recipe = withEvent(recipe, { kind: 'wall', leg, population: to });
    if (wall === 'remove') for (const circuit of place.walls ?? []) recipe = withEvent(recipe, { kind: 'wall', remove: circuit.edit_key, leg, population: to });
    if (!validTownGrowth(recipe)) return skip('invalid');
    updates.push({ key: former.key, name, from, to, recipe, culture, wall });
    return next;
  });
  for (const burg of fmgBurgsInCrop(map, source.crop)) if (!matchedIds.has(burg.id)) issues.push({ name: burg.name, reason: duplicates.has(burg.id) ? 'ambiguous' : 'added' });
  return { source: { ...source, burgs: nextBurgs }, updates, issues };
}
