import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Vec2, World } from '../../src/gen/types';
import { blockEditId } from '../../../rust/bridge/urbanBlockEdits';
import { inspectUrbanLabel, urbanLabelAddress } from '../../src/v2/urbanLabelInspector';
import { subdivisionLabelIds, subdivisionNameEntry } from '../../src/v2/subdivisionLabel';
import type { PageActions } from '../../src/v2/page/contract';

it('opens the same geometric inspector from a moved search result for every urban edit level', () => {
  const square = (x: number) => ({
    outer: [
      { x, y: 0 },
      { x: x + 10, y: 0 },
      { x: x + 10, y: 10 },
      { x, y: 10 },
    ],
    holes: [],
  });
  const shapes = [square(0), square(40)];
  const town = 'south:bank';
  const layout = { key: 'layout:1', blocks: shapes.map(shape => ({ kind: 'block', shape })) };
  const urban = { buildings: shapes.map((s, i) => ({ poly: s.outer, nativeId: `house:${i}` })), blocks: shapes.map(s => s.outer), quarters: shapes.map((poly, i) => ({ poly, nativeId: `q${i}` })), parcels: shapes.map((s, i) => ({ poly: s.outer, nativeId: `lot:${i}` })) };
  const block = blockEditId(layout, shapes[1]);
  const ids = ['urban:south%3Abank:building:house%3A1', 'urban:south%3Abank:parcel:lots%3A1:lot%3A1', `free:entity:south%3Abank:block:${encodeURIComponent(block)}`, 'urban:south%3Abank:quarter:layout%3A1:1'];
  const world = {
    settlements: [{ key: 'main' }, { key: town, urban }],
    names: { entries: ids.map(id => ({ id, anchor: { x: 1, y: 1 } })) },
    debug: { v2RustCities: { [town]: { layouts: [layout], partitions: [{ key: 'lots:1', parcels: shapes.map(shape => ({ shape })) }] } } },
  } as unknown as World;
  const opened: unknown[] = [],
    centres: Vec2[] = [];
  const inspectors: Pick<PageActions, 'showBuilding' | 'inspectSubdivision'> = {
    showBuilding(hit) {
      opened.push(['building', hit.settlement, hit.index, hit.building]);
    },
    inspectSubdivision(kind, point, town, id) {
      opened.push([kind, town, id, point]);
      return true;
    },
  };
  for (const id of ids) {
    const address = urbanLabelAddress(id);
    assert.ok(address);
    assert.ok(inspectUrbanLabel(world, address, inspectors, p => centres.push(p)));
  }
  const centre = { x: 45, y: 5 };
  assert.deepEqual(opened, [
    ['building', town, 1, urban.buildings[1]],
    ['parcel', town, 'lot:1', centre],
    ['block', town, undefined, centre],
    ['quarter', town, 'q1', centre],
  ]);
  assert.deepEqual(
    centres,
    ids.map(() => centre),
  );
  assert.equal(
    inspectUrbanLabel(world, urbanLabelAddress('urban:south%3Abank:quarter:replaced:1')!, inspectors, () => {}),
    false,
  );
  assert.equal(urbanLabelAddress('free:ordinary-label'), undefined);
  const classic = urbanLabelAddress('classic:south%3Abank:parcel:0')!;
  assert.ok(inspectUrbanLabel(world, classic, inspectors, () => {}));
  assert.deepEqual(opened.at(-1), ['parcel', town, 'lot:0', { x: 5, y: 5 }]);
});

it('reads a named parcel or block by its exact identity even when another name occupies its original position', () => {
  const shape = {
    outer: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    ],
    holes: [],
  };
  const layout = { key: 'layout', blocks: [{ shape }] };
  const block = { id: `free:entity:main:block:${encodeURIComponent(blockEditId(layout, shape))}`, text: 'North Block', anchor: { x: 100, y: 100 } };
  const parcel = { id: 'urban:main:parcel:lots:lot%3A7', text: 'North Lot', anchor: block.anchor };
  const world = { names: { entries: [{ id: 'neighbour', kind: 'square', anchor: { x: 2, y: 2 } }, block, parcel] }, debug: { v2RustCities: { main: { layouts: [layout], partitions: [{ key: 'lots', parcels: [{ id: 'lot:7' }] }] } } } } as unknown as World;
  assert.equal(subdivisionNameEntry(world, 'main', 'block', 0), block);
  assert.equal(subdivisionNameEntry(world, 'main', 'parcel', 0), parcel);
  assert.equal(subdivisionNameEntry(world, 'other', 'parcel', 0), undefined);
  // A block has no generated candidate: it is named by a label attached to it. Quarters and parcels use their candidate.
  assert.deepEqual(subdivisionLabelIds(world, 'main', 'block', 0), { candidate: undefined, attached: block.id });
  assert.equal(subdivisionLabelIds({ settlements: [{ key: 'hill', main: true }] } as unknown as World, 'hill', 'quarter', 2).candidate, 'classic:quarter:2');
});
