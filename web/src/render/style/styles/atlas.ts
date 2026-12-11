import { derivePalette, mapGround, SANS } from '../defaults';
import { landClassStyle } from '../landClasses';
import type { PresetSpec } from '../spec';
import { palette as parchment } from './parchment';

// Hypsometric relief with contours, names, roofs and roads.
export const preset = { label: ['Atlas', 'Atlas'], variants: ['atlas'], contours: true, edges: true, town: 'roads-only', forestWashOnly: true, hideInstallations: true, volumesWithoutPlan: true, text: { look: 'sans' } } as const satisfies PresetSpec;

const palette = derivePalette(parchment, 'atlas', 'Atlas', {
  landClasses: landClassStyle({}),
  paper: '#f4f1e8',
  ink: '#33404a',
  inkSoft: '#5b6975',
  // Classic plate ramp (8 stops: the GPU ground reads no more): lowland green, light green, straw yellow, ochre, warm brown,
  // dark brown, then through rock grey to snow white.
  hypso: [
    [0, '#79b072'],
    [0.08, '#9cc787'],
    [0.2, '#cfdf9e'],
    [0.34, '#f0dd9a'],
    [0.5, '#e2b578'],
    [0.66, '#c38a5c'],
    [0.82, '#9d7360'],
    [1, '#efebe7'],
  ],
  shade: 0.84,
  grain: 0,
  // Shore stop = coastline and river ink; the shallows are light and the sea darkens offshore (positions in shore bands, about 100 m).
  water: {
    stops: [
      [0, '#4f8fc2'],
      [0.12, '#bfe0f3'],
      [2.5, '#a3d0ee'],
      [8, '#83bbe3'],
      [20, '#6aa5d6'],
    ],
    bandFraction: 0.016,
  },
  waterEdge: '#4f8fc2',
  ripple: '#e9f4fb',
  rippleOpacity: [0, 0, 0, 0],
  riverEdge: '#4a86b3',
  contour: '#8b5a3c',
  contourOpacity: 0.4,
  frame: '#33404a',
  accent: '#4a86b3',
  fontFamily: SANS,
  // The V2 overlay is transparent, so a tint lays its colour over the ramp: grass classes sit close to the lowland green and vanish into it.
  land: { field: '#ecd57e', meadow: '#b4d68e', pasture: '#bfda95', forest: '#66a65c', orchard: '#a4cd86', garden: '#c4dd98', marsh: '#94cbc0', commons: '#c3da9c' },
  landOpacity: 0.3,
  forestTint: 0.26,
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
  roadEdge: '#7b6c5c',
  roadFill: '#f4eedb',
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
  lab: { water: '#2f6d99', wood: '#2f6a34', town: '#33404a', halo: '#f4f1e8', waterItalic: true },
  cart: { fill: '#f4f1e8', stroke: '#33404a', accent: '#4a86b3' },
});

export const ground = mapGround(palette, { climateWaterTint: 0.4, town: 'roads-only', defaultPreset: 'atlas', cityPalette: 'atlas' });

export const atlasTownQuarters = ['#dfb973', '#90bdc7', '#c5a3ce', '#a0bc84', '#d29c8e', '#bdc4d5'];
