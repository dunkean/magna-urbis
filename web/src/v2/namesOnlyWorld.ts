/**
 * A name edit (text, visibility, label anchor, label style) changes `world.names` and, for a place, the name of its
 * settlement. The names overlay can then be replaced alone (StudioClient.showNames) as long as the map shown keeps
 * its geometry objects: these helpers tell such an edit from one that changed the map, and carry the new names onto
 * the snapshot on screen without copying its geometry.
 */
import type { World } from '../gen/types';

type Place = NonNullable<World['settlements']>[number];

/** The same places in the same order, on the same town layers and centres (their names may differ). */
export function samePlaces(a: World['settlements'], b: World['settlements'], sameTowns = true): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((place, i) => {
    const other = b[i];
    return place.key === other.key && (!sameTowns || place.urban === other.urban) && place.center.x === other.center.x && place.center.y === other.center.y;
  });
}

/** True when `next` differs from `previous` only by its names and the names of its places. */
export function onlyNamesChanged(previous: World, next: World): boolean {
  if (previous === next) return true;
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)] as (keyof World)[]);
  for (const key of keys) {
    if (key === 'names' || key === 'mapAnnotations' || key === 'settlements' || key === 'stats') continue;
    if (previous[key] !== next[key]) return false;
  }
  return samePlaces(previous.settlements, next.settlements);
}

/** True when the two snapshots draw the same map (the names aside): same terrain, networks, land use and towns. */
export function sameMapGeometry(a: World, b: World): boolean {
  return a.seed === b.seed && a.mapSize === b.mapSize && a.terrain === b.terrain && a.roads === b.roads && a.landuse === b.landuse && a.urban === b.urban && a.site === b.site && a.options === b.options && samePlaces(a.settlements, b.settlements);
}

/** `shown` with the names of `renamed` (the renamed pristine snapshot): its geometry objects are kept, a place whose
 * name changed is the only copy. Undefined when the rename changed more than names: the caller rebuilds the snapshot. */
export function withNamesOf(shown: World, previous: World, renamed: World): World | undefined {
  // The snapshot on screen may carry building edits on copies of the town layers: its places are matched by key and
  // centre, the rename itself must leave the pristine geometry untouched.
  if (!onlyNamesChanged(previous, renamed) || !samePlaces(shown.settlements, renamed.settlements, false)) return undefined;
  const settlements = shown.settlements?.map((place: Place, i) => {
    const name = renamed.settlements![i].name;
    return place.name === name ? place : { ...place, name };
  });
  return { ...shown, names: renamed.names, mapAnnotations: renamed.mapAnnotations, settlements, stats: { ...shown.stats, ...pickNameStats(renamed.stats) } };
}

function pickNameStats(stats: World['stats']): World['stats'] {
  const out: World['stats'] = {};
  for (const [key, value] of Object.entries(stats ?? {})) if (key.startsWith('names.')) out[key] = value;
  return out;
}
