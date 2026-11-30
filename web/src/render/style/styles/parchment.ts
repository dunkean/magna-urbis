import type { Palette } from '../../styles';
import { waterRamp } from '../../waterStyle';
import { ALL_TEX, mapGround } from '../defaults';
import type { PresetSpec } from '../spec';

// The pencil contours use a fixed elevation interval. The ground can draw engraved
// woods, with canopy ink in the overlay when the ground does not own the symbols.
// Edit the recipe defaults here, or the paper and inks below. Night uses parchment-night.ts.
export const preset = { variants: ['parchment', 'engraving', 'illuminated'], contours: true, fixedContours: true, vegetation: 'symbols', roads: 'wash', blocks: true, lightPreset: 'parchment-light' } as const satisfies PresetSpec;

// Paper, terrain tints, water, vegetation, town ink and lettering.
export const palette: Palette = {
  name: 'parchment',
  label: 'Parchment',
  paper: '#eee2c3',
  ink: '#4e3b28',
  inkSoft: '#7a6247',
  hypso: [
    [0, '#f0e5c8'],
    [0.35, '#e6d6ae'],
    [0.7, '#d6c091'],
    [1, '#c2a875'],
  ],
  shade: 0.9,
  hatch: 0,
  grain: 0.022,
  // Lake and river inks, with the near-shore gradient into the sea.
  seaFill: '#bccbc8',
  water: waterRamp('#5f7a7d', '#bccbc8'),
  lakeFill: '#bccbc8',
  waterEdge: '#5f7a7d',
  ripple: '#5d7e82',
  rippleOpacity: [0.9, 0.75, 0.6, 0.45],
  riverFill: '#5f7a7d',
  riverEdge: '#5f7a7d',
  waterLines: null,
  contour: '#8a6b47',
  contourOpacity: 0.5,
  contourIndexW: 1.9,
  frame: '#4e3b28',
  frameKind: 'double',
  accent: '#8a6b47',
  grid: null,
  fontFamily: "Georgia, 'Times New Roman', serif",
  // Fills and marks for fields, woods and grass.
  land: { field: '#e1cf94', meadow: '#bfca8e', pasture: '#cdd097', forest: '#94a86e', orchard: '#c6cb8a', garden: '#cdc78c', marsh: '#b4c5a6', commons: '#d3cc9b' },
  landOpacity: 0.62,
  landBlend: 'multiply',
  tex: ALL_TEX,
  treeShape: 'blob',
  stripA: '#e8d9a4',
  stripB: '#d9c488',
  stripAlpha: [0.55, 0.5],
  furrow: '#8d7443',
  furrowAlpha: 0.6,
  hedge: '#5f6d3d',
  hedgeOn: true,
  treeFill: '#98a57b',
  treeInk: '#596144',
  grass: '#5f7a3c',
  reed: '#4f7a72',
  orchardDot: '#55703a',
  // Roads, farms and the town plan.
  roadEdge: '#6a543b',
  roadFill: '#e9dbb4',
  trackFill: '#7a6248',
  rural: { track: 0.6, way: 0.42, headland: 0.32 },
  bridgeDeck: '#ece0bc',
  bridgeInk: '#4a3a28',
  farmRoof: '#c69b70',
  farmInk: '#4e3b28',
  farmYard: '#d8c79a',
  marker: '#8b2f1f',
  urban: {
    street: '#ebdeba',
    streetEdge: '#7a6248',
    yard: '#e6d6a8',
    garden: '#d3cf98',
    gardenInk: '#6f7a42',
    mass: '#4a3826',
    massEdge: '#f1e5c6',
    massEdgeW: 0.3,
    plotLine: '#5a4530',
    plotAlpha: 0.45,
    plotLightAlpha: 0.28,
    plotW: 0.14,
    place: '#ece0bf',
    placeInk: '#8a7050',
    wall: '#3b2c1c',
    wallFill: '#6b5540',
    wallScale: 1,
    towerScale: 1,
    blockEdge: '#5a4530',
    blockEdgeW: 0.4,
    landmark: '#9c7a55',
    landmarkEdge: '#4a3826',
    shadow: null,
    lit: null,
  },
  lab: { water: '#3f6468', wood: '#4a5a33', town: '#4e3b28', halo: '#eee2c3', haloOp: 0.8, areaCaps: 'small', waterItalic: true },
  cart: { fill: '#eee2c3', stroke: '#4e3b28', accent: '#4e3b28', ornate: false, op: 0.9 },
};

export const ground = mapGround(palette, { vegetation: 'canopy' });
