import { climateOf } from '../../../../rust/bridge/terrain';
import { calendarSeason, seaIceAt, seasonWeights, type SeasonCalendar } from '../../../../rust/bridge/terrainRenderV2Zones';
import { isUnderdarkBiome } from '../../gen/biomes';
import { sampleGrid } from '../../gen/core/grid';
import type { World } from '../../gen/types';
import { mapGroundSnow } from '../../render/seasonPalette';
import { waterClimate } from '../../render/waterRegime';
import type { V2Settings } from '../contracts';
import { displayTerrainSettings } from '../displayBiome';

/** Snow and water ice at the main town's altitude for the flat renderers. */
export function mapWeather(world: World, settings: V2Settings, season: number, calendar?: SeasonCalendar) {
  const terrain = displayTerrainSettings(settings, world.mapSize);
  const climate = climateOf(terrain),
    zone = terrain.climateZone ?? 'temperate';
  const underdark = isUnderdarkBiome(world.options.biome);
  const center = world.settlements?.[0]?.center;
  const altitude = center ? sampleGrid(world.terrain.height, center.x, center.y) : 0;
  const snow = underdark ? 0 : mapGroundSnow(altitude, { season, climateZone: zone, climate, calendar });
  const weights = seasonWeights(season);
  const seaIce = underdark ? 0 : seaIceAt(zone, calendarSeason(zone, calendar).seaIce, weights);
  const freshIce = underdark ? 0 : waterClimate({ zone, season, calendar }).ice;
  return { zone, temperature: climate.temperature, precipitation: climate.precipitation, underdark, snow, seaIce, freshIce };
}
