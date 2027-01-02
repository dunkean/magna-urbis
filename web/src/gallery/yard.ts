/** A house with what closes its yard: the street fence and its gate, and one side, as a town would put them (cityLotEnclosures.ts). */
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import { houseSkin, type YardBoundary, type YardHouse } from '../render/cityLotEnclosures';
import { city3dLotEnclosures } from '../render/city3d/yards';
import { chooseFence, MAKES } from '../render/fences/fences';
import { cultureEnclosure } from '../render/hedges';

/** The type of the list, and the house that stands in the yard. */
export const YARD_TYPE = 'dwelling.yard',
  YARD_HOUSE = 'dwelling.house';
const roll = (seed: string, salt: number): number => {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 12)) >>> 0) / 4294967296;
};
/** Nothing for a people without fences, and for the houses left open among those of the others. */
export function yardOf(house: PlacedBuilding, culture: string, seed: string, wealth: number): PlacedBuilding[] {
  const { plot, country } = cultureEnclosure(culture);
  if (roll(seed, 9) >= Math.max(plot, country)) return [];
  const points = house.footprint.flatMap(part => part.outer),
    xs = points.map(p => p.x),
    ys = points.map(p => p.y),
    [x0, x1, y0, y1] = [Math.min(...xs) - 2.2, Math.max(...xs) + 3.4, Math.min(...ys) + 1, Math.max(...ys) + 3.6],
    skin = houseSkin(house as unknown as YardHouse, culture),
    gate = x0 + (x1 - x0) * (0.3 + 0.4 * roll(seed, 5)),
    half = 0.65 + 0.85 * roll(seed, 6);
  const boundary = (side: 'front' | 'side', path: YardBoundary['path']): YardBoundary => {
    const make = chooseFence(culture, side === 'front' ? 'front' : 'rest', wealth, roll(seed, side === 'front' ? 7 : 8))!,
      { base, form, height } = MAKES[make];
    return { material: base, side, culture, make, path, height: height ?? cultureEnclosure(culture).wallHeight, ...(base === 'wall' && form === 'wall' && skin ? { house: skin } : {}) };
  };
  return city3dLotEnclosures([
    boundary('front', [
      { x: x0, y: y1 },
      { x: gate - half, y: y1 },
    ]),
    boundary('front', [
      { x: gate + half, y: y1 },
      { x: x1, y: y1 },
    ]),
    boundary('side', [
      { x: x1, y: y1 },
      { x: x1, y: y0 },
    ]),
  ]);
}
