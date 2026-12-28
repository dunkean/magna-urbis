/// <reference lib="webworker" />
import { generateTerrain, planRegion, rerouteRegion, finishSurroundings, generateTowns, generateTown, generateTownStage, updateRoadTowns, updateLocalTown, computeLocalTown, clearTerrainPreviews, namesRenamedAfterActions } from './engine';
import type { V2WorkerRequest, V2WorkerResponse, V2ResourceRequest, V2TownPreviewRequest, V2HousePreviewRequest, V2RetainedNamesRequest, V2PrepareRequest, ProgressCallback } from './contracts';
import type { World } from '../gen/types';
import { ExpiredWorkerWorld, withPlaceCultures, WorkerWorld } from './workerWorld';
import { packResultTerrain, sendTownBatches } from './worldResult';
import { renameLocalTown, renameMap } from './mapNaming';
import { packLocalEdit } from './localEditIntern';
import { wasmThreadsInfo } from '../../../rust/bridge/wasmThreads';
import { showCityStageOutput } from './cityStageOutput';
import { packWorldLanduse, unpackWorldLanduse } from './landusePack';
import { HEAVY_RESULT_BYTES, packWorldPartitions, unpackWorldPartitions } from './urbanPack';
import { retryNativeStage, runtimeForRun, usesNativeRuntime } from './runtimeChoices';
import type { V2Settings } from './contracts';
import { beginRequestCapture, endRequestCapture } from './requestCapture';
import type { LocalEditWorkerTrace } from './localEditTrace';

