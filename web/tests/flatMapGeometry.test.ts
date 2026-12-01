import { expect, it } from 'vitest';
import { minimalWaterPolygons } from '../src/render/flatMapGeometry';

const square = (x: number, y: number, size = 10) => [
  { x, y },
  { x: x + size, y },
  { x: x + size, y: y + size },
  { x, y: y + size },
];

it('retains sea and lake islands independently of ring winding', () => {
  const coast = square(0, 0, 100),
    island = square(20, 20, 60),
    pond = square(30, 30, 10),
    lake = square(200, 200, 30);
  const shapes = [...minimalWaterPolygons([island, lake, coast, pond])];
  expect(shapes).toHaveLength(3);
  expect(shapes.find(shape => shape.points === coast)?.holes).toEqual([island]);
  expect(shapes.find(shape => shape.points === pond)?.holes).toEqual([]);
});
