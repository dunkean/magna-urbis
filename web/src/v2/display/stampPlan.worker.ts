/** Plans the illustration brush stamps once per world and look in Rust (material/brushes placement), off the page. */
import { loadCoreWasm } from '../../../../rust/bridge/wasmRuntime';
import { checkStampPlan } from '../../render/live/stampProducts';
import { STAMP_GRIDS, type StampRasters, type StampReply, type StampRequest } from './materialTileProtocol';

interface StampSourceBinding {
  set_float_raster(kind: string, x: number, y: number, width: number, n: number, data: Float32Array): void;
  set_byte_raster(kind: string, x: number, y: number, width: number, n: number, data: Uint8Array): void;
  register(handle: number): void;
  fork(): StampSourceBinding;
  brush_stamps(seed: number, optionsJson: string, geometryJson: string): Float32Array;
  free(): void;
}
type StampSourceConstructor = new (x: number, y: number, width: number, n: number, height: Float32Array) => StampSourceBinding;

let engine: StampSourceBinding | undefined;
let nextHandle = 0;

/** Registers the grids on `source` and makes it the engine; a failed registration frees it. */
function register(source: StampSourceBinding, rasters: StampRasters): void {
  try {
    for (const kind of STAMP_GRIDS) {
      const field = rasters[kind];
      if (!field) continue;
      const { x, y, width, n, data } = field;
      if (data instanceof Float32Array) source.set_float_raster(kind, x, y, width, n, data);
      else source.set_byte_raster(kind, x, y, width, n, data);
    }
    source.register(++nextHandle);
  } catch (error) {
    source.free();
    throw error;
  }
  engine?.free();
  engine = source;
}

async function run(message: StampRequest): Promise<StampReply> {
  const { id } = message;
  if (message.kind === 'source') {
    // The binding as this worker calls it (rust/crates/wasm/src/material.rs).
    const Source = ((await loadCoreWasm()) as { MaterialSource?: unknown }).MaterialSource as StampSourceConstructor | undefined;
    if (!Source) throw new Error('The active terrain WASM package lacks the brush stamp planner');
    const { height, rasters } = message;
    register(new Source(height.x, height.y, height.width, height.n, height.data), rasters);
    return { id, kind: 'configured' };
  }
  if (!engine) throw new Error('Brush stamp source is missing');
  if (message.kind === 'rasters') {
    register(engine.fork(), message.rasters);
    return { id, kind: 'configured' };
  }
  // wasm-bindgen copies the plan out of WASM memory, so it owns a transferable buffer.
  const plan = checkStampPlan(engine.brush_stamps(message.seed, JSON.stringify(message.options), JSON.stringify(message.geometry)));
  return { id, kind: 'stamps', plan };
}

let lane = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<StampRequest>) => {
  lane = lane.then(() =>
    run(data).then(
      reply => self.postMessage(reply, reply.kind === 'stamps' ? [reply.plan.buffer] : []),
      error => self.postMessage({ id: data.id, kind: 'error', error: error instanceof Error ? error.message : String(error) } satisfies StampReply),
    ),
  );
};
