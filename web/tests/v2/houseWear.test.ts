import { describe, expect, it } from 'vitest';
import { houseWear, PLAIN_WEAR, WEAR_CODE, WEAR_DEGREES, wearCode } from '../../src/render/houseWear';
import { assignWear, inheritedWear, validPalettes } from '../../src/v2/buildingPalettes';

const house = (id: string, more: object = {}) => ({ id, culture: { culture: 'hanseatic' }, programme: { role: 'house', wealth: 0.5, ...more } });
const street = Array.from({ length: 300 }, (_, i) => house(`lot-${i}/house-${i}`));
const mean = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length;

describe('the wear of houses', () => {
  it('is the same at every visit and differs between neighbours', () => {
    const first = street.map(one => houseWear(one));
    expect(street.map(one => houseWear({ ...one }))).toEqual(first);
    expect(new Set(first.map(v => v.toFixed(3))).size).toBeGreaterThan(200);
    for (const v of first) expect(v >= 0 && v <= 1).toBe(true);
  });
  it('follows the chosen degree, the means and the state of the town', () => {
    const means = WEAR_DEGREES.map(wear => mean(street.map(one => houseWear(one, { wear }))));
    expect([...means].sort((a, b) => a - b)).toEqual(means);
    const auto = mean(street.map(one => houseWear(one)));
    expect(mean(street.map(one => houseWear(house(one.id, { wealth: 0.1 }))))).toBeGreaterThan(auto);
    expect(mean(street.map(one => houseWear(one, { strain: 1 })))).toBeGreaterThan(auto);
    expect(mean(street.map(one => houseWear(house(one.id, { landmark: true }))))).toBeLessThan(auto);
  });
  it('travels exactly in the colour table, over the other codes', () => {
    const below = 16384 + 16 * 1000 + 15,
      most = wearCode(1, PLAIN_WEAR) + below;
    expect(Math.fround(most)).toBe(most);
    expect(Math.floor(most / WEAR_CODE) * WEAR_CODE).toBe(wearCode(1, PLAIN_WEAR));
  });
  it('is chosen for a town or one house, saved with the palettes and removed with its last choice', () => {
    const town = { level: 'town', town: 'a' } as const,
      one = { level: 'buildings', town: 'a', id: 'h' } as const;
    const set = assignWear(assignWear(undefined, town, 'shabby'), one, 'new');
    expect(validPalettes(set)).toBe(true);
    expect(set.wear?.towns.a).toMatchObject({ town: 'shabby', buildings: { h: 'new' } });
    expect(inheritedWear(undefined, set, one)).toBe('shabby');
    expect(assignWear(assignWear(set, one), town).wear).toBeUndefined();
  });
});
