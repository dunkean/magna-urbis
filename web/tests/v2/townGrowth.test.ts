import { describe, expect, it } from 'vitest';
import type { World } from '../../src/gen/types';
import { buildingSignature } from '../../src/v2/edits';
import { cityStageValidityKeys } from '../../src/v2/stageValidity';
import { defaultSettings } from '../../src/v2/settings';
import { parseProject, serializeProject } from '../../src/v2/project';
import { clearTownGrowth, computedTownActivities, GROWTH_HOUSE_EDITS_ERROR, GROWTH_POPULATION_ERROR, parseActivities, setTownGrowth, shownTownProtections, townFacts, townGrowthEditIssue, townMetadata, validTownGrowth, writeTownMetadata } from '../../src/v2/townGrowth';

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
    sites: [
      { id: 's1', kind: 'watermill', role: 'activity', lot: [], anchor: { x: 0, y: 0 } },
      { id: 's2', kind: 'market_square', role: 'market', lot: [], anchor: { x: 0, y: 0 } },
    ],
  };
  return { settlements: [{ key: 'town-1', population, culture: 'roman', archetype: 'river', center: { x: 0, y: 0 }, urban }] } as unknown as World;
}
const protect = (poly = square(0, 0)) => ({ type: 'building', op: 'protect', settlement: 'town-1', index: 0, signature: buildingSignature({ poly } as never), patch: {} });
const move = (poly = square(20, 0)) => ({ type: 'building', op: 'transform', settlement: 'town-1', index: 1, signature: buildingSignature({ poly } as never), patch: {}, transform: { dx: 1, dy: 0, rotation: 0 } });

describe('settlement history', () => {
  it('reads facts from the built town', () => {
    expect(townFacts(world(), 'town-1')).toEqual({ population: 1000, quarters: 2, parcels: 3, buildings: 2, builtHectares: 0.99 });
    expect(townFacts(world(), 'missing')).toBeUndefined();
  });

  it('records absolute populations and restores them on reopen', () => {
    const settings = defaultSettings();
    settings.local['town-1'] = { sprawl: 1.2 };
    setTownGrowth(settings, 'town-1', { from: 500, target: 1500 });
    const reopened = parseProject(serializeProject(settings)).settings;
    expect(reopened.local['town-1']).toEqual({ sprawl: 1.2, population: 1500 });
    expect(reopened.urban?.local?.['town-1']?.growth).toEqual({ from: 500, target: 1500 });

    clearTownGrowth(reopened, 'town-1');
    expect(reopened.urban?.local?.['town-1']?.growth).toBeUndefined();
    expect(reopened.local['town-1']).toEqual({ sprawl: 1.2, population: 1500 });
  });

  it('distinguishes direct generation and different origins at the same final population', () => {
    const settings = defaultSettings();
    settings.local['town-1'] = { population: 1500 };
    const key = () => cityStageValidityKeys(settings, undefined, '["selected",["town-1"]]').get('city-quarters');
    const direct = key();
    setTownGrowth(settings, 'town-1', { from: 500, target: 1500 });
    const fromVillage = key();
    setTownGrowth(settings, 'town-1', { from: 1000, target: 1500 });
    expect(new Set([direct, fromVillage, key()]).size).toBe(3);
  });

  it('requires two whole populations in either direction and in range', () => {
    expect(validTownGrowth({ from: 1200, target: 1000 })).toBe(true);
    expect(validTownGrowth({ from: 1, target: 5_000_000 })).toBe(true);
    for (const [from, target] of [
      [0, 1000],
      [1000, 1000],

      [500.5, 1000],
      [1, 5_000_001],
    ]) {
      expect(validTownGrowth({ from, target })).toBe(false);
      expect(() => setTownGrowth(defaultSettings(), 'town-1', { from, target })).toThrow(GROWTH_POPULATION_ERROR);
    }
  });

  it('refuses unmatched house edits and verifies protected identities', () => {
    const mods: unknown[] = [protect(), move()];
    expect(townGrowthEditIssue(world(), mods, 'town-1')).toBe(GROWTH_HOUSE_EDITS_ERROR);
    expect(townGrowthEditIssue(world(), [protect()], 'town-1')).toBeUndefined();
    expect(shownTownProtections(world(), [protect()], 'town-1')).toEqual(new Set([protect().signature]));
    expect(shownTownProtections(world(1000, [square(50, 50)]), [protect()], 'town-1')).toEqual(new Set());
  });
});

describe('town metadata', () => {
  it('computes activities from sites, landmarks and attached activity sites', () => {
    expect(
      computedTownActivities(world(), 'town-1', [
        { parent: 'town-1', kind: 'quarry', resource: 'stone' },
        { parent: 'other', kind: 'mine' },
      ]),
    ).toEqual(['watermill', 'market', 'market square', 'cathedral close', 'quarry (stone)']);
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
