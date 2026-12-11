import { afterEach, describe, expect, it, vi } from 'vitest';
import type { View } from '../../src/render/view';
import type { World } from '../../src/gen/types';
import { entitiesAt, type Entity, type EntityKind } from '../../src/v2/entityPick';
import { entityNameEntry } from '../../src/v2/entityFacts';
import type { PageActions, PageState } from '../../src/v2/page/contract';
import { entityEditor, entityEditors } from '../../src/v2/page/entitySheet';

afterEach(() => vi.unstubAllGlobals());

describe('Entity sheet Edit', () => {
  it('picks a parcel with the shared tool and respects its courtyard hole', () => {
    const box = (lo: number, hi: number) => [
      { x: lo, y: lo },
      { x: hi, y: lo },
      { x: hi, y: hi },
      { x: lo, y: hi },
    ];
    const block = box(15, 100),
      parcel = box(20, 65),
      hole = box(35, 50);
    const world = {
      mapSize: 120,
      settlements: [{ key: 'main', main: true, index: 0, center: { x: 50, y: 50 }, radius: 90 }],
      terrain: { rivers: [], lakes: [], water: new Uint8Array(36), height: { w: 6, h: 6, cell: 20 } },
      urban: { buildings: [], streets: [], parcels: [{ poly: parcel }], blocks: [block], blockInfo: [{ quarter: 0 }], quarters: [{ poly: { outer: block, holes: [] } }], footprint: [block] },
      debug: { v2RustCities: { main: { layouts: [], partitions: [{ parcels: [{ shape: { outer: parcel, holes: [hole] } }] }] } } },
    } as unknown as World;
    const point = { x: 25, y: 25 };
    const picked = entitiesAt(world, point, 2);
    expect(picked.map(entity => entity.kind)).toEqual(['parcel', 'block', 'quarter', 'settlement']);
    expect(picked[0].rings).toEqual([parcel, hole]);
    expect(entitiesAt(world, { x: 40, y: 40 }, 2).map(entity => entity.kind)).toEqual(['block', 'quarter', 'settlement']);
    const inspectSubdivision = vi.fn(() => true);
    const editors = entityEditors({} as PageState, { inspectSubdivision } as unknown as PageActions);
    expect(entityEditor('parcel')).toBe('subdivision');
    expect(editors.subdivision(picked[0])).toBe(true);
    expect(inspectSubdivision).toHaveBeenCalledWith('parcel', point, 'main');
  });

  it('resolves the clicked road name by feature key where two roads overlap', () => {
    const point = { x: 10, y: 3 };
    const world = {
      roads: [{ nameKey: 'road:north' }, { nameKey: 'road:south' }],
      names: {
        entries: [
          { id: 'north', kind: 'road', entityKey: 'road:north', anchor: point, path: [point, { x: 20, y: 3 }] },
          { id: 'south', kind: 'road', entityKey: 'road:south', anchor: point, path: [point, { x: 20, y: 3 }] },
        ],
      },
    } as unknown as World;
    expect(entityNameEntry(world, { kind: 'road', index: 1, point, rings: [] })?.id).toBe('south');
  });

  it('opens the road tool, the river tool and the editor of the picked enclosure', () => {
    vi.stubGlobal('document', { querySelector: () => null });
    const view: View = { cx: 0, cy: 0, scale: 2, pitch: 0.6, yaw: 0 };
    const setView = vi.fn((next: View) => Object.assign(view, next));
    const roads = vi.fn(() => true),
      rivers = vi.fn(() => true),
      editWall = vi.fn(() => true);
    let family = 'cities';
    const selectFamily = vi.fn((next: string) => {
      family = next;
    });
    const state = { chain: { family: () => family, selectFamily }, client: { viewer: { getView: () => view, setView } }, roadEditor: { start: roads }, riverEditor: { start: rivers } } as unknown as PageState;
    const editors = entityEditors(state, { editWall } as unknown as PageActions);
    const point = { x: 40, y: 60 };
    const run = (kind: EntityKind, town?: string): boolean => {
      const editor = entityEditor(kind);
      expect(editor, kind).toBeDefined();
      return editors[editor!]({ kind, index: 3, rings: [], point, ...(town ? { town } : {}) } as Entity);
    };

    expect(run('road')).toBe(true);
    // The road tool selects the picked road itself, in the Edit tab, even where another road crosses it.
    expect(roads).toHaveBeenCalledWith('roads', point, 3);
    expect(selectFamily).toHaveBeenCalledWith('map');
    // The map editors need the top view: a tilted camera comes down over the road, once.
    expect(setView).toHaveBeenCalledOnce();
    expect(view).toMatchObject({ cx: 40, cy: 60, scale: 2, pitch: 0, yaw: 0 });
    expect(run('river')).toBe(true);
    expect(rivers).toHaveBeenCalledWith('rivers', point, 3);
    expect(setView).toHaveBeenCalledOnce();
    expect(run('wall', 'town-1')).toBe(true);
    expect(editWall).toHaveBeenCalledWith('town-1', 3);
    // No editor, no Edit button.
    expect(entityEditor('lake')).toBeUndefined();
  });
});
