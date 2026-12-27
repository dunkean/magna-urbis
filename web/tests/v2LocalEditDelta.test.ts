import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { UrbanLayer, World } from '../src/gen/types';
import type { PlacedBuilding } from '../../rust/bridge/urbanArchitecture';
import { decodeCitySiteVisuals, siteVisualsPackOf } from '../src/render/cityDisplayBuffers';
import { siteVisualScene } from '../src/ui/urbanSilhouettes';
import { internLocalEdit, packLocalEdit } from '../src/v2/localEditIntern';
import { localEditRegions } from '../src/v2/localEditRegion';
import { renameLocalTown, renameMap } from '../src/v2/mapNaming';
import { nativeCityRecords } from '../src/v2/nativeProducts';
import type { RustTownSnapshot } from '../src/v2/rustUrban';
import { defaultSettings } from '../src/v2/settings';
import { alignQuarterEdit, editTarget, mergeEditTarget, outlineChanged, retainedQuarterPlan, townEditState, withOwnDistricts } from '../src/v2/urbanEditMerge';
import { blockEditId, runtimeBlockEdits } from '../../rust/bridge/urbanBlockEdits';
import type { Layout } from '../../rust/bridge/urban';

const ring = (x: number, y = 100, w = 12) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + w },
  { x, y: y + w },
];
const house = (id: string, x: number): PlacedBuilding => ({ id, parcel_id: id, culture: { culture: 'roman-core' }, function: 'domestic', footprint: [{ outer: ring(x), holes: [] }], volumes: [] }) as unknown as PlacedBuilding;

function fixture() {
  const settings = defaultSettings();
  const terrain = { height: { w: 1, h: 1, cell: 1024, data: new Float32Array(1) }, seaFraction: 0, water: new Uint8Array(1), lakes: [], rivers: [] };
  const roads = [
    {
      path: [
        { x: 0, y: 30 },
        { x: 230, y: 120 },
      ],
      kind: 'major',
      width: 10,
    },
  ];
  const landuse = { areas: [], farmsteads: [], reserve: [] };
  const town = (key: string, x: number) => {
    const streets = [
      {
        role: 'radial',
        rank: 0,
        path: [
          { x, y: 100 },
          { x: x + 50, y: 100 },
        ],
        widths: [7, 7],
      },
    ];
    const quarters = [{ shape: { outer: ring(x, 100, 70), holes: [] }, phase: 0 }];
    const layout = { key, streets, quarters, blocks: [], warnings: [] };
    const scene = { buildings: [house(key + '-a', x), house(key + '-b', x + 15)], open_spaces: [], refusals: [] };
    const snapshot = { stage: 'buildings', layouts: [layout], scene } as unknown as RustTownSnapshot;
    const urban = { population: 20000, footprint: [quarters[0].shape.outer], quarters: quarters.map(q => ({ poly: q.shape, zone: 'core' })), streets, buildings: [], landmarks: [], squares: [] } as unknown as UrbanLayer;
    const settlement = { key, main: key === 'main', detail: key === 'main' ? 'main' : 'eager', population: 20000, culture: 'roman-core', center: { x, y: 105 }, urban };
    return { settlement, snapshot };
  };
  const main = town('main', 200),
    other = town('other', 700);
  const world = {
    seed: 'named-local-edit',
    options: { ...settings.options, culture: 'roman-core', biome: 'temperate' },
    mapSize: 1024,
    terrain,
    roads,
    landuse,
    stats: {},
    site: { center: main.settlement.center },
    urban: main.settlement.urban,
    settlements: [main.settlement, other.settlement],
    debug: { v2RustCities: { main: main.snapshot, other: other.snapshot } },
  } as unknown as World;
  settings.options = world.options;
  return { settings, world };
}

