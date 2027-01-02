import { expect, it } from 'vitest';
import { shadowTilt } from '../src/render/world/treeShadows';

it('grows tree shadows with the tilt of the map, and keeps them whole for an eye on foot', () => {
  const target = new Float64Array(3),
    above = new Float64Array([0, 0, 100]);
  expect(shadowTilt({ eye: above, target, free: false })).toBe(0.15);
  expect(shadowTilt({ eye: new Float64Array([100, 0, 100]), target, free: false })).toBe(1);
  expect(shadowTilt({ eye: above, target, free: true })).toBe(1);
});
