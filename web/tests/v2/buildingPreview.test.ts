import { expect, it, vi } from 'vitest';
import type { PlacementBatch, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import type { World } from '../../src/gen/types';
import { buildingOrbit } from '../../src/v2/buildingPreview';
import { BuildingPreviewDetails } from '../../src/v2/buildingPreviewDetail';
import { refreshedBuildingPick } from '../../src/v2/page/buildingWindow';

it('does not let an extreme zoom or a narrow aspect bring the camera inside the model', () => {
  for (const aspect of [0.2, 1, 4]) {
    const fitted = buildingOrbit(50, aspect, 1);
    const close = buildingOrbit(50, aspect, 0.35);
    expect(close.distance).toBeLessThan(fitted.distance);
    expect(close.near).toBeGreaterThan(0);
    expect(close.near).toBeLessThan(close.distance - 50);
    expect(close.far).toBeGreaterThan(close.distance + 50);
  }
  expect(buildingOrbit(50, 0.2, 1).distance).toBeGreaterThan(buildingOrbit(50, 1, 1).distance);
});

it('rebinds the selected building instead of reusing its index after a reload', () => {
  const first = { kind: 'house', nativeId: 'first', nativeRequestId: 'lot-1', poly: [{ x: 1, y: 1 }] };
  const neighbour = { kind: 'house', nativeId: 'neighbour', nativeRequestId: 'lot-2', poly: [{ x: 1, y: 1 }] };
  const revised = { ...first, height: 12, poly: [{ x: 4, y: 3 }] };
  const hit = { settlement: 'main', index: 0, building: first };
  const world = (buildings: (typeof first)[]) => ({ urban: { buildings } }) as unknown as World;
  expect(refreshedBuildingPick(world([neighbour, revised]), hit)).toEqual({ settlement: 'main', index: 1, building: revised });
  expect(refreshedBuildingPick(world([neighbour]), hit)).toBeUndefined();
  const replacement = { ...revised, nativeId: 'replacement' };
  expect(refreshedBuildingPick(world([neighbour, replacement]), hit)?.building).toBe(replacement);
  expect(refreshedBuildingPick(world([replacement, { ...replacement, nativeId: 'second-replacement' }]), hit)).toBeUndefined();
});

it('discards superseded details, serializes dispatch and caches only the exact retained revision', async () => {
  const a = { id: 'a' } as PlacedBuilding;
  const b = { id: 'b' } as PlacedBuilding;
  const revised = { ...a };
  const scene = { buildings: [a, b] } as PlacementBatch;
  const completed = (building: PlacedBuilding) => ({ building: { ...building }, geometryBytes: 128, vertices: 3, diagnostics: [] });
  let release!: () => void;
  const first = new Promise<void>(resolve => {
    release = resolve;
  });
  let calls = 0;
  const load = vi.fn(async (base: PlacedBuilding) => {
    if (++calls === 1) await first;
    return completed(base);
  });
  const details = new BuildingPreviewDetails(load);
  const aCancel = new AbortController();
  const bCancel = new AbortController();
  const active = new AbortController();
  const aCall = details.request(a, scene, undefined, aCancel.signal);
  const aAborted = expect(aCall).rejects.toHaveProperty('name', 'AbortError');
  aCancel.abort();
  const bCall = details.request(b, scene, undefined, bCancel.signal);
  const bAborted = expect(bCall).rejects.toHaveProperty('name', 'AbortError');
  bCancel.abort();
  const latest = details.request(a, scene, undefined, active.signal);
  expect(load).toHaveBeenCalledTimes(1);
  release();
  await Promise.all([aAborted, bAborted]);
  const result = await latest;
  expect(load.mock.calls.map(([base]) => base)).toEqual([a, a]);
  expect(await details.request(a, scene, undefined, active.signal)).toBe(result);
  expect(details.get(revised)).toBeUndefined();
  expect(details.get(a, { profile: 'local', server: 'http://localhost:8791' })).toBeUndefined();
});