it.each(['main', 'other'])('names the changed objects of %s with full-run identities and retains every unrelated label', key => {
  const { settings, world } = fixture();
  settings.naming = { variations: { 'city:other': 2 }, labels: { free: { kind: 'free', anchor: { x: 10, y: 10 }, text: 'Free label' } } };
  const previous = renameMap(world, settings);
  const cities = nativeCityRecords(previous)!;
  const current = cities[key],
    unchanged = current.scene!.buildings[0],
    created = house(key + '-new', key === 'main' ? 240 : 750);
  const snapshot = { ...current, scene: { ...current.scene!, buildings: [unchanged, created] } };
  const next = { ...previous, debug: { ...previous.debug, v2RustCities: { ...cities, [key]: snapshot } } };
  // The engine projects the edited town anew: the same streets, without the marks of the naming.
  const place = next.settlements!.find(place => place.key === key)!,
    source = world.settlements!.find(place => place.key === key)!.urban!,
    urban = { ...structuredClone(source), streets: source.streets.map(({ ...street }) => (delete (street as { nameKey?: string }).nameKey, street)) };
  next.settlements = next.settlements!.map(other => (other === place ? { ...place, urban } : other));
  if (key === 'main') next.urban = urban;
  const local = renameLocalTown(previous, next, settings, key);
  const kept = (w: World) => (key === 'main' ? w.urban! : w.settlements!.find(place => place.key === key)!.urban!).streets;
  expect(kept(local)).toBe(kept(previous));
  const full = renameMap(next, settings);
  const labels = (w: World) => new Map(w.names!.entries.map(entry => [entry.id, entry]));
  const before = labels(previous),
    after = labels(local);
  for (const [id, entry] of before) if (id !== 'urban:' + key + ':building:' + key + '-b') expect(after.get(id)).toBe(entry);
  const newId = 'urban:' + key + ':building:' + created.id;
  expect(after.get(newId)).toEqual(labels(full).get(newId));
  expect(after.has('urban:' + key + ':building:' + key + '-b')).toBe(false);
  expect(local.roads).toBe(previous.roads);
  expect(local.landuse).toBe(previous.landuse);
  expect(local.terrain).toBe(previous.terrain);
  expect(local.settlements!.find(place => place.key !== key)).toBe(previous.settlements!.find(place => place.key !== key));
});

it('shows both ends of an automatic elite-role transfer after a quarter edit and its undo', () => {
  const makeTown = (elite: number) => {
    const quarters = [0, 1, 2].map(q => ({ shape: { outer: ring(100 * q), holes: [] } }));
    const blocks = quarters.map((quarter, q) => ({ shape: quarter.shape, kind: 'block', quarter: q }));
    const districts = quarters.map((_, q) => ({ id: q, quarters: [q], role: q === elite ? 'elite' : 'commoner' }));
    const parcels = blocks.map((b, i) => ({ id: 'lot-' + i, block: i, shape: b.shape }));
    const allocations = districts.map((d, i) => ({ parcelId: parcels[i].id, role: d.role }));
    const programme = { allocations, reservations: [], environment: [], demands: [], adjacency: [] };
    const sites = allocations.map(a => ({ id: a.parcelId, parcel_id: a.parcelId, programme: { role: a.role } }));
    const buildings = allocations.map((a, i) => ({ ...house(a.parcelId, i * 100), function: a.role }));
    return { layouts: [{ key: 'main', streets: [], blocks, quarters, structure: { districts } }], partitions: [{ key: 'main', parcels, programme }], sites, scene: { buildings, materials: [], refusals: [], open_spaces: [] } } as unknown as RustTownSnapshot;
  };
  const previous = makeTown(2),
    edited = makeTown(1);
  const before = townEditState('same', {}),
    after = townEditState('same', { quarters: { 1: { wealth: 0.9 } } });
  for (const [old, fresh, from, to] of [
    [previous, edited, before, after],
    [edited, previous, after, before],
  ] as const) {
    const target = editTarget(from, to, [old.layouts, fresh.layouts], [old.sites])!;
    expect([...target.blocks.get('main')!].sort()).toEqual([1, 2]);
    const { snapshot, lots } = mergeEditTarget(old, fresh, target);
    expect([...lots!].sort()).toEqual(['lot-1', 'lot-2']);
    expect(snapshot.partitions![0].programme!.allocations).toEqual(fresh.partitions![0].programme!.allocations);
    expect(snapshot.sites).toEqual(fresh.sites);
    expect(snapshot.scene!.buildings).toEqual(fresh.scene!.buildings);
    expect(snapshot.scene!.buildings[0]).toBe(old.scene!.buildings[0]);
  }
});

