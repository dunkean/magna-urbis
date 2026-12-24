/**
 * Versions of a saved style: the look it takes by itself in a season, on a relief or in a biome. Each is a whole
 * snapshot, saved, exported and embedded with its style (`appearance.base.versions`). A map takes the first that fits:
 * its season, then its relief, then its biome; without one, the style's main look.
 */
import { climateZoneOf, CLIMATE_ZONES } from '../../../../rust/bridge/terrainClimate';
import type { World } from '../../gen/types';
import type { StyleVersion, V2Settings } from '../contracts';

export const STYLE_SEASONS = ['winter', 'spring', 'summer', 'autumn'] as const;
export const STYLE_RELIEFS = ['plains', 'hills', 'mountains'] as const;
/** Every circumstance a version can be kept for. */
export const CIRCUMSTANCES: readonly string[] = [...STYLE_SEASONS.map(season => `season:${season}`), ...STYLE_RELIEFS.map(relief => `relief:${relief}`), ...CLIMATE_ZONES.map(zone => `biome:${zone}`)];

/** Metres between the lowest and the highest dry ground. */
const HILLS = 120,
  MOUNTAINS = 600;
const reliefs = new WeakMap<object, string>();
function reliefOf(world: World): string {
  const { data } = world.terrain.height;
  let relief = reliefs.get(data);
  if (!relief) {
    let min = Infinity,
      max = 0;
    // One cell in seven tells the range of any map.
    for (let i = 0; i < data.length; i += 7) {
      const land = Math.max(0, data[i]);
      if (land < min) min = land;
      if (land > max) max = land;
    }
    const range = max - min;
    reliefs.set(data, (relief = range >= MOUNTAINS ? 'mountains' : range >= HILLS ? 'hills' : 'plains'));
  }
  return relief;
}
/** What the map is now, the first to look for a version first. `season`: the value of the scene (0 is the heart of winter). */
export function circumstancesOf(season: number, settings: V2Settings, world?: World): string[] {
  const zone = climateZoneOf(world?.options.biome ?? settings.options.biome),
    // The four seasons of the season control (sceneControls.ts), three steps each.
    found = [`season:${STYLE_SEASONS[Math.floor(((Math.round(season * 12) + 1) % 12) / 3)]}`];
  if (world) found.push(`relief:${reliefOf(world)}`);
  if (zone) found.push(`biome:${zone}`);
  return found;
}
/** The versions of a style with the one kept for `when` replaced, or taken away without `version`. */
export function withVersion(versions: readonly StyleVersion[] | undefined, when: string, version?: StyleVersion): StyleVersion[] | undefined {
  const next = [...(versions ?? []).filter(entry => entry.when !== when), ...(version ? [version] : [])].sort((a, b) => CIRCUMSTANCES.indexOf(a.when) - CIRCUMSTANCES.indexOf(b.when));
  return next.length ? next : undefined;
}
