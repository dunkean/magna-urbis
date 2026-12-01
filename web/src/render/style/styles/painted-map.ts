import { DEFAULT_RIVER_INK, V2_TRAITS, derivePalette } from '../defaults';
import type { CityPaletteLook } from '../cityPalette';
import type { GroundSpec, PaintedMapPaint, PresetSpec } from '../spec';
import { waterRamp } from '../../waterStyle';
import { palette as parchment } from './parchment';

const label = ['Painted map', 'Carte peinte'] as const;
export const preset = { label, variants: ['painted-map'], vegetation: 'procedural-canopy', town: 'physical', roof: 'v1', roads: 'ink', water: 'natural', text: { visible: false } } as const satisfies PresetSpec;

const water = {
  ...waterRamp('#a3c8ad', '#335e78'),
  stops: [
    [0, '#a3c8ad'],
    [0.28, '#639da2'],
    [1, '#335e78'],
  ],
} as const;
const street = { fill: '#f0e5c7', casing: '#766e57', casingAlpha: 0.76 } as const;
const stoneWall = { edge: '#504d40', fill: '#ddd6b9', tower: '#b88e61', gate: '#c7b89a', dark: '#4d483c' };

export const city = {
  street,
  stoneWall,
  planRoofsAtOverview: true,
  roofRelief: 1.65,
  moat: { water: '#78a5a2', edge: '#546e60', dam: '#9b8e73' },
  glacis: { fill: '#a0a289', fillAlpha: 0.35, edge: '#787c64', edgeAlpha: 0.35 },
  nightStreet: '#677784',
} as const satisfies CityPaletteLook;

const palette = {
  ...derivePalette(parchment, parchment.name, label[0], {
    paper: '#88917a',
    ink: '#474236',
    inkSoft: '#6f6a52',
    water,
    waterEdge: '#527771',
    roadEdge: street.casing,
    roadFill: street.fill,
    trackFill: '#c4b995',
    rural: { ink: '#d3c8a4', track: 0.8, way: 0.7, headland: 0.52 },
    bridgeDeck: '#d8d1b6',
    bridgeInk: '#686354',
    farmRoof: '#aa683b',
    farmInk: '#514134',
    farmYard: '#d7c6a3',
  }),
  riverFill: '#65959c',
};

// Display-space pigment. The kernel places the washes and marks in world metres.
const rgb = (r: number, g: number, b: number): readonly [number, number, number] => [r / 255, g / 255, b / 255];
const paint = {
  grass: rgb(135, 146, 117),
  moss: rgb(99, 119, 90),
  dryGrass: rgb(160, 162, 133),
  stone: rgb(157, 151, 129),
  town: rgb(152, 151, 127),
  sand: rgb(216, 205, 164),
  seaDeep: rgb(41, 79, 105),
  seaMiddle: rgb(72, 131, 146),
  seaShallow: rgb(149, 194, 169),
  waterLine: rgb(198, 219, 194),
  fieldInk: rgb(94, 98, 68),
  crops: [rgb(156, 112, 75), rgb(223, 208, 155), rgb(197, 173, 112), rgb(162, 175, 118)],
  orchard: rgb(167, 162, 109),
  wood: rgb(89, 113, 81),
  crownInk: rgb(38, 63, 49),
  crowns: [rgb(83, 125, 70), rgb(108, 153, 85), rgb(61, 102, 74), rgb(63, 107, 96)],
  glaze: rgb(230, 221, 193),
  grain: 0.018,
  beachWidth: 42,
  shelfWidth: 180,
  crownSpacing: 20,
  rowSpacing: 8,
} as const satisfies PaintedMapPaint;

export const ground = {
  definition: { id: 'painted-map', label: label[0], palette, traits: { ...V2_TRAITS, contours: false, waterAlwaysDrawn: false }, water },
  variantLabel: label,
  paintedMap: paint,
  cityPalette: 'painted-map',
  buildingInk: { building: '#ad6c40', buildingEdge: '#503b2c' },
  roadInk: { road: palette.roadFill, roadEdge: palette.roadEdge, track: palette.trackFill },
  riverInk: { ...DEFAULT_RIVER_INK, bed: '#cbb68f' },
  suppressPhysicalLanduse: true,
  suppressTownFills: true,
  suppressLotEnclosures: true,
} as const satisfies GroundSpec;