it('keeps a neighbouring house and its frontage when a quarter redraw changes block and street indices', () => {
  const quarters = [0, 1].map(q => ({ shape: { outer: ring(q * 200, 100, 100), holes: [] }, phase: 0 }));
  const block = (q: number, x: number) => ({ shape: { outer: ring(x), holes: [] }, quarter: q, kind: 'block', axis: { x: 1, y: 0 } });
  const street = (x: number) => ({ path: ring(x), widths: [3, 3, 3, 3], rank: 2, role: 'local' });
  const parcel = (id: string, block: number, street: number) => ({ id, block, access: { street }, contacts: [{ street }] });
  const old = {
    editState: townEditState('town', {}),
    layouts: [{ key: 'main', quarters, blocks: [block(0, 0), block(1, 200)], streets: [street(0), street(200)] }],
    partitions: [{ key: 'main', parcels: [parcel('redrawn', 0, 0), parcel('kept', 1, 1)] }],
    scene: { buildings: [house('redrawn', 0), house('kept', 200)], refusals: [], open_spaces: [] },
  } as unknown as RustTownSnapshot;
  const other = old.layouts[0].blocks[1],
    frontage = old.layouts[0].streets[1];
  const fresh = {
    layouts: [{ key: 'main', quarters, blocks: [block(0, 15), block(0, 50), structuredClone(other)], streets: [structuredClone(frontage), street(15)] }],
    partitions: [{ key: 'main', parcels: [parcel('a', 0, 1), parcel('b', 1, 1), parcel('outside-regenerated', 2, 0)] }],
    scene: { buildings: [house('a', 15), house('b', 50), house('outside-regenerated', 200)], refusals: [], open_spaces: [] },
  } as unknown as RustTownSnapshot;
  const overrides = { 0: { salt: 42 } };
  const plan = retainedQuarterPlan(old, old.editState!, overrides)!;
  expect(plan.keepStreets).toEqual([1]);
  const aligned = alignQuarterEdit(old, fresh, plan.quarters);
  const target = editTarget(aligned.baseline.editState, townEditState('town', { quarters: overrides }), [aligned.addressed, fresh.layouts], [])!;
  aligned.oldLots.forEach(id => target.parcels.add(id));
  const { snapshot } = mergeEditTarget(aligned.baseline, fresh, target, aligned.layouts);
  expect(snapshot.layouts[0].blocks[2]).toBe(other);
  expect(snapshot.layouts[0].streets[0]).toBe(frontage);
  expect(snapshot.partitions![0].parcels.find(p => p.id === 'kept')).toMatchObject(parcel('kept', 2, 0));
  expect(snapshot.scene!.buildings.find(b => b.id === 'kept')).toBe(old.scene!.buildings[1]);
  expect(snapshot.scene!.buildings.map(b => b.id).sort()).toEqual(['a', 'b', 'kept']);
  fresh.layouts[0].blocks[2].shape = block(1, 230).shape;
  expect(() => alignQuarterEdit(old, fresh, plan.quarters)).toThrow('moved a neighbouring block');
});

it('gives a quarter its new role and leaves the role of every other quarter', () => {
  const district = (id: number, quarters: number[], role: string) => ({ id, center: 0, phase: 0, tissue: 'core', quarters, role, wealth: role === 'market' ? 0.7 : 0.4, label: role });
  const block = (quarter: number) => ({ quarter, kind: 'block', shape: { outer: [], holes: [] } });
  const layout = (districts: unknown[]) => ({ key: 'main', quarters: [{}, {}, {}], blocks: [block(0), block(1), block(2)], streets: [], structure: { districts }, programme: { environment: [0, 1, 2].map(b => ({ block: b, district: 0 })) } }) as unknown as Layout;
  const old = layout([district(0, [0], 'market'), district(1, [1, 2], 'commoner')]);
  // The engine gives the market to quarter 1, takes it from quarter 0 and enriches quarter 2.
  const fresh = layout([district(0, [0, 2], 'elite'), district(1, [1], 'market')]);
  const kept = withOwnDistricts(old, fresh, [1]);
  const role = (q: number) => kept.structure!.districts.find(d => d.quarters.includes(q))!.role;
  expect([0, 1, 2].map(role)).toEqual(['market', 'market', 'commoner']);
  expect(kept.structure!.districts[0]).toBe(old.structure!.districts[0]);
  expect(kept.structure!.districts.map(d => d.id)).toEqual([0, 1, 2]);
  expect((kept.programme!.environment as { district?: number }[]).map(e => e.district)).toEqual([0, 2, 1]);
});

