import type { GroundModule, GroundTextureData } from '../module';
import { FOREST_PLANS, loadForestPlans } from '../../world/forestPlans';
import glsl from './crownHit.glsl?raw';
import plans from './forestPlans.glsl?raw';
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

// forest.rs crown search, second half: builds the alive crowns of the land-crown-cells table and adds them to the pixel's Hit.
export const crownHit: GroundModule = { name: 'crownHit', glsl: [frame, plans, glsl].join('\n'), requires: ['crowns', 'crownCells'], inputs: [], uniforms: () => ({}), textures };
