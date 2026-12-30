import { describe, expect, it } from 'vitest';
import { exclusionCounts, groupEligibility, groupRoofShape, groupRoofValue, houseKinds, housesInRegion, planGroupProtection, planGroupRoof, type GroupHouse } from '../src/v2/houseGroupEdit';
import type { UrbanBuilding } from '../src/gen/types';
import type { V2Settings } from '../src/v2/contracts';
import type { BuildingEdit } from '../src/v2/edits';

const square = (x: number, y: number) => [
  { x, y },
  { x: x + 4, y },
  { x: x + 4, y: y + 4 },
  { x, y: y + 4 },
];
const building = (x: number, extra: Partial<UrbanBuilding> & { nativeRequestId?: string; nativeId?: string } = {}): UrbanBuilding => ({ poly: square(x, 0), kind: 'house', roof: 'gable', ...extra }) as UrbanBuilding;
const house = (index: number, b: UrbanBuilding, copyId?: string): GroupHouse => ({
  index,
  building: b,
  target: { edit: { settlement: 'main', index, nativeId: (b as { nativeId?: string }).nativeId, nativeRequestId: (b as { nativeRequestId?: string }).nativeRequestId, signature: `sig${index}` }, source: b, copyId },
});
const settings = (buildings: Record<string, unknown> = {}) => ({ options: { seed: 's', culture: 'roman' }, urban: { backend: 'rust', buildings } }) as unknown as V2Settings;

describe('house group selection', () => {
  it('leaves courtyards open without refusing a dome on the other houses', () => {
    const houses = [house(0, building(0, { nativeRequestId: 'court', courtyards: [square(1, 1)] })), house(1, building(10, { nativeRequestId: 'villa' }))];
    expect(groupEligibility(houses, [], { roof: 'dome' }).excluded.map(x => x.reason)).toEqual(['courtyard']);
    expect(planGroupRoof(settings(), [], 'main', houses, 'dome').native).toBe(1);
    expect(planGroupRoof(settings(), [], 'main', houses, 'hip').native).toBe(2);
  });
  const town = [building(0), building(10, { kind: 'inn' }), building(20), building(100)];
  it('picks houses by rectangle or lasso on their footprint centre', () => {
    expect(
      housesInRegion(
        town,
        square(-1, -1).map(p => ({ x: p.x * 8, y: p.y * 8 })),
      ),
    ).toEqual([0, 1, 2]);
    const lasso = [
      { x: 8, y: -5 },
      { x: 30, y: -5 },
      { x: 30, y: 10 },
      { x: 8, y: 10 },
    ];
    expect(housesInRegion(town, lasso)).toEqual([1, 2]);
    expect(housesInRegion(town, lasso.slice(0, 2))).toEqual([]);
  });
  it('lists the town types with their counts', () => {
    expect(houseKinds(town)).toEqual([
      { kind: 'house', count: 3 },
      { kind: 'inn', count: 1 },
    ]);
  });
});

describe('house group eligibility and mixed values', () => {
  it('explains the houses left out and keeps protected ones for protection only', () => {
    const a = house(0, building(0)),
      inn = house(1, building(10, { kind: 'inn' })),
      copy = house(2, building(20), 'c1'),
      orphan: GroupHouse = { index: 3, building: building(30), target: undefined },
      guarded = house(4, building(40));
    const mods: BuildingEdit[] = [{ type: 'building', op: 'protect', ...guarded.target!.edit, patch: {} }];
    const roof = groupEligibility([a, inn, copy, orphan, guarded], mods, { kind: 'house' });
    expect(roof.eligible).toEqual([a]);
    expect(exclusionCounts(roof.excluded)).toEqual([
      { reason: 'filtered', count: 1 },
      { reason: 'copy', count: 1 },
      { reason: 'no-source', count: 1 },
      { reason: 'protected', count: 1 },
    ]);
    expect(groupEligibility([a, guarded], mods, { forProtection: true }).eligible).toEqual([a, guarded]);
  });
  it('reports one roof or mixed values, reading native overrides and retained edits', () => {
    const native = house(0, building(0, { nativeRequestId: 'r1', nativeId: 'n1' }));
    const plain = house(1, building(10, { roof: 'hip' }));
    const s = settings({ 'main/r1': { overrides: { roof: 'RF-HIP' } } });
    expect(groupRoofValue(s, [], 'main', [native, plain]).value).toBe('hip');
    const edited: BuildingEdit[] = [{ type: 'building', ...plain.target!.edit, patch: { roof: 'flat' } }];
    const mixed = groupRoofValue(s, edited, 'main', [native, plain]);
    expect(mixed.value).toBe('mixed');
    expect(mixed.counts.get('hip')).toBe(1);
    expect(mixed.counts.get('flat')).toBe(1);
    expect(groupRoofShape('RF-PYRAMID')).toBe('pyramidal');
    expect(groupRoofShape('tiled-hip')).toBe('hip');
  });
});