const scope = self as unknown as DedicatedWorkerGlobalScope;
// Serialize actions; the procedural cores retain per-thread scratch buffers.
let queue = Promise.resolve();
const retained = new WorkerWorld();
/** The last house preview: the run that applies the same settings to the same map takes its town, once. */
let previewed: { world: World; key: string; settings: string; town: Awaited<ReturnType<typeof computeLocalTown>> } | undefined;
function takePreviewed(world: World, key: string, settings: V2Settings): NonNullable<typeof previewed>['town'] | undefined {
  const held = previewed;
  previewed = undefined;
  return held && held.world === world && held.key === key && held.settings === JSON.stringify(settings) ? held.town : undefined;
}
const resolveInput = (request: V2WorkerRequest | V2ResourceRequest | V2TownPreviewRequest | V2HousePreviewRequest) => retained.resolve(request.retainedWorldId, unpackWorldPartitions(unpackWorldLanduse(request.world)));
const failure = (error: unknown) => ({ error: error instanceof Error ? error.message : String(error), ...(error instanceof ExpiredWorkerWorld ? { expiredWorldId: error.id } : {}) });
// Results are named after generation, so the town stage can skip its own names pass.
namesRenamedAfterActions();
const traceTime = (): number => performance.timeOrigin + performance.now();
scope.onmessage = ({ data: request }: MessageEvent<V2WorkerRequest | V2ResourceRequest | V2TownPreviewRequest | V2HousePreviewRequest | V2RetainedNamesRequest | V2PrepareRequest | { type: 'release' | 'release-urban-lanes' | 'warm-edits' }>) => {
  if ('type' in request && request.type === 'warm-edits') {
    // Never hold up a run for a speculative import. A failed module is retried in a fresh worker on demand.
    void queue.then(() => Promise.allSettled([import('./urbanRoadRebuild'), import('./roadTownAccess'), import('./urbanRoadEditing'), import('./urbanEditScope'), import('./urbanEditMerge')]));
    return;
  }
  // Outside the queue: a run sent meanwhile starts at once and joins what is being loaded.
  if ('type' in request && request.type === 'prepare') {
    void import('../../../rust/bridge/terrain')
      .then(({ prepareTerrain }) => prepareTerrain(request))
      .then(neural => neural && scope.postMessage({ id: -1, type: 'prepared', neural } satisfies V2WorkerResponse))
      .then(() => Promise.all([import('./region'), import('./rustUrban')]))
      .catch(() => undefined);
    return;
  }
  if ('type' in request && request.type === 'retained-names') {
    queue = queue.then(() => retained.updateNames(request.id, request.names));
    return;
  }
  if ('type' in request && request.type === 'house-preview') {
    const { id, settings, key, parcel } = request;
    queue = queue.then(async () => {
      try {
        previewed = undefined;
        const world = resolveInput(request);
        if (!world) throw new Error('No map to process.');
        // A map just opened comes whole: kept for the next preview and for the run that applies it.
        if (request.world) retained.retain(id, world);
        const town = await retryNativeStage(
          settings,
          effective => computeLocalTown(world, effective, key),
          () => {},
        );
        previewed = { world, key, settings: JSON.stringify(settings), town };
        const scene = town.snapshot.scene!;
        scope.postMessage({ id, type: 'house-preview', payload: { ...scene, buildings: scene.buildings.filter(building => building.parcel_id === parcel), refusals: [], open_spaces: [] } } satisfies V2WorkerResponse);
      } catch (error) {
        scope.postMessage({ id, type: 'error', ...failure(error) } satisfies V2WorkerResponse);
      }
    });
    return;
  }
  if ('type' in request && (request.type === 'resources' || request.type === 'town-preview')) {
    const { id, settings } = request;
    queue = queue.then(async () => {
      try {
        const world = resolveInput(request);
        if (!world) throw new Error('No map to process.');
        const selected = await runtimeForRun(settings);
        if (request.type === 'town-preview') {
          // A cold import at an intermediate date has no final plan. Draw
          // only its quarters without installing a new worker world.
          const { key } = request;
          const { generateRustTown } = await import('./rustUrban');
          const { destinationSketch } = await import('./townPreview');
          const growth = settings.urban?.local?.[key]?.growth;
          // A recovery request is identified by its census date. The layout
          // itself retains the peak footprint. The preview places that
          // drawing at the peak after checking the returned date.
          const target = growth && (await import('./townTimeline')).historyAt(growth).population;
          if (!target) throw new Error('Missing settlement history.');
          const result = await retryNativeStage(
            selected.settings,
            effective => generateRustTown(world, effective, key, undefined, 'layout'),
            () => {},
          );
          const layout = result.snapshot.layouts.find(l => l.key === key);
          if (!layout) throw new Error('Missing destination layout.');
          const payload = destinationSketch(layout, target);
          if (!payload) throw new Error('Destination exceeds preview size limit.');
          scope.postMessage({ id, type: 'town-preview', payload } satisfies V2WorkerResponse);
          return;
        }
        const payload = await retryNativeStage(
          selected.settings,
          effective => import('./region').then(module => module.regionResources(world, effective)),
          () => {},
        );
        scope.postMessage({ id, type: 'resources', payload } satisfies V2WorkerResponse);
      } catch (error) {
        scope.postMessage({ id, type: 'error', ...failure(error) } satisfies V2WorkerResponse);
      }
    });
    return;
  }
  if ('type' in request) {
    queue = queue.then(async () => {
      await import('./rustUrban').then(module => module.releaseUrbanLanes()).catch(() => undefined);
      if (request.type === 'release') {
        retained.clear();
        clearTerrainPreviews();
        await import('../../../rust/bridge/terrain').then(module => module.releaseTerrainCheckpoints()).catch(() => undefined);
      }
    });
    return;
  }
  const trace: LocalEditWorkerTrace | undefined = request.traceLocalEdit ? { received: traceTime(), retainedInput: request.retainedWorldId !== undefined } : undefined;
  queue = queue.then(async () => {
    if (trace) trace.started = traceTime();
    const { id, action } = request;
    let settings = request.settings;
    beginRequestCapture(!!request.captureRequests);
    // The captured engine requests go to the page before the result (or the error) of their run.
    const sendCaptured = (): void => {
      const requests = endRequestCapture();
      if (requests) scope.postMessage({ id, type: 'capture', requests } satisfies V2WorkerResponse);
    };
    const send = (message: V2WorkerResponse): void => scope.postMessage(message);
    const progress: ProgressCallback = value => send({ id, type: 'progress', progress: value });
    const fallback = (effective: V2Settings, note: string, server = effective.runtime?.localServer ?? 'http://127.0.0.1:8791'): void => {
      const changed = usesNativeRuntime(settings, action);
      settings = effective;
      if (changed) progress({ stage: 'runtime-fallback', label: note, detail: server, completed: 0, total: 0 });
    };
    const stage = <T>(run: (effective: V2Settings) => Promise<T>): Promise<T> => retryNativeStage(settings, run, fallback, action);
    try {
      // A world sent by the page carries its town partitions packed (urbanPack.ts).
      let world = resolveInput(request);
      const base = action === 'towns' || action === 'town' ? world : undefined;
      if (world && request.cultures) world = withPlaceCultures(world, request.cultures);
      const local = action === 'town' && request.localEdit && request.key && world ? { key: request.key, base: world } : undefined;
      if (action === 'terrain' || action === 'all') world = await stage(effective => generateTerrain(effective, progress, undefined, request.assetBase, request.terrainStage));
      if (!world) throw new Error('No map to process.');
      if (action === 'region' || action === 'settlements' || action === 'all') world = await stage(effective => planRegion(world!, effective, progress, action === 'all'));
      if (action === 'roads') {
        world = await stage(effective => rerouteRegion(world!, effective, progress));
        // A town was moved: its fields follow with its roads, and the woods grow back where it stood.
        if (world.stats['v2.landLeft']) world = await stage(effective => finishSurroundings(world!, effective, progress));
      }
      // A full run names the map at its end only: name its places now, so the town progress says which one is being built.
      if (action === 'all')
        try {
          const named = new Map(renameMap(world, settings).settlements?.map(place => [place.key, place.name]));
          for (const place of world.settlements ?? []) place.name = named.get(place.key) ?? place.name;
        } catch {
          /* The progress line then shows the provisional names of the placement. */
        }
      if (action === 'towns' && request.roadEdit) world = await stage(effective => updateRoadTowns(world!, effective, request.keys ?? [], request.roadEdit!, progress));
      else if (action === 'towns' || action === 'all') world = await stage(effective => generateTowns(world!, effective, progress, action === 'towns' ? request.keys : undefined, action === 'towns' ? request.townStage : undefined, !!request.keepUrbanLanes));
      if (action === 'town') {
        if (!request.key) throw new Error('Choose a settlement.');
        const computed = request.localEdit && !request.captureRequests ? takePreviewed(world, request.key, settings) : undefined;
        if (trace) trace.computing = traceTime();
        try {
          world = await stage(effective =>
            request.localEdit ? updateLocalTown(world!, effective, request.key!, progress, computed) : request.townStage ? generateTownStage(world!, effective, request.key!, request.townStage, progress) : generateTown(world!, effective, request.key!, progress),
          );
        } finally {
          if (trace) trace.computed = traceTime();
        }
      }
      if (!['terrain', 'region', 'roads', 'towns', 'town', 'settlements', 'all'].includes(action)) throw new Error('Unknown action.');
      world = local ? renameLocalTown(local.base, world, settings, local.key) : renameMap(world, settings);
      if (request.cityOutput) {
        const urban = world.urban;
        world = showCityStageOutput(world, request.cityOutput, request.key ? [request.key] : request.keys);
        if (local && !world.settlements?.some(place => place.main && place.key === local.key)) world.urban = urban;
      } else if (world.stats['v2.cityOutput']) {
        world = { ...world, stats: { ...world.stats } };
        delete world.stats['v2.cityOutput'];
        delete world.stats['v2.cityOutputKeys'];
      }
      // Packing and postMessage can both throw on a large map. Only advance the page's token after a successful send.
      sendCaptured();
      if (local) {
        if (trace) trace.packing = traceTime();
        const { delta, transfer } = packLocalEdit(local.base, world, local.key);
        const transferBytes = transfer.reduce((sum, buffer) => sum + buffer.byteLength, 0);
        const heavy = transferBytes > HEAVY_RESULT_BYTES;
        if (trace) {
          trace.packed = traceTime();
          trace.transferBytes = transferBytes;
        }
        if (heavy) await (await import('./rustUrban')).releaseUrbanLanes();
        const wasm = wasmThreadsInfo();
        if (trace) trace.sent = traceTime();
        scope.postMessage({ id, type: 'local-result', delta, wasm, ...(heavy ? { heavy } : {}), ...(trace ? { trace } : {}) } satisfies V2WorkerResponse, transfer);
        if (heavy) retained.clear();
        else retained.retain(id, world, local.base);
        return;
      }
      // The WASM mode this worker actually runs (window.magnaWasmThreads on the page).
      // Land-use areas and town partitions travel packed (landusePack.ts, urbanPack.ts); the retained world keeps its own objects.
      let batchBytes = 0;
      const rest = sendTownBatches(world, (batch, transfer) => {
        batchBytes += transfer.reduce((sum, buffer) => sum + buffer.byteLength, 0);
        scope.postMessage({ id, type: 'town-batch', batch } satisfies V2WorkerResponse, transfer);
      });
      const landuse = packWorldLanduse(rest),
        packed = packWorldPartitions(landuse.world);
      const heavy = packed.transfer.reduce((sum, buffer) => sum + buffer.byteLength, batchBytes) > HEAVY_RESULT_BYTES;
      // A heavy result (a town of about a million people): the page replaces this worker, so nothing is retained here.
      if (heavy) await (await import('./rustUrban')).releaseUrbanLanes();
      scope.postMessage({ id, type: 'result', ...packResultTerrain(packed.world, base), wasm: wasmThreadsInfo(), ...(heavy ? { heavy } : {}) } satisfies V2WorkerResponse, [...landuse.transfer, ...packed.transfer]);
      if (heavy) retained.clear();
      else retained.retain(id, world);
    } catch (error) {
      sendCaptured();
      // A missing engine chunk must not also break cleanup and strand the queue.
      await import('./rustUrban').then(module => module.releaseUrbanLanes()).catch(() => undefined);
      const wasm = wasmThreadsInfo();
      if (trace) trace.sent = traceTime();
      send({ id, type: 'error', ...failure(error), wasm, ...(trace ? { trace } : {}) });
    }
  });
};
