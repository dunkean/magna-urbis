import type { GroundBakeContext, GroundModule } from '../module';
import { standTable } from '../../vegetation/species';
import { FOREST_BIOMES, forestBiomeRow } from '../../../../../rust/bridge/terrainForestStature';
import glsl from './climate.glsl?raw';

// The zone climates, in ClimateZone discriminant order. Art rows: forest, soil, sward, bare, canopy, wet, landforms, pavement, gravel, pan.
type Row = readonly [number, number, number, number];
type Rgb = readonly [number, number, number];
interface ZoneClimate {
  art: readonly Row[];
  herb: readonly [Rgb, Rgb, Rgb, Rgb];
  leaf: Row;
  wet: Row;
  thaw: Row;
  rain: number;
  winterCooling: number;
  larch: number;
}

const PAN: Row = [0.8, 0.78, 0.72, 0.0];
const ZONES: readonly (readonly [string, ZoneClimate])[] = [
  [
    'temperate',
    {
      art: [[1.0, 0.12, 0.45, 0.25], [0.0, 0.0, 0.05, 1.0], [0.29, 0.39, 0.17, 0.35], [0.42, 0.36, 0.27, 0.2], [1.0, 1.0, 1.0, 0.1], [0.27, 0.38, 0.18, 0.0], [0, 0, 0, 0], [0.45, 0.43, 0.4, 0.0], [0.5, 0.46, 0.4, 0.0], PAN],
      herb: [
        [0.86, 0.8, 0.7],
        [0.98, 1.12, 0.9],
        [0.96, 1.06, 0.92],
        [1.06, 0.96, 0.78],
      ],
      leaf: [0.0, 0.62, 1.0, 0.85],
      wet: [1, 1, 1, 1],
      thaw: [0.0, 5.3, 0.0, 3.0],
      rain: 0.1,
      winterCooling: 1.0,
      larch: 0.0,
    },
  ],
  [
    'mediterranean',
    {
      art: [[0.62, 0.3, 0.45, 0.0], [0.35, 0.0, -0.1, 0.75], [0.5, 0.5, 0.36, 0.6], [0.78, 0.75, 0.66, 0.72], [1.06, 1.03, 0.86, 0.55], [0.4, 0.42, 0.28, 0.0], [0.0, 0.0, 0.05, 0.0], [0.63, 0.6, 0.53, 0.0], [0.66, 0.62, 0.54, 0.0], PAN],
      herb: [
        [0.9, 1.08, 0.86],
        [0.92, 1.12, 0.84],
        [1.18, 1.02, 0.74],
        [1.1, 0.98, 0.78],
      ],
      leaf: [0.82, 0.92, 1.0, 0.95],
      wet: [1, 1, 1, 1],
      thaw: [0, 0, 0, 0],
      rain: -0.75,
      winterCooling: 0.0,
      larch: 0.0,
    },
  ],
  [
    'continental',
    {
      art: [[1.0, 0.55, 0.55, 0.15], [0.0, 0.0, 0.05, 1.0], [0.33, 0.4, 0.2, 0.3], [0.4, 0.35, 0.27, 0.2], [0.97, 1.0, 1.0, 0.05], [0.28, 0.36, 0.2, 0.5], [0, 0, 0, 0], [0.45, 0.43, 0.4, 0.0], [0.5, 0.46, 0.4, 0.0], PAN],
      herb: [
        [0.85, 0.8, 0.72],
        [0.96, 1.12, 0.9],
        [0.97, 1.05, 0.93],
        [1.08, 0.94, 0.74],
      ],
      leaf: [0.0, 0.55, 1.0, 0.8],
      wet: [1, 1, 1, 1],
      thaw: [0.0, 10.5, 0.0, 4.0],
      rain: 0.25,
      winterCooling: 6.0,
      larch: 0.1,
    },
  ],
  [
    'nordic',
    {
      art: [[1.0, 0.92, 0.75, 0.45], [0.6, 0.0, 0.12, 0.95], [0.3, 0.36, 0.21, 0.4], [0.52, 0.5, 0.48, 0.55], [0.86, 0.95, 1.02, 0.1], [0.36, 0.33, 0.22, 1.0], [0.0, 0.04, 0.08, 0.0], [0.34, 0.35, 0.33, 0.6], [0.58, 0.57, 0.54, 0.0], PAN],
      herb: [
        [0.8, 0.76, 0.72],
        [0.94, 1.04, 0.88],
        [0.98, 1.04, 0.96],
        [1.08, 0.94, 0.76],
      ],
      leaf: [0.0, 0.4, 1.0, 0.75],
      wet: [1, 1, 1, 1],
      thaw: [0.0, 4.5, 0.0, 0.0],
      rain: 0.0,
      winterCooling: 7.0,
      larch: 0.12,
    },
  ],
  [
    'alpine',
    {
      art: [[1.0, 0.9, 0.85, 0.05], [0.3, 0.0, 0.0, 1.0], [0.33, 0.45, 0.19, 0.45], [0.6, 0.6, 0.58, 0.55], [0.9, 0.97, 1.0, 0.05], [0.3, 0.4, 0.2, 3.5], [0.0, 0.06, 0.1, 0.0], [0.42, 0.42, 0.41, 0.8], [0.64, 0.63, 0.61, 0.0], PAN],
      herb: [
        [0.85, 0.82, 0.76],
        [0.98, 1.1, 0.9],
        [1.0, 1.06, 0.96],
        [1.07, 0.95, 0.78],
      ],
      leaf: [0.0, 0.4, 1.0, 0.75],
      wet: [1, 1, 1, 1],
      thaw: [0, 0, 0, 0],
      rain: 0.15,
      winterCooling: 9.0,
      larch: 0.35,
    },
  ],
  [
    'arctic',
    {
      art: [[0.05, 0.98, 0.95, 0.45], [0.45, 0.0, 0.15, 0.9], [0.44, 0.44, 0.33, 0.6], [0.34, 0.33, 0.31, 0.55], [1.05, 1.0, 0.9, 0.15], [0.42, 0.4, 0.27, 2.0], [0.0, 0.14, 0.12, 0.0], [0.34, 0.33, 0.31, 1.0], [0.54, 0.53, 0.5, 0.0], PAN],
      herb: [
        [0.9, 0.88, 0.86],
        [0.92, 0.92, 0.84],
        [0.98, 1.02, 0.88],
        [1.12, 0.9, 0.72],
      ],
      leaf: [0.0, 0.3, 1.0, 0.65],
      wet: [1, 1, 1, 1],
      thaw: [0.0, 0.0, 0.0, -3.5],
      rain: 0.2,
      winterCooling: 6.0,
      larch: 0.0,
    },
  ],
  [
    'steppe',
    {
      art: [
        [0.22, 0.2, 0.5, 0.08],
        [0.0, 0.06, 0.0, 1.0],
        [0.58, 0.56, 0.34, 0.65],
        [0.58, 0.52, 0.4, 0.4],
        [1.05, 1.03, 0.86, 0.2],
        [0.42, 0.46, 0.27, 0.0],
        [0.0, 0.05, 0.0, 0.04],
        [0.5, 0.46, 0.4, 0.0],
        [0.6, 0.55, 0.45, 0.25],
        [0.76, 0.73, 0.66, 0.6],
      ],
      herb: [
        [0.92, 0.86, 0.76],
        [0.86, 1.14, 0.82],
        [1.06, 0.98, 0.84],
        [1.04, 0.94, 0.8],
      ],
      leaf: [0.0, 0.6, 1.0, 0.7],
      wet: [1, 1, 1, 1],
      thaw: [0, 0, 0, 0],
      rain: 0.3,
      winterCooling: 6.0,
      larch: 0.0,
    },
  ],
  [
    'desert',
    {
      art: [
        [0.12, 0.0, 1.0, 0.0],
        [0.25, 0.55, -0.2, 0.12],
        [0.72, 0.64, 0.4, 0.7],
        [0.85, 0.75, 0.48, 0.82],
        [1.0, 1.06, 0.86, 0.0],
        [0.3, 0.4, 0.2, 0.0],
        [0.45, 0.3, 0.06, 0.03],
        [0.36, 0.31, 0.27, 0.0],
        [0.73, 0.64, 0.45, 0.8],
        [0.89, 0.83, 0.67, 1.0],
      ],
      herb: [
        [0.9, 0.9, 0.92],
        [0.96, 1.02, 0.9],
        [1.08, 1.0, 0.88],
        [1.02, 0.97, 0.9],
      ],
      leaf: [0.9, 1.0, 1.0, 0.95],
      wet: [1, 1, 1, 1],
      thaw: [0, 0, 0, 0],
      rain: 0.0,
      winterCooling: 0.0,
      larch: 0.0,
    },
  ],
  [
    'savanna',
    {
      art: [
        [0.42, 0.0, 1.0, 0.1],
        [0.0, 0.1, 0.0, 1.0],
        [0.72, 0.61, 0.33, 0.8],
        [0.67, 0.46, 0.31, 0.5],
        [1.1, 1.05, 0.76, 0.6],
        [0.36, 0.42, 0.22, 0.0],
        [0.0, 0.0, 0.05, 0.02],
        [0.45, 0.32, 0.24, 0.0],
        [0.6, 0.44, 0.32, 0.3],
        [0.74, 0.67, 0.55, 0.12],
      ],
      herb: [
        [1.06, 1.0, 0.84],
        [1.02, 1.02, 0.85],
        [0.82, 0.98, 0.72],
        [0.95, 1.0, 0.76],
      ],
      leaf: [0.3, 0.55, 1.0, 0.8],
      wet: [0.2, 0.6, 1.6, 1.1],
      thaw: [0, 0, 0, 0],
      rain: 0.95,
      winterCooling: 0.0,
      larch: 0.0,
    },
  ],
  [
    'tropical',
    {
      art: [[1.0, 0.0, 1.0, 0.55], [0.0, 0.0, 0.1, 1.0], [0.22, 0.37, 0.14, 0.45], [0.52, 0.34, 0.23, 0.4], [1.02, 0.98, 1.0, 0.1], [0.36, 0.56, 0.24, 0.0], [0, 0, 0, 0], [0.45, 0.3, 0.22, 0.0], [0.5, 0.4, 0.3, 0.0], PAN],
      herb: [
        [1.1, 1.02, 0.82],
        [1.0, 1.02, 0.96],
        [0.92, 1.06, 0.92],
        [0.96, 1.04, 0.94],
      ],
      leaf: [0.85, 0.95, 1.0, 1.0],
      wet: [0.7, 0.9, 1.3, 1.2],
      thaw: [0, 0, 0, 0],
      rain: 0.45,
      winterCooling: 0.0,
      larch: 0.0,
    },
  ],
  [
    'wetland',
    {
      art: [[0.55, 0.08, 0.7, 1.0], [-0.4, 0.0, 0.45, 1.0], [0.31, 0.38, 0.2, 0.45], [0.23, 0.21, 0.15, 0.5], [1.0, 1.02, 0.9, 0.2], [0.3, 0.29, 0.18, 0.0], [0, 0, 0, 0], [0.4, 0.38, 0.34, 0.0], [0.45, 0.42, 0.36, 0.0], PAN],
      herb: [
        [0.92, 0.84, 0.7],
        [0.92, 1.14, 0.9],
        [0.96, 1.07, 0.92],
        [1.08, 0.95, 0.74],
      ],
      leaf: [0.0, 0.62, 1.0, 0.85],
      wet: [0.9, 1.35, 0.75, 1.0],
      thaw: [0.0, 5.3, 0.0, 3.0],
      rain: 0.0,
      winterCooling: 2.0,
      larch: 0.0,
    },
  ],
];

