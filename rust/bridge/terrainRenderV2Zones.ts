import { CLIMATE_ZONES, type ClimateZone } from './terrainClimate';

/** Forest zone index. Zero uses the climate values without a zone override. */
export const renderV2ZoneUniform = (zone?: ClimateZone): number => (zone ? CLIMATE_ZONES.indexOf(zone) + 1 : 0);

type Tint = readonly [number, number, number];
type Year<T> = readonly [T, T, T, T];
/** The year of a climate zone. Every column runs winter, spring, summer, autumn. */
export interface ZoneSeason {
  /** Colour ratio of herbaceous ground. */
  herb: Year<Tint>;
  /** Fullness of deciduous crowns: 0 bare, 1 in full leaf. */
  leaf: Year<number>;
  /** Sea ice concentration. Coastal snow controls fast sheet versus drifting floes, independently of this amount. */
  seaIce: Year<number>;
  /** Water table of low flat ground, as a ratio. */
  wet: Year<number>;
  /** Low-ground snow of the map styles, and through it their fresh-water ice (waterRegime.ts). The satellite material
   * derives snow and fresh-water freezing from temperature; sea ice concentration follows the calendar. */
  snow: Year<number>;
  /** Rain regime: -1 all in winter, 1 all in summer. */
  rain: number;
  /** Winter cooling added to the annual temperature proxy (°C). */
  cool: number;
  /** Share of conifers that are larches: gold in autumn, bare in winter. */
  larch: number;
  /** Warming of the snow line (°C): maritime springs melt the snow long before the air proxy says so; negative values
   * bring the snow early (arctic autumn). Snow and fresh-water freezing follow it; sea ice changes sheet versus drift. */
  thaw?: Year<number>;
}
const NO_ICE: Year<number> = [0, 0, 0, 0],
  STEADY: Year<number> = [1, 1, 1, 1];
