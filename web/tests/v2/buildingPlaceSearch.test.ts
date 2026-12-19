import { describe, expect, it } from 'vitest';
import type { UrbanBuilding, World } from '../../src/gen/types';
import { buildingPlaces, filterBuildingPlaces } from '../../src/v2/buildingPlaceSearch';

const poly = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 0, y: 10 },
];
const building = (kind: string, extra?: Record<string, string>): UrbanBuilding => ({ poly, kind, ...extra });

describe('building place search', () => {
  it('finds anonymous buildings by native role and deduplicates their footprint components', () => {
    const inn = building('commercial', { nativeId: 'native-inn', nativeParcelId: 'parcel-inn' });
    const world = {
      urban: { buildings: [inn, { ...inn }, building('temple')] },
      settlements: [
        { key: 'main', main: true },
        { key: 'other', urban: { buildings: [building('palace')] } },
      ],
      debug: { v2RustCities: { main: { partitions: [{ programme: { allocations: [{ parcelId: 'parcel-inn', role: 'commerce.inn', culture: 'andean' }] } }] } } },
    } as unknown as World;
    const index = buildingPlaces(world, 'main', undefined, 'fr');
    expect(filterBuildingPlaces(index, 'Auberge')).toMatchObject([{ index: 0, building: inn, title: expect.stringMatching(/ 1$/) }]);
    expect(filterBuildingPlaces(index, 'Temple')).toMatchObject([{ index: 2, title: 'Temple 3' }]);
    expect(filterBuildingPlaces(index, 'Palais')).toEqual([]);
    expect(filterBuildingPlaces(buildingPlaces(world, 'other', undefined, 'fr'), 'Palais')).toMatchObject([{ index: 0, title: 'Palais 1' }]);
    expect(world.names).toBeUndefined();
  });

  it('matches existing names and types with accents omitted', () => {
    const world = { urban: { buildings: [building('church')] }, names: { entries: [{ id: 'classic:building:0', text: 'Sainte Élisabeth', hidden: true }] } } as unknown as World;
    const index = buildingPlaces(world, 'main', undefined, 'fr');
    expect(filterBuildingPlaces(index, 'eglise elisabeth')).toMatchObject([{ title: 'Sainte Élisabeth' }]);
  });
});
