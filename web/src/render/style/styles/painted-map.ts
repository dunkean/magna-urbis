import { DEFAULT_RIVER_INK, V2_TRAITS, YARD_TREE_SCALE, derivePalette } from '../defaults';
import type { CityPaletteLook } from '../cityPalette';
import type { GroundSpec, PaintedMapPaint, PresetSpec } from '../spec';
import { mixHex } from '../../cartography/geometry';
import { waterRamp } from '../../waterStyle';
import { palette as parchment } from './parchment';

const label = ['Painted map', 'Carte peinte'] as const;
export const preset = {
  embed: { button: 'painted', progress: 'Rendering painted map…', ground: 'satellite', quality: 'light', fullTown: true },
  label,
  variants: ['painted-map'],
  vegetation: 'procedural-canopy',
  town: 'physical',
  edges: true,
  roads: 'ink',
  water: 'natural',
  text: { visible: false },
} as const satisfies PresetSpec;

const water = {
  ...waterRamp('#89d4c2', '#204974'),
  stops: [
    [0, '#89d4c2'],
    [0.28, '#3196a2'],
    [1, '#204974'],
  ],
} as const;
// Match the material sampler's display-space value adjustment.
const value = 0.94;
const shade = (color: string): string => mixHex('#000000', color, value);
// A soft casing in the map's warm ink: a near-white bed in a near-black outline jumped out of the mid-value greens.
const street = { fill: shade('#fff0c8'), casing: shade('#65462f'), casingAlpha: 0.55, casingPx: 1.8, casingFeatherPx: 1.2, grain: 0.07 } as const;
const stoneWall = { edge: shade('#49463a'), fill: shade('#e5dfcb'), tower: shade('#966743'), gate: shade('#d8ceb6'), dark: shade('#403d33'), plainCap: true, curtainWidth: 6.8, fineCrenels: true } as const;

export const city = {
  street,
  stoneWall,
  planRoofsAtOverview: true,
  hairlineOutlines: true,
  uniformPlanEdges: true,
  bareYards: true,
  noCanopyMask: true,
  buildingValue: value,
  roofRelief: 1.9,
  roofShadeFloor: -0.22,
  // The culture's own covers (thatch, ichu, adobe, tile, slate...) as paint: livelier, under a warm light glaze.
  roofPaint: { saturation: 1.08, glaze: '#ead9b4', glazeShare: 0.16, jitter: 0.16 },
  // The strongest authored grain: weaker, the cover's weathering vanishes at the owner's 2.4 px/m.
  roofGrain: 1,
  roofInk: { color: shade('#211c18'), alpha: 0.84, widthPx: 0.75, innerWidthPx: 0.66, outerWidthPx: 0.84 },
  // The same pen outlines the elven tree dwellings and the myconid caps (roofEdges.ts).
  organicInk: true,
  houseInset: 0.34,
  houseShadows: { opacity: 0.53, lengthScale: 1.12 },
  roofFittings: { chimney: 1.1, skylight: 0.82 },
  // The owner's reviews: bigger garden trees, ink a third heavier than the brush mock, longer and darker shadows.
  townTrees: { yardScale: YARD_TREE_SCALE, ink: shade('#282d20'), inkWeight: 1.3, shadowAlpha: 0.5, shadowLength: 0.55 },
  moat: { water: shade('#78a5a2'), edge: shade('#546e60'), dam: shade('#9b8e73') },
  glacis: { fill: shade('#a0a289'), fillAlpha: 0.35, edge: shade('#787c64'), edgeAlpha: 0.35 },
  nightStreet: shade('#677784'),
  // paintedCommon.glsl PAINT_SNOW: roofs under the ground's warm paper white.
  roofSnow: [0.925, 0.93, 0.915],
} as const satisfies CityPaletteLook;

const palette = {
  ...derivePalette(parchment, parchment.name, label[0], {
    paper: shade('#d4b96c'),
    ink: shade('#474236'),
    inkSoft: shade('#6f6a52'),
    water,
    waterEdge: '#394c43',
    roadEdge: street.casing,
    roadFill: street.fill,
    trackFill: shade('#e6ca94'),
    rural: { ink: shade('#ecd6a7'), track: 0.62, way: 0.5, headland: 0.36 },
    bridgeDeck: shade('#d8d1b6'),
    bridgeInk: shade('#686354'),
    farmRoof: shade('#aa683b'),
    farmInk: shade('#514134'),
    farmYard: shade('#d7c6a3'),
  }),
  riverFill: '#4a9ea3',
};

// Display-space pigment. The kernel places the washes and marks in world metres.
const rgb = (r: number, g: number, b: number): readonly [number, number, number] => [r / 255, g / 255, b / 255];
const paint = {
  grass: rgb(207, 191, 110),
  moss: rgb(119, 126, 62),
  dryGrass: rgb(222, 181, 111),
  stone: rgb(134, 101, 83),
  // Arid rock beds (paintedGround.glsl paintRock): the only orange of the rock.
  strata: rgb(190, 138, 92),
  town: rgb(207, 180, 130),
  sand: rgb(249, 218, 154),
  seaDeep: rgb(32, 73, 116),
  seaMiddle: rgb(49, 150, 162),
  seaShallow: rgb(137, 212, 194),
  waterLine: rgb(193, 244, 208),
  fieldInk: rgb(86, 62, 33),
  crops: [rgb(157, 111, 73), rgb(238, 215, 144), rgb(224, 181, 83), rgb(158, 165, 78)],
  orchard: rgb(157, 153, 81),
  wood: rgb(59, 75, 43),
  crownInk: rgb(44, 43, 26),
  crowns: [rgb(96, 116, 49), rgb(144, 151, 63), rgb(57, 91, 56), rgb(45, 80, 68)],
  grain: 0.028,
  beachWidth: 42,
  shelfWidth: 180,
  crownSpacing: 20,
  rowSpacing: 8,
} as const satisfies PaintedMapPaint;

export const ground = {
  definition: { id: 'painted-map', label: label[0], palette, traits: { ...V2_TRAITS, contours: false, waterAlwaysDrawn: false }, water },
  variantLabel: label,
  paintedMap: { ...paint, crownAtlas: 'inked' },
  cityPalette: 'painted-map',
  buildingInk: { buildingEdge: shade('#503b2c') },
  roadInk: { road: palette.roadFill, roadEdge: palette.roadEdge, track: palette.trackFill },
  // Dry beds: pale grey gravel inside blue-grey stone banks, so a wadi never reads as a sandy track.
  riverInk: { ...DEFAULT_RIVER_INK, dry: '#71858c', bed: '#ced4d2' },
  suppressPhysicalLanduse: true,
  suppressTownFills: true,
  suppressLotEnclosures: true,
} as const satisfies GroundSpec;
