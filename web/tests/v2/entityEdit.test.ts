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

  it('opens the road tool on the exact graph piece of a picked town street', () => {
    vi.stubGlobal('document', { querySelector: () => null });
    const p = (x: number, y: number) => ({ x, y });
    const street = [p(0, 50), p(50, 50), p(100, 50), p(150, 50), p(200, 50)];
    const owned = (id: string, part: string) => ({ key: 'main', layout: 'main', id, part, original: null, role: 'street', rank: 2, access: false });
    // The displayed street, already split by the editable graph at the crossing street (road 0).
    const world = {
      mapSize: 300,
      settlements: [],
      urban: { streets: [{ path: street, width: 4 }] },
      roads: [
        { kind: 'minor', width: 4, path: [p(100, 0), p(100, 50), p(100, 100)], urban: owned('cross', '00000') },
        { kind: 'minor', width: 4, path: street.slice(0, 3), urban: owned('long', '00001:00000') },
        { kind: 'minor', width: 4, path: street.slice(2), urban: owned('long', '00001:00001') },
      ],
      debug: {},
    } as unknown as World;
    const view: View = { cx: 0, cy: 0, scale: 2, pitch: 0, yaw: 0 };
    const roads = vi.fn(() => true),
      toast = vi.fn();
    const state = { world, chain: { family: () => 'map', selectFamily: vi.fn() }, client: { viewer: { getView: () => view, setView: vi.fn() } }, roadEditor: { start: roads } } as unknown as PageState;
    const editors = entityEditors(state, { toast } as unknown as PageActions);
    expect(entityEditor('street')).toBe('street');
    // A click on the junction selects the street's own piece, at a point the crossing street does not tie.
    expect(editors.street({ kind: 'street', town: 'main', index: 0, rings: [], point: p(100, 50) })).toBe(true);
    expect(roads).toHaveBeenLastCalledWith('roads', p(75, 50), { graphIndex: 1 });
    expect(editors.street({ kind: 'street', town: 'main', index: 0, rings: [], point: p(160, 51) })).toBe(true);
    expect(roads).toHaveBeenLastCalledWith('roads', p(160, 50), { graphIndex: 2 });
    // A street missing from the graph says so instead of editing a neighbour.
    expect(editors.street({ kind: 'street', town: 'main', index: 4, rings: [], point: p(160, 51) })).toBe(false);
    expect(toast).toHaveBeenCalledOnce();
    expect(roads).toHaveBeenCalledTimes(2);
  });
});