export const ZONE_SEASONS: Readonly<Record<ClimateZone, ZoneSeason>> = {
  temperate: {
    herb: [
      [0.86, 0.8, 0.7],
      [0.98, 1.12, 0.9],
      [0.96, 1.06, 0.92],
      [1.06, 0.96, 0.78],
    ],
    leaf: [0, 0.62, 1, 0.85],
    seaIce: NO_ICE,
    wet: STEADY,
    snow: [0.12, 0, 0, 0],
    rain: 0.1,
    cool: 1,
    larch: 0,
    thaw: [0, 5.3, 0, 3],
  },
  mediterranean: {
    herb: [
      [0.9, 1.08, 0.86],
      [0.92, 1.12, 0.84],
      [1.18, 1.02, 0.74],
      [1.1, 0.98, 0.78],
    ],
    leaf: [0.82, 0.92, 1, 0.95],
    seaIce: NO_ICE,
    wet: STEADY,
    snow: NO_ICE,
    rain: -0.75,
    cool: 0,
    larch: 0,
  },
  continental: {
    herb: [
      [0.85, 0.8, 0.72],
      [0.96, 1.12, 0.9],
      [0.97, 1.05, 0.93],
      [1.08, 0.94, 0.74],
    ],
    leaf: [0, 0.55, 1, 0.8],
    seaIce: NO_ICE,
    wet: STEADY,
    snow: [0.85, 0.05, 0, 0.05],
    rain: 0.25,
    cool: 6,
    larch: 0.1,
    thaw: [0, 10.5, 0, 4],
  },
  nordic: {
    herb: [
      [0.8, 0.76, 0.72],
      [0.94, 1.04, 0.88],
      [0.98, 1.04, 0.96],
      [1.08, 0.94, 0.76],
    ],
    leaf: [0, 0.4, 1, 0.75],
    seaIce: [0.75, 0, 0, 0],
    wet: STEADY,
    snow: [1, 0.25, 0, 0.1],
    rain: 0,
    cool: 7,
    larch: 0.12,
    thaw: [0, 4.5, 0, 0],
  },
  alpine: {
    herb: [
      [0.85, 0.82, 0.76],
      [0.98, 1.1, 0.9],
      [1, 1.06, 0.96],
      [1.07, 0.95, 0.78],
    ],
    leaf: [0, 0.4, 1, 0.75],
    seaIce: [0.55, 0, 0, 0],
    wet: STEADY,
    snow: [1, 0.35, 0, 0.2],
    rain: 0.15,
    cool: 9,
    larch: 0.35,
  },
  arctic: {
    herb: [
      [0.9, 0.88, 0.86],
      [0.92, 0.92, 0.84],
      [0.98, 1.02, 0.88],
      [1.12, 0.9, 0.72],
    ],
    leaf: [0, 0.3, 1, 0.65],
    seaIce: [0.82, 0.7, 0.62, 0.68],
    wet: STEADY,
    snow: [1, 0.8, 0.05, 0.55],
    rain: 0.2,
    cool: 6,
    larch: 0,
    thaw: [0, 0, 0, -3.5],
  },
  steppe: {
    herb: [
      [0.92, 0.86, 0.76],
      [0.86, 1.14, 0.82],
      [1.06, 0.98, 0.84],
      [1.04, 0.94, 0.8],
    ],
    leaf: [0, 0.6, 1, 0.7],
    seaIce: NO_ICE,
    wet: STEADY,
    snow: [0.6, 0, 0, 0.05],
    rain: 0.3,
    cool: 6,
    larch: 0,
  },
  desert: {
    herb: [
      [0.9, 0.9, 0.92],
      [0.96, 1.02, 0.9],
      [1.08, 1, 0.88],
      [1.02, 0.97, 0.9],
    ],
    leaf: [0.9, 1, 1, 0.95],
    seaIce: NO_ICE,
    wet: STEADY,
    snow: NO_ICE,
    rain: 0,
    cool: 0,
    larch: 0,
  },
  savanna: {
    herb: [
      [1.06, 1, 0.84],
      [1.02, 1.02, 0.85],
      [0.82, 0.98, 0.72],
      [0.95, 1, 0.76],
    ],
    leaf: [0.3, 0.55, 1, 0.8],
    seaIce: NO_ICE,
    wet: [0.2, 0.6, 1.6, 1.1],
    snow: NO_ICE,
    rain: 0.95,
    cool: 0,
    larch: 0,
  },
  tropical: {
    herb: [
      [1.1, 1.02, 0.82],
      [1, 1.02, 0.96],
      [0.92, 1.06, 0.92],
      [0.96, 1.04, 0.94],
    ],
    leaf: [0.85, 0.95, 1, 1],
    seaIce: NO_ICE,
    wet: [0.7, 0.9, 1.3, 1.2],
    snow: NO_ICE,
    rain: 0.45,
    cool: 0,
    larch: 0,
  },
  wetland: {
    herb: [
      [0.92, 0.84, 0.7],
      [0.92, 1.14, 0.9],
      [0.96, 1.07, 0.92],
      [1.08, 0.95, 0.74],
    ],
    leaf: [0, 0.62, 1, 0.85],
    seaIce: NO_ICE,
    wet: [0.9, 1.35, 0.75, 1],
    snow: [0.3, 0, 0, 0],
    rain: 0,
    cool: 2,
    larch: 0,
    thaw: [0, 5.3, 0, 3],
  },
};
/** Edits of the zone's year from the appearance panel. An absent field keeps the zone's value. */
export interface SeasonCalendar {
  thawSpring?: number;
  thawAutumn?: number;
  /** °C added to the winter low, like the thaws: negative is colder. */ winterCold?: number;
  rain?: number;
  leafWinter?: number;
  leafSpring?: number;
  leafAutumn?: number;
  larch?: number;
  seaIceWinter?: number;
  seaIceSpring?: number;
  seaIceSummer?: number;
  seaIceAutumn?: number;
  /** Strength of the seasonal colours of herbs and crops: 0 none, 1 the zone's, 2 doubled. */
  greenery?: number;
  /** Amplitude of the drifts that break snow into patches. */
  snowPatches?: number;
  /** Snow held by tree crowns where the ground is snowy: 0 bare crowns, 1 heavily laden. */
  crownSnow?: number;
}
export type SeasonCalendarKey = keyof SeasonCalendar;
/** Field, labels and range of each calendar control. */
export const SEASON_CALENDAR_FIELDS: readonly { key: SeasonCalendarKey; en: string; fr: string; min: number; max: number; step: number }[] = [
  { key: 'thawSpring', en: 'Spring thaw of the snow line (°C)', fr: 'Dégel de printemps de la limite des neiges (°C)', min: -10, max: 20, step: 0.5 },
  { key: 'thawAutumn', en: 'Autumn thaw of the snow line (°C)', fr: 'Dégel d’automne de la limite des neiges (°C)', min: -10, max: 20, step: 0.5 },
  { key: 'winterCold', en: 'Winter temperature shift (°C, negative is colder)', fr: 'Décalage de température hivernale (°C, négatif = plus froid)', min: -20, max: 10, step: 0.5 },
  { key: 'snowPatches', en: 'Snow patchiness', fr: 'Morcellement de la neige', min: 0, max: 1, step: 0.05 },
  { key: 'crownSnow', en: 'Snow on tree crowns', fr: 'Neige sur les houppiers', min: 0, max: 1, step: 0.05 },
  { key: 'rain', en: 'Rain regime (−1 winter, +1 summer)', fr: 'Régime des pluies (−1 hiver, +1 été)', min: -1, max: 1, step: 0.05 },
  { key: 'greenery', en: 'Seasonal colour strength', fr: 'Intensité des couleurs de saison', min: 0, max: 2, step: 0.05 },
  { key: 'leafWinter', en: 'Deciduous leaves in winter', fr: 'Feuillage caduc en hiver', min: 0, max: 1, step: 0.05 },
  { key: 'leafSpring', en: 'Deciduous leaves in spring', fr: 'Feuillage caduc au printemps', min: 0, max: 1, step: 0.05 },
  { key: 'leafAutumn', en: 'Deciduous leaves in autumn', fr: 'Feuillage caduc en automne', min: 0, max: 1, step: 0.05 },
  { key: 'larch', en: 'Larch share of conifers', fr: 'Part de mélèzes parmi les conifères', min: 0, max: 1, step: 0.05 },
  { key: 'seaIceWinter', en: 'Sea ice in winter', fr: 'Banquise en hiver', min: 0, max: 1, step: 0.02 },
  { key: 'seaIceSpring', en: 'Sea ice in spring', fr: 'Banquise au printemps', min: 0, max: 1, step: 0.02 },
  { key: 'seaIceSummer', en: 'Sea ice in summer', fr: 'Banquise en été', min: 0, max: 1, step: 0.02 },
  { key: 'seaIceAutumn', en: 'Sea ice in autumn', fr: 'Banquise en automne', min: 0, max: 1, step: 0.02 },
];
const SNOW_PATCHES = 0.4,
  CROWN_SNOW = 0.7;
