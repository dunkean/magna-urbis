/**
 * Water passes of the Physical family (water/**): sea, coast surf, lakes, river channels and banks, fresh and sea ice.
 * water::apply runs as five tile passes after the land (C-passes.md): water-river (RiverTile::channel), water-fresh (lakes,
 * inland water, channel material), water-ice (fresh-ice sheet, iced sea colour), water-surf (estuary share, coast surf) and
 * water-compose (sea / fresh composition and the ground planes). Each stays small enough for FXC (C-fxc.md).
 * Only the look Satellite uses is ported: a zoned Physical recipe has no authored WaterLook (no Painted / Multiscale inks or
 * ramps, no Cave), physical river widths, natural water, no city water, no inlet raster. Map-wide constants Rust prepares once
 * (Winter::new, Coast::new, WaterRecipe::canonicalize) are folded into uniforms here.
 */
import { words, type GroundPass } from '../assemble';
import type { GroundBakeContext, GroundModule } from '../module';
import { waterLookPass } from './physical/waterLook';
import baseGlsl from './waterBase.glsl?raw';
import composeGlsl from './waterCompose.glsl?raw';
import composePass from './waterCompose.pass.glsl?raw';
import freshGlsl from './waterFresh.glsl?raw';
import freshPass from './waterFresh.pass.glsl?raw';
import icePass from './waterIce.pass.glsl?raw';
import riverPass from './waterRiver.pass.glsl?raw';
import riverStateGlsl from './waterRiverState.glsl?raw';
import siteGlsl from './waterSite.glsl?raw';
import surfGlsl from './waterSurf.glsl?raw';
import surfPass from './waterSurf.pass.glsl?raw';
import winterGlsl from './waterWinter.glsl?raw';

const TAU = 2 * Math.PI;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const fract = (v: number) => v - Math.floor(v);

