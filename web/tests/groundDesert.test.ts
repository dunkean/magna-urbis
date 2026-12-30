import { describe, expect, it } from 'vitest';
import { assembleFamily } from '../src/render/ground/assemble';
import { PHYSICAL_FAMILY } from '../src/render/ground/families/physical';
import { PAINTED_MAP_FAMILY } from '../src/render/ground/families/painted-map';
import { season } from '../src/render/ground/modules/climate';

const source = assembleFamily(PHYSICAL_FAMILY).find(pass => pass.pass === 'land-ground')!.source;
const sand = source.slice(source.indexOf('vec2 windSand('), source.indexOf('vec3 panFloor('));

describe('Satellite desert sand', () => {
  it('uses the climatic desert and existing dune mask, excluding other looks and protected ground', () => {
    const desert = season({ recipe: { climate: { date: 0.5 }, terrain: { kind: 'surface', zone: 'desert' } } } as never);
    expect(desert.art[6][0]).toBeGreaterThan(0);
    expect(source).toContain(`uPhysicalLookKind == 0 && zone() == ${desert.zone} && fp < 5.55`);
    expect(source).toContain('(1.0 - water) * (1.0 - tended) * (1.0 - sub.beach) * (1.0 - sub.flats)');
    expect(sand).toContain('float dune = dry * u.sand');
    expect(sand).toContain('float amount = i == 0 ? sqrt(dune) :');
    expect(sand).toContain('u.gravel + u.pavement + u.pan + u.rim + u.wash');
    expect(assembleFamily(PAINTED_MAP_FAMILY).some(pass => pass.source.includes('windSand('))).toBe(false);
  });

  it('filters each crest before the texel spans a third of its wavelength, retaining the distant material', () => {
    const [, dune, drift, ripple] = sand.match(/float period = i == 0 \? ([\d.]+) : i == 1 \? ([\d.]+) : ([\d.]+);/)!.map(Number);
    const cutoff = Number(sand.match(/fp >= ([\d.]+) \* period/)![1]);
    expect(cutoff).toBeLessThan(1 / 3);
    expect(dune * cutoff).toBeCloseTo(5.55);
    expect(drift * cutoff).toBeLessThan(0.5);
    expect(ripple * cutoff).toBeLessThan(0.12);
    expect(sand).toContain('max(wave, length(rate))');
    expect(source).toContain('g.groundGradient = s.surfaceGradient + formSlope;');
    expect(source).toMatch(/g\.normal = normalize\([^;]*- sandSlope/);
    expect(source).not.toMatch(/g\.height = [^;]*sandSlope/);
  });
});
