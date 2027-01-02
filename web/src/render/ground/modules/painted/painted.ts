import { canopyPigments } from './paintedCanopy';
/**
 * Painted map modules. The painted recipe reaches them as a Physical recipe carrying the
 * paint (`paintedContext`, families/painted-map.ts), which it builds for the
 * shared land and water samplers, so the climate, land use, stand, relief and water modules bind their usual uniforms.
 */
import type { MaterialRecipe } from '../../../style/spec';
import type { GroundBakeContext, GroundModule, GroundTextureData, MaterialRecipeJson } from '../../module';
import { groundBiomeTints, ochreHerb, season } from '../climate';
import { vegetationFloraTexture, vegetationMix, vegetationZone } from '../vegetationMix';
import { loadPaintedAtlas } from './paintedAtlas';
import { FIR_PLAN, VEGETATION_CROWN_ROWS } from '../vegetationAtlas';
import brushGlsl from './paintedBrush.glsl?raw';
import commonGlsl from './paintedCommon.glsl?raw';
import composeGlsl from './paintedCompose.glsl?raw';
import composePass from './paintedCompose.pass.glsl?raw';
import coverPass from './paintedCover.pass.glsl?raw';
import groundGlsl from './paintedGround.glsl?raw';
import groundPass from './paintedGround.pass.glsl?raw';
import orchardGlsl from './paintedOrchard.glsl?raw';
import treesGlsl from './paintedTrees.glsl?raw';
import treesPass from './paintedTrees.pass.glsl?raw';
import { DRAWN_CROWN_GLSL } from '../../../vegetation/drawnCrown';
import { PAINTED_PIGMENT, PAINTED_ROCK, PAINTED_STAMPS, PAINTED_STROKES, PAINTED_WASH } from './painted.params';

export type PaintedMapRecipe = Extract<MaterialRecipe, { kind: 'paintedMap' }>;
/** The Physical recipe of PaintedMapRecipe::prepare, with the painted recipe and the style's named parameters it came from. */
export type PaintedPhysicalRecipe = MaterialRecipeJson & { painted: PaintedMapRecipe['paintedMap']; params?: PaintedMapRecipe['params'] };

/** PaintedMapRecipe::prepare: no surf or sea in the material (the painted sea wash replaces it), no terrain, appearance or forest variant. */
export function paintedContext(ctx: GroundBakeContext<PaintedMapRecipe>): GroundBakeContext<PaintedPhysicalRecipe> {
  const painted = ctx.recipe.paintedMap;
  // The surface terrain carries the climate zone and calendar: the season's herbs, snow and leaves follow them as on Satellite.
  const recipe = {
    schemaVersion: ctx.recipe.schemaVersion,
    kind: 'physical',
    seed: painted.seed,
    climate: painted.climate,
    water: { ...painted.water, waves: 0, seaInMaterial: false },
    ...(painted.terrain && { terrain: painted.terrain }),
    painted,
    params: ctx.recipe.params,
  } as PaintedPhysicalRecipe;
  return { ...ctx, recipe };
}

const TAU = 2 * Math.PI;

/** The season's herb ratio to summer as painted: ochreHerb, then drawn toward its own luminance in cold climates (0.6 of the
 * way below 4 °C, none above 10 °C), so an alpine autumn sward reads straw, not orange; the leaves keep the autumn colour. */
export function paintedHerb(ratio: readonly number[], temperature: number): [number, number, number] {
  const ochre = ochreHerb(ratio);
  const t = Math.min(1, Math.max(0, (temperature - 4) / 6));
  const cold = 0.6 * (1 - t * t * (3 - 2 * t));
  const grey = 0.2126 * ochre[0] + 0.7152 * ochre[1] + 0.0722 * ochre[2];
  return ochre.map(v => v + (grey - v) * cold) as [number, number, number];
}

const paintedTextures: Partial<Record<'painted' | 'inked', Promise<readonly GroundTextureData[]>>> = {};

