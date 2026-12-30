import { describe, expect, it } from 'vitest';
import { REED_PANICLES, REED_TUFT_GLSL } from '../src/render/world/reedTuft';
import { WORLD_BANK_VS } from '../src/render/world/bankPlantsLayer';

describe('Extra near-shore reeds', () => {
  it('uses disjoint stem and plume pairs on the existing nine-blade clump', () => {
    const assigned = new Set<number>();
    for (const { blade, shoulder, base, crown, tip, width } of REED_PANICLES) {
      expect(blade % 2).toBe(0);
      expect(blade + 1).toBeLessThan(9);
      assigned.add(blade);
      assigned.add(blade + 1);
      // The base must overlap the final stem segment, whose tip is at crown.
      expect(shoulder).toBeGreaterThan(0);
      expect(base).toBeGreaterThan(shoulder);
      expect(base).toBeLessThan(crown);
      expect(crown).toBeLessThan(tip);
      expect(width).toBeGreaterThan(0.011);
      expect(width).toBeLessThan(0.05);
    }
    expect(assigned.size).toBe(2 * REED_PANICLES.length);
    expect(REED_PANICLES[1].tip).toBeLessThan(REED_PANICLES[0].tip);
  });

  it('limits the override to close Extra reeds and keeps the shared night and haze pass', () => {
    expect(WORLD_BANK_VS).toMatch(/uniform\s+bool\s+[^;]*\buExtra\b/);
    expect(WORLD_BANK_VS).toContain(REED_TUFT_GLSL);
    expect(REED_TUFT_GLSL).toContain('if(uExtra&&');
    expect(REED_TUFT_GLSL).toContain('gl_VertexID<45');
    expect(REED_TUFT_GLSL).toContain('if(reach<34.)');
    const after = WORLD_BANK_VS.split(REED_TUFT_GLSL)[1];
    expect(after).toContain('if(uNight==1)');
    expect(after).toContain('uFog');
  });
});
