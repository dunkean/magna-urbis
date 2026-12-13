import { describe, expect, it } from 'vitest';
import type { World } from '../../src/gen/types';
import { buildingSignature } from '../../src/v2/edits';
import { followEnvironmentPopulation } from '../../src/v2/regionalPopulationEdits';
import {
  beginTownGrowth,
  computedTownActivities,
  finishTownGrowth,
  grownTowns,
  parseActivities,
  planTownGrowth,
  protectedHousesShown,
  townFacts,
  townGrowthPhases,
  townMetadata,
  writeTownMetadata,
} from '../../src/v2/townGrowth';
import type { V2Settings } from '../../src/v2/contracts';

const square = (x: number, y: number, s = 10) => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];
function world(population = 1000, buildings = [square(0, 0), square(20, 0)]): World {
  const urban = {
    footprint: [],
    footprintH: [{ outer: square(0, 0, 100), holes: [square(10, 10, 10)] }],
    streets: [],
    blocks: [],
    parcels: [{}, {}, {}],
    buildings: buildings.map(poly => ({ poly })),
    landmarks: [{ kind: 'cathedral-close', poly: [] }],
    squares: [],
    population,
    quarters: [{}, {}],
    sites: [{ id: 's1', kind: 'watermill', role: 'activity', lot: [], anchor: { x: 0, y: 0 } }, { id: 's2', kind: 'market_square', role: 'market', lot: [], anchor: { x: 0, y: 0 } }],
  };
  return { settlements: [{ key: 'town-1', population, culture: 'roman', archetype: 'river', center: { x: 0, y: 0 }, urban }] } as unknown as World;
}
const protect = (poly = square(0, 0)) => ({ type: 'building', op: 'protect', settlement: 'town-1', index: 0, signature: buildingSignature({ poly } as never), patch: {} });
const move = (poly = square(20, 0)) => ({ type: 'building', op: 'transform', settlement: 'town-1', index: 1, signature: buildingSignature({ poly } as never), patch: {}, transform: { dx: 1, dy: 0, rotation: 0 } });

describe('town growth phases', () => {
  it('reads before facts from the built town', () => {
    expect(townFacts(world(), 'town-1')).toEqual({ population: 1000, quarters: 2, parcels: 3, buildings: 2, builtHectares: 0.99 });
    expect(townFacts(world(), 'missing')).toBeUndefined();
  });

  it('plans the next phase, keeps protected houses and records before/after', () => {
    const w = world();
    const mods: unknown[] = [protect(), { type: 'label', text: 'kept' }];
    const plan = planTownGrowth({ world: w, mods, key: 'town-1', factor: 1.5, keptOverrides: 2 });
    expect(plan).toMatchObject({ ok: true, phase: 1, from: 1000, target: 1500, protectedHouses: 1, keptOverrides: 2, droppedEdits: 0 });
    if (!plan.ok) throw new Error('refused');
    const settings = { local: { 'town-1': { culture: 'roman', sprawl: 1.2 } } } as unknown as V2Settings;
    const next = beginTownGrowth(settings, mods, plan);
    expect(settings.local['town-1']).toEqual({ culture: 'roman', sprawl: 1.2, population: 1500 });
    expect(next.slice(0, 2)).toEqual(mods);
    const done = finishTownGrowth(next, 'town-1', 1, townFacts(world(1500), 'town-1'));
    const [phase] = townGrowthPhases(done, 'town-1');
    expect(phase.before.population).toBe(1000);
    expect(phase.after?.population).toBe(1500);
    expect(grownTowns(done)).toEqual(new Set(['town-1']));
    const second = planTownGrowth({ world: world(1500), mods: done, key: 'town-1', factor: 2 });
    expect(second).toMatchObject({ ok: true, phase: 2, target: 3000 });
  });

  it('refuses a phase that would lose unprotected house edits unless the author drops them', () => {
    const mods: unknown[] = [protect(), move()];
    expect(planTownGrowth({ world: world(), mods, key: 'town-1', factor: 1.25 })).toEqual({ ok: false, reason: 'unprotected-edits', count: 1 });
    const plan = planTownGrowth({ world: world(), mods, key: 'town-1', factor: 1.25, dropUnprotected: true });
    if (!plan.ok) throw new Error('refused');
    const next = beginTownGrowth({ local: {} }, mods, plan);
    expect(next.filter(m => (m as { type: string }).type === 'building')).toEqual([protect()]);
    expect(townGrowthPhases(next, 'town-1')[0].droppedEdits).toBe(1);
  });

  it('refuses unbuilt towns, shrinking and the population limit', () => {
    expect(planTownGrowth({ world: world(), mods: [], key: 'missing', factor: 2 })).toMatchObject({ ok: false, reason: 'not-built' });
    expect(planTownGrowth({ world: world(), mods: [], key: 'town-1', factor: 1 })).toMatchObject({ ok: false, reason: 'no-growth' });
    expect(planTownGrowth({ world: world(4_000_000), mods: [], key: 'town-1', factor: 2 })).toMatchObject({ ok: false, reason: 'over-limit' });
  });

  it('counts protected houses still standing after a run', () => {
    expect(protectedHousesShown(world(), [protect()], 'town-1')).toEqual({ expected: 1, shown: 1 });
    expect(protectedHousesShown(world(1000, [square(50, 50)]), [protect()], 'town-1')).toEqual({ expected: 1, shown: 0 });
  });

  it('keeps grown towns population when the region follows the environment again', () => {
    const settings = { local: { 'town-1': { population: 1500 }, 'town-2': { population: 400 } }, region: {} } as unknown as V2Settings;
    followEnvironmentPopulation(settings, new Set(['town-1']));
    expect(settings.local['town-1'].population).toBe(1500);
    expect(settings.local['town-2'].population).toBeUndefined();
  });
});

describe('town metadata', () => {
  it('computes activities from sites, landmarks and attached activity sites', () => {
    expect(computedTownActivities(world(), 'town-1', [{ parent: 'town-1', kind: 'quarry', resource: 'stone' }, { parent: 'other', kind: 'mine' }])).toEqual([
      'watermill',
      'market',
      'market square',
      'cathedral close',
      'quarry (stone)',
    ]);
  });

  it('stores author text apart from regeneration and returns to computed values', () => {
    const building = { type: 'building', op: 'patch', settlement: 'town-1', index: 0, signature: 'x', patch: {} };
    let mods: unknown[] = [building];
    mods = writeTownMetadata(mods, 'town-1', { description: '  An old river port.  ', activities: parseActivities('fishing, Fishing; salt\n') });
    expect(townMetadata(mods, 'town-1')).toEqual({ type: 'town-meta', town: 'town-1', description: 'An old river port.', activities: ['fishing', 'salt'] });
    // A town regeneration drops the edits whose `settlement` is the town: the metadata has none.
    const afterRebuild = mods.filter(m => (m as { settlement?: string }).settlement !== 'town-1');
    expect(townMetadata(afterRebuild, 'town-1')?.description).toBe('An old river port.');
    mods = writeTownMetadata(mods, 'town-1', { description: null });
    expect(townMetadata(mods, 'town-1')).toEqual({ type: 'town-meta', town: 'town-1', activities: ['fishing', 'salt'] });
    mods = writeTownMetadata(mods, 'town-1', { activities: null });
    expect(mods).toEqual([building]);
  });
});
