import { describe, expect, it } from 'vitest';
import type { ActivitySite } from '../../../rust/bridge/settlements';
import type { Layout, Parcel, Partition, Shape, UrbanAllocation } from '../../../rust/bridge/urban';
import { activityLandReserve, urbanGreenAreas } from '../../src/v2/urbanGreenLanduse';

const box = (x: number, y: number, width: number, depth: number): Shape => ({
  outer: [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + depth },
    { x, y: y + depth },
  ],
  holes: [],
});

describe('retained occupations', () => {
  it('distinguishes residential rear gardens, public parks, ordinary remnants and paved space', () => {
    const park = box(60, 0, 40, 30);
    const market = box(110, 0, 40, 30);
    const kitchen = box(10, 20, 12, 14);
    const unused = box(35, 20, 12, 14);
    const front = { kind: 'public', street: 0, frontLength: 15 } as const;
    const base = { front: null, axis: { x: 1, y: 0 }, rank: 0, block: 0, access: front };
    const parcels: Parcel[] = [
      { ...base, id: 'house', use: 'plot', shape: box(10, 0, 12, 20) },
      { ...base, id: 'rear', use: 'garden', shape: kitchen, reason: 'attached-rear-land', parentIds: ['house'], access: { kind: 'attached', street: null, frontLength: 0 } },
      { ...base, id: 'vacant', use: 'garden', shape: unused, reason: 'public-garden' },
      { ...base, id: 'park', use: 'common', shape: park, block: 1 },
      { ...base, id: 'market', use: 'reserve', shape: market, block: 2 },
    ];
    const layout: Layout = {
      key: 'city',
      culture: 'european-organic',
      center: { x: 80, y: 15 },
      warnings: [],
      quarters: [],
      streets: [
        {
          path: [
            { x: 0, y: 0 },
            { x: 150, y: 0 },
          ],
          widths: [4, 4],
          rank: 1,
          role: 'main',
        },
      ],
      blocks: [kitchen, park, market].map((shape, i) => ({ shape, axis: base.axis, quarter: 0, kind: i === 2 ? 'market' : 'block' })),
    };
    const allocation = (parcelId: string, role: string, unit: UrbanAllocation['unit']): UrbanAllocation => ({
      parcelId,
      demandId: parcelId,
      role,
      function: unit === 'domesticUnits' ? 'domestic' : 'common',
      unit,
      culture: layout.culture,
      architecturePack: '',
      capacity: 1,
      score: 1,
      reasons: [],
    });
    const partition: Partition = {
      key: layout.key,
      parcels,
      warnings: [],
      programme: {
        version: 1,
        population: 120,
        context: { intent: 'settlement', resources: [], period: '', mode: 'strict', navigableAccess: false, lore: [] },
        cultures: [],
        demands: [],
        adjacency: [],
        environment: [],
        reconciliationPasses: 0,
        warnings: [],
        reservations: [
          { id: 'park', demandId: 'park', block: 1, shape: park, street: 0, frontage: 40 },
          { id: 'market', demandId: 'market', block: 2, shape: market, street: 0, frontage: 40 },
        ],
        allocations: [allocation('house', 'dwelling.house', 'domesticUnits'), allocation('vacant', 'open.garden', 'usefulAreaM2'), allocation('park', 'open.common', 'usefulAreaM2'), allocation('market', 'open.common', 'usefulAreaM2')],
      },
    };
    expect(urbanGreenAreas(layout, partition)).toEqual([
      { kind: 'garden', poly: kitchen.outer, holes: [] },
      { kind: 'meadow', poly: park.outer, holes: [] },
    ]);
  });

  it('keeps installed quarry geometry and leaves productive enclosures available', () => {
    const workedFace = box(10, 20, 28, 12).outer;
    const pasture = box(40, 20, 28, 12).outer;
    const site: ActivitySite = {
      id: 'quarry-a',
      kind: 'quarry',
      template: 'stone_quarry',
      mode: 'attached_external',
      parent: 'city',
      anchor: 'rock',
      resource: 'stone',
      culture: 'european-organic',
      x: 10,
      y: 20,
      ground: 4,
      access: { x: 7, y: 20 },
      accessClass: 'track',
      residents: 0,
      seasonMask: 0,
      buildings: [],
      installations: [
        { archetype: 'open_quarry_face', kind: 'excavation', closed: true, points: workedFace },
        { archetype: 'quarry_ramp', kind: 'engineered_path', closed: false, points: workedFace.slice(0, 2) },
        { archetype: 'paddock', kind: 'enclosure', closed: true, points: pasture },
      ],
    };
    expect(activityLandReserve([site])).toEqual([{ outer: workedFace, holes: [] }]);
  });
});
