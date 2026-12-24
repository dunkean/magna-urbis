import { describe, expect, it } from 'vitest';
import { extentCapabilityIssue, extentEditedSettings, extentHeights, extentRevision, extentUndoState, planExtentEdit, preflightExtentEdit, previewExtentEdit, type ExtentUndo } from '../../src/v2/mapExtentEdit';
import { defaultSettings } from '../../src/v2/settings';
import { validateSettings } from '../../src/v2/project';
import type { World } from '../../src/gen/types';

const n = 64,
  cell = 20;
const data = Float32Array.from({ length: n * n }, (_, i) => (i % n) * 3 - Math.floor(i / n));
const heights = { n, cell, data };
const world = (extra: Partial<World> = {}) =>
  ({
    terrain: {
      height: { w: n, h: n, cell, data },
      rivers: [
        {
          path: [
            { x: 100, y: 100 },
            { x: 1200, y: 100 },
          ],
          width: [1, 1],
        },
      ],
    },
    roads: [
      {
        path: [
          { x: 10, y: 10 },
          { x: 20, y: 20 },
        ],
        kind: 'minor',
        width: 4,
      },
    ],
    settlements: [{ center: { x: 1200, y: 1200 }, name: 'Far' }],
    stats: {},
    ...extra,
  }) as unknown as World;

