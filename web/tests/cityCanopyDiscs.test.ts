import { expect, it } from 'vitest';
import type { CanopyTree, CityCanopy } from '../src/render/cityGrove';
import { CanopyDiscs } from '../src/render/city/live/canopyDiscs';
import { mockGl } from './helpers/worldBuildings';

it('forgets the crowns of a town that leaves together with the style that drew its homes', () => {
  const crown: CanopyTree = { x: 5, y: 5, r: 4, h: 6, trunk: 0.5, seed: 1, lobes: [{ x: 5, y: 5, z: 8, r: 4, tone: 0.6 }], culture: 'elven', site: 'dwelling', crownOnly: true },
    town: CityCanopy = { trees: [], dwellings: [crown], walkways: [], stairs: [], altitude: 0 },
    canopy = new CanopyDiscs(mockGl()),
    discs = () => (canopy as unknown as { sets: { crowns: { count: number } } }).sets.crowns.count;
  canopy.set([town], true);
  expect(discs()).toBe(1);
  expect(canopy.set([], false)).toBe(true);
  expect(discs()).toBe(0);
});
