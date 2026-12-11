import { describe, expect, it } from 'vitest';
import { assembleFamily, assemblePass, inputSections, orderModules, outputSampler, requiredGroundInputs, type GroundFamily } from '../src/render/ground/assemble';
import { byteLevels, gridUniforms, heightLevels, heightMipCount } from '../src/render/ground/inputs';
import type { GroundModule } from '../src/render/ground/module';
import { GROUND_FAMILIES } from '../src/render/ground/registry';
import { scratchSlots } from '../src/render/ground/scratch';

const module = (name: string, requires: string[] = [], inputs: GroundModule['inputs'] = []): GroundModule => ({ name, glsl: `float ${name}Fn() { return 0.0; }`, requires, inputs, uniforms: () => ({}) });

describe('ground assembler', () => {
  const registry = new Map([module('noise'), module('climate', ['noise']), module('land', ['climate', 'noise'], ['height', 'forest']), module('water', ['land'], ['coast'])].map(m => [m.name, m]));

  it('orders dependencies first, each module once', () => {
    expect(orderModules(['water', 'land'], registry).map(m => m.name)).toEqual(['noise', 'climate', 'land', 'water']);
  });

  it('rejects cycles and unknown modules', () => {
    expect(() => orderModules(['a'], new Map([module('a', ['b']), module('b', ['a'])].map(m => [m.name, m])))).toThrow(/cycle/);
    expect(() => orderModules(['ghost'], registry)).toThrow(/not registered/);
  });

  it('includes only the declared input sections and their helpers', () => {
    const family: GroundFamily = { name: 't', matches: () => false, registry, passes: [{ name: 'a', kind: 'tile', modules: ['water'], main: 'void main() {}' }] };
    const pass = assemblePass(family, 0);
    expect(pass.final).toBe(true);
    expect(pass.samplers).toEqual(['uHeight', 'uCoast', 'uForest']);
    expect(pass.source).toContain('vec4 byteLevel(');
    expect(pass.source).toContain('oPlane2');
    expect(pass.source).not.toContain('uLakeCoverage');
  });

  it('derives implied grids from a pass main and transitive module code', () => {
    const bank = { ...module('bank'), glsl: 'float bankWidth() { return uBankRect.z; }' };
    const family: GroundFamily = {
      name: 'implied',
      matches: () => false,
      registry: new Map([bank, module('land', ['bank'])].map(m => [m.name, m])),
      passes: [{ name: 'finish', kind: 'tile', modules: ['land'], main: 'void main() { vec4 lake = mLakePaint(bakeWorld()); } // mHeight(bakeWorld())' }],
    };
    const passes = assembleFamily(family);
    expect(requiredGroundInputs(passes)).toEqual(new Set(['bank', 'lakeCoverage']));
    expect(passes[0].samplers).toEqual(['uLakeCoverage', 'uBank']);
    expect(passes[0].source).toContain('vec4 byteLevel(');
  });

  it.each(GROUND_FAMILIES.map(family => [family.name, family] as const))('matches the assembled grid samplers for %s', (name, family) => {
    const passes = assembleFamily(family);
    const grids = [...inputSections().sections.keys()].filter(name => name !== 'bytes').map(outputSampler);
    const required = [...requiredGroundInputs(passes)].map(outputSampler).sort();
    expect(required).toEqual([...new Set(passes.flatMap(pass => pass.samplers.filter(sampler => grids.includes(sampler))))].sort());
    if (name === 'flat') expect(required).toEqual([]);
  });

  it('wires world outputs and tile intermediates by name', () => {
    const family: GroundFamily = {
      name: 't',
      matches: () => false,
      registry,
      passes: [
        { name: 'fields', kind: 'world', modules: ['climate'], main: 'void main() {}', outputs: [{ name: 'climateField', format: 'rg32ui' }], metres: 64 },
        {
          name: 'site',
          kind: 'tile',
          modules: ['noise'],
          main: 'void main() { oLandSite = uvec4(1u); oTone = vec4(texelFetch(uClimateField, ivec2((bakeWorld() - uClimateFieldRect.xy) / uClimateFieldRect.z), 0)); }',
          outputs: [
            { name: 'landSite', format: 'rgba32ui' },
            { name: 'tone', format: 'rgba8' },
          ],
          reads: ['climateField'],
        },
        { name: 'surface', kind: 'tile', modules: ['noise'], main: 'void main() { Material m = materialDefault(); m.albedo = vec3(tLandSite().xyz); encodeMaterial(m); }', reads: ['landSite', 'climateField'] },
      ],
    };
    const [world, site, surface] = assembleFamily(family);
    expect(world.source).toContain('layout(location = 0) out uvec4 oClimateField;');
    expect(world.source).not.toContain('oPlane0');
    expect(site.source).toContain('layout(location = 0) out uvec4 oLandSite;');
    expect(site.source).toContain('layout(location = 1) out vec4 oTone;');
    expect(site.source).toContain('uniform highp usampler2D uClimateField;');
    expect(site.source).toContain('uniform vec4 uClimateFieldRect;');
    expect(surface.samplers).toEqual(['uLandSite', 'uClimateField']);
    expect(surface.source).toContain('uvec4 tLandSite()');
    // A name the code declares itself is not declared again.
    expect(assemblePass({ ...family, passes: [{ ...family.passes[0], main: 'out uvec4 oClimateField; void main() {}' }, family.passes[2]] }, 0).source.match(/oClimateField;/g)).toHaveLength(1);
    expect(surface.source).toContain('void encodeMaterial(Material m)');
  });

  it('rejects a broken pass graph', () => {
    const tile = (name: string, extra: object = {}) => ({ name, kind: 'tile' as const, modules: ['noise'], main: 'void main() {}', ...extra });
    const graph = (...passes: GroundFamily['passes']): GroundFamily => ({ name: 't', matches: () => false, registry, passes });
    expect(() => assemblePass(graph(tile('a', { reads: ['ghost'] })), 0)).toThrow(/no earlier pass/);
    expect(() => assemblePass(graph(tile('a', { outputs: [{ name: 'x', format: 'rgba8' }] })), 0)).toThrow(/only the last pass/);
    expect(() => assemblePass(graph(tile('a', { outputs: [{ name: 'x', format: 'rgba8' }] }), { name: 'w', kind: 'world', modules: [], main: '', outputs: [{ name: 'y', format: 'rgba8' }], reads: ['x'] }, tile('b')), 1)).toThrow(/cannot read tile output/);
    expect(() =>
      assemblePass(
        graph(
          tile('a', {
            outputs: [
              { name: 'x', format: 'rgba8' },
              { name: 'x', format: 'rgba8' },
            ],
          }),
          tile('b'),
        ),
        0,
      ),
    ).toThrow(/more than once/);
  });

  it('reuses same-format storage only beyond the last read, even for skipped passes', () => {
    const family: GroundFamily = {
      name: 'intervals',
      registry,
      matches: () => false,
      passes: [
        {
          name: 'first',
          kind: 'tile',
          modules: [],
          main: '',
          outputs: [
            { name: 'a', format: 'rgba8' },
            { name: 'b', format: 'rgba8' },
          ],
        },
        { name: 'second', kind: 'tile', modules: [], main: '', outputs: [{ name: 'c', format: 'rgba8' }], reads: ['a'], skip: () => true },
        {
          name: 'third',
          kind: 'tile',
          modules: [],
          main: '',
          outputs: [
            { name: 'd', format: 'rg32ui' },
            { name: 'e', format: 'rgba8' },
          ],
          reads: ['b', 'c'],
        },
        { name: 'finish', kind: 'tile', modules: [], main: '', reads: ['d', 'e'] },
      ],
    };
    const slots = scratchSlots(assembleFamily(family));
    expect(slots.get('uA')).not.toEqual(slots.get('uB'));
    expect(slots.get('uA')).not.toEqual(slots.get('uC'));
    expect(slots.get('uC')).not.toEqual(slots.get('uE'));
    expect(slots.get('uA')).toEqual(slots.get('uE'));
    expect(slots.get('uD')?.format).toBe('rg32ui');
  });

  it('reduces plain Physical from 30 named targets to 13 storage slots', () => {
    const family = GROUND_FAMILIES.find(family => family.name === 'physical')!;
    const slots = [...scratchSlots(assembleFamily(family)).values()];
    expect(slots).toHaveLength(30);
    expect(new Set(slots.map(({ format, index }) => `${format}:${index}`)).size).toBe(13);
  });

  it('passes natural channels through crown-aware fresh water in the material families', () => {
    for (const family of GROUND_FAMILIES.filter(family => ['physical', 'physical-looks', 'painted-map', 'cavern'].includes(family.name))) {
      const passes = assembleFamily(family),
        channel = passes.find(pass => pass.pass === 'water-river')!,
        fresh = passes.find(pass => pass.pass === 'water-fresh')!;
      expect(channel.index).toBeLessThan(fresh.index);
      expect(fresh.samplers).toEqual(expect.arrayContaining(['uRiver0', 'uRiver1']));
      expect(fresh.source).toContain('waterChannel(ch, site, wet, waterCrown(site), coarse)');
    }
  });

  it('splits inputs.glsl into named sections', () => {
    expect([...inputSections().sections.keys()]).toEqual(['height', 'cave', 'shore', 'coast', 'lake', 'lakeCoverage', 'bytes', 'forest', 'bank', 'occupation', 'landDetail', 'beach', 'landClass']);
  });
});