describe('map crop (E34)', () => {
  it('crops whole cells and keeps the interior exactly', () => {
    const plan = planExtentEdit(heights, { ratio: 0.5, anchor: 'nw' });
    expect(plan.targetCells).toBe(32);
    expect(plan.width).toBe(640);
    expect(plan.offset).toEqual({ x: 0, y: 0 });
    const se = planExtentEdit(heights, { ratio: 0.5, anchor: 'se' });
    expect(se.offset).toEqual({ x: -640, y: -640 });
    const out = extentHeights(heights, se);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) expect(out[y * 32 + x]).toBe(data[(y + 32) * n + x + 32]);
  });

  it.each([
    ['center', 1, 1],
    ['n', 1, 0],
    ['s', 1, 2],
    ['e', 2, 1],
    ['w', 0, 1],
    ['ne', 2, 0],
    ['nw', 0, 0],
    ['se', 2, 2],
    ['sw', 0, 2],
  ] as const)('uses the %s anchor', (anchor, horizontal, vertical) => {
    const crop = planExtentEdit(heights, { ratio: 0.5, anchor });
    expect(crop.kept).toEqual({ x: horizontal * 16, y: vertical * 16, size: 32 });
  });

  it('rejects unsafe formats', () => {
    expect(() => planExtentEdit(heights, { ratio: 0.3, anchor: 'center' })).toThrow();
    expect(() => planExtentEdit(heights, { ratio: 0.5, anchor: 'up' as never })).toThrow();
    expect(() => planExtentEdit(heights, { ratio: 2 as never, anchor: 'center' })).toThrow();
  });

  it('translates recipe coordinates and drops what a crop removes', () => {
    const settings = defaultSettings();
    settings.pins = [
      { x: 700, y: 700, text: 'kept' },
      { x: 10, y: 10, text: 'lost' },
    ];
    settings.naming = { labels: { 'free:1': { text: 'Here', kind: 'free', anchor: { x: 1000, y: 900 } }, 'river:3': { text: 'River' } } } as never;
    const plan = planExtentEdit(heights, { ratio: 0.5, anchor: 'se' });
    const next = extentEditedSettings(settings, plan, extentHeights(heights, plan), 'Cropped map');
    expect(next.pins).toEqual([{ x: 60, y: 60, text: 'kept' }]);
    expect(next.naming?.labels?.['free:1'].anchor).toEqual({ x: 360, y: 260 });
    expect(next.naming?.labels?.['river:3']).toBeUndefined();
    expect(next.extent).toBe(640);
    expect(next.terrain?.sketch?.resolution).toBe(32);
    expect(settings.pins).toHaveLength(2); // input untouched (undo snapshot stays valid)
    expect(() => validateSettings(next)).not.toThrow();
    expect(extentCapabilityIssue(plan)).toBeUndefined();
  });

  it('previews cut objects and blocks unsupported data', () => {
    const plan = planExtentEdit(heights, { ratio: 0.5, anchor: 'nw' });
    const preview = previewExtentEdit(world(), defaultSettings(), plan);
    expect(preview.settlementsLost).toEqual(['Far']);
    expect(preview.riversCut).toBe(1);
    expect(preview.roadsCut).toBe(0);
    expect(preflightExtentEdit(world(), defaultSettings(), [])).toEqual([]);
    expect(preflightExtentEdit(undefined, defaultSettings(), [])).toHaveLength(1);
    expect(preflightExtentEdit(world(), defaultSettings(), [{}])).toHaveLength(1);
    const roads = defaultSettings();
    roads.roadOverrides = { routes: { a: [] } };
    expect(preflightExtentEdit(world(), roads, [])).toHaveLength(1);
  });

  it('blocks hand edits a regenerated map cannot keep', () => {
    const blocked = (edit: (s: ReturnType<typeof defaultSettings>) => void, w = world()) => {
      const s = defaultSettings();
      edit(s);
      return preflightExtentEdit(w, s, []);
    };
    expect(blocked(s => ((s as { standaloneBuildings?: unknown[] }).standaloneBuildings = [{ id: 1 }]))).toHaveLength(1);
    expect(blocked(s => (s.urban = { local: { main: { layout: {} } } }))).toHaveLength(1);
    expect(blocked(s => (s.urban = { buildings: { 'main/1': {} as never } }))).toHaveLength(1);
    expect(blocked(s => (s.local = { 'place:2': {} }))).toHaveLength(1);
    expect(blocked(s => (s.terrain = { zones: {} as never }))).toHaveLength(1);
    const edited = world({ terrain: { height: { w: n, h: n, cell, data }, rivers: [], v2NativeTerrain: { caveMask: [], water: { manualRiverEdits: { deletedSources: [3], drawn: [] } } } } as never });
    expect(blocked(() => undefined, edited)).toHaveLength(1);
  });

  it('checks the planned raster against the engine input', () => {
    const plan = planExtentEdit(heights, { ratio: 0.5, anchor: 'nw' });
    const classic = defaultSettings();
    classic.runtime!.backend = 'typescript';
    expect(extentCapabilityIssue(plan, classic)).toBeDefined();
    expect(extentCapabilityIssue(plan, defaultSettings())).toBeUndefined();
    const bad = Float32Array.from(extentHeights(heights, plan));
    bad[0] = 20000;
    expect(() => extentEditedSettings(defaultSettings(), plan, bad, 'Cropped map')).toThrow();
  });

  it('binds the undo to the revision the edit produced', () => {
    const plan = planExtentEdit(heights, { ratio: 0.5, anchor: 'nw' });
    const before = defaultSettings();
    const after = extentEditedSettings(before, plan, extentHeights(heights, plan), 'Cropped map');
    const undo: ExtentUndo = { settings: before, mods: [], label: 'crop' };
    expect(extentUndoState(undo, after, [])).toBe('other'); // rebuild still running
    undo.after = extentRevision(after, []);
    expect(extentUndoState(undo, structuredClone(after), [])).toBe('same');
    const pinned = structuredClone(after);
    pinned.pins = [{ x: 1, y: 1 }];
    expect(extentUndoState(undo, pinned, [])).toBe('changed');
    expect(extentUndoState(undo, after, [{}])).toBe('changed');
    expect(extentUndoState(undo, defaultSettings(), [])).toBe('other');
    const other = planExtentEdit(heights, { ratio: 0.5, anchor: 'se' });
    expect(extentUndoState(undo, extentEditedSettings(before, other, extentHeights(heights, other), 'Cropped map'), [])).toBe('other');
  });
});
