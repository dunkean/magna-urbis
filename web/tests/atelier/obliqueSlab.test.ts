import { expect, it } from 'vitest';
import { clip, shape, size } from '../../src/v2/atelier/planFootprint';
import { has } from '../../src/v2/atelier/geometry';

it('cuts the courthouse floor around its inclined flight without changing the saved room', () => {
  // civic.courthouse / global-high-rise / 3251. The tower sits inside the courtyard.
  const ring = (points: number[][]) => points.map(([x, y]) => ({ x, y }));
  const room = shape(
    ring([
      [-2.9, -2.42],
      [-2.05, -4.47],
      [-1.379540346907073, -4.7479954659165795],
      [0.676078942433029, 0.20967458484484205],
      [0, 0.49],
      [-2.05, -0.36],
    ]),
  );
  const tower = shape(
    ring([
      [-2.9, -2.42],
      [-2.05, -4.47],
      [0, -5.32],
      [2.05, -4.47],
      [2.9, -2.42],
      [2.05, -0.36],
      [0, 0.49],
      [-2.05, -0.36],
    ]),
  );
  const opening = ring([
    [-1.3504986996670332, -2.3151222432599203],
    [-1.0249359303716652, -1.529941446724033],
    [-1.5699437773789282, -1.3039625833307775],
    [-1.8955065466742962, -2.089143379866665],
  ]);
  tower.holes.push(opening);
  const court = shape(
    ring([
      [-12.1, -16.1],
      [12.1, -16.1],
      [12.1, 11.27],
      [-12.1, 11.27],
    ]),
  );
  court.holes.push(
    ring([
      [3.63, -6.045],
      [3.63, 1.215],
      [-3.63, 1.215],
      [-3.63, -6.045],
    ]),
    ring([
      [1.5, -11.392500000000002],
      [1.5, -10.4525],
      [-1.5, -10.4525],
      [-1.5, -11.392500000000002],
    ]),
  );
  const saved = structuredClone(room);
  const floor = clip([room], [court, tower], 'intersection');
  expect(floor).toHaveLength(1);
  expect(size(floor)).toBeCloseTo(size([room]) - size([shape(opening)]), 5);
  expect(has(floor[0], { x: -1.46, y: -1.81 })).toBe(false);
  expect(room).toEqual(saved);
});
