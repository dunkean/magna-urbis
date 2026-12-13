import { describe, expect, it } from 'vitest';
import {
  affectedFootprint,
  applyGroupPatch,
  areasInRegion,
  deleteAreas,
  deletedAreas,
  groupEligibility,
  groupValues,
  parseGroupInput,
  pendingFields,
  rectangleRing,
  restoreArea,
  shapeProblems,
} from '../src/v2/subdivisionGroup';
import { runSettingsTransaction } from '../src/v2/subdivisionEdits';
import { cutCrossings } from '../src/v2/contourGeometry';
import type { V2Settings } from '../src/v2/contracts';

const rect = (x0: number, y0: number, x1: number, y1: number) => ({
  outer: [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ],
  holes: [],
});
const settings = (): V2Settings =>
  ({
    options: { seed: 'group' },
    urban: {
      backend: 'rust',
      local: {
        town: {
          parcels: {
            overrides: {
              parcels: { a: { role: 'workshop', culture: 'roman' }, b: { role: 'dwelling', culture: 'roman', households: 2 }, c: { deleted: 'merge', role: 'inn' } },
              blocks: { 'block:1': { density: 0.5 }, 'block:2': { parts: [rect(0, 0, 5, 5), rect(5, 0, 10, 5)], deletedParts: [1] } },
            },
          },
        },
        other: { parcels: { overrides: { parcels: { a: { role: 'temple' } } } } },
      },
    },
  }) as unknown as V2Settings;

