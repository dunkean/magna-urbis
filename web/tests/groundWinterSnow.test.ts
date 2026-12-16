import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assembleFamily } from '../src/render/ground/assemble';
import { PAINTED_MAP_FAMILY } from '../src/render/ground/families/painted-map';
import { PAPER_FAMILY } from '../src/render/ground/families/paper';
import { PHYSICAL_FAMILY } from '../src/render/ground/families/physical';

const glsl = (path: string): string => readFileSync(new URL(`../src/render/ground/modules/${path}`, import.meta.url), 'utf8');
const pass = (family: Parameters<typeof assembleFamily>[0], name: string): string => {
  const found = assembleFamily(family).find(p => p.pass === name);
  if (!found) throw new Error(`no pass ${name} in ${family.name}`);
  return found.source;
};

// Winter on a repainted relief (savanna mountains shown Nordic): the snowed woods must keep one brightness from the whole-map
// view to the trees, and every winter term must vanish without snow so the other seasons keep their look.
describe('winter snow over woods', () => {
  it('shades the snowed floor of the far stand mean and of the resolved crowns with one value', () => {
    expect(glsl('forestTypes.glsl')).toMatch(/const vec3 SNOW_FLOOR_SHADE = vec3\(/);
    expect(glsl('forestTypes.glsl')).toContain('ground *= mix(vec3(1.0), SNOW_FLOOR_SHADE, snow * st.needle);');
    expect(glsl('forest.glsl')).toContain('base.open * SNOW_FLOOR_SHADE, snowStands * local.needle');
    expect(glsl('landCover.glsl')).toMatch(/snowedFloor = lfloor\(occupiedOpen \* mix\(vec3\(1\.0\), SNOW_FLOOR_SHADE/);
    // The old dark floor (0.42 / 0.45) is gone from every path.
    for (const file of ['forestTypes.glsl', 'forest.glsl', 'landCover.glsl']) expect(glsl(file)).not.toMatch(/0\.42, snow|vec3\(0\.45, 0\.48, 0\.50\)/);
  });

  it('takes the far woods of a snowed stand from the forest field, as close up', () => {
    const forest = glsl('forest.glsl');
    expect(forest).toContain('float snowStands = mean.cover * beachAvailable * snow;');
    expect(forest).toContain('float macroCover = mean.cover * show * available;');
    expect(forest).not.toContain('base.woods');
  });

  it('weighs the snowed stand mean by its crown cover instead of painting the crown colour over the stand', () => {
    expect(glsl('landCover.glsl')).toMatch(/appearance = mix\(appearance, mix\(snowedFloor, .*, s\.meanCover\), snowMean\);/);
  });

  it('keeps every Painted map winter term at its summer value without snow', () => {
    const trees = glsl('painted/paintedTrees.glsl');
    expect(trees).toContain('float coarse = sm(gap * 0.2 * (1.0 - 0.5 * snow), gap * 0.86 * (1.0 - 0.35 * snow), fp);');
    expect(trees).toMatch(/float drift = snow > 0\.0 \? .*PAINT_SNOW_DRIFT.* : 0\.0;/);
    expect(trees).toContain('float through = snow * mix(0.58, 0.95, drift);');
    expect(trees).toContain('* (1.0 - through));');
    expect(trees).toMatch(/PAINT_SNOW, min\(0\.75 \* snow \* uClimateWorld\.x \* mix\(0\.75, 1\.3, drift\), 0\.95\)\)/);
  });

  it('lets the Parchment snow through the wood wash only where it lies', () => {
    expect(glsl('paper/paperGround.glsl')).toContain('albedo = snow > 0.0 ? paperMix(washed, albedo, 0.6 * snow) : washed;');
  });

  it('assembles the three families with the winter terms in their passes', () => {
    expect(pass(PHYSICAL_FAMILY, 'land-stand')).toContain('SNOW_FLOOR_SHADE');
    expect(pass(PHYSICAL_FAMILY, 'land-cover')).toContain('snowedFloor');
    expect(pass(PAINTED_MAP_FAMILY, 'painted-trees')).toContain('PAINT_SNOW_DRIFT');
    expect(pass(PAPER_FAMILY, 'paper-ground')).toContain('paperMix(washed, albedo, 0.6 * snow)');
  });
});
