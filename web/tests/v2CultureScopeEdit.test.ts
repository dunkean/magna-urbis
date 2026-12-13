import { describe, expect, it } from 'vitest';
import { defaultLayoutConfig, defaultParcelConfig, type LayoutConfig, type ParcelConfig } from '../../rust/bridge/urbanConfig';
import { geometryConfigs, localArchitectureSettings, type HouseEditConfig } from '../../rust/bridge/urbanHouseEdits';
import { defaultSettings } from '../src/v2/settings';
import type { V2Settings } from '../src/v2/contracts';
import { cultureScopeEdit, cultureScopeRun, cultureScopeTargets } from '../src/v2/cultureScopeEdit';
import { cultureScopeDescendants, mergeCultureScopeChildren, type CultureScopeTown } from '../src/v2/cultureScopeChildren';

const NEW = 'japanese';
/** Town A with edits at every level, and town B (a sibling outside every scope). */
function project(): V2Settings {
  const settings = defaultSettings();
  settings.local = { A: { culture: 'european-organic' }, B: { culture: 'european-organic' } };
  settings.urban = {
    backend: 'native',
    local: {
      A: {
        layout: { overrides: { quarters: { q1: { culture: 'roman-core', density: 1.4 }, q2: { culture: 'persian', density: 0.8 } } } },
        parcels: {
          overrides: {
            blocks: { b1: { culture: 'roman-core', operator: 'culture', houseConfig: { pack: 'P-ROMAN', overrides: { roof: 'RF-HIP', floors: 2 } } }, b2: { culture: 'persian' } },
            parcels: { p1: { culture: 'roman-core', function: 'shop', houseConfig: { pack: 'P-ROMAN' } }, p2: { culture: 'persian', function: 'house' } },
          },
        },
        houses: { houses: { zones: { core: { styles: [{ culture: 'maya', weight: 1 }], spread: 'lot' } } } },
      },
      B: { layout: { overrides: { quarters: { q1: { culture: 'khmer' } } } } },
    },
    buildings: {
      'A/r1': { culture: 'roman-core', pack: 'P-ROMAN', recipe: 'R1', seed: 's1', overrides: { roof: 'RF-HIP', floors: 3 } },
      'A/r2': { culture: 'persian', seed: 's2' },
      'B/r9': { culture: 'khmer', pack: 'P-KHMER' },
    },
  } as never;
  return settings;
}
const configs = (settings: V2Settings, key = 'A'): { layout: LayoutConfig; parcels: ParcelConfig } => {
  const local = settings.urban!.local![key]!;
  return { layout: { ...defaultLayoutConfig(), overrides: local.layout?.overrides } as LayoutConfig, parcels: { ...defaultParcelConfig(), overrides: local.parcels?.overrides } as ParcelConfig };
};
const buildingsOf = (settings: V2Settings, key: string): Record<string, HouseEditConfig> =>
  Object.fromEntries(
    Object.entries(settings.urban?.buildings ?? {})
      .filter(([id]) => id.startsWith(`${key}/`))
      .map(([id, edit]) => [id.slice(key.length + 1), edit as HouseEditConfig]),
  );
const profile = (settings: V2Settings, key = 'A') => {
  const { layout, parcels } = configs(settings, key);
  return localArchitectureSettings((settings.urban!.local![key]!.houses ?? {}) as never, layout, parcels, buildingsOf(settings, key)).houses!;
};
const cultures = (mixes: Record<string, { styles: { culture: string }[] }> | undefined): string[] => Object.values(mixes ?? {}).flatMap(m => m.styles.map(s => s.culture));
const plan = (settings: V2Settings, key = 'A') => {
  const { layout, parcels } = configs(settings, key);
  return geometryConfigs(layout, parcels);
};