/** crate::forest::forest_hash with u32 wrapping. */
export function forestHash(x: number, y: number, z: number, seed: number): number {
  let h = (Math.imul(x, 0x9e3779b9) ^ Math.imul(y, 0x85ebca6b) ^ Math.imul(z, 0xc2b2ae35) ^ seed) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** WaterRecipe::canonicalize as it affects the physical water sampler. */
function waterRecipe(ctx: GroundBakeContext) {
  const water = ctx.recipe.water;
  const sea = water.visible && water.seaInMaterial !== false;
  return { ...water, waves: sea ? water.waves : 0, seaIce: sea ? water.seaIce : undefined, lakeDrawdown: water.lakes ? water.lakeDrawdown : 0, proceduralLakeShore: water.lakes && water.proceduralLakeShore };
}

/** winter.rs Winter::new: warmest, coldest, phase and the coastal snow of the map's year. */
export function waterWinter(ctx: GroundBakeContext) {
  const { temperature, rainfall, date } = ctx.recipe.climate;
  const water = waterRecipe(ctx);
  const amplitude = 6 + 0.5 * Math.max(10 - temperature, 0);
  const warmest = temperature + amplitude,
    coldest = temperature - amplitude - water.coldOffset;
  const phase = 0.5 - 0.5 * Math.cos(TAU * fract(date + 1 - 0.08));
  // Winter::snow(0, perennial = true)
  const supply = rainfall / Math.max(10 * (warmest + coldest) + 280, 120);
  const retention = smooth(0.12, 0.7, supply);
  const seasonal = smooth(2, -5, coldest + (warmest - coldest) * phase + water.thaw) * retention;
  const coastSnow = smooth(0.325, 0.575, Math.max(seasonal, smooth(2.5, -2.5, warmest) * retention));
  return { warmest, coldest, rainfall, phase, thaw: water.thaw, seaIce: water.seaIce ?? -1, coastSnow };
}

const DRY_BED_ZONES = new Set(['mediterranean', 'steppe', 'desert', 'savanna']);

/** Every water uniform: the map-wide constants of WaterMaterial, Winter and Coast. */
export const waterBase: GroundModule = {
  name: 'waterBase',
  glsl: baseGlsl,
  requires: ['noise', 'land'],
  inputs: [],
  uniforms: ctx => {
    const water = waterRecipe(ctx);
    const { source, recipe } = ctx;
    const w = waterWinter(ctx);
    const seed = recipe.seed >>> 0;
    const coastal = !!source.coast;
    const seaInMaterial = water.seaInMaterial !== false;
    // coast.rs Coast::new, present only where the sea is in the material and has waves.
    const hash = forestHash(7, 3, 1, (seed + 771) >>> 0);
    const turn = 0.6 * ((hash & 1023) / 1023 - 0.5);
    const strength = coastal && seaInMaterial && water.waves > 0 ? Math.min(2, Math.max(0, water.waves)) : 0;
    const zone = recipe.terrain?.kind === 'surface' ? recipe.terrain.zone : undefined;
    return {
      uWaterSwitch: [+water.visible, +coastal, +seaInMaterial, +water.riverMouths],
      uWaterLakes: [+(water.lakes && !!source.lakeCoverage), +(water.lakes && !!source.lake), +water.proceduralLakeShore, water.lakeDrawdown],
      uWaterFresh: water.fresh,
      uWaterReach: water.reach,
      uWaterBed: water.bed,
      uWaterCoast: [Math.cos(turn), Math.sin(turn), 95 + (60 * ((hash >>> 10) & 255)) / 255, strength],
      uWaterMap: [source.height.width, +(!!zone && DRY_BED_ZONES.has(zone))],
      uWaterClimate: [w.warmest, w.coldest, w.rainfall, w.phase],
      uWaterIce: [w.thaw, w.seaIce, w.coastSnow, 0],
      uWaterSeed: [seed & 0xffff, seed >>> 16],
    };
  },
};

const none = () => ({});

/** Packing of the material and the LandSite fields water reads; the land-cover pass writes it (waterSitePack). */
export const waterSite: GroundModule = { name: 'waterSite', glsl: siteGlsl, requires: ['land'], inputs: [], uniforms: none };
/** RiverChannel and its two words between water-river and water-fresh. */
export const riverState: GroundModule = { name: 'riverState', glsl: riverStateGlsl, requires: [], inputs: [], uniforms: none };
export const waterFresh: GroundModule = { name: 'waterFresh', glsl: freshGlsl, requires: ['waterBase', 'waterSite', 'riverState', 'riverMouth', 'waterLook'], inputs: ['lake', 'lakeCoverage'], uniforms: none };
export const waterWinterModule: GroundModule = { name: 'waterWinter', glsl: winterGlsl, requires: ['waterBase', 'waterSite'], inputs: [], uniforms: none };
export const waterSurf: GroundModule = { name: 'waterSurf', glsl: surfGlsl, requires: ['waterBase', 'waterSite', 'riverMouth'], inputs: ['coast'], uniforms: none };
export const waterCompose: GroundModule = { name: 'waterCompose', glsl: composeGlsl, requires: ['waterBase', 'waterSite'], inputs: [], uniforms: none };

/** The two words land-cover writes for the water passes (waterSitePack). */
export const WATER_SITE_OUTPUTS = [
  { name: 'water0', format: 'rgba32ui' },
  { name: 'water1', format: 'rgba32ui' },
] as const;

const SITE_FRESH = ['water0', 'water1', 'fresh0', 'fresh1', 'fresh2'];

/**
 * The water tile passes, in order, after a pass that writes WATER_SITE_OUTPUTS. The last one writes the ground planes; a family
 * that composes its own water (painted-map, cavern) keeps the passes it needs by name.
 * - look 'none': no authored WaterLook. water-ice and water-compose take waterLookNone, so their programs carry no look code.
 * - look 'read': an authored WaterLook (Multiscale, Painted). water-look follows water-fresh and writes look0..1 (authored sea,
 *   estuary and fresh pigments, ink ice sheet); water-ice and water-compose read them through waterLookRead.
 */
export function waterPasses({ look }: { look: 'none' | 'read' }): GroundPass[] {
  const lookModule = look === 'read' ? 'waterLookRead' : 'waterLookNone';
  const lookReads = look === 'read' ? ['look0', 'look1'] : [];
  const passes: GroundPass[] = [
    { name: 'water-river', kind: 'tile', modules: ['riverChannel'], main: riverPass, reads: [], outputs: words('river', 2) },
    { name: 'water-fresh', kind: 'tile', modules: ['waterFresh'], main: freshPass, reads: ['water0', 'water1', 'river0', 'river1'], outputs: words('fresh', 3) },
    { name: 'water-ice', kind: 'tile', modules: [lookModule, 'waterWinter'], main: icePass, reads: [...SITE_FRESH, ...lookReads], outputs: words('ice', 1) },
    { name: 'water-surf', kind: 'tile', modules: ['waterSurf'], main: surfPass, reads: [...SITE_FRESH, 'ice0'], outputs: words('surf', 1) },
    { name: 'water-compose', kind: 'tile', modules: [lookModule, 'waterCompose', 'physicalLookDiagnostic'], main: composePass, reads: [...SITE_FRESH, 'ice0', 'surf0', ...lookReads] },
  ];
  if (look === 'none') return passes;
  const waterLook: GroundPass = {
    name: 'water-look',
    kind: 'tile',
    modules: ['waterLookStage'],
    main: waterLookPass,
    outputs: words('look', 2),
    reads: SITE_FRESH,
    // Without an authored look (invisible water drops it) water-ice and water-compose never read the look words.
    skip: context => context.recipe.kind !== 'physical' || !context.recipe.water.visible || !(context.recipe.water.look?.kind === 'multiscale' || context.recipe.water.look?.kind === 'painted'),
  };
  return [...passes.slice(0, 2), waterLook, ...passes.slice(2)];
}
