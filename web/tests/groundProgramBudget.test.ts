import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GROUND_FS, GROUND_VS } from '../src/render/live/groundLayer';
import { CLIFF_VS, terrainFragment, TERRAIN_FS, TERRAIN_VS } from '../src/render/world/terrainShader';
import { assembleFamily, glslBytes } from '../src/render/ground/assemble';
import { GROUND_FAMILIES, gpuFamilyFor } from '../src/render/ground/registry';
import { PHYSICAL_FAMILY } from '../src/render/ground/families/physical';
import { PAPER_FAMILY } from '../src/render/ground/families/paper';
import { FLAT_FAMILY } from '../src/render/ground/families/flat';
import { CAVERN_FAMILY } from '../src/render/ground/families/cavern';

describe('display ground program budget', () => {
  it('keeps the valley-scale rock relief in both tilted programs and out of the map', () => {
    for (const fragment of [TERRAIN_FS, terrainFragment(true, true)]) {
      expect(fragment).toContain('uCloseTerrain && vDistance<3200. && dryLand>0.');
      expect(fragment).toContain('smoothstep(1400.,3200.,vDistance)');
      expect(fragment).not.toContain('floor(bed');
    }
    expect(GROUND_FS).not.toContain('uCloseTerrain');
  });
  it('only links the cliff material for Extra, in the same pass without more textures', () => {
    expect(TERRAIN_FS).not.toContain('cliffRock');
    expect(TERRAIN_VS).not.toContain('wallCut');
    const extra = terrainFragment(true, true);
    expect(extra).toContain('cliffRock');
    expect(CLIFF_VS).toContain('wallCut');
    expect(glslBytes(CLIFF_VS) + glslBytes(extra)).toBeLessThanOrEqual(24000);
    expect(extra.match(/uniform sampler/g)).toEqual(TERRAIN_FS.match(/uniform sampler/g));
  });
  it.each([
    ['overhead', GROUND_VS, GROUND_FS],
    ['tilted', TERRAIN_VS, TERRAIN_FS],
  ])('keeps the expanded %s program within 20 kB', (_projection, vertex, fragment) => {
    expect(glslBytes(vertex) + glslBytes(fragment)).toBeLessThanOrEqual(20_000);
  });
});

// The real limit of a bake program is its cold compile on ANGLE D3D11 (FXC): about 1 s per pass, measured with
// `node web/scripts/glsl_check.mjs --backend both web/out/gpu-bake/assembled/<family>-<pass>.glsl` (A-report.md).
// Bytes only guard against regressions: the ceiling is the largest pass measured on 2026-12-02 (land-cover, 43.5 kB
// stripped) plus 10 %. A program that grows past it, or a family that gains passes, gets measured again.
// Raised on 2026-12-11 for the land-class marks (LU-5): painted-ground 48.5 -> 52.3 kB, FXC cold 1.19 -> 1.44 s
// (once per session), Vulkan +5 ms; accepted by the owner.
// Raised on 2026-12-18 for the painted rock beds: painted-ground 51.4 -> 53.0 kB, FXC cold interleaved with the previous
// build 3.08-4.59 s before vs 3.59-4.11 s after (within noise on a loaded machine), Vulkan 33 ms.
const STRIPPED_CEILING = 53_000;
const PHYSICAL_PASSES = 16;

describe('GPU ground bake programs', () => {
  const passes = GROUND_FAMILIES.flatMap(assembleFamily);
  // GROUND_DUMP=1 writes every assembled pass for glsl_check.
  if (process.env.GROUND_DUMP) {
    const dir = new URL('../out/gpu-bake/assembled/', import.meta.url);
    mkdirSync(dir, { recursive: true });
    for (const pass of passes) writeFileSync(new URL(`${pass.family}-${pass.pass}.glsl`, dir), pass.source);
  }

  it('keeps the measured Physical pass graph', () => {
    expect(PHYSICAL_FAMILY.passes).toHaveLength(PHYSICAL_PASSES);
  });

  // E-report.md, 2026-12-02: paper ground / marks / scallops / finish at 106 / 187 / 241 / 58 ms D3D11 cold, flat 8 ms.
  it('keeps the measured Paper and Flat pass graphs, every paper recipe on the GPU', () => {
    expect(PAPER_FAMILY.passes.map(pass => pass.name)).toEqual(['paper-ground', 'paper-marks', 'paper-scallops', 'paper-finish']);
    expect(FLAT_FAMILY.passes).toHaveLength(1);
    expect(GROUND_FAMILIES).toContain(PAPER_FAMILY);
    expect(GROUND_FAMILIES).toContain(FLAT_FAMILY);
  });

  // E-report.md Phase 2b: cavern wall / ground / floor / rock / compose at 92 / 112 / 306 / 152 / 60 ms D3D11 cold, plus C's water passes.
  it('keeps the measured Cavern pass graph and routes cavern terrain to it', () => {
    expect(CAVERN_FAMILY.passes.map(pass => pass.name)).toEqual(['cavern-wall', 'cavern-ground', 'cavern-floor', 'cavern-rock', 'water-river', 'water-fresh', 'water-ice', 'cavern-compose']);
    const recipe = { schemaVersion: 1, kind: 'physical', seed: 1, climate: { temperature: 10, rainfall: 800, date: 0.5 }, water: {}, terrain: { kind: 'cavern', roof: 40, darkness: 0.45, fungi: 1 } } as unknown as Parameters<typeof gpuFamilyFor>[0];
    expect(gpuFamilyFor(recipe)).toBe(CAVERN_FAMILY);
  });

  it.each(passes.map(pass => [`${pass.family}/${pass.pass}`, pass] as const))('keeps %s under the measured size and 16 samplers', (_name, pass) => {
    expect(pass.strippedBytes).toBeLessThanOrEqual(STRIPPED_CEILING);
    expect(pass.samplers.length).toBeLessThanOrEqual(16);
  });
});
