import type { GroundModule } from '../../module';
import glsl from './waterLook.glsl?raw';
import noneGlsl from './waterLookNone.glsl?raw';
import pass from './waterLook.pass.glsl?raw';
import readGlsl from './waterLookRead.glsl?raw';
import widthGlsl from './waterLookWidth.glsl?raw';

/** water/recipe.rs WaterLook and RiverWidth as uniforms (waterLook.glsl); a zoned Satellite recipe has no look (kind 0). */
export const waterLook: GroundModule = {
  name: 'waterLook',
  glsl,
  requires: ['noise', 'land', 'waterBase', 'waterLookWidth'],
  inputs: ['coast'],
  uniforms(ctx) {
    const water = ctx.recipe.water;
    // WaterRecipe::canonicalize: invisible water drops the look and the river width.
    const look = water.visible && (water.look?.kind === 'multiscale' || water.look?.kind === 'painted') ? water.look : undefined;
    const stops = look ? look.ramp.stops : [];
    const ramp = Array.from({ length: 8 }, (_, i) => (stops[i] ? [stops[i][0], ...stops[i][1]] : [0, 0, 0, 0])).flat();
    const ink = look?.ink;
    const lakeIce = look?.kind === 'multiscale' && water.lakes && look.lakeIce != null ? look.lakeIce : -1;
    return {
      uWaterLookKind: look ? (look.kind === 'multiscale' ? 1 : 2) : 0,
      uWaterLookStops: stops.length,
      uWaterLookRamp: ramp,
      uWaterLookRiver: [...(look?.kind === 'painted' ? look.river : [0, 0, 0]), look ? look.ramp.bandFraction : 1],
      uWaterLookDry: [...(ink?.dry ?? [0, 0, 0]), lakeIce],
      uWaterLookBed: ink?.bed ?? [0, 0, 0],
      uWaterLookIce: ink?.ice ?? [0, 0, 0],
      uWaterLookIceLine: ink?.iceLine ?? [0, 0, 0],
    };
  },
};

/** RiverWidth as a uniform for the river capsule queries (waterLookWidth.glsl). */
export const waterLookWidth: GroundModule = {
  name: 'waterLookWidth',
  glsl: widthGlsl,
  requires: [],
  inputs: [],
  uniforms: ctx => ({ uWaterLookWidth: ctx.recipe.water.visible && ctx.recipe.water.riverWidth && ctx.recipe.water.riverWidth !== 'physical' ? 1 : 0 }),
};

/**
 * Physical widths only (Satellite): the identity radius. Even unexecuted, the screen-width code in the capsule loops
 * cost land-crowns' dry-root test 1-2.5 ms per tile on the RTX 4090 (ground-bake:pass marks), so the Physical family
 * swaps this module in (GroundFamily.substitute) and its programs carry no width code.
 */
export const waterLookWidthPhysical: GroundModule = {
  name: 'waterLookWidthPhysical',
  glsl: `uniform int uWaterLookWidth; // always 0 here

vec2 waterLookRadius(vec2 radius, float fp) {
  return radius;
}
`,
  requires: [],
  inputs: [],
  uniforms: () => ({ uWaterLookWidth: 0 }),
};

/** Main of "water-look": reads water0..1 and fresh0..2, writes look0..1 (authored sea, estuary, fresh pigments and ice sheet). */
export const waterLookPass = pass;

/** The water-look words for water-ice and water-compose of the Physical looks family. */
export const waterLookRead: GroundModule = { name: 'waterLookRead', glsl: readGlsl, requires: ['waterLook'], inputs: [], uniforms: () => ({}) };

/** No authored water look: Satellite's water-ice and water-compose fold the look hooks away. */
export const waterLookNone: GroundModule = { name: 'waterLookNone', glsl: noneGlsl, requires: [], inputs: [], uniforms: () => ({}) };

/** The water-look pass modules: the authored pigments over the water-site and fresh words. */
export const waterLookStage: GroundModule = { name: 'waterLookStage', glsl: '', requires: ['waterLook', 'waterSite', 'waterBase'], inputs: ['coast'], uniforms: () => ({}) };
