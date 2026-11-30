/**
 * Map renderer selection: WebGPU (terrainGpu.ts) when the browser gives a hardware adapter, a device and
 * the preview pipeline, otherwise WebGL2 (TerrainGl). On Windows, Chrome and Edge run WebGL on
 * ANGLE/D3D11, whose HLSL compiler takes 10 to 40 s on the natural looks; WGSL skips that step.
 * `?renderer=webgl` forces WebGL2, `?renderer=webgpu` forces WebGPU (an error if it is unavailable).
 * The decision is taken before any context is created on the canvas: a canvas keeps its first context.
 * A lost WebGPU device is recreated by the renderer itself; if that fails it continues on WebGL2
 * (terrainGpu.ts).
 */
import { TerrainGl } from './terrainGl';
import { rendererOverride } from './rendererOverride';
import { noteDisplayFallback } from '../render/displayReport';

/** Public surface shared by both map renderers (TerrainGl's). */
export type TerrainRenderer = Pick<
  TerrainGl,
  | 'setBase'
  | 'setDetail'
  | 'setRenderV2Season'
  | 'setLook'
  | 'setEnhancedDetail'
  | 'setRetainedWater'
  | 'setWater'
  | 'setOverlay'
  | 'setGroundRoads'
  | 'setLandBackdrop'
  | 'setView'
  | 'setForest'
  | 'captureMap'
  | 'captureMapPatch'
  | 'redrawForCapture'
  | 'captureRegion'
  | 'captureWaterMask'
  | 'createSurfaceSampler'
  | 'heightAt'
  | 'variantReady'
  | 'redrawNow'
  | 'setLivePaused'
  | 'dispose'
  | 'drawMs'
  | 'renderWorldTile'
  | 'contentRevision'
  | 'contentChanges'
>;

export type TerrainBackend = 'webgl' | 'webgpu';

/** The backend forced by the page URL, if any (read at page load, rendererOverride.ts). */
export function requestedTerrainBackend(): TerrainBackend | undefined {
  return rendererOverride();
}

/** A map renderer drawing into `canvas`. When `canvas` already carries a WebGL2 context (shared with
 * another user), pass a fresh `webgpuCanvas`: the WebGPU renderer then draws there (terrainRendererCanvas). */
export async function createTerrainRenderer(canvas: HTMLCanvasElement, webgpuCanvas: HTMLCanvasElement = canvas): Promise<TerrainRenderer> {
  const requested = requestedTerrainBackend();
  if (requested !== 'webgl' && typeof navigator !== 'undefined' && navigator.gpu) {
    try {
      const { createTerrainGpu } = await import('./terrainGpu');
      const renderer = await createTerrainGpu(webgpuCanvas, requested === 'webgpu', canvas);
      if (renderer) return renderer;
      noteDisplayFallback('ground: WebGL2', 'no usable WebGPU adapter or device');
    } catch (error) {
      if (requested === 'webgpu') throw error;
      console.warn('WebGPU map renderer unavailable, using WebGL2:', error);
      noteDisplayFallback('ground: WebGL2', error);
    }
  }
  if (requested === 'webgpu') throw new Error('WebGPU indisponible pour la carte (?renderer=webgpu).');
  return new TerrainGl(canvas);
}

/** Starts the WebGPU map preparation (module chunk, device, shader modules, preview pipeline) in the background,
 * e.g. while the first map is generated; createTerrainRenderer then finds it ready. Only for the automatic choice (a forced backend keeps its own path). */
export function prewarmTerrainRenderer(): void {
  if (requestedTerrainBackend() !== undefined || typeof navigator === 'undefined' || !navigator.gpu) return;
  void import('./terrain/gpu/device').then(
    module => module.prepareTerrainGpu(),
    () => undefined,
  );
}

/** The canvas a renderer draws into: TerrainGl's own, or the WebGPU renderer's. */
export function terrainRendererCanvas(renderer: TerrainRenderer, glCanvas: HTMLCanvasElement): HTMLCanvasElement {
  return renderer instanceof TerrainGl ? glCanvas : ((renderer as { canvas?: HTMLCanvasElement }).canvas ?? glCanvas);
}

/** Which backend a renderer uses (for status lines); a WebGPU renderer reports WebGL2 after a definitive
 * device loss, when it forwards to a TerrainGl. */
export function terrainRendererBackend(renderer: TerrainRenderer): TerrainBackend {
  return renderer instanceof TerrainGl ? 'webgl' : ((renderer as { backend?: TerrainBackend }).backend ?? 'webgpu');
}
