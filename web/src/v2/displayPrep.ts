import type { TerrainLayer, LandUseLayer, World } from '../gen/types';
import type { TerrainData } from '../../../rust/bridge/terrain';
import type { ForestClearing, ForestField, ForestFieldInput, ForestSettings, ForestOccupation, LandDetail } from '../../../rust/bridge/terrainForest';
import type { LandCultures } from '../ui/landDetail';
import { retainShoreRing, type ForestBeachLayer, type ShoreRingGrid } from '../../../rust/bridge/terrainForestBeach';
import { hasLakeSurface, lakeDistances, retainLakeDistances, retainPlanningWaterDistances, type WaterSurface } from '../render/terrainWater';
import type { ForestCorridor } from '../render/forestRoom';
import { DISPLAY_PRODUCT_VERSION, measureDisplayProduct, productRevision } from '../render/displayProduct';
import { retainFloatPyramid } from '../render/floatPyramid';
import { packOccupationLanduse, type PackedOccupationLanduse } from '../ui/occupationLanduse';
import type { ExecutionRuntime } from '../ui/executionProfile';

interface LakeInput {
  field: Float32Array;
  n: number;
  width: number;
  referenceWidth: number;
}
interface TerrainPrepInput {
  layer: ForestBeachLayer;
  lakes: LakeInput[];
  sea?: WaterSurface;
  seaField?: TerrainData['field'];
  planning: { water: Uint8Array; n: number; width: number };
}
export interface TerrainPrepResult {
  shore: ShoreRingGrid;
  lakes: Float32Array[];
  sea?: WaterSurface;
  planning: Float32Array;
  heightMips: Float32Array[];
  lakeMips: { field: Float32Array[]; distance: Float32Array[] }[];
  timings: { product: string; ms: number }[];
}
interface DisplayJobs {
  terrain: { input: TerrainPrepInput; output: TerrainPrepResult };
  register: { input: { revision: number; packed: PackedOccupationLanduse }; output: void };
  release: { input: { revision: number }; output: void };
  occupation: { input: { landuseRevision: number; revision: number; corridors: ForestCorridor[]; clearings?: readonly ForestClearing[] }; output: ForestOccupation | undefined };
  detail: { input: { landuseRevision: number; cultures?: LandCultures }; output: LandDetail | undefined };
  merge: { input: { retained?: WorkerOccupation; source?: Omit<ForestOccupation, 'detail'>; shapes: Float64Array }; output: ForestOccupation };
  forest: { input: { input: ForestFieldInput; settings: ForestSettings; runtime?: ExecutionRuntime }; output: ForestField };
}
export type DisplayPrepRequest = { [K in keyof DisplayJobs]: { id: number; kind: K; input: DisplayJobs[K]['input'] } }[keyof DisplayJobs];
type Reply = { id: number; result?: unknown; error?: string; ms: number };
interface Lane {
  worker?: Worker;
  epoch: number;
  readonly pending: Map<number, { resolve: (result: unknown) => void; reject: (error: Error) => void; kind: string }>;
  readonly registered: WeakMap<LandUseLayer, LanduseRegistration>;
}
const lane = (): Lane => ({ epoch: 1, pending: new Map(), registered: new WeakMap() });
/** The holdings detail follows from the land use alone: with cores to spare it is made beside the occupation and its merge. */
const main = lane(),
  holdings = (globalThis.navigator?.hardwareConcurrency ?? 0) >= 6 ? lane() : main;
