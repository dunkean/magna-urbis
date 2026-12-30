import { describe, expect, it } from 'vitest';
import { assembleFamily } from '../src/render/ground/assemble';
import { PHYSICAL_FAMILY } from '../src/render/ground/families/physical';
import { PAINTED_MAP_FAMILY } from '../src/render/ground/families/painted-map';

const source = assembleFamily(PHYSICAL_FAMILY).find(pass => pass.pass === 'land-holding')!.source;

describe('Satellite crop strips', () => {
  it('uses the unfiltered parcel direction and keeps the Extra sowing grid straight', () => {
    expect(source).toContain('if (landClass == 0) color = fieldBands(color, world, across, cropSample.angleByte');
    expect(source).toContain('float u = (dot(world, across) + bend) / width');
    expect(source).toContain('float u = dot(world, across);');
    expect(source).toContain('float rp = u * 3.3069;');
    expect(source).toContain('!terraceClass(landClass)');
    expect(assembleFamily(PAINTED_MAP_FAMILY).some(pass => pass.source.includes('fieldBands('))).toBe(false);
  });

  it('filters both sides of each world-space division and retires it before the filter spans two bands', () => {
    const bands = source.slice(source.indexOf('vec3 fieldBands('), source.indexOf('Holding holding('));
    expect(bands).toContain('ivec3(int(boundary) - 1, 492, 0), frame');
    expect(bands).toContain('ivec3(int(boundary), 492, 0), frame');
    expect(bands).toContain('sm(-aa, aa, d)');
    const [, min, range] = bands.match(/float width = ([\d.]+) \+ ([\d.]+) \* r.x/)!.map(Number);
    const cutoff = Number(bands.match(/float visible = 1.0 - sm\([\d.]+, ([\d.]+), fp \/ width/)![1]);
    const [, floor, slope] = bands.match(/float aa = max\(([\d.]+), ([\d.]+) \* fp/)!.map(Number);
    for (const width of [min, min + range]) {
      expect(Math.max(floor, slope * cutoff * width)).toBeLessThan(width / 2);
      expect(cutoff * width).toBeLessThanOrEqual(24);
    }
  });

  it('uses the same calendar as the standing grain and separates the field margin from inner seams', () => {
    expect(source).toContain('site.date - 0.062 * uClimateSeason.w - 0.036 * sm(2.0, 12.0, uClimateYear.x)');
    expect(source).toContain('mLandDetailLevel(world, 0).b - 1.0) * detailEdgeRange()');
    expect(source).toContain('aa = max(aa, 0.6 * cell * sm(1.0, 3.0, cell))');
    expect(source).toMatch(/float earth = [^;]*, edge\)/);
    expect(source).toMatch(/float verge = [^;]*, outer\)/);
  });
});