export const paintedCommon: GroundModule<PaintedPhysicalRecipe> = {
  name: 'paintedCommon',
  glsl: PAINTED_PIGMENT.declarations + PAINTED_WASH.declarations + commonGlsl,
  requires: ['noise', 'climate'],
  inputs: ['occupation', 'landDetail'],
  uniforms: context => {
    const { recipe, modelledTrees } = context;
    const { paint, water, seed, climate } = recipe.painted;
    const year = season(context);
    const zone = vegetationZone(recipe.terrain?.kind === 'surface' ? recipe.terrain.zone : undefined, climate.temperature, climate.rainfall);
    // Both the detailed tiles and the overview use the climate's exposed soil, dry herbs and rock.
    const { grass, earth, rock, grassCover } = groundBiomeTints(zone);
    const exposed = 1 - grassCover;
    const wash = (original: readonly number[], tint: readonly number[], share = exposed, value = 1): number[] => original.map((channel, i) => channel + (tint[i] * value - channel) * share);
    const { mean, tints } = canopyPigments(paint.crowns);
    return {
      uPaintGrass: wash(paint.grass, grass),
      uPaintMoss: wash(paint.moss, grass, exposed, 0.88),
      uPaintDryGrass: wash(paint.dryGrass, earth),
      uPaintStone: wash(paint.stone, rock, 0.5),
      uPaintStrata: paint.strata,
      uPaintTown: wash(paint.town, earth, 0.55 * exposed),
      uPaintSand: paint.sand,
      uPaintSeaDeep: paint.seaDeep,
      uPaintSeaMiddle: paint.seaMiddle,
      uPaintSeaShallow: paint.seaShallow,
      uPaintWaterLine: paint.waterLine,
      uPaintFieldInk: paint.fieldInk,
      uPaintOrchard: paint.orchard,
      uPaintWood: paint.wood,
      uPaintCrownInk: paint.crownInk,
      uPaintCrownMean: mean,
      uPaintCrownTints: tints,
      uPaintCrops: paint.crops.flat(),
      uPaintCrowns: paint.crowns.flat(),
      uPaintShape: [paint.grain, paint.beachWidth, paint.shelfWidth, paint.crownSpacing],
      // Sea contour lines keep the recipe's waves (the shared water recipe drops them); summer from the date.
      uPaintRows: [paint.rowSpacing, water.visible ? water.waves : 0, +recipe.painted.forest, (1 - Math.cos(climate.date * TAU)) * 0.5],
      uPaintFlora: [0, 0, 0, +water.visible],
      uPaintMix: vegetationMix(zone),
      uPaintSeed: [(seed >>> 0) & 0xffff, (seed >>> 0) >>> 16],
      uPaintModelledTrees: Number(!!modelledTrees),
      uPaintHerb: paintedHerb(
        year.herb.map((v, i) => v / year.summerHerb[i]),
        climate.temperature,
      ),
      ...PAINTED_PIGMENT.uniforms(recipe.params),
      ...PAINTED_WASH.uniforms(recipe.params),
    };
  },
  // The atlas PNGs are fetched: the family stays not ready, its stand-ins showing, until they decode. One promise for every
  // context, so a recipe change after the first load costs no extra frame.
  textures: ({ recipe }) => {
    const art = recipe.painted.paint.crownAtlas ?? 'painted';
    if (!paintedTextures[art]) {
      paintedTextures[art] = loadPaintedAtlas(art).then(atlas => [atlas, vegetationFloraTexture()] as const);
      // A failed load must not stick: the next context retries.
      paintedTextures[art].catch(() => delete paintedTextures[art]);
    }
    return paintedTextures[art];
  },
};

const none = () => ({});
export const paintedGround: GroundModule<PaintedPhysicalRecipe> = {
  name: 'paintedGround',
  glsl: PAINTED_STROKES.declarations + PAINTED_ROCK.declarations + groundGlsl,
  requires: ['paintedCommon', 'landUse', 'forestCommon', 'crops', 'snow', 'landClass'],
  inputs: ['height', 'coast'],
  uniforms: ({ recipe }) => ({ ...PAINTED_STROKES.uniforms(recipe.params), ...PAINTED_ROCK.uniforms(recipe.params) }),
};
export const paintedTrees: GroundModule<PaintedPhysicalRecipe> = {
  name: 'paintedTrees',
  glsl: PAINTED_STAMPS.declarations + `const int PAINT_ROWS = ${VEGETATION_CROWN_ROWS}, PAINT_FIR_CELL = ${FIR_PLAN.cell};\nconst float PAINT_FIR_LIGHT = ${FIR_PLAN.light};\n` + DRAWN_CROWN_GLSL + brushGlsl + treesGlsl,
  // forestCommon: draw and beachAt, for the woods roots' beach and cliff draw (paintWoodsRooted).
  requires: ['paintedCommon', 'landUse', 'stand', 'forestCommon', 'relief', 'rivers', 'waterSite'],
  inputs: ['forest'],
  uniforms: ({ recipe }) => PAINTED_STAMPS.uniforms(recipe.params),
};
export const paintedOrchard: GroundModule<PaintedPhysicalRecipe> = { name: 'paintedOrchard', glsl: orchardGlsl, requires: ['paintedTrees', 'orchardRows'], inputs: ['landClass'], uniforms: none };
export const paintedCompose: GroundModule<PaintedPhysicalRecipe> = { name: 'paintedCompose', glsl: composeGlsl, requires: ['paintedCommon', 'waterCompose'], inputs: ['height', 'coast'], uniforms: none };

export const PAINTED_PASS_MAINS = { ground: groundPass, cover: coverPass, trees: treesPass, compose: composePass } as const;
