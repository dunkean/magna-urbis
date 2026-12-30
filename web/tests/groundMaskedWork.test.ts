import { describe, expect, it } from 'vitest';
import { assembleFamily } from '../src/render/ground/assemble';
import { PHYSICAL_FAMILY } from '../src/render/ground/families/physical';

const passes = assembleFamily(PHYSICAL_FAMILY);
const source = (name: string) => passes.find(p => p.pass === name)!.source;

describe('Satellite material work outside visible masks', () => {
  it('keeps the original wild and town sample indices and retires only fully faded town grain', () => {
    const paint = source('land-paint');
    expect(paint).toContain('paintNoise(site, ws, wild > 0.001, w[7] > 0.0, nw, na, nb, nc)');
    expect(paint).toContain('for (int k = wild ? 0 : 11; k < end + uLoopZero; k++)');
    expect(paint).toContain('int end = town ? (s.footprint < 3.0 ? 13 : 12) : 11');
    expect(paint).toContain('float keep = 1.0 - sm(1.0, 3.0, s.footprint)');
    expect(paint).toContain('townClass(s, green, bare, nb.w, nc)');
  });

  it('keeps both outer margins wider than the full possible range of their 3D noise', () => {
    const fields = source('land-holding');
    // At a lattice fraction x, the two axis offsets have magnitudes x
    // and 1-x. Quintic interpolation gives the nearer one more weight.
    const scale = Number(fields.match(/return lo \* ([\d.]+);/)![1]);
    const bound = 3 * 0.5 * scale;
    const [, base, amplitude] = fields.match(/float width = ([\d.]+) \+ ([\d.]+) \* patchy;/)!.map(Number);
    const limit = Number(fields.match(/margin = outer < ([\d.]+) \+ aa;/)![1]);
    expect(limit).toBeGreaterThan(base + amplitude * bound);
    const [, end, offset] = fields.match(/sm\(0.12, ([\d.]+), edge \+ ([\d.]+) \* soil\)/)!.map(Number);
    const refined = Number(fields.match(/close > 0.0 && edge < ([\d.]+)\) \|\| limit > 0.0/)![1]);
    expect(refined).toBeGreaterThan(end + offset * bound);
  });

  it('retains unresolved roughness and skips only zero contributions of gravel, strata and salt', () => {
    const ground = source('land-ground');
    const detail = ground.slice(ground.indexOf('vec4 groundDetail('));
    const skip = detail.indexOf('band == 2 && rock <= 0.30');
    expect(detail.indexOf('variance +=')).toBeGreaterThan(0);
    expect(skip).toBeGreaterThan(detail.indexOf('variance +='));
    expect(skip).toBeLessThan(detail.indexOf('vec3 g = gravel('));
    expect(detail).toContain('float clasts = sm(0.30, 0.75, rock)');
    expect(ground).toContain('if (k == 0.0) break;');
    expect(ground).toContain('if (pixel >= 0.26) break;');
    expect(ground).toContain('broken * (1.0 - sm(0.045, 0.26, pixel))');
    expect(source('land-site')).toContain('if (mHasShore() && landHeight < 12.0 && slope < 0.5) ring = mShore(world);');
  });
});