describe('ground input packing', () => {
  it('builds the HeightPyramid mips while the side is even', () => {
    const levels = heightLevels(
      Float32Array.from({ length: 16 }, (_, i) => i),
      4,
    );
    expect(levels.map(l => l.length)).toEqual([16, 4, 1]);
    expect([...levels[1]]).toEqual([2.5, 4.5, 10.5, 12.5]);
    expect(levels[2][0]).toBe(7.5);
    expect(heightMipCount(12)).toBe(2);
  });

  it('builds ByteTexture mips with Rust rounding', () => {
    const rgba = new Uint8Array([0, 10, 255, 1, 1, 10, 255, 2, 0, 10, 255, 2, 0, 11, 255, 2]);
    const levels = byteLevels(rgba, 2);
    expect(levels.length).toBe(2);
    // Means 0.25, 10.25, 255, 1.75 round to 0, 10, 255, 2.
    expect([...levels[1]]).toEqual([0, 10, 255, 2]);
    expect(byteLevels(new Uint8Array(3 * 3 * 4), 3).map(l => l.length)).toEqual([36, 4]);
  });

  it.each([35, 300, 512])('preserves per-texel f32 interpolation and rounding for a %i-wide byte raster', size => {
    let seed = 7;
    const rgba = Uint8Array.from({ length: size * size * 4 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed >>> 24;
    });
    const levels = byteLevels(rgba, size);
    const f = Math.fround;
    const lerp = (a: number, b: number, t: number) => f(a + f(f(b - a) * t));
    let prev = rgba;
    for (let side = size, lod = 1; side > 1; side = Math.floor(side / 2), lod++) {
      const next = Math.floor(side / 2);
      const expected = new Uint8Array(next * next * 4);
      const coord = (i: number) => Math.min(side - 1, Math.max(0, f(f(f(f(i + 0.5) / next) * side) - 0.5)));
      for (let y = 0; y < next; y++) {
        const py = coord(y),
          y0 = Math.floor(py),
          y1 = Math.min(y0 + 1, side - 1);
        for (let x = 0; x < next; x++) {
          const px = coord(x),
            x0 = Math.floor(px),
            x1 = Math.min(x0 + 1, side - 1);
          for (let c = 0; c < 4; c++) {
            const at = (col: number, row: number) => prev[(row * side + col) * 4 + c];
            const top = lerp(at(x0, y0), at(x1, y0), f(px - x0));
            const bottom = lerp(at(x0, y1), at(x1, y1), f(px - x0));
            expected[(y * next + x) * 4 + c] = Math.round(lerp(top, bottom, f(py - y0)));
          }
        }
      }
      expect(Buffer.compare(levels[lod], expected)).toBe(0);
      prev = expected;
    }
  });

  it('gives absent grids zero presence and the stand extent to a bank-less forest field', () => {
    const height = { x: -100, y: 50, width: 1000, n: 8, data: new Float32Array(64) };
    const occupation = { x: 0, y: 0, width: 500, n: 4, data: new Uint8Array(64) };
    const u = gridUniforms({ height, occupation });
    expect(u.uHeightRect).toEqual([-100, 50, 1000, 3]);
    expect(u.uOccupationRect).toEqual([0, 0, 500, 2]);
    expect(u.uHasOccupation).toBe(1);
    expect(u.uHasCoast).toBe(0);
    expect(u.uForestRect).toEqual([-100, 50, 1000, 0]);
    expect(u.uHasForestField).toBe(1);
    expect(u.uBakeOrigin).toEqual([-100, 50]);
  });
});
