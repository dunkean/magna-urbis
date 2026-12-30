import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { assembleFamily, glslBytes, glslSamplers } from '../src/render/ground/assemble';
import { BAKE_VERTEX } from '../src/render/ground/programs';
import { GROUND_FAMILIES } from '../src/render/ground/registry';
import { GROUND_FS, GROUND_VS } from '../src/render/live/groundLayer';
import { FUNGUS_3D_GLSL } from '../src/render/terrain3dFungi';
import { CAVERN_ROOF_GLSL } from '../src/render/underdarkCavern';
import { WORLD_BANK_FS, WORLD_BANK_VS } from '../src/render/world/bankPlantsLayer';
import { WORLD_BUILDING_FS, WORLD_BUILDING_VS, WORLD_HOUSE_FS } from '../src/render/world/buildingsShader';
import { WORLD_GROVE_VS } from '../src/render/world/groveLayer';
import { DRAPE_PUT_FS, DRAPE_PUT_VS } from '../src/render/world/mapDrape';
import { TERRAIN_FS, TERRAIN_VS } from '../src/render/world/terrainShader';
import { WORLD_TREE_FS, WORLD_TREE_VS } from '../src/render/world/treesShader';

const hash = (source: string): string => createHash('sha256').update(source).digest('hex');
// Link the same pairs as the live layers so vertex helpers and stage interfaces reach the driver.
const live = [
  ['terrain', TERRAIN_VS, TERRAIN_FS],
  ['ground-display', GROUND_VS, GROUND_FS],
  ['map-drape', DRAPE_PUT_VS, DRAPE_PUT_FS],
  ['buildings', WORLD_BUILDING_VS, WORLD_HOUSE_FS],
  ['trees', WORLD_TREE_VS, WORLD_TREE_FS],
  ['banks', WORLD_BANK_VS, WORLD_BANK_FS],
  ['grove', WORLD_GROVE_VS, WORLD_BUILDING_FS],
  ['cave-roof', CAVERN_ROOF_GLSL.vertex, CAVERN_ROOF_GLSL.fragment],
  ['cave-fungus', FUNGUS_3D_GLSL.vertex, FUNGUS_3D_GLSL.fragment],
].map(([pass, vertex, fragment]) => ({
  family: 'live-world',
  pass,
  file: `live-world-${pass}.frag.glsl`,
  vertexFile: `live-world-${pass}.vert.glsl`,
  sha256: hash(fragment),
  vertexSha256: hash(vertex),
  strippedBytes: glslBytes(vertex) + glslBytes(fragment),
  samplers: new Set([...glslSamplers(vertex), ...glslSamplers(fragment)]).size,
  vertex,
  fragment,
}));
const bakeVertex = { vertexFile: 'bake.vert.glsl', vertexSha256: hash(BAKE_VERTEX) };
const bake = GROUND_FAMILIES.flatMap(assembleFamily).map(({ family, pass, source, strippedBytes, samplers }) => ({ file: `${family}-${pass}.glsl`, family, pass, sha256: hash(source), strippedBytes, samplers: samplers.length, ...bakeVertex }));

// Collected in the same Vitest invocation as the budget dumps. Keeping the expected graph
// independent of the directory makes an interrupted or truncated dump visible.
if (process.env.GROUND_INVENTORY) {
  const dir = dirname(process.env.GROUND_INVENTORY);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, bakeVertex.vertexFile), BAKE_VERTEX);
  const linkedPairs = live.map(({ vertex, fragment, ...program }) => {
    writeFileSync(join(dir, program.vertexFile), vertex);
    writeFileSync(join(dir, program.file), fragment);
    return program;
  });
  writeFileSync(process.env.GROUND_INVENTORY, JSON.stringify([...linkedPairs, ...bake]));
}

it('gives every bake pass and both stages of every live program unique driver-check filenames', () => {
  expect(bake.length).toBeGreaterThan(0);
  const files = [bakeVertex.vertexFile, ...bake.map(program => program.file), ...live.flatMap(program => [program.file, program.vertexFile])];
  expect(new Set(files).size).toBe(files.length);
});
