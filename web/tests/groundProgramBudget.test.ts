import { describe, expect, it } from 'vitest';
import { GROUND_FS, GROUND_VS } from '../src/render/live/groundLayer';
import { TERRAIN_FS, TERRAIN_VS } from '../src/render/world/terrainShader';

describe('display ground program budget', () => {
  it.each([
    ['overhead', GROUND_VS, GROUND_FS],
    ['tilted', TERRAIN_VS, TERRAIN_FS],
  ])('keeps the expanded %s program within 20 kB', (_projection, vertex, fragment) => {
    expect(new TextEncoder().encode(vertex + fragment).byteLength).toBeLessThanOrEqual(20_000);
  });
});