interface Calendar {
  thawSpring?: number;
  thawAutumn?: number;
  winterCold?: number;
  rain?: number;
  leafWinter?: number;
  leafSpring?: number;
  leafAutumn?: number;
  larch?: number;
  greenery?: number;
  snowPatches?: number;
  crownSnow?: number;
}

/**
 * A herb ratio to summer as the map colours take it. A dry season that reddens the herbs far past their green (the savanna's,
 * red 1.37, green 1.02 of summer) turned summer-green paint pink: there green is raised toward red / 1.4 and blue held under
 * 0.8 of green, so dry grass reads ochre. Milder warm shifts (temperate autumn and winter) are left as they are.
 */
export function ochreHerb([r, g, b]: readonly number[]): [number, number, number] {
  const warm = Math.min(1, Math.max(0, (r / g - 1.25) * 3));
  const green = g + (Math.max(g, r / 1.4) - g) * warm;
  return [r, green, b + (Math.min(b, green * 0.8) - b) * warm];
}

/** Landform thresholds for near-ground placement, in landEnv.glsl order. */
const mineralLimits = new Map(ZONES.map(([name, climate]) => [name, climate.art[6].map(share => (share > 0 ? 0.5 * Math.log((1 - share) / share) : Infinity))]));
export function landformLimits(zone?: string) {
  const limits = zone && mineralLimits.get(zone);
  return limits && limits.some(Number.isFinite) ? limits : undefined;
}

