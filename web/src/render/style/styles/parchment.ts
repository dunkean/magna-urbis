import type { Palette } from '../../styles';
import { waterRamp } from '../../waterStyle';
import { ALL_TEX, mapGround } from '../defaults';
import type { PaperMountains, PresetSpec } from '../spec';
import { landClassStyle } from '../landClasses';

// The pencil contours use a fixed elevation interval. The ground can draw engraved
// woods, with canopy ink in the overlay when the ground does not own the symbols.
// Edit the recipe defaults here, or the paper and inks below. Night uses parchment-night.ts.
export const preset = {
  label: ['Parchment', 'Parchemin'],
  variants: ['parchment', 'illuminated'],
  contours: true,
  fixedContours: true,
  vegetation: 'symbols',
  roads: 'wash',
  blocks: true,
  houseShadows: { opacity: 0.3, lengthScale: 1 },
  // Light keeps the engraved woods: they are the sheet's trees, not a detail (a Light Parchment once showed bare forest
  // washes, with no 3D trees switch, on devices whose performance level picks Light).
  light: { flatLanduse: true },
} as const satisfies PresetSpec;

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
  // Vine rows, olive dots, paddy bunds, terrace contours... hatched over each refined class's own tint.
  landClasses: landClassStyle({ hatch: true }),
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

// Mountains per climate zone: a rock tint on steep faces, the lee hatch (sheet ink unless given) and banded ledges that follow
// the contours. A grey hatched alpine massif, warm banded outcrops in the desert.
const SHEET_HATCH = { rock: '#d9cdb0', share: 0.25, hatch: 0.3 } as const;
const COLD_INK = '#5b5f66';
const mountains: PaperMountains = {
  temperate: SHEET_HATCH,
  continental: SHEET_HATCH,
  wetland: SHEET_HATCH,
  mediterranean: { rock: '#e3dcc6', share: 0.4, hatch: 0.25, ledge: { bed: 12, ink: '#8a7a5c', amount: 0.2 } },
  alpine: { rock: '#cfcabd', share: 0.55, hatch: 0.5, hatchInk: COLD_INK, ledge: { bed: 8, ink: COLD_INK, amount: 0.35 } },
  nordic: { rock: '#d4d3cb', share: 0.45, hatch: 0.35, hatchInk: COLD_INK, ledge: { bed: 10, ink: '#6a6d70', amount: 0.25 } },
  arctic: { rock: '#d4d3cb', share: 0.45, hatch: 0.35, hatchInk: COLD_INK, ledge: { bed: 10, ink: '#6a6d70', amount: 0.25 } },
  steppe: { rock: '#d2bd8c', share: 0.3, hatch: 0.2 },
  savanna: { rock: '#d3b68a', share: 0.35, hatch: 0.15, ledge: { bed: 18, ink: '#9a6a45', amount: 0.3 } },
  desert: { rock: '#dcb98a', share: 0.5, hatch: 0, ledge: { bed: 14, ink: '#9a6a45', amount: 0.5 } },
  tropical: { rock: '#b9bf98', share: 0.3, hatch: 0.3, hatchInk: '#5f6a48' },
};

export const ground = mapGround(
  { ...palette, contourIndexW: 2.15, contourThinW: 1.22, urban: { ...palette.urban, shadow: { color: '#4e3b28', alpha: preset.houseShadows.opacity, dx: 1.9, dy: 2.3, hatch: false } } },
  {
    variantLabel: ['Parchment', 'Parchemin'] as const,
    climateWaterTint: 0.22,
    vegetation: 'canopy',
    groundWoods: true,
    paperSymbols: { density: 0.5, fill: '#89956e' },
    paperMountains: mountains,
    shadedLandBackdrop: true,
    paperCanopy: true,
    mapDrawing: { engravedVegetation: true, drawnCrowns: 'parchment' },
    // Dry beds in a slate grey ink over pale gravel: the brown of the old surveys read as one more path.
    riverInk: { intermittent: '#5f7a7d', dry: '#5e6e74', bed: '#d2d6d4', ice: '#e4e0d6', iceLine: '#8e9792' },
  },
);

/** Parchment plan, matched to the parchment map background (render/styles.ts PARCHMENT and its urban colours): ink
 * outlines, ochre hatched blocks, light lots, pale streets between dark ink casings, dark ink masses. */
export const parchmentTownInk = {
  ink: '#4e3b28',
  inkSoft: '#5a4530',
  block: '#e2cf9f',
  hatch: '#6b5236',
  lot: '#ece0bf',
  yard: '#e6d6a8',
  garden: '#d3cf98',
  place: '#d5cdb7',
  market: '#d9c9a1',
  common: '#cdd097',
  reserve: '#d8c79a',
  footprint: '#d9c393',
  street: '#ebdeba',
  streetEdge: '#5e4a34',
  bridge: '#ece0bc',
  ford: '#bccbc8',
  quay: '#dccfa8',
  mass: '#4a3826',
  landmark: '#7d5f40',
  wall: '#3b2c1c',
  wallFill: '#6b5540',
  tower: '#4e3b28',
};

export const parchmentTownHatch = { color: parchmentTownInk.hatch, alpha: 0.42, periodPx: 7, widthPx: 0.8 } as const;
export const parchmentTownSnow = { block: 0.6, lot: 0.65, yard: 0.5, garden: 0.9, place: 0.35, market: 0.3, common: 1, reserve: 1, footprint: 0.6 } as const;
export const parchmentWallTones = { edge: '#3b2c1c', fill: '#ece0bf', tower: '#4e3b28', gate: '#4a3826', dark: '#3b2c1c' };