describe('culture change of a scope: architecture only', () => {
  it('restyles every house of a town and keeps its plan, cadastre, uses and the other towns', () => {
    const before = project();
    const after = cultureScopeEdit(before, { kind: 'settlement', key: 'A' }, NEW, 'architecture');
    // The project passed in is never edited.
    expect(before).toEqual(project());
    // Plan and cadastre inputs (what the street, block and parcel stages read) are identical.
    expect(plan(after)).toEqual(plan(before));
    expect(after.local).toEqual(before.local);
    // Uses are kept.
    expect(after.urban!.local!.A!.parcels!.overrides!.parcels!.p1.function).toBe('shop');
    expect(after.urban!.local!.A!.parcels!.overrides!.parcels!.p2.function).toBe('house');
    // Every architecture scope of town A resolves to the new culture; no old pack pin survives.
    const houses = profile(after);
    expect(houses.city!.styles).toEqual([{ culture: NEW, weight: 1 }]);
    expect(houses.zones).toBeUndefined();
    expect(new Set([...cultures(houses.quarters), ...cultures(houses.blocks), ...cultures(houses.parcels), ...cultures(houses.buildings)])).toEqual(new Set([NEW]));
    const r1 = after.urban!.buildings!['A/r1'] as Record<string, any>;
    expect(r1).toEqual({ seed: 's1', overrides: { floors: 3 } });
    expect(after.urban!.local!.A!.parcels!.overrides!.blocks!.b1.houseConfig).toEqual({ overrides: { floors: 2 } });
    // Town B and its buildings are untouched.
    expect(after.urban!.local!.B).toEqual(before.urban!.local!.B);
    expect(after.urban!.buildings!['B/r9']).toEqual(before.urban!.buildings!['B/r9']);
    expect(cultureScopeRun({ kind: 'settlement', key: 'A' }, 'architecture')).toEqual({ stage: 'buildings', local: true });
  });

  it('restyles a quarter and its descendants only, siblings keep their style', () => {
    const before = project();
    const after = cultureScopeEdit(before, { kind: 'quarter', key: 'A', id: 'q1' }, NEW, 'architecture', { blocks: ['b1'], parcels: ['p1'], requests: ['r1'] });
    expect(plan(after)).toEqual(plan(before));
    const quarters = after.urban!.local!.A!.layout!.overrides!.quarters!;
    expect(quarters.q1).toMatchObject({ culture: 'roman-core', buildingCulture: NEW, density: 1.4 });
    expect(quarters.q2).toEqual(before.urban!.local!.A!.layout!.overrides!.quarters!.q2);
    const houses = profile(after);
    expect(houses.quarters!.q1.styles[0].culture).toBe(NEW);
    expect(houses.quarters!.q2.styles[0].culture).toBe('persian');
    expect(houses.blocks!.b1.styles[0].culture).toBe(NEW);
    expect(houses.blocks!.b2.styles[0].culture).toBe('persian');
    expect(houses.parcels!.p1).toBeUndefined();
    expect(houses.parcels!.p2.styles[0].culture).toBe('persian');
    expect(houses.buildings!.r1).toBeUndefined();
    expect(houses.buildings!.r2.styles[0].culture).toBe('persian');
  });

  it('keeps a block style out of the cadastre', () => {
    const before = project();
    const after = cultureScopeEdit(before, { kind: 'block', key: 'A', id: 'b2', quarter: 'q2' }, NEW, 'architecture', { parcels: ['p2'], requests: ['r2'] });
    expect(plan(after)).toEqual(plan(before));
    expect(after.urban!.local!.A!.parcels!.overrides!.blocks!.b2).toEqual({ culture: 'persian', buildingCulture: NEW });
    expect(profile(after).blocks!.b2.styles[0].culture).toBe(NEW);
    expect(after.urban!.local!.A!.parcels!.overrides!.parcels!.p2).toEqual({ function: 'house' });
  });

  it('restyles one building without touching its lot or neighbours', () => {
    const before = project();
    const after = cultureScopeEdit(before, { kind: 'building', key: 'A', id: 'r1', parcel: 'p1' }, NEW, 'architecture');
    expect(plan(after)).toEqual(plan(before));
    expect(after.urban!.buildings!['A/r1']).toEqual({ culture: NEW, seed: 's1', overrides: { floors: 3 } });
    expect(after.urban!.buildings!['A/r2']).toEqual(before.urban!.buildings!['A/r2']);
  });
});

/** A generated town: quarter q1 holds blocks 0 (b1) and 1 (b3); quarter q2 holds block 2 (b2). */
const town = (): CultureScopeTown => ({
  blockCount: 3,
  blockQuarter: i => [0, 0, 1][i],
  blockKey: i => ['b1', 'b3', 'b2'][i],
  quarterCount: 2,
  quarterKey: i => ['q1', 'q2'][i],
  parcels: [
    { nativeId: 'p1', block: 0 },
    { nativeId: 'p3', block: 1 },
    { nativeId: 'p2', block: 2 },
  ],
  sites: [
    { id: 'r1', parcel_id: 'p1' },
    { id: 'r2', parcel_id: 'p2' },
  ],
  buildings: [{ nativeParcelId: 'p3', nativeRequestId: 'r3' }],
});

