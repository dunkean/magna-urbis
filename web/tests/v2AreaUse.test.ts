import { describe, expect, it } from 'vitest';
import type { World } from '../src/gen/types';
import type { V2Settings } from '../src/v2/contracts';
import { AREA_USES, areaRings, areaUseOf, palaceRole, settingsWithAreaUse, unbuiltQuarter, type AreaRef } from '../src/v2/areaUse';
import { defaultSettings } from '../src/v2/settings';
import { entitiesAt } from '../src/v2/entityPick';
import { blockEditKey } from '../../rust/bridge/urbanBlockEdits';
import { quarterEditKey } from '../../rust/bridge/urbanQuarterEdits';

const box = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
const shape = (x: number, y: number, w: number, h: number) => ({ outer: box(x, y, w, h), holes: [] });
/** A built quarter of three blocks, and an unused one: no outline, two blocks left in reserve. */
function town() {
  const layout = {
    key: 'main',
    culture: 'european-organic',
    config: { overrides: {} },
    quarters: [{ shape: shape(0, 0, 200, 100) }, { shape: { outer: [], holes: [] } }],
    blocks: [
      { quarter: 0, kind: 'block', shape: shape(0, 0, 60, 60) },
      { quarter: 0, kind: 'block', shape: shape(70, 0, 100, 80) },
      { quarter: 0, kind: 'place', shape: shape(180, 0, 20, 20) },
      { quarter: 1, kind: 'reserve', shape: shape(300, 0, 50, 50) },
      { quarter: 1, kind: 'reserve', shape: shape(360, 0, 40, 40) },
    ],
    streets: [],
    warnings: [],
  };
  const urban = {
    buildings: [],
    parcels: [],
    walls: [],
    streets: [],
    quays: [],
    footprint: [box(0, 0, 200, 100)],
    footprintH: [shape(0, 0, 200, 100)],
    quarters: layout.quarters.map(q => ({ poly: q.shape })),
    blocks: layout.blocks.map(b => b.shape.outer),
    blockInfo: layout.blocks.map(b => ({ quarter: b.quarter })),
  };
  const height = { cell: 10, w: 100, h: 100 };
  const world = {
    mapSize: 1000,
    urban,
    settlements: [{ key: 'main', main: true, index: 0, center: { x: 100, y: 50 }, radius: 60, urban }],
    terrain: { rivers: [], lakes: [], water: new Uint8Array(10000), height },
    roads: [],
    debug: { v2RustCities: { main: { layouts: [layout], partitions: [{ parcels: [] }] } } },
  } as unknown as World;
  const area = (kind: 'quarter' | 'block', index: number): AreaRef => ({ town: 'main', kind, index, id: (kind === 'quarter' ? quarterEditKey(layout as never, index) : blockEditKey(layout as never, index))! });
  return { world, layout, area };
}
const overrides = (settings: V2Settings) => ({ quarters: settings.urban?.local?.main?.layout?.overrides?.quarters ?? {}, blocks: settings.urban?.local?.main?.parcels?.overrides?.blocks ?? {} });

describe('what an area becomes', () => {
  it('reads back every use it writes, on a quarter, a block and an unbuilt quarter', () => {
    const { world, area } = town();
    for (const ref of [area('quarter', 0), area('block', 1), area('quarter', 1), area('block', 3)])
      for (const { id } of AREA_USES) {
        const next = settingsWithAreaUse(defaultSettings(), world, ref, id)!;
        const shown = areaUseOf(next, world, ref);
        expect(shown, `${ref.kind} ${ref.index} ${id}`).toBe(id);
      }
  });
  it('gives the palace to the largest block alone and goes back to automatic without a trace', () => {
    const { world, area } = town(),
      palace = settingsWithAreaUse(defaultSettings(), world, area('quarter', 0), 'palace')!;
    expect(Object.keys(overrides(palace).blocks)).toEqual([area('block', 1).id]);
    expect(overrides(palace).quarters).toEqual({});
    expect(overrides(settingsWithAreaUse(palace, world, area('quarter', 0), 'automatic')!)).toEqual({ quarters: {}, blocks: {} });
  });
  it('gives an unbuilt block its own outline, so that the engine cuts it into lots', () => {
    const { world, layout, area } = town(),
      built = overrides(settingsWithAreaUse(defaultSettings(), world, area('quarter', 1), 'housing')!).blocks;
    expect(built[area('block', 3).id]?.shape?.outer).toEqual(layout.blocks[3].shape.outer);
    expect(Object.keys(built)).toHaveLength(2);
  });
});

describe('unbuilt areas', () => {
  it('can be picked: the block, then its quarter outlined by its blocks', () => {
    const { world, layout } = town();
    expect(unbuiltQuarter(layout as never, 1)).toBe(true);
    expect(areaRings(layout as never, 'quarter', 1)).toHaveLength(2);
    const picked = entitiesAt(world, { x: 320, y: 20 }, 1);
    expect(picked.map(e => e.kind)).toEqual(['block', 'quarter', 'settlement']);
    expect(picked[1].rings).toHaveLength(2);
  });
});

it('gives a palace of several storeys the ground it needs, and a lone keep only where nothing larger fits', () => {
  expect(palaceRole('european-organic', 3555)).toBe('elite.palace');
  expect(palaceRole('european-organic', 300)).toBe('elite.manor');
});