/** Base vegetation, exposed earth and rock (the zone's gravel) colours, shared with the lightweight city preview. */
export function groundBiomeTints(zone: string) {
  const art = (ZONES.find(([name]) => name === zone) ?? ZONES[0])[1].art;
  return { grass: art[2], earth: art[3], rock: art[8], grassCover: art[1][3] };
}

/** The season of the ground surface; the default season when the recipe has no surface terrain (a cavern keeps the temperate year without a zone). */
export function season(ctx: GroundBakeContext) {
  const { recipe } = ctx;
  const surface = recipe.terrain?.kind === 'surface' ? recipe.terrain : undefined;
  return zoneSeason(surface?.zone ?? undefined, surface?.calendar as Calendar | undefined, recipe.climate.date);
}

/** The tint of a zone's painted crowns and the colour of its open sward at a date: the standing trees seen from afar take both (world/treesLayer.ts). */
export function woodColours(zone: string | undefined, calendar: Calendar | undefined, at: number): { canopy: readonly number[]; open: readonly number[] } {
  const { art, herb } = zoneSeason(zone, calendar, at);
  return { canopy: art[4].slice(0, 3), open: herb.map((v, i) => v * art[2][i]) };
}

function zoneSeason(zone: string | undefined, calendar: Calendar = {}, at: number) {
  const zoneIndex = zone ? ZONES.findIndex(([name]) => name === zone) : -1;
  const year = ZONES[Math.max(0, zoneIndex)][1];
  const date = ((at % 1) + 1) % 1;
  const phase = date * 4;
  const quarter = Math.min(3, Math.floor(phase));
  const next = (quarter + 1) % 4;
  const fraction = phase - quarter;
  const interpolate = (values: readonly number[]) => values[quarter] + (values[next] - values[quarter]) * fraction;
  const leaf = interpolate([calendar.leafWinter ?? year.leaf[0], calendar.leafSpring ?? year.leaf[1], year.leaf[2], calendar.leafAutumn ?? year.leaf[3]]);
  const herb = year.herb[quarter].map((v, i) => v + (year.herb[next][i] - v) * fraction);
  const green = (tint: readonly number[]) => (calendar.greenery === undefined ? [...tint] : tint.map(v => 1 + (v - 1) * calendar.greenery!));
  return {
    date,
    zone: zoneIndex,
    broadleaf: leaf < 0.5 ? 0 : leaf,
    thaw: interpolate([year.thaw[0], calendar.thawSpring ?? year.thaw[1], year.thaw[2], calendar.thawAutumn ?? year.thaw[3]]),
    herb: green(herb),
    /** The herb tint at midsummer, which the authored summer palettes already carry. */
    summerHerb: green(year.herb[2]),
    rain: calendar.rain ?? year.rain,
    winterCooling: calendar.winterCold === undefined ? year.winterCooling : -calendar.winterCold,
    larch: calendar.larch ?? year.larch,
    wet: interpolate(year.wet),
    snowPatches: calendar.snowPatches ?? 0.4,
    crownSnow: calendar.crownSnow ?? 0.7,
    art: year.art,
  };
}

export const climate: GroundModule = {
  name: 'climate',
  glsl,
  requires: [],
  inputs: [],
  uniforms(ctx) {
    const s = season(ctx);
    const seed = ctx.recipe.seed >>> 0;
    const biome = FOREST_BIOMES[forestBiomeRow(1, s.zone + 1)];
    return {
      uClimateSeason: [s.date, s.broadleaf, s.thaw, s.rain],
      uClimateYear: [s.winterCooling, s.larch, s.wet, s.snowPatches],
      uClimateWorld: [s.crownSnow, s.zone, ctx.recipe.climate.temperature, ctx.recipe.climate.rainfall],
      uClimateHerb: s.herb,
      uClimateSeed: [seed & 0xffff, seed >>> 16],
      uClimateArt: s.art.flat(),
      uClimateCrown: [biome.broad, biome.needle, biome.young, biome.suppressed],
      uClimateGiant: [biome.giant, biome.giantWiden, standTable(Math.max(0, s.zone), ctx.configuration?.flora)],
    };
  },
};
