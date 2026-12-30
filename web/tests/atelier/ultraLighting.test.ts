import { expect, it, vi } from 'vitest';

vi.mock('../../src/render/ultraPilot', () => ({ ultraTown: true }));

import { WORLD_BUILDING_FS, WORLD_BUILDING_VS, WORLD_HOUSE_FS } from '../../src/render/world/buildingsShader';

it('keeps the Ultra camera interface local to houses without adding a texture pass', () => {
  expect(WORLD_BUILDING_VS).toContain('out vec3 toCamera;');
  expect(WORLD_HOUSE_FS).toContain('in vec3 toCamera;');
  expect(WORLD_BUILDING_FS).not.toContain('toCamera');
  expect(WORLD_BUILDING_FS).not.toContain('nearDaylight');
  expect(WORLD_HOUSE_FS).toContain('nearDaylight');
  const samplers = (source: string) => source.match(/uniform [^;]*sampler[^;]*;/g);
  expect(samplers(WORLD_HOUSE_FS)).toEqual(samplers(WORLD_BUILDING_FS));
});
