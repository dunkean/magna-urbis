import { DEFAULT_RIVER_INK, derivePalette, mapGround, SANS } from '../defaults';
import type { CityPaletteLook } from '../cityPalette';
import { landClassStyle } from '../landClasses';
import type { PresetSpec } from '../spec';
import { palette as parchment } from './parchment';

// Figure-ground poster: near-black buildings on white, grey land and water, one accent for the public buildings.
export const preset = {
  machineFallback: true,
  embed: { button: 'plan', progress: 'Drawing the map…' },
  label: ['Minimal', 'Minimal'],
  flatTown: true,
  hideInstallations: true,
  variants: ['minimal'],
  building: 'footprints',
  buildingDetail: 'minimal',
  simpleRivers: true,
  textGroups: ['places'],
  blocks: true,
  parcels: true,
  dayOnly: true,
} as const satisfies PresetSpec;

const palette = derivePalette(parchment, 'minimal', 'Minimal', {
  landClasses: landClassStyle({}),
  paper: '#ffffff',
  ink: '#1d1d1f',
  inkSoft: '#7b7b7e',
  fontFamily: SANS,
  hypso: [
    [0, '#ffffff'],
    [1, '#ffffff'],
  ],
  contour: '#9a9a9a',
  contourOpacity: 0.4,
  water: {
    stops: [
      [0, '#b4bfc6'],
      [0.12, '#dfe5e8'],
      [1, '#dfe5e8'],
    ],
    bandFraction: 0.016,
  },
  waterEdge: '#b4bfc6',
  riverEdge: '#b4bfc6',
  waterAboveLand: true,
  shade: 0.28,
  hatch: 0,
  grain: 0,
  frameKind: 'none',
  grid: null,
  waterLines: null,
  rippleOpacity: [0, 0, 0, 0],
  paleSeasons: { grass: '#eeeee6', autumn: '#e4ddcd' },
  land: { forest: '#d9ddd6', field: '#f6f5f2', meadow: '#f1f3ee', pasture: '#f4f5f1', orchard: '#e8ebe4', garden: '#e9ece5', marsh: '#e4e9ea', commons: '#f4f4f1' },
  landOpacity: 0.22,
  forestTint: 0.4,
  tex: { forest: false, field: false, meadow: false, pasture: false, orchard: false, garden: false, marsh: false, commons: false },
  landBlend: 'normal',
  hedgeOn: false,
  furrowAlpha: 0,
  furlongAlpha: 0,
  stripAlpha: [0, 0],
  roadFill: '#ffffff',
  roadEdge: '#8f8f92',
  trackFill: '#b9b9bb',
  farmRoof: '#262628',
  farmInk: '#262628',
  farmYard: '#f1f0ee',
  rural: { track: 0.55, way: 0.3, headland: 0 },
  bridgeDeck: '#ffffff',
  bridgeInk: '#333333',
  urban: { street: '#ffffff', streetEdge: '#d9d8d6', yard: '#f1f0ee', mass: '#262628', massEdge: '#262628', landmark: '#e4572e', landmarkEdge: '#e4572e', wall: '#1d1d1f', wallFill: '#1d1d1f', lit: null },
  lab: { town: '#1d1d1f', halo: '#ffffff', water: '#7d8d97', wood: '#7b857a', haloOp: 0.85 },
});

export const ground = mapGround(palette, {
  climateWaterTint: 0,
  buildings2d: 'flat',
  buildings3d: 'flat',
  buildingInk: { buildingEdge: '#f1f0ee' },
  cityPalette: 'poster',
  riverInk: { ...DEFAULT_RIVER_INK, banks: true },
  mapDrawing: { terrainTint: 'fixed', flatLanduse: true },
  suppressLotEnclosures: true,
});

const INK = '#262628',
  BLOCK = '#f1f0ee',
  wall = { edge: INK, fill: INK, tower: INK, gate: INK, dark: INK };
export const city: CityPaletteLook = {
  engravedPlan: {
    plain: true,
    ink: {
      ink: '#a9a9ab',
      inkSoft: '#d9d8d6',
      block: BLOCK,
      hatch: BLOCK,
      lot: BLOCK,
      yard: BLOCK,
      garden: '#e7eae3',
      place: '#ffffff',
      market: '#ffffff',
      common: '#e9ece5',
      reserve: BLOCK,
      footprint: '#d2d1cf',
      street: '#ffffff',
      streetEdge: '#d9d8d6',
      bridge: '#ffffff',
      ford: '#dfe5e8',
      quay: '#e6e5e3',
      mass: INK,
      landmark: '#e4572e',
      wall: INK,
      wallFill: INK,
      tower: INK,
    },
    snow: { block: 0, lot: 0, yard: 0, garden: 0.5, place: 0, market: 0, common: 0.5, reserve: 0, footprint: 0 },
    wall,
  },
  // One accent: whatever the town holds in common.
  footprints: { dwelling: INK, civic: '#e4572e', worship: '#e4572e', defence: '#e4572e', garden: '#c9cec4' },
  street: { fill: '#ffffff', casing: '#d9d8d6', casingAlpha: 0.8, casingPx: 0.5, track: '#c4c4c6', crossings: { timber: { fill: '#cfc6b8', casing: '#8f8a82' }, ford: { fill: '#dfe5e8', casing: '#9fb0ba' }, bridge: { fill: '#ffffff', casing: '#333333' } } },
  moat: { water: '#dfe5e8', edge: '#b4bfc6', dam: INK, earth: '#e9ece5' },
  glacis: { fill: '#f4f4f1', fillAlpha: 0.6, edge: '#b9b9bb', edgeAlpha: 0.4 },
  monochrome: true,
  nightStreet: '#242e3b',
};