describe('descendants of a parent target', () => {
  it('derives every block, lot and building below a quarter, a block, a parcel and the town', () => {
    expect(cultureScopeDescendants(town(), { kind: 'quarter', key: 'A', id: 'q1' })).toEqual({ blocks: ['b1', 'b3'], parcels: ['p1', 'p3'], requests: ['r1', 'r3'] });
    expect(cultureScopeDescendants(town(), { kind: 'block', key: 'A', id: 'b2', quarter: 'q2' })).toEqual({ blocks: ['b2'], parcels: ['p2'], requests: ['r2'] });
    expect(cultureScopeDescendants(town(), { kind: 'parcel', key: 'A', id: 'p3' })).toEqual({ blocks: [], parcels: ['p3'], requests: ['r3'] });
    expect(cultureScopeDescendants(town(), { kind: 'settlement', key: 'A' })!.requests).toEqual(['r1', 'r2', 'r3']);
    expect(cultureScopeDescendants(town(), { kind: 'building', key: 'A', id: 'r1' })).toBeUndefined();
    expect(cultureScopeDescendants(undefined, { kind: 'quarter', key: 'A', id: 'q1' })).toBeUndefined();
    expect(mergeCultureScopeChildren({ parcels: ['p1'], requests: ['r1'] }, { blocks: ['b1'], parcels: ['p1', 'p3'], requests: ['r3'] })).toEqual({ blocks: ['b1'], parcels: ['p1', 'p3'], requests: ['r1', 'r3'] });
    expect(mergeCultureScopeChildren(undefined, undefined)).toBeUndefined();
  });

  it('restyles the whole quarter chosen from one of its buildings, not just the open lot', () => {
    const before = project();
    const opened = { kind: 'building' as const, key: 'A', id: 'r1', parcel: 'p1', block: 'b1', quarter: 'q1' };
    const quarter = cultureScopeTargets(opened).find(t => t.kind === 'quarter')!;
    // What the house inspector knows (its own lot and request) joined with the derived descendants.
    const children = mergeCultureScopeChildren({ parcels: ['p1'], requests: ['r1'] }, cultureScopeDescendants(town(), quarter));
    // A saved mix pinned on a descendant lot and building would otherwise keep the old style.
    (before.urban!.local!.A as Record<string, any>).houses.houses.parcels = { p1: { styles: [{ culture: 'maya', weight: 1 }], spread: 'lot' }, p2: { styles: [{ culture: 'khmer', weight: 1 }], spread: 'lot' } };
    (before.urban!.local!.A as Record<string, any>).houses.houses.buildings = { r1: { styles: [{ culture: 'maya', weight: 1 }], spread: 'lot' } };
    const after = cultureScopeEdit(before, quarter, NEW, 'architecture', children);
    expect(plan(after)).toEqual(plan(before));
    const houses = profile(after);
    expect(houses.quarters!.q1.styles[0].culture).toBe(NEW);
    expect(houses.blocks!.b1.styles[0].culture).toBe(NEW);
    expect(houses.parcels!.p1).toBeUndefined();
    expect(houses.buildings!.r1).toBeUndefined();
    // Outside the quarter: untouched.
    expect(houses.parcels!.p2.styles[0].culture).toBe('persian');
    expect(houses.buildings!.r2.styles[0].culture).toBe('persian');
    expect(after.urban!.buildings!['A/r1']).toEqual({ seed: 's1', overrides: { floors: 3 } });
    expect(after.urban!.buildings!['A/r2']).toEqual(before.urban!.buildings!['A/r2']);
    expect(cultureScopeRun(quarter, 'architecture')).toEqual({ stage: 'buildings', local: true });
  });
});