/** The zone's own values, in calendar form. A map without a zone follows the temperate year. */
function zoneCalendar(zone: ClimateZone = 'temperate'): Required<SeasonCalendar> {
  const z = ZONE_SEASONS[zone],
    thaw = z.thaw ?? NO_ICE;
  return {
    thawSpring: thaw[1],
    thawAutumn: thaw[3],
    winterCold: -z.cool,
    rain: z.rain,
    leafWinter: z.leaf[0],
    leafSpring: z.leaf[1],
    leafAutumn: z.leaf[3],
    larch: z.larch,
    seaIceWinter: z.seaIce[0],
    seaIceSpring: z.seaIce[1],
    seaIceSummer: z.seaIce[2],
    seaIceAutumn: z.seaIce[3],
    greenery: 1,
    snowPatches: SNOW_PATCHES,
    crownSnow: CROWN_SNOW,
  };
}
const edited = (calendar?: SeasonCalendar): boolean => !!calendar && Object.values(calendar).some(value => typeof value === 'number' && Number.isFinite(value));
/** The zone's year with the panel's edits applied; herb colours are scaled by the colour strength. */
export function calendarSeason(zone: ClimateZone = 'temperate', calendar?: SeasonCalendar): ZoneSeason {
  const z = ZONE_SEASONS[zone];
  if (!edited(calendar)) return z;
  const c = { ...zoneCalendar(zone), ...Object.fromEntries(Object.entries(calendar!).filter(([, v]) => typeof v === 'number')) } as Required<SeasonCalendar>;
  const herb = z.herb.map(t => t.map(v => 1 + (v - 1) * c.greenery)) as unknown as Year<Tint>;
  return { ...z, herb, leaf: [c.leafWinter, c.leafSpring, 1, c.leafAutumn], seaIce: [c.seaIceWinter, c.seaIceSpring, c.seaIceSummer, c.seaIceAutumn], rain: c.rain, cool: -c.winterCold, larch: c.larch, thaw: [0, c.thawSpring, 0, c.thawAutumn] };
}
/** The weights of the four season centres, wrapping December into spring. */
export function seasonWeights(season: number): Year<number> {
  const at = (((season % 1) + 1) % 1) * 4,
    i = Math.floor(at) % 4,
    f = at - Math.floor(at),
    w = [0, 0, 0, 0];
  w[i] = 1 - f;
  w[(i + 1) % 4] = f;
  return w as unknown as Year<number>;
}

/** Fade Nordic and Alpine sea ice over the month either side of midwinter. The normal winter weight spans
 * six months. Keep the Arctic cycle and explicit spring, summer and autumn settings on the usual calendar. */
export function seaIceAt(zone: ClimateZone | undefined, ice: Year<number>, weights: Year<number>): number {
  const [winter, spring, summer, autumn] = weights;
  const t = Math.max(0, 3 * winter - 2);
  const peak = zone === 'nordic' || zone === 'alpine' ? t * t * (3 - 2 * t) : winter;
  return ice[0] * peak + ice[1] * spring + ice[2] * summer + ice[3] * autumn;
}
