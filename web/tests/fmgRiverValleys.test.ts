import { expect, it } from 'vitest';
import { riverValleyGuides } from '../src/v2/externalCity/riverValleyGuides';
import { naturalizeImportedRiver } from '../src/v2/externalCity/importedRiver';
import type { RiverGuide } from '../../rust/bridge/waterNative';
import type { TerrainData } from '../../rust/bridge/terrain';

it('uses border bearings rather than copying coarse interior FMG corners', () => {
  const first: RiverGuide = {
    width: 30,
    points: [
      [0, 0.2],
      [0.12, 0.2],
      [0.12, 0.8],
      [0.9, 0.8],
      [1, 0.8],
    ],
  };
  const other: RiverGuide = {
    ...first,
    points: [
      [0, 0.2],
      [0.12, 0.2],
      [0.8, 0.1],
      [0.1, 0.9],
      [0.9, 0.8],
      [1, 0.8],
    ],
  };
  const a = riverValleyGuides([first], 4000)[0],
    b = riverValleyGuides([other], 4000)[0];
  expect(a.points).toEqual(b.points);
  expect(a.points[0]).toEqual(first.points[0]);
  expect(a.points.at(-1)).toEqual(first.points.at(-1));
  expect(a.points).not.toContainEqual([0.12, 0.8]);
  expect(a.points[1][0]).toBeGreaterThan(0);
  expect(Math.abs(a.points[1][1] - 0.2) / a.points[1][0]).toBeLessThan(0.2);
  const before = a.points.at(-2)!;
  expect(Math.abs(0.8 - before[1]) / (1 - before[0])).toBeLessThan(0.2);
});

it('passes smoothly alongside the burg on its source bank without inheriting the source angle', () => {
  const guide: RiverGuide = {
    width: 30,
    points: [
      [0, 0.2],
      [0.25, 0.2],
      [0.5, 0.58],
      [0.75, 0.8],
      [1, 0.8],
    ],
    anchors: [2],
    avoid: [{ point: [0.5, 0.5], radius: 40 }],
  };
  const curve = riverValleyGuides([guide], 4000)[0],
    at = curve.anchors![0];
  expect(Math.hypot(curve.points[at][0] - 0.5, curve.points[at][1] - 0.5)).toBeCloseTo(0.08, 12);
  const a = curve.points[at - 1],
    p = curve.points[at],
    b = curve.points[at + 1];
  const incoming = [p[0] - a[0], p[1] - a[1]],
    outgoing = [b[0] - p[0], b[1] - p[1]];
  expect((incoming[0] * outgoing[0] + incoming[1] * outgoing[1]) / (Math.hypot(...incoming) * Math.hypot(...outgoing))).toBeGreaterThan(0.98);
});

it('uses the real native meander engine while retaining banks, outlets, tributaries and seed determinism', async () => {
  const data = { width: 4000, resolution: 64, height: new Float32Array(64 * 64).fill(30) } as TerrainData;
  const trace = {
    width: 35,
    points: [
      [0, 0.65],
      [0.2, 0.65],
      [0.2, 0.2],
      [0.52, 0.2],
      [0.52, 0.6],
      [1, 0.6],
    ] as [number, number][],
    branches: [
      {
        width: 12,
        host: 0,
        points: [
          [0.8, 0],
          [0.8, 0.1],
          [0.52, 0.2],
        ] as [number, number][],
      },
    ],
  };
  const a = await naturalizeImportedRiver(data, trace, 'soft-fmg-valley');
  const b = await naturalizeImportedRiver(data, trace, 'soft-fmg-valley');
  expect(a).toEqual(b);
  expect(a.points[0]).toEqual(trace.points[0]);
  expect(a.points.at(-1)).toEqual(trace.points.at(-1));
  const bank = (points: [number, number][]) => {
    let best = { distance: Infinity, side: 0 };
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1],
        q = points[i],
        dx = q[0] - p[0],
        dy = q[1] - p[1];
      const t = Math.max(0, Math.min(1, ((0.5 - p[0]) * dx + (0.5 - p[1]) * dy) / (dx * dx + dy * dy || 1)));
      const distance = Math.hypot(p[0] + t * dx - 0.5, p[1] + t * dy - 0.5);
      if (distance < best.distance) best = { distance, side: Math.sign(dx * (0.5 - p[1]) - dy * (0.5 - p[0])) };
    }
    return best;
  };
  expect(bank(a.points).side).toBe(bank(trace.points).side);
  expect(bank(a.points).distance * data.width).toBeGreaterThan(50);
  expect(bank(a.points).distance * data.width).toBeLessThan(140);
  expect(a.branches![0].host).toBe(0);
  expect(a.branches![0].points[0]).toEqual(trace.branches[0].points[0]);
  expect(a.points).toContainEqual(a.branches![0].points.at(-1));
  expect(a.points.length).toBeGreaterThan(20);
  expect(a.points.flat().every(value => Number.isFinite(value) && value >= 0 && value <= 1)).toBe(true);
});
