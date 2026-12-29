import { describe, expect, it } from 'vitest';
import { TERRAIN_VS, terrainFragment } from '../src/render/world/terrainShader';

describe('native cliff surfaces', () => {
  it('keeps terrain edits and shoreline shaping without lateral cliff displacement', () => {
    expect(TERRAIN_VS).toContain('height += shapeMove');
    expect(TERRAIN_VS).toContain('height += shoreHeightOffset');
    expect(TERRAIN_VS).not.toMatch(/wallCut|position\.xy\s*\+=/);
  });

  it.each([true, false])('keeps grain on gentle ground only with linear filtering %s', linear => {
    const fragment = terrainFragment(linear);
    expect(fragment).toContain('lightMaterial(vUv');
    expect(fragment).not.toMatch(/cliffRock|massField|uMass|uCliff/);
    expect(fragment).toMatch(/if\(grade<\.9\)\{\s+float grit=stoneNoise/);
    expect(fragment).toContain('1.-smoothstep(.67,.9,grade)');
  });
});
