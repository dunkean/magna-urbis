import { expect, it } from 'vitest';
import { fitRiverLandings } from '../../src/v2/riverLandings';
import type { Quay } from '../../../rust/bridge/urban';

const item = (kind: string, y: number, x = 0, length = 7.5, width = 2.5): Quay => ({
  kind,
  material: 'timber',
  deck_z_m: 5,
  shape: {
    outer: [
      { x, y },
      { x: x + length, y },
      { x: x + length, y: y + width },
      { x, y: y + width },
    ],
    holes: [],
  },
});
const stage = [item('landing', 1.1), item('post', 0.8, 0.5, 0.5, 0.5), item('post', 0.8, 6.5, 0.5, 0.5), item('boat-ashore', 4)];
const spring = (x: number, y: number) => Math.abs(y + 0.5) - 0.5;

it('spans the exposed spring bank without moving the path end or boat', () => {
  const fitted = fitRiverLandings(stage, spring);
  expect(fitted[0].shape.outer.slice(2)).toEqual(stage[0].shape.outer.slice(2));
  for (const p of fitted[0].shape.outer.slice(0, 2)) expect(spring(p.x, p.y)).toBeLessThan(0);
  for (const post of fitted.slice(1, 3)) expect(post.shape.outer[0].y).toBeCloseTo(-0.45);
  expect(fitted[3]).toBe(stage[3]);
  expect(stage[0].shape.outer[0].y).toBe(1.1);
  expect(fitRiverLandings(fitted, spring)).toBe(fitted);
});

it('leaves wet stages, distant streams, quays and moored boats alone', () => {
  for (const clearance of [() => -1, () => 6, (x: number) => x - 6, () => 1]) expect(fitRiverLandings(stage, clearance)).toBe(stage);
  for (const works of [
    [item('quay', 1.1), ...stage.slice(1)],
    [...stage.slice(0, 3), item('boat', -2)],
  ])
    expect(fitRiverLandings(works, spring)).toBe(works);
});
