import { describe, expect, it } from 'vitest';
import { TERRAIN_VS, terrainFragment } from '../src/render/world/terrainShader';

describe('native cliff surfaces', () => {
  it('keeps terrain edits and shoreline shaping without lateral cliff displacement', () => {
    expect(TERRAIN_VS).toContain('height += shapeMove');
    expect(TERRAIN_VS).toContain('height += shoreHeightOffset');
    expect(TERRAIN_VS).not.toMatch(/wallCut|position\.xy\s*\+=/);
  });

  it.each([true, false])('follows exposed stone through zoom on both slopes and walls with linear filtering %s', linear => {
    const fragment = terrainFragment(linear);
    expect(fragment).toContain('lightMaterial(vUv');
    expect(fragment).not.toMatch(/cliffRock|massField|uMass/);
    expect(fragment).toContain('uCloseTerrain&&dryLand>0.');
    expect(fragment).toContain('float rock=rockShare;');
    expect(fragment).toContain('if(uCliffDetail&&rock>.005&&vDistance<3600.)');
    expect(fragment).toContain('smoothstep(.59,.805,masks.a)');
    expect(fragment).not.toContain('slope>1.18');
    expect(TERRAIN_VS).toContain('vWorld = vec3(at, height);');
    for (const plane of ['xy', 'xz', 'yz']) {
      expect(fragment).toContain(`textureLod(uCliffNormals,vec3(p.${plane},layer)`);
    }
    expect(fragment.match(/=cliffNormal\(/g)).toHaveLength(2);
    expect(fragment).toContain('smoothstep(1800.,3600.,vDistance)');
    expect(fragment).toContain('grit*dryLand*(1.-rock)');
  });
});