describe('culture change of a scope: rebuild', () => {
  it('rebuilds a quarter with its culture and resets its descendants only', () => {
    const before = project();
    const after = cultureScopeEdit(before, { kind: 'quarter', key: 'A', id: 'q1' }, NEW, 'rebuild', { blocks: ['b1'], parcels: ['p1'], requests: ['r1'] });
    const local = after.urban!.local!.A!;
    expect(local.layout!.overrides!.quarters!.q1).toMatchObject({ culture: NEW, tissue: 'culture' });
    expect(local.parcels!.overrides!.blocks!.b1).toBeUndefined();
    expect(local.parcels!.overrides!.parcels!.p1).toBeUndefined();
    expect(after.urban!.buildings!['A/r1']).toBeUndefined();
    expect(local.parcels!.overrides!.blocks!.b2).toEqual(before.urban!.local!.A!.parcels!.overrides!.blocks!.b2);
    expect(after.urban!.buildings!['A/r2']).toEqual(before.urban!.buildings!['A/r2']);
    expect(after.urban!.local!.B).toEqual(before.urban!.local!.B);
    // A local buildings run: the rest of the town keeps its published stages and houses.
    expect(cultureScopeRun({ kind: 'quarter', key: 'A', id: 'q1' }, 'rebuild')).toEqual({ stage: 'buildings', local: true });
    expect(cultureScopeRun({ kind: 'block', key: 'A', id: 'b1' }, 'rebuild')).toEqual({ stage: 'buildings', local: true });
    expect(cultureScopeRun({ kind: 'parcel', key: 'A', id: 'p1' }, 'rebuild')).toEqual({ stage: 'buildings', local: true });
    expect(cultureScopeRun({ kind: 'settlement', key: 'A' }, 'rebuild')).toEqual({ local: false });
  });

  it('drops an old architecture-only style and saved mixes of a rebuilt block', () => {
    const before = project();
    (before.urban!.local!.A!.parcels!.overrides!.blocks!.b2 as Record<string, unknown>).buildingCulture = 'maya';
    (before.urban!.local!.A as Record<string, any>).houses.houses.blocks = { b2: { styles: [{ culture: 'maya', weight: 1 }], spread: 'lot' } };
    const after = cultureScopeEdit(before, { kind: 'block', key: 'A', id: 'b2', quarter: 'q2' }, NEW, 'rebuild', { parcels: ['p2'], requests: ['r2'] });
    expect(after.urban!.local!.A!.parcels!.overrides!.blocks!.b2).toMatchObject({ culture: NEW, operator: 'culture' });
    expect((after.urban!.local!.A!.parcels!.overrides!.blocks!.b2 as Record<string, unknown>).buildingCulture).toBeUndefined();
    expect(profile(after).blocks!.b2.styles[0].culture).toBe(NEW);
  });

  it('rebuilds a single house with a new seed', () => {
    const before = project();
    const after = cultureScopeEdit(before, { kind: 'building', key: 'A', id: 'r1', parcel: 'p1' }, NEW, 'rebuild');
    const r1 = after.urban!.buildings!['A/r1'] as Record<string, any>;
    expect(r1.culture).toBe(NEW);
    expect(r1.pack).toBeUndefined();
    expect(r1.recipe).toBeUndefined();
    expect(r1.seed).not.toBe('s1');
    expect(after.urban!.buildings!['A/r2']).toEqual(before.urban!.buildings!['A/r2']);
    expect(after.urban!.local!.A).toEqual(before.urban!.local!.A);
  });

  it('rebuilds a whole town with its culture and keeps the other towns', () => {
    const before = project();
    const after = cultureScopeEdit(before, { kind: 'settlement', key: 'A' }, NEW, 'rebuild');
    expect(after.local.A!.culture).toBe(NEW);
    expect(after.urban!.local!.A!.layout!.culture).toBe(NEW);
    expect(after.urban!.local!.A!.parcels).toBeUndefined();
    expect(Object.keys(after.urban!.buildings!).filter(id => id.startsWith('A/'))).toEqual([]);
    expect(after.urban!.local!.B).toEqual(before.urban!.local!.B);
    expect(after.urban!.buildings!['B/r9']).toEqual(before.urban!.buildings!['B/r9']);
  });

  it('refuses an empty culture and lists the parent scopes of a building', () => {
    expect(() => cultureScopeEdit(project(), { kind: 'settlement', key: 'A' }, '', 'architecture')).toThrow('Choose a culture first.');
    expect(cultureScopeTargets({ kind: 'building', key: 'A', id: 'r1', parcel: 'p1', block: 'b1', quarter: 'q1' }).map(s => s.kind)).toEqual(['building', 'parcel', 'block', 'quarter', 'settlement']);
  });
});
