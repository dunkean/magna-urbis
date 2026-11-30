import { waterRamp } from '../../waterStyle';
import type { Palette } from '../../styles';
import { derivePalette, mapGround, ALL_TEX } from '../defaults';
import type { PresetSpec } from '../spec';
import { palette as parchment } from './parchment';

// Dedicated Canvas presenter. During navigation its contour plate may use WebGL2.
export const preset = {
  machineFallback: true,
  embed: { button: 'plan', progress: 'Drawing the map…' },
  label: ['Minimal', 'Minimal'],
  flatTown: true,
  variants: ['minimal'],
  contours: true,
  relief: false,
  building: 'footprints',
  text: { look: 'sans' },
  textGroups: ['places'],
  blocks: true,
  dayOnly: true,
} as const satisfies PresetSpec;

const palette = derivePalette(parchment, 'minimal', 'Minimal', {
  paper: '#f4f1ea',
  ink: '#4a443d',
  inkSoft: '#a8957f',
  fontFamily: 'sans-serif',
  hypso: [
    [0, '#f4f1ea'],
    [0.6, '#e9e8db'],
    [1, '#e1ddd4'],
  ],
  landOpacity: 0.4,
  contourOpacity: 0,
  seaFill: '#bfd9e8',
  lakeFill: '#bfd9e8',
  waterEdge: '#9fc3d8',
  // Rivers are slightly brighter than the shore line: the ramp starts at the river colour, so a mouth joins without a seam.
  water: waterRamp('#a9cde2', '#bfd9e8'),
  riverEdge: '#a9cde2',
  shade: 0.3,
  hatch: 0,
  grain: 0,
  frameKind: 'none',
  grid: null,
  waterLines: null,
  rippleOpacity: [0, 0, 0, 0],
  land: { forest: '#d6e5cb', field: '#efe9d2', meadow: '#e4edd3', pasture: '#e6ecd6', orchard: '#dce9c8', garden: '#dde9cd', marsh: '#d5e4e0', commons: '#e8ead7' },
  tex: Object.fromEntries(Object.keys(ALL_TEX).map(key => [key, false])) as Palette['tex'],
  landBlend: 'normal',
  hedgeOn: false,
  furrowAlpha: 0,
  stripAlpha: [0, 0],
  roadFill: '#ffffff',
  roadEdge: '#cfc8bb',
  trackFill: '#c9c1b3',
  urban: { street: '#ffffff', streetEdge: '#cfc8bb', yard: '#eee6d8', mass: '#cdb99b', massEdge: '#725c47', landmark: '#b28755', landmarkEdge: '#624b35', wall: '#6f655b', wallFill: '#6f655b', shadow: null, lit: null },
  lab: { town: '#4a443d', halo: '#f4f1ea', water: '#4a443d', wood: '#4a443d' },
});

export const ground = mapGround(palette, { climateWaterTint: 0.35, buildings2d: 'flat', path: 'minimal' });
