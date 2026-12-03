import { expect, it } from 'vitest';
import { resolveStyle } from '../src/render/style/resolve';
import { presetComposition } from '../src/render/composition';
import { houseShadowMode, type HouseShadowMode } from '../src/render/city/houseShadows';

const solar = (mode: HouseShadowMode) => (mode.kind === 'solar' ? mode.light : undefined);
import { terrainLights } from '../src/render/terrainLighting';

const look = (style: 'satellite' | 'parchment') => resolveStyle({ style: 'parchment', composition: presetComposition(style) }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d');

it('casts the Satellite house shadows away from the scene sun, longer as the sun gets lower, and nowhere else', () => {
  const satellite = look('satellite');
  const light = solar(houseShadowMode(satellite));
  expect(light).toBeDefined();
  const [x, y, z] = terrainLights(satellite.ground.lighting).primary;
  // Opposite to the horizontal light vector, a unit direction, and the cotangent of the sun's height as length.
  expect(light!.direction[0] * x + light!.direction[1] * y).toBeLessThan(0);
  expect(Math.hypot(...light!.direction)).toBeCloseTo(1, 6);
  expect(light!.lengthPerMetre).toBeCloseTo(Math.hypot(x, y) / z, 6);
  const low = solar(houseShadowMode({ ...satellite, ground: { ...satellite.ground, lighting: { ...satellite.ground.lighting, elevation: 20 } } }))!;
  const high = solar(houseShadowMode({ ...satellite, ground: { ...satellite.ground, lighting: { ...satellite.ground.lighting, elevation: 60 } } }))!;
  expect(low.lengthPerMetre).toBeGreaterThan(high.lengthPerMetre);
  const turned = solar(houseShadowMode({ ...satellite, ground: { ...satellite.ground, lighting: { ...satellite.ground.lighting, azimuth: satellite.ground.lighting.azimuth + 90 } } }))!;
  expect(Math.abs(turned.direction[0] * light!.direction[0] + turned.direction[1] * light!.direction[1])).toBeLessThan(1e-6);
  // A Satellite look without a sun casts nothing, not the fixed shadows of the plan styles.
  expect(houseShadowMode({ ...satellite, composition: { ...satellite.composition, ambience: 'night' } })).toEqual({ kind: 'none' });
  expect(houseShadowMode({ ...satellite, city: { ...satellite.city, painted: false } })).toEqual({ kind: 'none' });
  expect(houseShadowMode(look('parchment'))).toMatchObject({ kind: 'cast' });
});
