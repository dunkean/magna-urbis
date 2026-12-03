import type { GroundModule } from '../../module';
import diagnosticGlsl from './lookDiagnostic.glsl?raw';
import finishGlsl from './lookFinish.glsl?raw';
import glsl from './look.glsl?raw';

const CHANNELS = ['substrate', 'moisture', 'vegetation', 'snow'] as const;
const KINDS = { diagnostic: 1, neural: 2, multiscale: 3 } as const;

/** variants/mod.rs Appearance as uniforms (look.glsl); Satellite sends none (kind 0). */
export const physicalLook: GroundModule = {
  name: 'physicalLook',
  glsl,
  requires: ['noise', 'climate', 'land'],
  inputs: [],
  uniforms(ctx) {
    const a = ctx.recipe.appearance;
    return {
      // A paperWash appearance only reaches the cavern family (resolve.ts preparePhysicalAppearance), which reads no look.
      uPhysicalLookKind: a && a.kind !== 'paperWash' ? KINDS[a.kind] : 0,
      uPhysicalLookChannel: a?.kind === 'diagnostic' ? CHANNELS.indexOf(a.channel) : 0,
      uPhysicalLookBrushes: a?.kind === 'multiscale' && a.brushes ? 1 : 0,
    };
  },
};

/** The Diagnostic look colours for land-env, and its water finish for the water compose. */
export const physicalLookDiagnostic: GroundModule = { name: 'physicalLookDiagnostic', glsl: diagnosticGlsl, requires: ['physicalLook', 'land'], inputs: [], uniforms: () => ({}) };

/** Neural / brushed Multiscale finishes, run by the land-finish pass. */
export const physicalLookFinish: GroundModule = { name: 'physicalLookFinish', glsl: finishGlsl, requires: ['physicalLook', 'noise', 'landUse'], inputs: [], uniforms: () => ({}) };
