/**
 * Capture of the engine requests for Rust replays (`__v2Test.captureRequests()`), in the engine worker. Off unless the
 * page's run asks for it (V2WorkerRequest.captureRequests): each capture point then costs one test of `sink`.
 *
 * One entry per engine stage (`sites`, `roads`, `quarters`, `parcels`, `programme`, `buildingSites`, `builtCapacity`,
 * `landuse`) and town, the last request of the run: its fields as the engine received them, and the raster it ran on
 * with its fields at the top level (n, width, height, water, waterLevel, geometry...), the fixture format of the Rust
 * examples (rust/crates/core/examples/urban_case_replay.rs, wall_probe.rs).
 */
export interface CapturedRequest {
  stage: string;
  town?: string;
  /** Count repeated calls without keeping earlier copies of the raster and plan. */
  count: number;
  request: Record<string, unknown>;
}

let sink: Map<string, CapturedRequest> | undefined;

export function beginRequestCapture(on: boolean): void {
  sink = on ? new Map() : undefined;
}
export const capturingRequests = (): boolean => !!sink;
/** `raster`: the settlement raster of the request (sent or retained by the engine). */
export function captureRequest(stage: string, town: string | undefined, request: Record<string, unknown>, raster?: object): void {
  if (!sink) return;
  const key = `${stage}|${town ?? ''}`;
  const count = (sink.get(key)?.count ?? 0) + 1;
  sink.set(key, { stage, ...(town ? { town } : {}), count, request: { ...request, ...raster } });
}
/** The requests of the run, and capture off. */
export function endRequestCapture(): CapturedRequest[] | undefined {
  const captured = sink && [...sink.values()];
  sink = undefined;
  return captured;
}