let serial = 0;
export interface WorkerOccupation {
  landuseRevision: number;
  revision: number;
  epoch: number;
}
export const displayWorkerEpoch = (): number => main.epoch;
function failed(at: Lane, error: Error): void {
  at.worker?.terminate();
  at.worker = undefined;
  at.epoch++;
  for (const job of at.pending.values()) job.reject(error);
  at.pending.clear();
}
/** One or two persistent numeric preparation lanes per realm; no WASM thread pool per product/style. */
export function runDisplayJob<K extends keyof DisplayJobs>(kind: K, input: DisplayJobs[K]['input'], transfer: Transferable[] = [], at = main): Promise<DisplayJobs[K]['output']> {
  return new Promise((resolve, reject) => {
    try {
      if (!at.worker) {
        const worker = (at.worker = new Worker(new URL('./occupation.worker.ts', import.meta.url), { type: 'module', name: 'magna-display-prep threads=off' }));
        worker.onmessage = ({ data }: MessageEvent<Reply>) => {
          const job = at.pending.get(data.id);
          if (!job) return;
          at.pending.delete(data.id);
          const end = performance.now();
          performance.measure(`displayprep:${job.kind}:worker`, { start: Math.max(0, end - data.ms), end });
          if (data.error) job.reject(new Error(data.error));
          else job.resolve(data.result);
        };
        worker.onerror = event => failed(at, new Error(event.message || 'Display preparation worker failed.'));
        worker.onmessageerror = () => failed(at, new Error('Display preparation reply could not be decoded.'));
      }
      const id = ++serial;
      at.pending.set(id, { resolve: resolve as (result: unknown) => void, reject, kind });
      try {
        measureDisplayProduct(`${kind}:post`, () => at.worker!.postMessage({ id, kind, input }, transfer));
      } catch (error) {
        at.pending.delete(id);
        reject(error);
      }
    } catch (error) {
      reject(error);
    }
  });
}
interface LanduseRegistration {
  revision: number;
  epoch: number;
  ready: Promise<void>;
}
const releases = new FinalizationRegistry<{ revision: number; epoch: number; at: Lane }>(({ revision, epoch, at }) => {
  if (at.worker && epoch === at.epoch) void runDisplayJob('release', { revision }, [], at).catch(() => {});
});
/** Pack/register once per immutable land-use revision and worker lifetime. Other requests send only IDs. */
export function registerDisplayLanduse(landuse: LandUseLayer, at = main): LanduseRegistration {
  const found = at.registered.get(landuse);
  if (found?.epoch === at.epoch) return found;
  const revision = productRevision(landuse),
    epoch = at.epoch;
  const packed = measureDisplayProduct('landuse-pack', () => packOccupationLanduse(landuse));
  performance.mark('displayprep:landuse:register', { detail: { revision, coordinateBytes: packed.coordinates.byteLength, rings: packed.lengths.length } });
  const ready = runDisplayJob('register', { revision, packed }, [packed.lengths.buffer, packed.coordinates.buffer], at);
  const entry = { revision, epoch, ready };
  at.registered.set(landuse, entry);
  releases.register(landuse, { revision, epoch, at });
  void ready.catch(() => {
    if (at.registered.get(landuse) === entry) at.registered.delete(landuse);
  });
  return entry;
}
/** The holdings of a land use, crops of the nearest place's culture. Alone in the only lane, it follows `occupation`: its
 * subscribers post their dependent merge first (a task boundary keeps that order on a slowed page). */
