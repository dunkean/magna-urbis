import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GROUND_FS, GROUND_VS } from '../src/render/live/groundLayer';
import { TERRAIN_FS, TERRAIN_VS } from '../src/render/world/terrainShader';
import { assembleFamily } from '../src/render/ground/assemble';
import { GROUND_FAMILIES, PHYSICAL_FAMILY } from '../src/render/ground/families';

describe('display ground program budget', () => {
  it.each([
    ['overhead', GROUND_VS, GROUND_FS],
    ['tilted', TERRAIN_VS, TERRAIN_FS],
  ])('keeps the expanded %s program within 20 kB', (_projection, vertex, fragment) => {
    expect(new TextEncoder().encode(vertex + fragment).byteLength).toBeLessThanOrEqual(20_000);
  });
});

// The real limit of a bake program is its cold compile on ANGLE D3D11 (FXC): about 1 s per pass, measured with
// `node web/scripts/glsl_check.mjs --backend both web/out/gpu-bake/assembled/<family>-<pass>.glsl` (A-report.md).
// Bytes only guard against regressions: the ceiling is the largest pass measured on 2026-12-02 (land-cover, 43.5 kB
// stripped) plus 10 %. A program that grows past it, or a family that gains passes, gets measured again.
const STRIPPED_CEILING = 47_800;
const PHYSICAL_PASSES = 14;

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

  it.each(passes.map(pass => [`${pass.family}/${pass.pass}`, pass] as const))('keeps %s under the measured size and 16 samplers', (_name, pass) => {
    expect(pass.strippedBytes).toBeLessThanOrEqual(STRIPPED_CEILING);
    expect(pass.samplers.length).toBeLessThanOrEqual(16);
  });
});
