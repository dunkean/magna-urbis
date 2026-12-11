import { derivePalette, mapGround, SANS } from '../defaults';
import { landClassStyle } from '../landClasses';
import type { PresetSpec } from '../spec';
import { palette as parchment } from './parchment';

// Let the hillshade show through a flat town plan and the surrounding land-use washes.
export const preset = {
  machineFallback: true,
  embed: { button: 'plan', progress: 'Drawing the map…' },
  label: ['Minimal', 'Minimal'],
  flatTown: true,
  hideInstallations: true,
  variants: ['minimal'],
  building: 'footprints',
  buildingDetail: 'minimal',
  houseShadows: { opacity: 0.32, lengthScale: 1 },
  simpleRivers: true,
  text: { look: 'sans' },
  textGroups: ['places'],
  blocks: true,
  parcels: true,
  dayOnly: true,
} as const satisfies PresetSpec;

const palette = derivePalette(parchment, 'minimal', 'Minimal', {
  landClasses: landClassStyle({}),
  paper: '#ffffff',
  ink: '#222222',
  inkSoft: '#6b6b6b',
  fontFamily: SANS,
  hypso: [
    [0, '#ffffff'],
    [1, '#ffffff'],
  ],
  contour: '#9a9a9a',
  contourOpacity: 0.4,
  water: {
    stops: [
      [0, '#7d9fb8'],
      [0.12, '#dbe7ef'],
      [1, '#dbe7ef'],
    ],
    bandFraction: 0.016,
  },
  waterEdge: '#7d9fb8',
  riverEdge: '#7d9fb8',
  waterAboveLand: true,
  shade: 0.8,
  hatch: 0,
  grain: 0,
  frameKind: 'none',
  grid: null,
  waterLines: null,
  rippleOpacity: [0, 0, 0, 0],
  land: { forest: '#c4dab9', field: '#e7d9ad', meadow: '#dce8c5', pasture: '#e6ecd6', orchard: '#d1e1b5', garden: '#d6e4c9', marsh: '#c8dedb', commons: '#e8ead7' },
  landOpacity: 0.5,
  forestTint: 0.65,
  tex: { forest: false, field: false, meadow: false, pasture: false, orchard: false, garden: false, marsh: false, commons: false },
  landBlend: 'normal',
  hedgeOn: false,
  furrowAlpha: 0,
  furlongAlpha: 0,
  stripAlpha: [0, 0],
  roadFill: '#ffffff',
  roadEdge: '#5a5a5a',
  trackFill: '#8c8c8c',
  rural: { track: 0.55, way: 0.3, headland: 0 },
  bridgeDeck: '#ffffff',
  bridgeInk: '#333333',
  urban: {
    street: '#ffffff',
    streetEdge: '#cfc8bb',
    yard: '#eee6d8',
    mass: '#ffffff',
    massEdge: '#000000',
    landmark: '#ffffff',
    landmarkEdge: '#000000',
    wall: '#6f655b',
    wallFill: '#6f655b',
    shadow: { color: '#000000', alpha: preset.houseShadows.opacity, dx: 1.9, dy: 2.3, hatch: false },
    lit: null,
  },
  lab: { town: '#151515', halo: '#ffffff', water: '#3f6a88', wood: '#52664e', haloOp: 0.85 },
});

export const ground = mapGround(palette, { climateWaterTint: 0, buildings2d: 'flat', buildings3d: 'flat', cityPalette: 'growth', mapDrawing: { terrainTint: 'fixed', flatLanduse: true }, suppressLotEnclosures: true });
