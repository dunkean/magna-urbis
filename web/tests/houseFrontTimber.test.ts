import { expect, it } from 'vitest';
import { facadeDoor, facadeQuad } from '../src/render/city3d/features';
import { LIT_WINDOW, OPENING, slots } from '../src/render/city3d/materials';
import { RoofBuilder } from '../src/render/city3d/roofGeometry';
import { baseVolume } from '../src/render/city3d/volume';
import { craftedArchitecture } from '../src/render/craftedArchitecture';
import { frontTimber } from '../src/render/houseFrontPaint';
import type { BuildingTriangle, OverviewVolume } from '../src/render/urbanBuildingGeometry';

const a = { x: 0, y: 0 },
  b = { x: 10, y: 0 };
const footprint = [{ outer: [a, b, { x: 10, y: 5 }, { x: 0, y: 5 }], holes: [] }];
const openings = [
  [1, 2.1, 10.02, 12.1],
  [7, 8, 10.9, 12.1],
  [2, 3, 13.7, 14.9],
  [7, 8, 13.7, 14.9],
];

function front(mode: ReturnType<typeof frontTimber>) {
  const id = Array.from({ length: 200 }, (_, i) => 'building-' + i).find(id => frontTimber(id) === mode)!;
  const roof = new RoofBuilder(),
    materials = slots('wood', 'tile');
  roof.gable(
    [
      { ...a, z: 15.6 },
      { ...b, z: 15.6 },
      { x: 4.5, y: 0, z: 18.6 },
    ],
    materials.coating,
    { x: 5, y: 2 },
  );
  for (const [i, [l, r, bottom, top]] of openings.entries()) (i ? facadeQuad : facadeDoor)(roof, a, b, 1, l, r, bottom, top, 0.04, i % 2 ? LIT_WINDOW : OPENING);
  const v: OverviewVolume = baseVolume(id + ':city3d:0:0', footprint, 10, 5.6, 3, materials, roof.mesh(), 'RF-GABLE', { footprint, z_min_m: 9, z_max_m: 10 });
  v.overview_roof_faces = [0, 1];
  const faces: BuildingTriangle[] = [];
  craftedArchitecture(v, 'european-organic', face => {
    if (/:(oak|gable-timber)@/.test(face.material ?? '') && face.points.every(p => p[1] < 0)) faces.push(face);
  });
  return faces;
}

it('keeps the plates, posts and braces away from an off-centre door and all windows', () => {
  expect(front(undefined)).toHaveLength(0);
  for (const mode of ['upper', 'full'] as const) {
    const faces = front(mode);
    expect(Math.min(...faces.flatMap(f => f.points.map(p => p[2])))).toBeCloseTo(mode === 'full' ? 10 : 12.8);
    for (const { points } of faces) for (const [l, r, bottom, top] of openings) expect(points.every(p => p[0] <= l + 1e-6) || points.every(p => p[0] >= r - 1e-6) || points.every(p => p[2] <= bottom + 1e-6) || points.every(p => p[2] >= top - 1e-6)).toBe(true);
  }
});

it('mirrors the crosses about the wall centre and the gable braces about the king post', () => {
  const faces = front('upper');
  for (const [kind, axis] of [
    ['oak', 5],
    ['gable-timber', 4.5],
  ] as const) {
    const braces = faces.filter(f => f.material?.includes(kind) && new Set(f.points.map(p => p[2])).size === 3);
    expect(braces.length).toBeGreaterThan(0);
    const points = braces.flatMap(f => f.points);
    for (const [x, , z] of points) expect(points.some(p => Math.abs(x + p[0] - 2 * axis) < 1e-6 && Math.abs(z - p[2]) < 1e-6)).toBe(true);
  }
});