export function prepareLandDetail(landuse: LandUseLayer, cultures: LandCultures | undefined, occupation?: Promise<unknown>): Promise<LandDetail | undefined> {
  const turn = occupation && holdings === main ? occupation.then(() => new Promise<void>(resolve => setTimeout(resolve, 0))) : Promise.resolve();
  return turn.then(() => {
    const { ready, revision } = registerDisplayLanduse(landuse, holdings);
    return ready.then(() => runDisplayJob('detail', { landuseRevision: revision, cultures }, [], holdings));
  });
}
interface PreparedTerrain {
  version: number;
  input: TerrainPrepInput;
  result?: TerrainPrepResult;
}
const preparingTerrains = new WeakSet<PreparedTerrain>();
type PreparedLayer = TerrainLayer & { v2NativeTerrain?: TerrainData; v2DisplayPreparation?: PreparedTerrain };
function inputs(terrain: PreparedLayer, width: number): TerrainPrepInput {
  const native = terrain.v2NativeTerrain,
    field = native?.field;
  const layer = { x: native?.x ?? 0, y: native?.y ?? 0, width, n: field?.n ?? native?.resolution ?? terrain.height.w, data: field?.data ?? native?.height ?? terrain.height.data };
  const lakes: LakeInput[] = [];
  if (native?.water && hasLakeSurface(native.water.lakeField.values)) lakes.push({ field: native.water.lakeField.values, n: native.water.hydro.n, width, referenceWidth: width });
  if (native?.hydrology && hasLakeSurface(native.hydrology.waterField)) lakes.push({ field: native.hydrology.waterField, n: native.hydrology.resolution, width, referenceWidth: width });
  return { layer, lakes, sea: native?.waterSurface, seaField: field, planning: { water: terrain.water, n: terrain.height.w, width } };
}
const sameInput = (a: TerrainPrepInput, b: TerrainPrepInput): boolean =>
  a.layer.data === b.layer.data &&
  a.layer.n === b.layer.n &&
  a.layer.width === b.layer.width &&
  a.layer.x === b.layer.x &&
  a.layer.y === b.layer.y &&
  a.planning.water === b.planning.water &&
  a.planning.n === b.planning.n &&
  a.planning.width === b.planning.width &&
  a.lakes.length === b.lakes.length &&
  a.lakes.every((v, i) => v.field === b.lakes[i].field && v.n === b.lakes[i].n && v.width === b.lakes[i].width);
/** Called at the final physical terrain/water boundary. Never await at the generation tail.
 * Stage clones retain this small holder by reference, so completed products join the normal world reply. */
export function startTerrainDisplayPreparation(terrain: TerrainLayer, width: number): void {
  if (typeof Worker === 'undefined') return;
  const target = terrain as PreparedLayer,
    input = inputs(target, width),
    old = target.v2DisplayPreparation;
  // A cache snapshot can contain an unfinished holder cloned from another realm/job.
  if (old?.version === DISPLAY_PRODUCT_VERSION && sameInput(old.input, input) && (old.result || preparingTerrains.has(old))) return;
  const prepared: PreparedTerrain = { version: DISPLAY_PRODUCT_VERSION, input };
  target.v2DisplayPreparation = prepared;
  preparingTerrains.add(prepared);
  void runDisplayJob('terrain', input)
    .then(
      result => {
        prepared.result = result;
        if (target.v2NativeTerrain && target.v2DisplayPreparation === prepared && sameInput(input, inputs(target, width))) target.v2NativeTerrain.waterSurface ??= result.sea;
      },
      error => {
        if (target.v2DisplayPreparation === prepared) delete target.v2DisplayPreparation;
        console.warn('Terrain display preparation failed:', error);
      },
    )
    .finally(() => {
      preparingTerrains.delete(prepared);
    });
}
const installed = new WeakSet<PreparedTerrain>();
/** No hashing/cloning on style switches. Structured clone preserves the envelope's source-array identities. */
export function retainTerrainDisplayPreparation(world: World): void {
  const terrain = world.terrain as PreparedLayer,
    prepared = terrain.v2DisplayPreparation;
  if (!prepared?.result || installed.has(prepared) || prepared.version !== DISPLAY_PRODUCT_VERSION || !sameInput(prepared.input, inputs(terrain, world.mapSize))) return;
  installed.add(prepared);
  retainShoreRing(prepared.input.layer, prepared.result.shore);
  retainPlanningWaterDistances(prepared.input.planning.water, prepared.input.planning.n, prepared.input.planning.width, prepared.result.planning);
  retainFloatPyramid(prepared.input.layer.data, prepared.input.layer.n, prepared.result.heightMips);
  for (let i = 0; i < prepared.input.lakes.length; i++) {
    const v = prepared.input.lakes[i];
    retainLakeDistances(v.field, v.n, v.width, v.referenceWidth, prepared.result.lakes[i]);
    retainFloatPyramid(v.field, v.n, prepared.result.lakeMips[i].field);
    retainFloatPyramid(lakeDistances(v.field, v.n, v.width, v.referenceWidth), v.n, prepared.result.lakeMips[i].distance);
  }
  performance.mark('displayprep:terrain:retained', { detail: prepared.result.timings });
}
