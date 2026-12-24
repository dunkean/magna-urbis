import { DEFAULT_RIVER_INK, derivePalette, mapGround, SERIF } from '../defaults';
import { landClassStyle } from '../landClasses';
import type { PresetSpec } from '../spec';
import { palette as parchment } from './parchment';

// Printed atlas plate: soft hypsometric tints, bathymetric bands, serif names, roofs and roads.
export const preset = { label: ['Atlas', 'Atlas'], variants: ['atlas'], contours: true, edges: true, town: 'roads-only', forestWashOnly: true, hideInstallations: true, volumesWithoutPlan: true } as const satisfies PresetSpec;

const palette = derivePalette(parchment, 'atlas', 'Atlas', {
  landClasses: landClassStyle({}),
  paper: '#f7f4ea',
  ink: '#33404a',
  inkSoft: '#5b6975',
  // Classic plate ramp (8 stops: the GPU ground reads no more): lowland green, light green, straw yellow, ochre, warm brown,
  // dark brown, then through rock grey to snow white.
  hypso: [
    [0, '#c3d9b2'],
    [0.08, '#d3e1ba'],
    [0.2, '#e6eac6'],
    [0.34, '#f5ebc0'],
    [0.5, '#ecd3a0'],
    [0.66, '#d9b184'],
    [0.82, '#bd9479'],
    [1, '#f3eeea'],
  ],
  shade: 0.84,
  grain: 0,
  // Shore stop = coastline and river ink; the shallows are light and the sea darkens offshore (positions in shore bands, about 100 m).
  water: {
    stops: [
      [0, '#3a7ba6'],
      [0.12, '#d2e8f0'],
      [2.5, '#bbdbe9'],
      [8, '#a1cbe0'],
      [20, '#88b9d5'],
    ],
    bandFraction: 0.016,
  },
  waterEdge: '#3a7ba6',
  ripple: '#e9f4fb',
  rippleOpacity: [0, 0, 0, 0],
  riverEdge: '#4a86b3',
  contour: '#8b5a3c',
  contourOpacity: 0.4,
  frame: '#33404a',
  accent: '#4a86b3',
  fontFamily: SERIF,
  // The V2 overlay is transparent, so a tint lays its colour over the ramp: grass classes sit close to the lowland green and vanish into it.
  land: { field: '#ecd57e', meadow: '#b4d68e', pasture: '#bfda95', forest: '#66a65c', orchard: '#a4cd86', garden: '#c4dd98', marsh: '#94cbc0', commons: '#c3da9c' },
  landOpacity: 0.3,
  forestTint: 0.2,
  furlongAlpha: 0,
  waterAboveLand: true,
  tex: { field: false, meadow: false, pasture: false, forest: false, orchard: false, garden: false, marsh: true, commons: false },
  stripAlpha: [0, 0],
  furrowAlpha: 0,
  hedgeOn: false,
  rural: { track: 0.55, way: 0.3, headland: 0 },
  stripA: '#f4ecb4',
  stripB: '#e6dc92',
  furrow: '#a89a55',
  hedge: '#4f8a4a',
  treeFill: '#5fa35a',
  treeInk: '#2f6a34',
  grass: '#4c8f3f',
  reed: '#3a8f88',
  orchardDot: '#3f8a3a',
  roadEdge: '#9c4a38',
  roadFill: '#fbf6e6',
  trackFill: '#8a7660',
  bridgeDeck: '#f4eedb',
  bridgeInk: '#3b3b3b',
  farmRoof: '#d9a678',
  farmInk: '#5a4a3c',
  farmYard: '#e8dcae',
  marker: '#b3261e',
  urban: {
    street: '#f3edda',
    streetEdge: '#7b6c5c',
    yard: '#efe5c9',
    garden: '#d8e2ad',
    gardenInk: '#6f9a4f',
    mass: '#b4604a',
    massEdge: '#6e3526',
    plotLine: '#8a6a58',
    place: '#f1ead6',
    placeInk: '#9a8a70',
    wall: '#4a3c34',
    wallFill: '#8a7a6c',
    blockEdge: '#7a6252',
    landmark: '#7d4a8a',
    landmarkEdge: '#4a2a54',
  },
  lab: { water: '#2a6288', wood: '#3f6a3a', town: '#26303a', halo: '#f7f4ea', waterItalic: true },
  cart: { fill: '#f4f1e8', stroke: '#33404a', accent: '#4a86b3' },
});

export const ground = mapGround(palette, { climateWaterTint: 0.4, town: 'roads-only', defaultPreset: 'atlas', cityPalette: 'atlas', riverInk: { ...DEFAULT_RIVER_INK, banks: true } });

/** Town streets in the regional roads' inks; the roofs keep their materials' colours. */
export const atlasTown = {
  street: { fill: '#fbf6e6', casing: '#9c4a38', casingAlpha: 0.75, casingPx: 0.6, crossings: { timber: { fill: '#b49a6d', casing: '#514431' }, ford: { fill: '#b9d0d6', casing: '#6f8f9a' }, bridge: { fill: '#ddd3c2', casing: '#4d4740' } } },
  moat: { water: '#d2e8f0', edge: '#3a7ba6', dam: '#8f8778' },
} as const;

export const atlasTownQuarters = ['#dfb973', '#90bdc7', '#c5a3ce', '#a0bc84', '#d29c8e', '#bdc4d5'];
