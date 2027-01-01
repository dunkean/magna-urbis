import { expect, it } from 'vitest';
import { createCameraPose, poseCamera } from '../../src/render/world/camera';
import { houseSunProjection, houseDepthGain, inSunMap, HOUSE_PLAN_LIFT } from '../../src/render/world/houseSun';
import { meshKey } from '../../src/render/world/buildingsBlocks';

import { WORLD_BUILDING_FS, WORLD_BUILDING_VS, WORLD_HOUSE_FS } from '../../src/render/world/buildingsShader';

it('keeps close lighting and the local depth sampler out of navigation', () => {
  expect(WORLD_BUILDING_VS).toContain('out vec3 toCamera;');
  expect(WORLD_HOUSE_FS).toContain('in vec3 toCamera;');
  expect(WORLD_BUILDING_FS).not.toContain('toCamera');
  expect(WORLD_BUILDING_FS).not.toContain('nearDaylight');
  expect(WORLD_HOUSE_FS).toContain('nearDaylight');
  const samplers = (source: string) => source.match(/uniform [^;]*sampler[^;]*;/g);
  expect(samplers(WORLD_HOUSE_FS)?.filter(s => !s.includes('uSunDepth') && !s.includes('cameraDepth'))).toEqual(samplers(WORLD_BUILDING_FS));
  expect(WORLD_HOUSE_FS).toContain('localSun(N)');
  expect(WORLD_HOUSE_FS).toContain('ambientVisibility(N.xzy');
  expect(WORLD_HOUSE_FS).toContain('inspectionLight(surface');
  expect(WORLD_BUILDING_FS).not.toContain('cameraDepth');
  expect(WORLD_BUILDING_FS).not.toContain('uSunDepth');
});

it('never projects the plan depth lift onto other roofs, including rotated plans and standing trees', () => {
  const camera = (pitch: number, yaw = 0, standing = false) => poseCamera(createCameraPose(), { cx: 300, cy: 400, scale: 12, pitch, yaw, standing }, 900);
  for (const pose of [camera(0), camera(0, 0.38), camera(0, 0, true), camera(0.01)]) {
    expect(houseDepthGain(pose.stand)).toBe(0);
  }
  expect(camera(0, 0, true).tilted).toBe(true);
  expect(houseDepthGain(HOUSE_PLAN_LIFT)).toBe(0);
  const partial = houseDepthGain(camera(0.1).stand);
  expect(partial).toBeGreaterThan(0);
  expect(partial).toBeLessThan(1);
  expect(houseDepthGain(camera(0.4).stand)).toBe(1);
  expect(WORLD_BUILDING_VS).toContain(`uStand<${HOUSE_PLAN_LIFT}`);
  expect(WORLD_HOUSE_FS).toContain('uDepthGain.x>0.');
  expect(WORLD_HOUSE_FS).toContain('uDepthGain.y>0.');
});

it('keeps roof detail in different mesh caches for Extra and Ultra', () => {
  const appearance = { style: 'cartographic', diagnostic: 'none' } as const;
  expect(meshKey({ ...appearance, roof: 'crafted' })).toBe('crafted');
  expect(meshKey({ ...appearance, roof: 'ultra' })).toBe('ultra');
});

it('projects a ray towards the sun to one texel with decreasing depth', () => {
  for (const dir of [
    [-0.7, -0.36, 0.62],
    [0, 0, 1],
    [0.5, 0.9, 0.08],
  ]) {
    const m = houseSunProjection(dir);
    const delta = (i: number) => m[i] * dir[0] + m[i + 4] * dir[1] + m[i + 8] * dir[2];
    expect(delta(0)).toBeCloseTo(0, 7);
    expect(delta(1)).toBeCloseTo(0, 7);
    expect(delta(2)).toBeLessThan(0);
  }
});

it('keeps in the sun pass every box with a point on the sun map, and drops those far beside it', () => {
  const m = houseSunProjection([-0.7, -0.36, 0.3]);
  const shows = (x: number, y: number, z: number) => [0, 1, 2].every(row => Math.abs(m[row] * x + m[row + 4] * y + m[row + 8] * z) <= 1);
  let dropped = 0;
  for (let x = -120; x < 120; x += 12)
    for (let y = -120; y < 120; y += 12) {
      let seen = false;
      for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) for (let k = 0; k <= 15; k++) seen ||= shows(x + i, y + j, k);
      const kept = inSunMap(m, x, y, 0, x + 12, y + 12, 15);
      if (seen) expect(kept).toBe(true);
      if (!kept) dropped++;
    }
  expect(dropped).toBeGreaterThan(100);
});