it('keeps the lots around a pulled quarter outline, except in the block it trims', () => {
  const quarters = (w: number) => [
    { shape: { outer: ring(0, 100, w), holes: [] }, phase: 0 },
    { shape: { outer: ring(200 + w - 100, 100, 100), holes: [] }, phase: 0 },
  ];
  const block = (q: number, x: number, w = 12) => ({ shape: { outer: ring(x, 100, w), holes: [] }, quarter: q, kind: 'block', axis: { x: 1, y: 0 } });
  const street = { path: ring(200), widths: [3, 3, 3, 3], rank: 2, role: 'local' };
  const parcel = (id: string, b: number) => ({ id, block: b, access: { street: 0 }, contacts: [{ street: 0 }] });
  const old = {
    editState: townEditState('town', {}),
    layouts: [{ key: 'main', quarters: quarters(100), blocks: [block(0, 0), block(1, 200), block(1, 240)], streets: [street] }],
    partitions: [{ key: 'main', parcels: [parcel('own', 0), parcel('trimmed', 1), parcel('kept', 2)] }],
    scene: { buildings: [house('own', 0), house('trimmed', 200), house('kept', 240)], refusals: [], open_spaces: [] },
  } as unknown as RustTownSnapshot;
  const fresh = {
    layouts: [{ key: 'main', quarters: quarters(104), blocks: [block(0, 0, 16), block(0, 30), block(1, 204, 8), block(1, 240)], streets: [structuredClone(street)] }],
    partitions: [{ key: 'main', parcels: [parcel('a', 0), parcel('b', 1), parcel('c', 2), parcel('recut', 3)] }],
    scene: { buildings: [house('a', 0), house('b', 30), house('c', 204), house('recut', 240)], refusals: [], open_spaces: [] },
  } as unknown as RustTownSnapshot;
  const overrides = { 0: { shape: quarters(104)[0].shape } },
    after = townEditState('town', { quarters: overrides });
  // An engine without retained outlines keeps the whole-town run.
  const plan = retainedQuarterPlan(old, old.editState!, overrides)!;
  expect(plan.quarters).toEqual([0]);
  expect(outlineChanged(old.editState!, after, plan.quarters)).toBe(true);
  const aligned = alignQuarterEdit(old, fresh, plan.quarters, true);
  expect(aligned.trimmed).toEqual([2]);
  const target = editTarget(aligned.baseline.editState, after, [aligned.addressed, fresh.layouts], [])!;
  aligned.oldLots.forEach(id => target.parcels.add(id));
  aligned.trimmed.forEach(b => target.blocks.get('main')!.add(b));
  const { snapshot } = mergeEditTarget(aligned.baseline, fresh, target, aligned.layouts);
  expect(snapshot.scene!.buildings.map(b => b.id).sort()).toEqual(['a', 'b', 'c', 'kept']);
  expect(snapshot.scene!.buildings.find(b => b.id === 'kept')).toBe(old.scene!.buildings[2]);
  expect(snapshot.partitions![0].parcels.map(p => p.id).sort()).toEqual(['a', 'b', 'c', 'kept']);
});

