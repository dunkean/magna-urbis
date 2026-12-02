import { expect, it } from 'vitest';
import { resolveStyle } from '../src/render/style/resolve';
import { presetComposition } from '../src/render/composition';
import { houseShadowLight } from '../src/render/city/houseShadows';
import { terrainLights } from '../src/render/terrainLighting';

const look = (style: 'satellite' | 'parchment') => resolveStyle({ style: 'parchment', composition: presetComposition(style) }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d');

it('casts the Satellite house shadows away from the scene sun, longer as the sun gets lower, and nowhere else', () => {
  const satellite = look('satellite');
  const light = houseShadowLight(satellite);
  expect(light).toBeDefined();
  const [x, y, z] = terrainLights(satellite.ground.lighting).primary;
  // Opposite to the horizontal light vector, a unit direction, and the cotangent of the sun's height as length.
  expect(light!.direction[0] * x + light!.direction[1] * y).toBeLessThan(0);
  expect(Math.hypot(...light!.direction)).toBeCloseTo(1, 6);
  expect(light!.lengthPerMetre).toBeCloseTo(Math.hypot(x, y) / z, 6);
  const low = houseShadowLight({ ...satellite, ground: { ...satellite.ground, lighting: { ...satellite.ground.lighting, elevation: 20 } } })!;
  const high = houseShadowLight({ ...satellite, ground: { ...satellite.ground, lighting: { ...satellite.ground.lighting, elevation: 60 } } })!;
  expect(low.lengthPerMetre).toBeGreaterThan(high.lengthPerMetre);
  const turned = houseShadowLight({ ...satellite, ground: { ...satellite.ground, lighting: { ...satellite.ground.lighting, azimuth: satellite.ground.lighting.azimuth + 90 } } })!;
  expect(Math.abs(turned.direction[0] * light!.direction[0] + turned.direction[1] * light!.direction[1])).toBeLessThan(1e-6);
  expect(houseShadowLight({ ...satellite, composition: { ...satellite.composition, ambience: 'night' } })).toBeUndefined();
  expect(houseShadowLight(look('parchment'))).toBeUndefined();
});
