import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { cityReachedPopulation, populationShortfallText, populationText } from '../src/render/cityPopulation';
import type { UrbanProgramme } from '../../rust/bridge/urban';
import type { PlacementBatch } from '../../rust/bridge/urbanArchitecture';

const programme = {
  demands: [{ id: 'd', unit: 'domesticUnits', requested: 100, provenance: ['profile:5 persons/domesticUnit'] }],
  allocations: [1, 2, 3, 4].map(i => ({ parcelId: `p${i}`, demandId: 'd', unit: 'domesticUnits', function: 'domestic', households: i === 4 ? 40 : 20, capacity: 0 })),
} as unknown as UrbanProgramme;
const scene = (ids: string[]) => ({ buildings: ids.map(id => ({ parcel_id: id, function: 'domestic' })) }) as unknown as PlacementBatch;

describe('reached population', () => {
  it('uses each household’s planned occupants instead of multiplying every home by the average', () => {
    const p = { ...programme, allocations: programme.allocations.map((a, i) => ({ ...a, households: 1, residents: [1, 2, 5, 6][i] })) };
    expect(cityReachedPopulation(500, [p], scene(['p1', 'p2', 'p3']))!.reached).toBe(8);
    expect(cityReachedPopulation(500, [p], scene(['p1', 'p2', 'p3']))!.shortfall).toBe(492);
  });
  it('keeps the target before any building exists', () => {
    expect(cityReachedPopulation(500, [programme], undefined)).toBeUndefined();
    expect(populationText(500, undefined)).toBe('500 inh.');
  });
  it('counts admitted tower households without treating tower floor area as households', () => {
    const known = { ...programme.allocations[0], households: 1, residents: 2 };
    const tower = { ...known, parcelId: 'tower', role: 'housing.tower', unit: 'usefulAreaM2' as const, function: 'collective', households: 3, capacity: 2000, residents: 0 };
    const other = { ...tower, parcelId: 'unoccupied', households: 0 };
    const built = scene(['p1']);
    built.buildings.push({ parcel_id: 'tower', function: 'collective' } as PlacementBatch['buildings'][number], { parcel_id: 'unoccupied', function: 'collective' } as PlacementBatch['buildings'][number]);
    expect(cityReachedPopulation(500, [{ ...programme, allocations: [known, tower, other] }], built)).toMatchObject({ reached: 17, shortfallHouseholds: 96 });
  });
  it('counts the households of built parcels and reports the shortfall', () => {
    const r = cityReachedPopulation(500, [programme], scene(['p1', 'p2', 'p3']))!;
    expect(r).toMatchObject({ reached: 300, shortfallHouseholds: 40, shortfall: 200 });
    expect(populationText(500, r)).toBe('300 inh. (target 500)');
    expect(populationText(500, r, { t: x => x.replace('inh.', 'hab.').replace('target', 'cible') })).toBe('300 hab. (cible 500)');
    expect(populationShortfallText(r)).toContain('40 households');
  });
  it('shows only the reached number when equal, without a shortfall line', () => {
    const r = cityReachedPopulation(500, [programme], scene(['p1', 'p2', 'p3', 'p4']))!;
    expect(populationText(500, r)).toBe('500 inh.');
    expect(populationShortfallText(r)).toBe('');
  });
  it('is shared by the V2 and City Bench', () => {
    for (const file of ['src/v2/nativeProducts.ts', 'src/ui/urbanCitySummary.ts']) expect(readFileSync(file, 'utf8')).toContain('cityReachedPopulation');
  });
});