it('keeps a merged block and its lot when the neighbouring quarter is rerolled on the retained plan', () => {
  // Wave-3 block merge: block 1 grows over block 2, which is deleted. Both edits are saved under the
  // geometry ids of the input blocks; the reroll of quarter 0 renumbers every block of quarter 1.
  const quarters = [0, 1].map(q => ({ shape: { outer: ring(q * 200, 100, 100), holes: [] }, phase: 0 }));
  const block = (q: number, x: number, w = 12, kind = 'block') => ({ shape: { outer: ring(x, 100, w), holes: [] }, quarter: q, kind, axis: { x: 1, y: 0 } });
  const street = (x: number) => ({ path: ring(x), widths: [3, 3, 3, 3], rank: 2, role: 'local' });
  const parcel = (id: string, b: number, st: number) => ({ id, block: b, access: { street: st }, contacts: [{ street: st }] });
  const [a, b1, b2] = [block(0, 0), block(1, 200), block(1, 212)];
  const grown = block(1, 200, 24),
    deleted = { ...b2, kind: 'deleted' };
  const input = { key: 'main', quarters, blocks: [a, b1, b2], streets: [street(0), street(200)] } as unknown as Layout;
  const saved = { [blockEditId(input, b1.shape)]: { shape: grown.shape }, [blockEditId(input, b2.shape)]: { deleted: true } };
  const prepared = (blocks: unknown[], originals: { index: number; block: unknown }[]) => ({ blocks, edits: { count: blocks.length, signature: 'test', originals, origins: [] } });
  // Displayed town: the cadastre ran on the prepared blocks (merged block grown in place, neighbour kept as `deleted`).
  const oldRuntime = runtimeBlockEdits({ overrides: { blocks: saved } } as never, [input]).overrides!.blocks!;
  expect(Object.keys(oldRuntime).sort()).toEqual(['1', '2']);
  const oldPrepared = prepared(
    [a, grown, deleted],
    [
      { index: 1, block: b1 },
      { index: 2, block: b2 },
    ],
  );
  const old = {
    editState: townEditState('town', { blocks: oldRuntime }),
    layouts: [{ ...input, blocks: oldPrepared.blocks, config: { blockEdits: oldPrepared.edits } }],
    partitions: [{ key: 'main', prepared: oldPrepared, parcels: [parcel('rerolled', 0, 0), parcel('merged', 1, 1)] }],
    scene: { buildings: [house('rerolled', 0), house('merged', 200)], refusals: [], open_spaces: [] },
  } as unknown as RustTownSnapshot;
  const overrides = { 0: { salt: 7 } };
  const plan = retainedQuarterPlan(old, old.editState!, overrides)!;
  expect(plan.quarters).toEqual([0]);
  expect(plan.keepStreets).toEqual([1]);
  // The native splice returns the input blocks: two new blocks in quarter 0, then quarter 1 unchanged but renumbered.
  const freshInput = { ...input, blocks: [block(0, 10), block(0, 40), structuredClone(b1), structuredClone(b2)], streets: [structuredClone(input.streets[1]), street(15)] } as unknown as Layout;
  const freshRuntime = runtimeBlockEdits({ overrides: { blocks: saved } } as never, [freshInput]).overrides!.blocks!;
  expect(Object.keys(freshRuntime).sort()).toEqual(['2', '3']);
  const freshPrepared = prepared(
    [freshInput.blocks[0], freshInput.blocks[1], structuredClone(grown), { ...structuredClone(b2), kind: 'deleted' }],
    [
      { index: 2, block: freshInput.blocks[2] },
      { index: 3, block: freshInput.blocks[3] },
    ],
  );
  const fresh = {
    layouts: [{ ...freshInput, blocks: freshPrepared.blocks, config: { blockEdits: freshPrepared.edits } }],
    partitions: [{ key: 'main', prepared: freshPrepared, parcels: [parcel('x', 0, 1), parcel('y', 1, 1), parcel('merged-recut', 2, 0)] }],
    scene: { buildings: [house('x', 10), house('y', 40), house('merged-recut', 200)], refusals: [], open_spaces: [] },
  } as unknown as RustTownSnapshot;
  const after = townEditState('town', { quarters: overrides, blocks: freshRuntime });
  // Before the port, a structural block edit sent every neighbouring quarter reroll back to the whole new town.
  const plain = editTarget(old.editState, after, [old.layouts, fresh.layouts], []);
  expect(plain && mergeEditTarget(old, fresh, plain).reason).toMatch('structural block edits');
  const aligned = alignQuarterEdit(old, fresh, plan.quarters);
  expect(Object.keys(aligned.baseline.editState!.blocks).sort()).toEqual(['2', '3']);
  const target = editTarget(aligned.baseline.editState, after, [aligned.addressed, fresh.layouts], [])!;
  // Only the rerolled quarter is a target: the merge edits read the same once remapped.
  expect([...target.blocks.get('main')!].sort()).toEqual([0, 1]);
  aligned.oldLots.forEach(id => target.parcels.add(id));
  const merged = mergeEditTarget(aligned.baseline, fresh, target, aligned.layouts);
  expect(merged.reason).toBeUndefined();
  const layout = merged.snapshot.layouts[0];
  expect(layout.blocks[2]).toBe(grown);
  expect(layout.blocks[3]).toBe(deleted);
  expect(merged.snapshot.partitions![0].parcels.find(p => p.id === 'merged')).toMatchObject(parcel('merged', 2, 0));
  expect(merged.snapshot.scene!.buildings.find(b => b.id === 'merged')).toBe(old.scene!.buildings[1]);
  expect(merged.snapshot.scene!.buildings.map(b => b.id).sort()).toEqual(['merged', 'x', 'y']);
});

