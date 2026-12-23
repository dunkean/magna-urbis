import { TerrainPipeline } from './wasmRuntime';
import type { TerrainSettings } from './terrain';
import { sourceDefinition } from './terrainDefinition';
import { phasorUniforms } from './terrainPhasor';

/** The fine erosion ridges of the CPU relief (Rust `phasor_field`, on every core with the threads package). */
export function applyPhasorCpu(values: Float32Array, settings: TerrainSettings): Float32Array {
  if (values.length !== sourceDefinition(settings).n ** 2) throw new Error('Phasor: source physique incompatible avec le pas de génération.');
  const [, seed, intensity, wavelength] = phasorUniforms(settings);
  return TerrainPipeline.phasor_field(values, settings.width, seed, wavelength, intensity);
}
