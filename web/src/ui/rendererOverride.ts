/** `?renderer=webgl|webgpu` sets the ground backend for the page session. */
export type RendererOverride = 'webgl' | 'webgpu';

const query = typeof location === 'undefined' ? undefined : new URLSearchParams(location.search);
export const bakedGroundRequested = query?.get('ground') === 'baked';

const initial = ((): RendererOverride | undefined => {
  const value = query?.get('renderer');
  return value === 'webgl' || value === 'webgpu' ? value : undefined;
})();

/** The backend forced by the page URL at load, if any. */
export function rendererOverride(): RendererOverride | undefined {
  return bakedGroundRequested ? 'webgl' : initial;
}

/** Carries the page's renderer override into a query built from scratch. */
export function keepRendererOverride(params: URLSearchParams): URLSearchParams {
  if (initial) params.set('renderer', initial);
  if (bakedGroundRequested) params.set('ground', 'baked');
  return params;
}
