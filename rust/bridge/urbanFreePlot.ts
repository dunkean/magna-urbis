import type { HouseOverrides, Polygon } from './housesContract';
import type { ArchitectureFunction } from './urbanArchitecture';
import type { ExecutionRuntime } from '../../web/src/ui/executionProfile';
import type { MassingPiece } from '../../web/src/render/cityMassing';
import { nativeRequest } from './nativeEngine';
import { loadCoreWasm } from './wasmRuntime';

export interface FreePlotRequest {
  role: string;
  culture: string;
  width: number;
  depth: number;
  seed: string;
  wealth: number;
  overrides?: Partial<Pick<HouseOverrides, 'roof' | 'floors' | 'roof_pitch_deg' | 'infill' | 'cladding'>>;
}

export interface FreePlotBuilding {
  pack: string;
  function: ArchitectureFunction;
  floors: number;
  height: number;
  parts: { label: string; shape: Polygon; massing: MassingPiece }[];
}

/** Coordinates are relative to the lot centre, with the street at +y. */
export async function urbanFreePlot(input: FreePlotRequest, runtime?: ExecutionRuntime): Promise<FreePlotBuilding> {
  if (runtime?.profile === 'local') return (await nativeRequest(runtime, '/urban', JSON.stringify({ ...input, kind: 'freePlot' }))).json();
  const wasm = (await loadCoreWasm()) as unknown as { urban_free_plot(request: string): string };
  return JSON.parse(wasm.urban_free_plot(JSON.stringify(input)));
}
