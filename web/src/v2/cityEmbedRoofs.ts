/** The colored plan's roofs, loaded by the embed worker after its first paint. */
import { buildCityBuildings } from '../render/city/model/buildings';
import { planBuildingColors } from '../render/cityBuildingPalette';
import { mixHex } from '../render/cartography/geometry';
import type { nativeCitiesOf } from './nativeProducts';

/** Each building's roof as the Painted map paints it: the culture's covers and materials, with its per-building variation.
 * Quantized so near-equal roofs share a fill batch in the colored plan. */
export function planRoofColors(cities: ReturnType<typeof nativeCitiesOf>, fallbackCulture = '', snow = 0): Map<string, string> {
  const roofs = new Map<string, string>();
  const quantize = (hex: string) =>
    '#' +
    [1, 3, 5]
      .map(i =>
        Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) / 6) * 6)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  for (const city of cities) {
    const buildings = city.scene?.buildings ?? [];
    if (!buildings.length) continue;
    const culture = city.layouts.find(layout => (layout as { culture?: string }).culture) as { culture?: string } | undefined;
    const { items } = buildCityBuildings({ buildings }, undefined, { roofs: false, cultures: buildings.map(building => building.culture?.culture || culture?.culture || fallbackCulture) });
    for (const item of items) {
      const color = planBuildingColors(item, 'painted-map').roof;
      roofs.set(item.id, quantize(mixHex(color, '#ebeae6', 0.9 * snow)));
    }
  }
  return roofs;
}