it('splices a local reply into page objects and transfers only the new records of a merged site array', () => {
  const { world } = fixture();
  const main = nativeCityRecords(world)!.main;
  const sites = [
    { id: 'one', parcel_id: 'one', offset: 0 },
    { id: 'obsolete', parcel_id: 'changed', offset: 1 },
    { id: 'three', parcel_id: 'three', offset: 2 },
  ] as RustTownSnapshot['sites'];
  main.sites = sites;
  const page = structuredClone(world);
  const held = nativeCityRecords(page)!;
  const changedSite = { id: 'new', parcel_id: 'changed', offset: 1, programme: { message: 'Fontaine Saint-Éloi' } } as unknown as NonNullable<RustTownSnapshot['sites']>[number];
  const fresh = { ...main, sites: [sites![0], changedSite, { ...changedSite, id: 'new-part', offset: 2 }, { ...sites![2], offset: 3 }] };
  const merged = mergeEditTarget(main, fresh, { blocks: new Map(), parcels: new Set(['changed']), reshaped: new Set() }).snapshot;
  const snapshot = { ...merged, scene: { ...main.scene!, buildings: [main.scene!.buildings[0], house('replacement', 235)] } };
  const next = { ...world, debug: { ...world.debug, v2RustCities: { ...nativeCityRecords(world), main: snapshot } }, stats: { stage: 'edited' } };
  const { delta, transfer } = packLocalEdit(world, next, 'main');
  expect(transfer).toHaveLength(1);
  const received = structuredClone(delta, { transfer });
  expect(transfer[0].byteLength).toBe(0);
  const restored = internLocalEdit(page, received);
  expect(restored).toEqual(next);
  expect(restored.terrain).toBe(page.terrain);
  expect(restored.settlements).toBe(page.settlements);
  expect(nativeCityRecords(restored)!.other).toBe(held.other);
  expect(nativeCityRecords(restored)!.main.scene!.buildings[0]).toBe(held.main.scene!.buildings[0]);
  expect(nativeCityRecords(restored)!.main.sites![3]).toBe(held.main.sites![2]);
  expect(localEditRegions({ ...page }, { ...restored })).toBe(received.rects);
  expect(received.rects).toEqual([{ x0: 191, y0: 76, x1: 271, y1: 136 }]);
});

it('keeps every body of the untouched houses when the edit removes a house', () => {
  const { world } = fixture();
  const urban = { ...world.urban!, buildings: ['a', 'a', 'gone', 'b', 'b', 'b', 'c'].map((nativeId, i) => ({ nativeId, poly: ring(200 + 20 * i) })) } as unknown as UrbanLayer;
  const place = (w: World, layer: UrbanLayer): World => ({ ...w, urban: layer, settlements: w.settlements!.map(town => (town.key === 'main' ? { ...town, urban: layer } : town)) });
  const previous = place(world, urban),
    page = structuredClone(previous),
    // The engine projects the town anew: equal records, other objects.
    next = place(world, { ...urban, buildings: structuredClone(urban.buildings.filter((_, i) => i !== 2)) });
  const sent = packLocalEdit(previous, next, 'main');
  const restored = internLocalEdit(page, structuredClone(sent.delta, { transfer: sent.transfer })).urban!.buildings;
  expect(restored).toEqual(next.urban!.buildings);
  expect(restored.every(building => page.urban!.buildings.includes(building))).toBe(true);
});

