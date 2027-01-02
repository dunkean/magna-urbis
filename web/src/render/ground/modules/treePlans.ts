import type { GroundModule, GroundTextureData } from '../module';
import { PLANS_GLSL } from '../../vegetation/species';
import { FOREST_PLANS, loadForestPlans } from '../../world/forestPlans';
import glsl from './treePlans.glsl?raw';
import frame from '../../world/forestFrame.glsl?raw';

// Keep the sampler complete for the analytic style and after a decode failure. Never block the landscape on art.
const plain: GroundTextureData[] = [{ name: 'uForestPlans', width: 1, height: 1, format: 'rgba8', filter: 'nearest', data: new Uint8Array(4) }];
const textures: NonNullable<GroundModule['textures']> = ({ configuration, recipe, source }) => {
  if (!configuration.forestPlans || recipe.forest?.crowns === false || !source.forest) return plain;
  return loadForestPlans().then<GroundTextureData[], GroundTextureData[]>(
    data => [{ name: 'uForestPlans', width: data.width, height: data.height, format: 'rgba8', filter: 'mipmap', levels: FOREST_PLANS.levels, data }],
    error => {
      console.warn('Forest plan atlas unavailable, the ground keeps its analytic crowns', error);
      return plain;
    },
  );
};

// The pictures of the trees from above, and their half widths.
export const treePlans: GroundModule = { name: 'treePlans', glsl: [PLANS_GLSL, frame, glsl].join('\n'), requires: [], inputs: [], uniforms: () => ({}), textures };
