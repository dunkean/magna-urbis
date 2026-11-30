/** `?renderer=webgl|webgpu` sets the ground backend for the page session. */
export type RendererOverride = 'webgl' | 'webgpu';

const initial = ((): RendererOverride | undefined => {
  const value = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('renderer');
  return value === 'webgl' || value === 'webgpu' ? value : undefined;
})();

/** The backend forced by the page URL at load, if any. */
export function rendererOverride(): RendererOverride | undefined {
  return initial;
}

/** Carries the page's renderer override into a query built from scratch. */
export function keepRendererOverride(params: URLSearchParams): URLSearchParams {
  if (initial) params.set('renderer', initial);
  return params;
}