describe('group roof plan', () => {
  it('changes only the roof of ten houses, keeping culture, overrides and other patched properties', () => {
    const natives = Array.from({ length: 5 }, (_, i) => house(i, building(i * 10, { nativeRequestId: `r${i}`, nativeId: `n${i}` })));
    const plains = Array.from({ length: 5 }, (_, i) => house(5 + i, building(50 + i * 10)));
    const before = settings({ 'main/r0': { culture: 'khmer', seed: 'x', overrides: { floors: 3 } }, 'main/other': { culture: 'maya' } });
    const kept: BuildingEdit = { type: 'building', ...plains[0].target!.edit, patch: { storeys: 4, material: 'brick' } };
    const moved: BuildingEdit = { type: 'building', op: 'transform', ...plains[1].target!.edit, patch: {}, transform: { dx: 1, dy: 0, angle: 0 } };
    const mods = [kept, moved];
    const snapshot = JSON.stringify({ before, mods });
    const plan = planGroupRoof(before, mods, 'main', [...natives, ...plains], 'dome');
    expect(JSON.stringify({ before, mods })).toBe(snapshot);
    expect(plan).toMatchObject({ native: 5, legacy: 5, unchanged: 0 });
    const own = plan.settings.urban!.buildings as Record<string, { culture?: string; seed?: string; overrides?: Record<string, unknown> }>;
    expect(own['main/r0']).toEqual({ culture: 'khmer', seed: 'x', overrides: { floors: 3, roof: 'RF-DOME' } });
    expect(own['main/r4'].overrides).toEqual({ roof: 'RF-DOME' });
    expect(own['main/other']).toEqual({ culture: 'maya' });
    const patches = plan.mods.filter((m): m is BuildingEdit => (m as BuildingEdit).type === 'building' && ((m as BuildingEdit).op ?? 'patch') === 'patch');
    expect(patches).toHaveLength(5);
    expect(patches[0].patch).toEqual({ storeys: 4, material: 'brick', roof: 'dome' });
    expect(plan.mods).toContain(moved);
    // Applying it again changes nothing.
    const again = planGroupRoof(plan.settings, plan.mods, 'main', [...natives, ...plains], 'dome');
    expect(again).toMatchObject({ native: 0, legacy: 0, unchanged: 10 });
  });
  it('protects and unprotects a group in one change, leaving copies and other edits', () => {
    const a = house(0, building(0)),
      b = house(1, building(10)),
      copy = house(2, building(20), 'c1');
    const other: BuildingEdit = { type: 'building', ...a.target!.edit, patch: { storeys: 2 } };
    const on = planGroupProtection([other], [a, b, copy], true);
    expect(on.changed).toBe(2);
    expect(on.mods.filter(m => (m as BuildingEdit).op === 'protect')).toHaveLength(2);
    expect(on.mods).toContain(other);
    expect(planGroupProtection(on.mods, [a, b], true).changed).toBe(0);
    const off = planGroupProtection(on.mods, [a, b, copy], false);
    expect(off).toEqual({ mods: [other], changed: 2 });
  });
});