it('keeps the records without an id that a removal shifts, and one object for a plan held under two names', () => {
  const { world } = fixture();
  const street = (x: number) => ({ role: 'local', rank: 2, path: ring(x), widths: [3, 3, 3, 3] });
  const place = (from: World, xs: number[]): World => {
    const next = structuredClone(from),
      snapshot = nativeCityRecords(next)!.main as unknown as Record<string, unknown>;
    next.urban!.streets = xs.map(street) as unknown as UrbanLayer['streets'];
    snapshot.layouts = snapshot.compositionLayouts = [{ key: 'main', streets: xs.map(street), quarters: [], blocks: [], warnings: [] }];
    next.settlements!.find(town => town.key === 'main')!.urban = next.urban;
    return next;
  };
  const previous = place(world, [200, 230, 260, 290]),
    page = structuredClone(previous),
    sent = packLocalEdit(previous, place(world, [200, 260, 290]), 'main');
  const restored = internLocalEdit(page, structuredClone(sent.delta, { transfer: sent.transfer }));
  expect(restored.urban!.streets.map(s => page.urban!.streets.indexOf(s))).toEqual([0, 2, 3]);
  const plan = nativeCityRecords(restored)!.main as unknown as Record<string, { streets: unknown[] }[]>;
  expect(plan.layouts[0].streets).toEqual([200, 260, 290].map(street));
  expect(plan.compositionLayouts[0]).toBe(plan.layouts[0]);
});

it('transfers a fresh native site buffer and projects its unedited silhouettes on the page', () => {
  const { world } = fixture();
  const old = nativeCityRecords(world)!;
  const bytes = readFileSync(new URL('./fixtures/site-visuals-v2.bin', import.meta.url));
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const sites = decodeCitySiteVisuals(buffer) as unknown as NonNullable<RustTownSnapshot['sites']>;
  const snapshot = { ...old.main, sites, scene: siteVisualScene(sites) };
  const next = { ...world, debug: { ...world.debug, v2RustCities: { ...old, main: snapshot } } };
  const sent = packLocalEdit(world, next, 'main');
  expect(sent.transfer.map(item => item.byteLength)).toEqual([buffer.byteLength]);
  expect(sent.delta.sceneFromSites).toBe(true);
  const restored = internLocalEdit(structuredClone(world), structuredClone(sent.delta, { transfer: sent.transfer }));
  const result = nativeCityRecords(restored)!.main;
  expect(result.sites).toEqual(sites);
  expect(siteVisualsPackOf(result.sites!)).toBeDefined();
  expect(result.scene).toEqual(snapshot.scene);
  expect(buffer.byteLength).toBe(bytes.byteLength);
});

it('keeps unaffected site projections across successive packed replies', () => {
  const bytes = readFileSync(new URL('./fixtures/site-visuals-v2.bin', import.meta.url));
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const read = () => decodeCitySiteVisuals(buffer.slice(0)) as NonNullable<RustTownSnapshot['sites']>;
  const { world } = fixture();
  const cities = nativeCityRecords(world)!;
  const sites = read(),
    scene = siteVisualScene(sites);
  const main = { ...cities.main, sites, scene };
  world.debug = { ...world.debug, v2RustCities: { ...cities, main } };
  const fresh = read(),
    nextScene = siteVisualScene(fresh);
  const next = { ...world, debug: { ...world.debug, v2RustCities: { ...cities, main: { ...main, sites: fresh, scene: nextScene } } } };
  const sent = packLocalEdit(world, next, 'main');
  const result = internLocalEdit(world, structuredClone(sent.delta, { transfer: sent.transfer }));
  expect(nativeCityRecords(result)!.main.scene!.buildings[0]).toBe(scene.buildings[0]);
  expect(localEditRegions(world, result)).toEqual([]);
});
