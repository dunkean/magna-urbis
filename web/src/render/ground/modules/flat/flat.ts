import type { MaterialRecipe } from '../../../style/spec';
import type { GroundModule } from '../../module';
import glsl from './flatPlanes.glsl?raw';
import pass from './flatPlanes.pass.glsl?raw';

export type FlatRecipeJson = Extract<MaterialRecipe, { kind: 'flat' }>;

/** Main of the "flat" pass: writes the ground planes. */
export const flatPlanesPass = pass;

// recipe.rs Sampler::Flat (mod.rs bake_tile: constant planes).
export const flatPlanes: GroundModule<FlatRecipeJson> = { name: 'flatPlanes', glsl, requires: [], inputs: [], uniforms: ({ recipe }) => ({ uFlatAlbedo: recipe.albedo, uFlatHeight: recipe.height }) };
