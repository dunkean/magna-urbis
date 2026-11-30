import { loadCoreWasm, wasmThreadsInfo } from '../../../../rust/bridge/wasmRuntime';
import { SatelliteRivers } from './satelliteRivers';
import { bakeSatelliteTile } from './satelliteBake';
import type { SatelliteRasters, SatelliteReply, SatelliteRequest, SatelliteSource } from './satelliteTileProtocol';

interface MaterialSource {
  set_float_raster(kind: string, x: number, y: number, width: number, n: number, data: Float32Array): void;
  set_byte_raster(kind: string, x: number, y: number, width: number, n: number, data: Uint8Array): void;
  set_material(json: string): void;
  bake(x: number, y: number, side: number, metresPerPixel: number, riverCapsules: Float32Array): Uint8Array;
  free(): void;
}

type MaterialConstructor = new (x: number, y: number, width: number, n: number, height: Float32Array) => MaterialSource;
let engine: MaterialSource | undefined;
let waterGeometry: { key: string; index: SatelliteRivers } | undefined;
let frame: Pick<SatelliteSource['height'], 'x' | 'y' | 'width'>;
const pendingTiles = new Map<number, boolean>();
const messageTurn = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

function retainRasters(source: MaterialSource, rasters: SatelliteRasters): void {
  for (const [kind, field] of Object.entries(rasters)) {
    if (!field) continue;
    const { x, y, width, n, data } = field;
    if (data instanceof Float32Array) source.set_float_raster(kind, x, y, width, n, data);
    else source.set_byte_raster(kind, x, y, width, n, data);
  }
}

async function retain(source: SatelliteSource): Promise<void> {
  const wasm = (await loadCoreWasm()) as Awaited<ReturnType<typeof loadCoreWasm>> & { SatelliteMaterialSource?: MaterialConstructor };
  if (!wasm.SatelliteMaterialSource) throw new Error('The active terrain WASM package lacks the Satellite tile producer');
  const { height, ...rasters } = source;
  const next = new wasm.SatelliteMaterialSource(height.x, height.y, height.width, height.n, height.data);
  try {
    retainRasters(next, rasters);
  } catch (error) {
    next.free();
    throw error;
  }
  engine?.free();
  engine = next;
  frame = { x: height.x, y: height.y, width: height.width };
  waterGeometry = undefined;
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
        retainRasters(source, message.rasters);
        reply({ id, kind: 'configured' });
      } else if (message.kind === 'material') {
        const { rivers, estuaries, riverRegime, waterGeometryKey, ...material } = message.material;
        if (waterGeometry?.key !== waterGeometryKey) {
          waterGeometry = { key: waterGeometryKey, index: new SatelliteRivers(frame.x, frame.y, frame.width, rivers, estuaries, riverRegime) };
        }
        source.set_material(JSON.stringify({ ...material, riverMouths: !!estuaries?.length, proceduralLakeShore: riverRegime }));
        reply({ id, kind: 'configured' });
      } else {
        const { x, y, pixels, gutter, metresPerPixel } = message.tile,
          { stop } = message;
        const start = performance.now();
        const geometry = waterGeometry?.index;
        if (!geometry) throw new Error('Satellite material is not configured');
        const bytes = await bakeSatelliteTile(
          x,
          y,
          pixels + 2 * gutter,
          (left, top, side) => {
            const capsules = geometry.forTile({ x: left, y: top, pixels: side, gutter: 0, metresPerPixel });
            return source.bake(left, top, side, metresPerPixel, capsules);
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