describe('subdivision group edits', () => {
  it('picks areas whose centre lies in a rectangle or lasso, in layer order', () => {
    const items = [
      { id: 'a', shape: rect(0, 0, 10, 10) },
      { id: 'b', shape: rect(20, 0, 30, 10) },
      { id: 'c', shape: rect(40, 0, 50, 10) },
      { id: 'gone', shape: { outer: [], holes: [] } },
    ];
    expect(areasInRegion(items, rectangleRing({ x: 27, y: 12 }, { x: -1, y: -1 })).map(i => i.id)).toEqual(['a', 'b']);
    const lasso = [
      { x: 0, y: -5 },
      { x: 50, y: -5 },
      { x: 50, y: 15 },
      { x: 30, y: 2 },
      { x: 0, y: 15 },
    ];
    // The notch of the lasso leaves out b, which a rectangle over the same span would take.
    expect(areasInRegion(items, lasso).map(i => i.id)).toEqual(['a', 'c']);
    expect(areasInRegion(items, [])).toEqual([]);
  });

  it('shows mixed values and changes only the edited field on eligible, filtered areas', () => {
    const s = settings();
    const values = Object.fromEntries(groupValues(s, 'town', 'parcel', ['a', 'b']).map(v => [v.field, v]));
    expect(values.role.mixed).toBe(true);
    expect(values.culture).toMatchObject({ mixed: false, value: 'roman' });
    expect(values.households.values).toEqual([undefined, 2]);

    const eligibility = groupEligibility(s, 'town', 'parcel', ['a', 'b', 'c'], id => id !== 'b');
    expect(eligibility.eligible).toEqual(['a']);
    expect(eligibility.excluded).toEqual([
      { id: 'b', reason: 'Outside the type filter.' },
      { id: 'c', reason: 'Deleted area: restore it first.' },
    ]);

    const written = applyGroupPatch(s, 'town', 'parcel', ['a', 'b', 'c'], { culture: 'medina', households: null });
    expect(written).toEqual(['a', 'b']);
    const parcels = s.urban!.local!.town.parcels!.overrides!.parcels!;
    // Roles stay mixed, the deleted lot is untouched, another town keeps its edit.
    expect(parcels.a).toEqual({ role: 'workshop', culture: 'medina' });
    expect(parcels.b).toEqual({ role: 'dwelling', culture: 'medina' });
    expect(parcels.c).toEqual({ deleted: 'merge', role: 'inn' });
    expect(s.urban!.local!.other.parcels!.overrides!.parcels!.a).toEqual({ role: 'temple' });
    expect(() => applyGroupPatch(s, 'town', 'parcel', ['a'], { shape: 'x' })).toThrow();
  });

  it('refuses property edits on split pieces of blocks and parses form inputs', () => {
    const s = settings();
    expect(groupEligibility(s, 'town', 'block', ['block:1', 'block:2/1']).excluded.map(x => x.id)).toEqual(['block:2/1']);
    expect(applyGroupPatch(s, 'town', 'block', ['block:1', 'block:2/1'], { density: 0.8 })).toEqual(['block:1']);
    expect(s.urban!.local!.town.parcels!.overrides!.blocks!['block:1']).toEqual({ density: 0.8 });
    expect(parseGroupInput('density', ' 0.7 ')).toBe(0.7);
    expect(parseGroupInput('role', '')).toBeUndefined();
    expect(parseGroupInput('role', '-')).toBeNull();
    expect(() => parseGroupInput('households', 'many')).toThrow();
  });

  it('deletes and restores areas and split pieces, keeping their other settings', () => {
    const s = settings();
    expect(deletedAreas(s, 'town')).toEqual([
      { kind: 'block', id: 'block:2', part: 1 },
      { kind: 'parcel', id: 'c' },
    ]);
    expect(deleteAreas(s, 'town', 'parcel', ['a', 'c'], 'garden')).toEqual(['a']);
    expect(s.urban!.local!.town.parcels!.overrides!.parcels!.a).toEqual({ role: 'workshop', culture: 'roman', deleted: 'garden' });
    expect(restoreArea(s, 'town', { kind: 'parcel', id: 'a' })).toBe(true);
    expect(s.urban!.local!.town.parcels!.overrides!.parcels!.a).toEqual({ role: 'workshop', culture: 'roman' });
    expect(restoreArea(s, 'town', { kind: 'block', id: 'block:2', part: 1 })).toBe(true);
    expect(s.urban!.local!.town.parcels!.overrides!.blocks!['block:2'].deletedParts).toBeUndefined();
    expect(restoreArea(s, 'town', { kind: 'block', id: 'block:2', part: 1 })).toBe(false);
    expect(restoreArea(s, 'town', { kind: 'parcel', id: 'missing' })).toBe(false);
  });

  it('lists pending fields and the affected footprint', () => {
    expect(pendingFields({ role: 'inn', culture: 'roman' }, { role: 'temple', culture: 'roman', density: 1 })).toEqual(['density', 'role']);
    expect(pendingFields(undefined, undefined)).toEqual([]);
    const f = affectedFootprint([rect(0, 0, 10, 10), rect(10, 0, 20, 5)], 3, 4);
    expect(f).toMatchObject({ areas: 2, area: 150, lots: 3, buildings: 4, box: { minX: 0, minY: 0, maxX: 20, maxY: 10 } });
  });

  it('validates outlines against size, parent and siblings', () => {
    const parent = rect(0, 0, 100, 100);
    expect(shapeProblems(rect(0, 0, 10, 10), { parent, siblings: [{ id: 'n', shape: rect(10, 0, 20, 10) }] })).toEqual([]);
    expect(shapeProblems(rect(0, 0, 1, 1))).toEqual(['The area is too small.']);
    expect(shapeProblems(rect(90, 0, 110, 10), { parent })).toEqual(['The outline leaves its parent area.']);
    expect(shapeProblems(rect(0, 0, 15, 10), { siblings: [{ id: 'n', shape: rect(10, 0, 20, 10) }] })).toEqual(['Overlaps n.']);
    expect(shapeProblems({ outer: [{ x: 0, y: 0 }], holes: [] })).toEqual(['Invalid outline.']);
  });

  it('reports the buildings a split cut traverses', () => {
    const buildings = [rect(2, 2, 4, 4).outer, rect(8, 2, 9, 4).outer, rect(4.5, -1, 5.5, 11).outer];
    expect(cutCrossings({ x: 3, y: 0 }, { x: 3, y: 10 }, buildings)).toEqual([0]);
    expect(cutCrossings({ x: 0, y: 5 }, { x: 10, y: 5 }, buildings)).toEqual([2]);
  });

  it('keeps a failed group edit out of the project', async () => {
    let current = settings();
    const committed = current;
    const host = { get: () => current, set: (s: V2Settings) => (current = s) };
    const next = structuredClone(current);
    applyGroupPatch(next, 'town', 'parcel', ['a', 'b'], { role: 'inn' });
    expect(await runSettingsTransaction(host, next, async () => false)).toBe(false);
    expect(current).toBe(committed);
    expect(current.urban!.local!.town.parcels!.overrides!.parcels!.a.role).toBe('workshop');
  });
});
