import { expect, it } from 'vitest';
import type { SettlementRaster } from '../../../rust/bridge/settlements';
import type { Layout, Partition, Quay, UrbanAllocation, UrbanDemand } from '../../../rust/bridge/urban';
import { bbox } from '../../src/gen/core/geom';
import { withParcelQuays, withoutParcelQuays } from '../../src/v2/parcelQuays';
import type { RustTownSnapshot } from '../../src/v2/rustUrban';

function rectangle(x: number, y: number, right: number, bottom: number) {
  return {
    outer: [
      { x, y },
      { x: right, y },
      { x: right, y: bottom },
      { x, y: bottom },
    ],
    holes: [],
  };
}
function terrain(bank = 42, across = 100): SettlementRaster {
  const n = 100,
    water = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) water.fill(1, y * n + bank, y * n + across);
  return { width: 100, n, water, waterLevel: new Float32Array(n * n).fill(7) } as SettlementRaster;
}
function fixture(allocation: Partial<UrbanAllocation> = { role: 'commerce.warehouse' }) {
  const shape = rectangle(20, 20, 40, 38);
  const layout = { key: 'city', blocks: [{ shape }], streets: [], structure: { quays: [] } } as unknown as Layout;
  const partition = {
    key: 'city',
    config: { overrides: { blocks: { 0: { role: 'commerce.warehouse' } } } },
    parcels: [{ id: 'lot', shape, block: 0, use: 'plot' }],
    programme: { context: {}, demands: [], allocations: [{ parcelId: 'lot', demandId: 'd', ...allocation }] },
  } as unknown as Partition;
  return { layout, partition };
}

it.each([false, true])('serves the water-facing edge of a harbour block without a quay street (reversed: %s)', reverse => {
  const { layout, partition } = fixture();
  if (reverse) partition.parcels[0].shape.outer.reverse();
  const shown = withParcelQuays(layout, partition, terrain);
  const [quay, jetty] = shown.structure!.quays!;
  expect(shown.structure!.quays!.map(q => q.kind)).toEqual(['quay', 'jetty']);
  expect(bbox(quay.shape.outer)).toMatchObject({ minX: 40, maxX: 42 });
  expect(bbox(jetty.shape.outer)).toMatchObject({ minX: 42, maxX: 48 });
  expect(jetty.deck_z_m).toBe(8);
  expect(quay.parcelId).toBe('lot');
  expect(layout.structure!.quays).toEqual([]);
});

it('ignores a standalone warehouse unless the district or demand is port-specific', () => {
  const { layout, partition } = fixture();
  delete partition.config;
  expect(withParcelQuays(layout, partition, terrain)).toBe(layout);
  partition.programme!.demands.push({ id: 'd', site: 'quay' } as UrbanDemand);
  expect(withParcelQuays(layout, partition, terrain).structure!.quays).toHaveLength(2);
  partition.programme!.demands.length = 0;
  partition.programme!.allocations[0].districtRole = 'port';
  expect(withParcelQuays(layout, partition, terrain).structure!.quays).toHaveLength(2);
});

it('rejects inland lots, narrow streams, dry vector banks and streets between the lot and the shore', () => {
  const { layout, partition } = fixture();
  expect(withParcelQuays(layout, partition, () => terrain(60))).toBe(layout);
  expect(withParcelQuays(layout, partition, () => terrain(42, 47))).toBe(layout);
  expect(withParcelQuays(layout, partition, () => terrain(42, 50))).toBe(layout);
  const raster = terrain();
  raster.geometry = { land: [], water: [[rectangle(42, 0, 100, 100).outer, rectangle(42, 10, 70, 50).outer]] };
  expect(withParcelQuays(layout, partition, () => raster)).toBe(layout);
  layout.streets.push({
    role: 'street',
    rank: 1,
    path: [
      { x: 41, y: 10 },
      { x: 41, y: 50 },
    ],
    widths: [2, 2],
  });
  expect(withParcelQuays(layout, partition, terrain)).toBe(layout);
});

it('keeps seasonal river beds clear unless navigable access was declared', () => {
  const { layout, partition } = fixture();
  const raster = terrain();
  raster.region = { biome: 'desert' } as SettlementRaster['region'];
  raster.water = raster.water.map(v => (v ? 3 : 0));
  raster.riverWidth = new Float32Array(raster.water.length).fill(58);
  expect(withParcelQuays(layout, partition, () => raster)).toBe(layout);
  partition.programme!.context.navigableAccess = true;
  expect(withParcelQuays(layout, partition, () => raster).structure!.quays).toHaveLength(2);
});

it('keeps native quays and drops the derived pair before a change of use', () => {
  const { layout, partition } = fixture();
  const native: Quay = { kind: 'quay', material: 'stone', deck_z_m: 8, shape: rectangle(40, 20, 43, 38) };
  layout.structure!.quays!.push(native);
  expect(withParcelQuays(layout, partition, terrain)).toBe(layout);
  native.shape = rectangle(40, 50, 43, 68);
  const shown = withParcelQuays(layout, partition, terrain);
  const source = withoutParcelQuays({ layouts: [shown] } as RustTownSnapshot)!.layouts[0];
  expect(withParcelQuays(shown, partition, terrain)).toEqual(shown);
  partition.programme!.allocations[0].role = 'housing.house';
  expect(withParcelQuays(source, partition, terrain).structure!.quays).toEqual([native]);
  expect(withParcelQuays(shown, partition, terrain).structure!.quays).toEqual([native]);
  expect(shown.structure!.quays).toHaveLength(3);
});

it('removes the old pair when a projected lot is redrawn away from the bank', () => {
  const { layout, partition } = fixture();
  const shown = withParcelQuays(layout, partition, terrain);
  partition.parcels[0].shape = rectangle(20, 20, 28, 38);
  expect(withParcelQuays(shown, partition, terrain).structure!.quays).toEqual([]);
  expect(shown.structure!.quays).toHaveLength(2);
});

it('honours bare harbours and abandoned settlements', () => {
  const { layout, partition } = fixture();
  layout.config = { portType: 'bare' } as Layout['config'];
  expect(withParcelQuays(layout, partition, terrain)).toBe(layout);
  delete layout.config;
  partition.programme!.context.state = 'abandoned';
  expect(withParcelQuays(layout, partition, terrain)).toBe(layout);
});
