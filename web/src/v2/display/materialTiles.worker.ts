import { loadCoreWasm, wasmThreadsInfo } from '../../../../rust/bridge/wasmRuntime';
import { MaterialRivers } from './materialRivers';
import { bakeMaterialTile } from './materialBake';
import { checkStampPlan } from '../../render/live/stampProducts';
import { MATERIAL_GRID_ORDER, materialTileRequest, validateMaterialPlanes, type MaterialConfiguration, type MaterialRasters, type MaterialReply, type MaterialRequest, type MaterialSource, type MaterialSourceIdentity } from './materialTileProtocol';

interface MaterialTileOutput {
  header(): string;
  take_bytes(): Uint8Array;
  free(): void;
}

interface MaterialSourceBinding {
  set_float_raster(kind: string, x: number, y: number, width: number, n: number, data: Float32Array): void;
  set_byte_raster(kind: string, x: number, y: number, width: number, n: number, data: Uint8Array): void;
  register(handle: number, identityJson: string): void;
  fork(): MaterialSourceBinding;
  configure(recipeJson: string, encodingJson: string): string;
  tile_cache_key(requestJson: string, capsules: Float32Array): string | undefined;
  bake_tile(requestJson: string, capsules: Float32Array): MaterialTileOutput;
  brush_stamps(optionsJson: string, geometryJson: string): Float32Array;
  free(): void;
}

type MaterialConstructor = new (x: number, y: number, width: number, n: number, height: Float32Array) => MaterialSourceBinding;
let engine: MaterialSourceBinding | undefined;
// wasm-bindgen copies results out of (possibly shared) WASM memory with slice(), so they own a plain transferable buffer.
function owned(view: Uint8Array): Uint8Array<ArrayBuffer>;
function owned(view: Float32Array): Float32Array<ArrayBuffer>;
function owned(view: Uint8Array | Float32Array): Uint8Array | Float32Array {
  if (!(view.buffer instanceof ArrayBuffer)) throw new Error('WASM results must own a transferable buffer');
  return view;
}
let nextHandle = 0;
let sourceHandle: number;
let configuration: MaterialConfiguration | undefined;
let identity: string | undefined;
let waterGeometry: { key: string; index: MaterialRivers } | undefined;
let frame: Pick<MaterialSource['height'], 'x' | 'y' | 'width'>;
const pendingTiles = new Map<number, boolean>();
const messageTurn = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

function retainRasters(source: MaterialSourceBinding, rasters: MaterialRasters): void {
  for (const kind of MATERIAL_GRID_ORDER) {
    if (kind === 'height') continue;
    const field = rasters[kind];
    if (!field) continue;
    const { x, y, width, n, data } = field;
    if (data instanceof Float32Array) source.set_float_raster(kind, x, y, width, n, data);
    else source.set_byte_raster(kind, x, y, width, n, data);
  }
}

function register(source: MaterialSourceBinding, rasters: MaterialRasters, sourceIdentity: MaterialSourceIdentity | null): void {
  const handle = ++nextHandle;
  try {
    retainRasters(source, rasters);
    source.register(handle, JSON.stringify(sourceIdentity));
  } catch (error) {
    source.free();
    throw error;
  }
  engine?.free();
  engine = source;
  sourceHandle = handle;
  identity = undefined;
}

async function retain(source: MaterialSource, sourceIdentity: MaterialSourceIdentity | null): Promise<void> {
  const wasm = (await loadCoreWasm()) as Awaited<ReturnType<typeof loadCoreWasm>> & { MaterialSource?: MaterialConstructor };
  if (!wasm.MaterialSource) throw new Error('The active terrain WASM package lacks the material tile producer');
  const { height, ...rasters } = source;
  register(new wasm.MaterialSource(height.x, height.y, height.width, height.n, height.data), rasters, sourceIdentity);
  frame = { x: height.x, y: height.y, width: height.width };
  configuration = waterGeometry = undefined;
}

async function run(message: Exclude<MaterialRequest, { kind: 'cancel' }>): Promise<void> {
  const { id } = message;
  const reply = (data: MaterialReply, transfer: Transferable[] = []) => self.postMessage(data, transfer);
  try {
    if (message.kind === 'start') {
      await loadCoreWasm();
      const { mode, threads } = wasmThreadsInfo();
      reply({ id, kind: 'configured', mode, threads });
      return;
    }
    if (message.kind === 'source') {
      await retain(message.source, message.sourceIdentity);
      reply({ id, kind: 'configured' });
      return;
    }
    const source = engine;
    if (!source) throw new Error('Material source is missing');
    if (message.kind === 'rasters') {
      register(source.fork(), message.rasters, message.sourceIdentity);
      reply({ id, kind: 'configured' });
      return;
    }
    if (message.kind === 'material') {
      const material = message.material;
      const { rivers, estuaries, riverRegime, cartographicRivers, waterGeometryKey } = material;
      const geometry = waterGeometry?.key === waterGeometryKey ? waterGeometry : { key: waterGeometryKey, index: new MaterialRivers(frame.x, frame.y, frame.width, rivers, estuaries, riverRegime, cartographicRivers) };
      identity = source.configure(JSON.stringify(material.recipe), JSON.stringify(material.heightEncoding));
      configuration = material;
      waterGeometry = geometry;
      reply({ id, kind: 'configured' });
      return;
    }
    const geometry = waterGeometry?.index;
    const activeIdentity = identity;
    if (!geometry || !activeIdentity || !configuration) throw new Error('Material source is unconfigured');
    if (message.kind === 'stamps') {
      const plan = checkStampPlan(source.brush_stamps(JSON.stringify(message.options), JSON.stringify(message.geometry)));
      reply({ id, kind: 'stamps', plan }, [plan.buffer]);
      return;
    }
    const { heightEncoding } = configuration;
    const { tile, stop } = message;
    const { x, y, pixels, gutter, metresPerPixel, level } = tile;
    const request = (address: typeof tile) => materialTileRequest(sourceHandle, activeIdentity, id, level, address);
    if (message.kind === 'key') {
      reply({ id, kind: 'key', key: source.tile_cache_key(JSON.stringify(request(tile)), geometry.forTile(tile)) });
      return;
    }
    const start = performance.now();
    const produce = (address: typeof tile) => {
      const wanted = request(address);
      const output = source.bake_tile(JSON.stringify(wanted), geometry.forTile(address));
      try {
        return validateMaterialPlanes(JSON.parse(output.header()), owned(output.take_bytes()), wanted, heightEncoding);
      } finally {
        output.free();
      }
    };
    const side = pixels + 2 * gutter;
    const cancelled = () => (stop ? Atomics.load(stop, 0) !== 0 : pendingTiles.get(id) === true);
    const result = await bakeMaterialTile(x, y, side, (left, top, size) => produce(size === side ? tile : { x: left, y: top, pixels: size, gutter: 0, metresPerPixel, level }), cancelled, stop ? undefined : messageTurn);
    if (result) reply({ id, kind: 'tile', tile: result, ms: performance.now() - start }, [result.bytes.buffer]);
    else reply({ id, kind: 'cancelled' });
  } catch (error) {
    reply({ id, kind: 'error', error: error instanceof Error ? error.message : String(error) });
  } finally {
    if (message.kind === 'tile') pendingTiles.delete(id);
  }
}

let lane = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<MaterialRequest>) => {
  if (data.kind === 'cancel') {
    if (pendingTiles.has(data.id)) pendingTiles.set(data.id, true);
    return;
  }
  if (data.kind === 'tile' && !data.stop) pendingTiles.set(data.id, false);
  lane = lane.then(() => run(data));
};
