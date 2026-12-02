import type { GroundModule } from '../module';
import glsl from './crownStyle.glsl?raw';
import shadeGlsl from './crownShadeStyle.glsl?raw';
import brushGlsl from './physical/crownStyleBrush.glsl?raw';
import shadeBrushGlsl from './physical/crownShadeStyleBrush.glsl?raw';

// Crown style hooks, one module per family variant: land-crowns lists crownStyle or crownStyleBrush before 'crowns', and
// land-crown-shade lists crownShadeStyle or crownShadeStyleBrush before 'crownShade' (families/physical.ts, physical-looks.ts).
export const crownStyle: GroundModule = { name: 'crownStyle', glsl, requires: ['forestCommon'], inputs: [], uniforms: () => ({}) };
export const crownShadeStyle: GroundModule = { name: 'crownShadeStyle', glsl: shadeGlsl, requires: [], inputs: [], uniforms: () => ({}) };
export const crownStyleBrush: GroundModule = { name: 'crownStyleBrush', glsl: brushGlsl, requires: ['forestCommon', 'physicalBrushCrown'], inputs: [], uniforms: () => ({}) };
export const crownShadeStyleBrush: GroundModule = { name: 'crownShadeStyleBrush', glsl: shadeBrushGlsl, requires: ['physicalBrushCrown'], inputs: [], uniforms: () => ({}) };
