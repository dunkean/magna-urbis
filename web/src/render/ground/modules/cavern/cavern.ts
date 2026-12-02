/**
 * Cavern family modules (rust/crates/terrain/src/material/cavern.rs, water/cave.rs): the Underdark floor, rock walls and
 * soft rock field of a Physical recipe with `terrain: cavern`. Cave water reuses C's water passes over the recipe that
 * PhysicalTerrain::prepare / cavern::prepare_water build (`cavernContext`); the Cave look's pigment is composed here.
 * The underdark relief itself is carved at world generation (underdark.rs) and stays there.
 */
import type { MaterialConfiguration } from '../../../../v2/display/materialTileProtocol';
import type { GroundBakeContext, GroundModule, GroundTextureData, MaterialRecipeJson } from '../../module';
import commonGlsl from './cavernCommon.glsl?raw';
import composeGlsl from './cavernCompose.glsl?raw';
import composePass from './cavernCompose.pass.glsl?raw';
import floorGlsl from './cavernFloor.glsl?raw';
import floorPass from './cavernFloor.pass.glsl?raw';
import groundPass from './cavernGround.pass.glsl?raw';
import rockGlsl from './cavernRock.glsl?raw';
import rockPass from './cavernRock.pass.glsl?raw';
import wallGlsl from './cavernWall.glsl?raw';
import wallPass from './cavernWall.pass.glsl?raw';
import { vaultTexture } from './vault';

type CavernTerrain = Extract<NonNullable<MaterialRecipeJson['terrain']>, { kind: 'cavern' }>;
type Context = GroundBakeContext<MaterialRecipeJson>;

export const CAVERN_PASS_MAINS = { wall: wallPass, ground: groundPass, floor: floorPass, rock: rockPass, compose: composePass } as const;

export const isCavern = (recipe: { kind: string; terrain?: { kind: string } | null }): boolean => recipe.kind === 'physical' && recipe.terrain?.kind === 'cavern';

const cavernOf = (recipe: MaterialRecipeJson): CavernTerrain => recipe.terrain as CavernTerrain;

// river.rs RiverTile::try_new: under a cave every channel runs full. configuration.rivers holds the 9-float display segments
// (x0, y0, x1, y1, width0, width1, running, open, marker) that riverPack turns into capsules; marker >= 0 is a channel.
// (A 12-float stride here once shifted every record after the first: capsules from x = 1 flooded the floor in bands.)
const SEGMENT_FLOATS = 9;
function caveSegments(segments: Float32Array | undefined): Float32Array | undefined {
  if (!segments) return segments;
  const out = segments.slice();
  for (let at = 0; at + SEGMENT_FLOATS <= out.length; at += SEGMENT_FLOATS) if (out[at + 8] >= 0) out[at + 6] = 1;
  return out;
}

const configurations = new WeakMap<MaterialConfiguration, MaterialConfiguration>();

/** cavern::prepare_water (look Cave, no cold offset, thaw, drawdown, sea ice, waves or seasonal tint) and full-running
 * channels, so the shared water modules bind as WaterMaterial does under a cave. One configuration view per configuration;
 * its own water geometry key keeps riverPack from reusing a pack built from the unmodified segments. */
export function cavernContext(ctx: Context): Context {
  const water = ctx.recipe.water;
  const recipe: MaterialRecipeJson = { ...ctx.recipe, water: { ...water, ...(water.visible ? { look: { kind: 'cave' as const } } : {}), coldOffset: 0, thaw: 0, lakeDrawdown: 0, seaIce: null, waves: 0, fresh: [0, 0, 0, 0] } };
  let configuration = configurations.get(ctx.configuration);
  if (!configuration) {
    const { rivers, estuaries, waterGeometryKey } = ctx.configuration;
    configuration = { ...ctx.configuration, rivers: caveSegments(rivers), estuaries: caveSegments(estuaries), waterGeometryKey: `${waterGeometryKey}|cave` };
    configurations.set(ctx.configuration, configuration);
  }
  return { ...ctx, recipe, configuration };
}

export const cavernCommon: GroundModule = {
  name: 'cavernCommon',
  glsl: commonGlsl,
  requires: ['noise'],
  inputs: [],
  uniforms: ({ recipe }) => {
    const { darkness, fungi } = cavernOf(recipe);
    return { uCavernFungi: fungi, uCavernShade: (1 - 0.65 * darkness) / (1 - 0.65 * 0.45), uCavernPainted: Number(recipe.appearance?.kind === 'paperWash') };
  },
};

const EMPTY_VAULT = new Float32Array(1);

export const cavernWall: GroundModule = {
  name: 'cavernWall',
  glsl: wallGlsl,
  requires: ['cavernCommon', 'relief', 'rivers'],
  inputs: ['height', 'cave', 'coast', 'lakeCoverage'],
  uniforms: ({ source }) => ({ uCavernVaultRect: source.cave ? [source.cave.x, source.cave.y, source.cave.width, 0] : [0, 0, 1, 0] }),
  textures: ({ source, recipe }): readonly GroundTextureData[] | Promise<readonly GroundTextureData[]> => {
    // RegisteredSource::configure refuses a cavern without a cave mask; the family then never bakes, the texture is a stub.
    const cave = source.cave;
    if (!cave) return [{ name: 'uCavernVault', width: 1, height: 1, format: 'r32f', data: EMPTY_VAULT, filter: 'nearest' }];
    // Built in a worker (vault.ts): the family keeps its stand-ins until the section arrives.
    return vaultTexture(cave, source.height, cavernOf(recipe).roof).then(data => [{ name: 'uCavernVault', width: cave.n, height: cave.n, format: 'r32f', data, filter: 'nearest' }]);
  },
};

export const cavernFloor: GroundModule = { name: 'cavernFloor', glsl: floorGlsl, requires: ['cavernCommon', 'landUse', 'relief', 'rivers', 'land', 'waterSite'], inputs: ['cave', 'occupation'], uniforms: () => ({}) };
export const cavernRock: GroundModule = { name: 'cavernRock', glsl: rockGlsl, requires: ['cavernCommon'], inputs: [], uniforms: () => ({}) };
export const cavernCompose: GroundModule = { name: 'cavernCompose', glsl: composeGlsl, requires: ['cavernCommon', 'waterBase', 'waterSite'], inputs: [], uniforms: () => ({}) };
