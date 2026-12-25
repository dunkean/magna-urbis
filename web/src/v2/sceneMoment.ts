/** The season and the hour of the drawn map in words, for the pictures made from it: what the map shows, never what a
 * culture or a style would suggest. */
import type { ClimateZone } from '../../../rust/bridge/terrainClimate';
import { seasonWeights } from '../../../rust/bridge/terrainRenderV2Zones';
import { mapSeasonState } from '../render/seasonPalette';
import type { SeasonPaint } from '../render/seasonPalette';
import { drawnWaterClimate } from '../render/waterRegime';
import { climateZoneBiome } from '../gen/biomes';
import { settingsComposition } from './appearance';
import type { V2Settings } from './contracts';

/** Zones without the four seasons of the temperate year: only what grows there tells the time of the year. */
const WITHOUT_SEASONS: readonly ClimateZone[] = ['savanna', 'tropical', 'desert'];

/** The biome the map draws, which a regional climate may set against the recipe's own. */
export function drawnBiome(settings: V2Settings, { zone } = mapSeasonState()): string | undefined {
  return settings.options.biome !== 'underdark' && zone ? climateZoneBiome[zone] : settings.options.biome;
}

/** What the season does to the ground and the trees, as the map draws it. */
function seasonSigns({ herb, leaf, evergreen, snow, spring, autumn }: SeasonPaint, zone: ClimateZone, season: number): string[] {
  const dry = herb[0] / herb[1] > 1.12,
    deciduous = evergreen < 0.6 && zone !== 'desert';
  return [
    snow > 0.6 ? 'snow covers the ground and the roofs' : snow > 0.2 ? 'patches of snow on the ground' : 'no snow on the low ground',
    ...(deciduous ? [leaf < 0.45 ? 'the deciduous trees are bare' : autumn > 0.5 ? 'the deciduous trees have their autumn colours' : spring > 0.5 ? 'the trees have fresh spring leaves' : 'the trees are in full leaf'] : []),
    zone === 'desert' ? 'the open ground is bare sand, gravel and rock with hardly a dry shrub, green only in irrigated gardens and palm groves' : dry ? 'the grass is dry and yellowed' : snow > 0.6 ? '' : 'the grass is green',
    (drawnWaterClimate({ zone, season })?.lowWater ?? 0) > 0.5 ? 'the river beds that the picture shows without water are dry sand and stay dry' : '',
  ].filter(Boolean);
}

/** Season and hour of a map, in the words of a picture prompt. Nothing of the sky under the ground. */
export function sceneMoment(settings: V2Settings, { zone, season, paint } = mapSeasonState()): string {
  if (settings.options.biome === 'underdark') return '';
  const { ambience, lighting } = settingsComposition(settings).effects,
    weights = seasonWeights(season),
    name = ['winter', 'spring', 'summer', 'autumn'][weights.indexOf(Math.max(...weights))],
    signs = zone && paint ? seasonSigns(paint, zone, season) : [],
    time = settings.scene?.time,
    height = lighting.elevation;
  const year = zone && WITHOUT_SEASONS.includes(zone) ? `Time of the year, as the map shows it: ${signs.join(', ')}.` : `Season: ${name}${signs.length ? `; ${signs.join(', ')}` : ''}.`;
  const hour =
    ambience === 'night'
      ? `Hour: night${time ? ` (${time})` : ''}, under a dark sky, with moonlight and the lamps and windows of the place.`
      : `Hour: daytime${time ? ` (${time})` : ''}, ${height < 12 ? 'with a low sun and long shadows' : `in plain daylight, the sun about ${Math.round(height)} degrees above the horizon`}.`;
  return `${year} ${hour}`;
}
