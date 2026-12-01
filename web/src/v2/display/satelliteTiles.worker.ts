import { loadCoreWasm, wasmThreadsInfo } from '../../../../rust/bridge/wasmRuntime';
import { SatelliteRivers } from './satelliteRivers';
import { bakeSatelliteTile } from './satelliteBake';
import { MATERIAL_GRID_ORDER, materialTileRequest, satelliteEncoding, satelliteRecipe, validateSatellitePlanes, type SatelliteMaterial, type SatelliteRasters, type SatelliteReply, type SatelliteRequest, type SatelliteSource } from './satelliteTileProtocol';

interface MaterialTileOutput {
  header(): string;
  take_bytes(): Uint8Array;
  free(): void;
}

interface MaterialSource {
  set_float_raster(kind: string, x: number, y: number, width: number, n: number, data: Float32Array): void;
  set_byte_raster(kind: string, x: number, y: number, width: number, n: number, data: Uint8Array): void;
  register(handle: number, identityJson: string): void;
  fork(): MaterialSource;
  configure(recipeJson: string, encodingJson: string): string;
  bake_tile(requestJson: string, capsules: Float32Array): MaterialTileOutput;
  free(): void;
}

type MaterialConstructor = new (x: number, y: number, width: number, n: number, height: Float32Array) => MaterialSource;
let engine: MaterialSource | undefined;
let nextHandle = 0;
let sourceHandle: number | undefined;
let configured: { material: SatelliteMaterial; identity: string } | undefined;
let waterGeometry: { key: string; index: SatelliteRivers } | undefined;
let frame: Pick<SatelliteSource['height'], 'x' | 'y' | 'width'>;
const pendingTiles = new Map<number, boolean>();
const messageTurn = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

function retainRasters(source: MaterialSource, rasters: SatelliteRasters): void {
  for (const kind of MATERIAL_GRID_ORDER) {
    if (kind === 'height') continue;
    const field = rasters[kind];
    if (!field) continue;
    const { x, y, width, n, data } = field;
    if (data instanceof Float32Array) source.set_float_raster(kind, x, y, width, n, data);
    else source.set_byte_raster(kind, x, y, width, n, data);
  }
}

async function retain(source: SatelliteSource): Promise<void> {
  const wasm = (await loadCoreWasm()) as Awaited<ReturnType<typeof loadCoreWasm>> & { MaterialSource?: MaterialConstructor };
  if (!wasm.MaterialSource) throw new Error('The active terrain WASM package lacks the tile producer');
  const { height, ...rasters } = source;
  const next = new wasm.MaterialSource(height.x, height.y, height.width, height.n, height.data);
  try {
    retainRasters(next, rasters);
  } catch (error) {
    next.free();
    throw error;
  }
  engine?.free();
  engine = next;
  sourceHandle = undefined;
  configured = undefined;
  frame = { x: height.x, y: height.y, width: height.width };
  waterGeometry = undefined;
}

function configure(source: MaterialSource, material: SatelliteMaterial): string {
  return source.configure(JSON.stringify(satelliteRecipe(material)), JSON.stringify(satelliteEncoding(material)));
}

function patchRasters(source: MaterialSource, rasters: SatelliteRasters): void {
  if (!Object.values(rasters).some(Boolean)) return;
  if (sourceHandle === undefined) {
    retainRasters(source, rasters);
    return;
  }
  const next = source.fork();
  const handle = ++nextHandle;
  try {
    retainRasters(next, rasters);
    next.register(handle, 'null');
    if (configured) configured = { material: configured.material, identity: configure(next, configured.material) };
  } catch (error) {
    next.free();
    throw error;
  }
  source.free();
  engine = next;
  sourceHandle = handle;
}

async function run(message: Exclude<SatelliteRequest, { kind: 'cancel' }>): Promise<void> {
  const { id } = message;
  const reply = (data: SatelliteReply, transfer: Transferable[] = []) => self.postMessage(data, transfer);
  try {
    if (message.kind === 'start') {
      await loadCoreWasm();
      const { mode, threads } = wasmThreadsInfo();
      reply({ id, kind: 'configured', mode, threads });
    } else if (message.kind === 'source') {
      await retain(message.source);
      reply({ id, kind: 'configured' });
    } else {
      if (!engine) throw new Error('Satellite material source is missing');
      const source = engine;
      if (message.kind === 'rasters') {
        patchRasters(source, message.rasters);
        reply({ id, kind: 'configured' });
      } else if (message.kind === 'material') {
        const material = message.material;
        const { rivers, estuaries, riverRegime, waterGeometryKey } = material;
        const geometry = waterGeometry?.key === waterGeometryKey ? waterGeometry : { key: waterGeometryKey, index: new SatelliteRivers(frame.x, frame.y, frame.width, rivers, estuaries, riverRegime) };
        if (sourceHandle === undefined) {
          const handle = ++nextHandle;
          source.register(handle, 'null');
          sourceHandle = handle;
        }
        configured = { material, identity: configure(source, material) };
        waterGeometry = geometry;
        reply({ id, kind: 'configured' });
      } else {
        const { x, y, pixels, gutter, metresPerPixel, level } = message.tile,
          { stop } = message;
        const start = performance.now();
        const geometry = waterGeometry?.index;
        const handle = sourceHandle;
        const material = configured;
        if (!geometry || handle === undefined || !material) throw new Error('Satellite material is not configured');
        const encoding = satelliteEncoding(material.material);
        const bytes = await bakeSatelliteTile(
          x,
          y,
          pixels + 2 * gutter,
          (left, top, side) => {
            const tile = side === pixels + 2 * gutter ? message.tile : { x: left, y: top, pixels: side, gutter: 0, metresPerPixel };
            const request = materialTileRequest(handle, material.identity, id, level, tile);
            const output = source.bake_tile(JSON.stringify(request), geometry.forTile(tile));
            try {
              const bytes = output.take_bytes();
              validateSatellitePlanes(JSON.parse(output.header()), bytes, request, encoding);
              return bytes;
            } finally {
              output.free();
            }
          },
          () => (stop ? Atomics.load(stop, 0) !== 0 : pendingTiles.get(id) === true),
          stop ? undefined : messageTurn,
        );
        if (bytes) reply({ id, kind: 'tile', bytes, ms: performance.now() - start }, [bytes.buffer]);
        else reply({ id, kind: 'cancelled' });
      }
    }
  } catch (error) {
    reply({ id, kind: 'error', error: error instanceof Error ? error.message : String(error) });
  } finally {
    if (message.kind === 'tile') pendingTiles.delete(id);
  }
}

let lane = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<SatelliteRequest>) => {
  if (data.kind === 'cancel') {
    if (pendingTiles.has(data.id)) pendingTiles.set(data.id, true);
    return;
  }
  if (data.kind === 'tile' && !data.stop) pendingTiles.set(data.id, false);
  lane = lane.then(() => run(data));
};
