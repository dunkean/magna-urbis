import type { TerrainData } from '../../../rust/bridge/terrain';
import { inMap, mapBounds } from './mapDimensions';
import EngineWorker from './engine.worker?worker';
import { runtimeWorkerOptions } from './platform';
import { RenderReadiness } from '../render/renderReadiness';
import { getLanguage } from './i18n';
import { defaultSettings } from './settings';
import { getDistanceUnit } from './units';
import { internGenerationProducts } from './terrainIntern';
import { internLocalEdit } from './localEditIntern';
import { createViewer, type Viewer } from '../ui/viewer';
import type { World } from '../gen/types';
import type { PlacementBatch } from '../../../rust/bridge/urbanArchitecture';
import type { V2Settings, V2Progress, V2TownStage, V2WorkerRequest, V2ResourceRequest, V2TownPreviewRequest, V2HousePreviewRequest, V2WorkerResponse, V2RetainedNamesRequest, V2PrepareRequest } from './contracts';
import type { ResourcePayload } from '../../../rust/bridge/resources';
import { generationWorldInput, placeCultures, retainWorld, type RetainedWorld } from './workerWorld';
import { restoreWorldResult, type TownBatch } from './worldResult';
import { packWorldLanduse, unpackWorldLanduse } from './landusePack';
import { packWorldPartitions, unpackWorldPartitions } from './urbanPack';
import type { MapDisplayReport, MapRenderer } from './mapRenderer';
import type { FrameState } from './display/readiness';
import type { CapturedRequest } from './requestCapture';
import { resolveSettingsAppearance } from './appearance';
import { buildingDetailFor, getDisplayQuality } from '../render/displayQuality';
import type { StyleReportInput } from '../render/style/report';
import type { ResolvedAppearance } from '../render/appearanceRecipe';
import type { FrameRequest } from '../ui/viewer';
import type { ExportLayers } from '../render/exportLayers';
import type { MapPick } from './display/composedView';
import { screenToWorld } from '../render/view';
import type { ExportFrame } from '../render/live/readback';
import { createCameraPose, groundPoint, isTilted, poseCamera } from '../render/world/camera';
import { publishWasmThreads, requestedWasmThreadCount, wasmWorkerFailed, wasmWorkerOptions } from '../../../rust/bridge/wasmThreads';
import { loadRenderGeometry, renderGeometryReady } from '../../../rust/bridge/renderGeometry';
import { mapPresentation } from './mapPresentation';
import { ensureDesktopNeuralServer } from './desktopNeural';
import { noteVerifiedNeural, prepareBrowserNeuralDownload } from './neuralDownload';
import { browserRuntimeSettings, engineIdentityOf, runtimeForRun, RuntimeFallbackState, type ServiceCapabilities } from './runtimeChoices';
import { markNativeUnavailable } from '../../../rust/bridge/nativeAvailability';
import type { LocalEditRunTrace } from './localEditTrace';
import { missingScript, openNewBuild, scriptMessage, whenIdle } from './newBuild';

/** Delay of the miniature after a new live frame (its first frame must not wait for it). */
const MINI_DELAY_MS = 350;
/** Interval of the renderer diagnostics written on the canvas while frames follow each other (noteMapStats). */
const MAP_STATS_MS = 250;
/** How long a capture waits for the graphics card. Time, not frames: thirty frames of a fast screen pass before Chrome tells that a
 * submission is finished. */
const CAPTURE_WAIT_MS = 20000;

export type Action = 'terrain' | 'region' | 'roads' | 'towns' | 'town' | 'settlements' | 'all';

type TownSketch = import('./townPreview').TownSketch;
type WorldRetry = { retry?: { id?: number; send: () => void; replayed?: boolean } };

/** Delay between replacing the engine worker after a heavy result and unpacking it: the terminated worker's heap is released. */
const HEAVY_RELEASE_MS = 1000;
/** The world without its towns (urban layers, native town snapshots): what a terrain-only request needs. */
function townlessWorld(world: World): World {
  const { v2RustCities: _cities, ...debug } = world.debug ?? {};
  return { ...world, urban: undefined, settlements: world.settlements?.map(({ urban: _urban, ...place }) => place), ...(world.debug ? { debug } : {}) } as World;
}

function studioEngineWorker(): Worker {
  const count = requestedWasmThreadCount(window.location.search);
  return new EngineWorker(runtimeWorkerOptions(wasmWorkerOptions('magna-v2', count)));
}

/** Generation and drawing stay on separate workers; a failed job keeps the previous map. */
export class StudioClient {
  onEngineReset?: () => void;
  // The worker name carries `?threads=`; after a worker death, the single-thread package.
  private engine = studioEngineWorker();
  private failedEngine?: Worker;
  private id = 0;
  /** `local`: a local edit of town `key` made from `base` (`internLocalEdit` keeps the unchanged objects of `base`). */
  private pending: (WorldRetry & { id: number; base?: World; batches?: TownBatch[]; resolve: (world: World) => void; reject: (error: Error) => void; progress?: (p: V2Progress) => void; local?: { base: World; key: string }; trace?: LocalEditRunTrace }) | null = null;
  private neuralDownload?: AbortController;
  /** Lazy resource payload requests (worker message `resources`), and the payload of the last terrain. */
  private resourceRequests = new Map<
    number,
    WorldRetry & { reject: (error: Error) => void; resolve?: (payload: ResourcePayload | undefined) => void; preview?: (payload: TownSketch) => void; house?: (payload: PlacementBatch) => void; /** The map sent whole, which the worker keeps. */ sent?: World }
  >();
  private resourceCache?: { key: string; payload: Promise<ResourcePayload | undefined> };
  private world: World | null = null;
  private appearanceSettings?: V2Settings;
  private map?: MapRenderer;
  private mapActive = false;
  private appearanceRevision = 0;
  private appearanceWork: Promise<void> = Promise.resolve();
  private appearanceRequest = 0;
  private readiness?: RenderReadiness;
  private mapMiniRevision = -1;
  /** One resolution per (settings, world, preview): show() and applyAppearance() share it. */
  private resolutions: { settings: V2Settings; world: World | undefined; preview: boolean; resolved: ResolvedAppearance }[] = [];
  private presentations = new WeakMap<World, { key: string; inputs: unknown[]; world: World }>();
  /** Presentation creates a names product. Its identity changes with its inputs,
   * never merely because the same retained map is shown in another style. */
  private presentWorld(world: World, settings = this.appearanceSettings): World {
    const key = JSON.stringify([getLanguage(), getDistanceUnit(), settings?.naming?.mode, settings?.naming?.mapLanguage, settings?.naming?.script]);
    const inputs = [world.terrain, world.roads, world.landuse, world.settlements, world.names, world.options, world.debug, world.urban, world.site, world.stats, world.seed, world.mapSize];
    const hit = this.presentations.get(world);
    if (hit?.key === key && inputs.every((input, i) => input === hit.inputs[i])) return hit.world;
    const shown = mapPresentation(world, settings);
    this.presentations.set(world, { key, inputs, world: shown });
    return shown;
  }
  private mapMiniSize = 0;
  private mapMiniDue = false;
  private mapMiniTimer?: ReturnType<typeof setTimeout>;
  /** Intermediate invalidations may redraw the live map while its new look is still compiling. */
  private mapPreparing = 0;
  /** Latest show(): a show still awaiting its renderer (map setup, geometry, worker) never installs an older look over a newer one. */
  private showRequest = 0;
  /** The renderer set() in flight, if any. */
  private mapSetting?: Promise<void>;
  private exporting?: Promise<Blob>;
  private retained?: RetainedWorld;
  readonly viewer: Viewer;
  constructor(
    private canvas: HTMLCanvasElement,
    container: HTMLElement,
    minimap: HTMLCanvasElement,
    private onProgress: (p: V2Progress) => void,
    onError: (e: Error) => void,
    onView?: () => void,
  ) {
    this.viewer = createViewer({ canvas, container, minimap, onError, onView });
    this.attachEngine();
  }
  private interned(pending: NonNullable<StudioClient['pending']>, message: Extract<V2WorkerResponse, { type: 'result' | 'local-result' }>): World {
    if (message.type === 'local-result') {
      if (pending.local?.key !== message.delta.key) throw new Error('Local edit result does not match its requested town.');
      pending.trace?.phase('internStart');
      try {
        return internLocalEdit(pending.local.base, message.delta);
      } finally {
        pending.trace?.phase('internEnd');
      }
    }
    const world = restoreWorldResult(message.world, pending.batches, message.reusedTerrain, pending.base);
    return internGenerationProducts(this.world, unpackWorldPartitions(unpackWorldLanduse(world)));
  }
  /** Resend only the original request's world. A queued resource read can outlive that world's token. */
  private postWorld(request: V2WorkerRequest | V2ResourceRequest | V2TownPreviewRequest | V2HousePreviewRequest, world: World | undefined, owner: WorldRetry & { sent?: World }, trace?: LocalEditRunTrace): void {
    if (this.engine === this.failedEngine) {
      this.engine = studioEngineWorker();
      this.failedEngine = undefined;
      this.attachEngine(true);
    }
    const resources = 'type' in request && request.type === 'resources';
    const action = 'type' in request ? (resources ? 'region' : 'town') : request.action;
    const input = generationWorldInput(action, world, this.retained);
    const send = () => {
      owner.sent = world;
      const land = packWorldLanduse(resources && world ? townlessWorld(world) : world);
      const packed = packWorldPartitions(land.world);
      trace?.phase('workerSent');
      this.engine.postMessage({ ...request, world: packed.world }, [...land.transfer, ...packed.transfer]);
    };
    owner.retry = { id: input.retainedWorldId, send: input.world || input.retainedWorldId !== undefined ? send : () => this.engine.postMessage(request) };
    if (input.world) return send();
    trace?.phase('workerSent');
    this.engine.postMessage({ ...request, ...input });
  }
  /** Module failures can stay cached for a worker's lifetime. Replay each outstanding request once, with its own map. */
  private retryScripts(): void {
    this.retained = undefined;
    this.engine.terminate();
    try {
      this.engine = studioEngineWorker();
      this.attachEngine(true);
    } catch {
      return this.scriptFailure();
    }
    if (this.pending) this.pending.batches = undefined;
    const requests: [number, WorldRetry & { reject(error: Error): void }][] = [...this.resourceRequests];
    if (this.pending) requests.push([this.pending.id, this.pending]);
    for (const [id, owner] of requests) {
      if (!owner.retry) continue;
      owner.retry.id = undefined;
      owner.retry.replayed = true;
      try {
        owner.retry.send();
      } catch (error) {
        this.resourceRequests.delete(id);
        if (id === this.pending?.id) this.pending = null;
        owner.reject(error instanceof Error ? error : new Error(String(error)));
      }
    }
  }
  private scriptFailure(): void {
    this.engine.terminate();
    this.failedEngine = this.engine;
    this.retained = undefined;
    const error = new Error(scriptMessage());
    this.failResources(error);
    this.pending?.reject(error);
    this.pending = null;
    openNewBuild();
  }
  private attachEngine(recovering = false): void {
    const engine = this.engine;
    if (typeof window !== 'undefined')
      whenIdle(() => {
        if (this.engine === engine && this.failedEngine !== engine) engine.postMessage({ type: 'warm-edits' });
      });
    this.engine.onmessage = ({ data: m }: MessageEvent<V2WorkerResponse>) => {
      if (engine !== this.engine) return;
      recovering = false;
      if (m.type === 'prepared') return noteVerifiedNeural(m.neural);
      const pending = this.pending;
      const lazy = this.resourceRequests.get(m.id);
      const owner = lazy ?? (pending?.id === m.id ? pending : undefined);
      if (m.type === 'error' && m.expiredWorldId !== undefined && owner?.retry?.id === m.expiredWorldId) {
        const { id, send } = owner.retry;
        owner.retry.id = undefined;
        if (this.retained?.id === id) this.retained = undefined;
        else if (this.retained?.base?.id === id) this.retained = { id: this.retained.id, world: this.retained.world };
        try {
          send();
        } catch (error) {
          if (lazy) this.resourceRequests.delete(m.id);
          else this.pending = null;
          owner.reject(error instanceof Error ? error : new Error(String(error)));
        }
        return;
      }
      if (pending && m.id === pending.id && (m.type === 'local-result' || m.type === 'error') && m.trace) {
        pending.trace?.phase('workerReceived');
        pending.trace?.worker(m.trace);
      }
      if (m.type === 'capture') {
        this.capturedRequests = m.requests;
        return;
      }
      if ('wasm' in m) publishWasmThreads(m.wasm);
      if (m.type === 'error' && owner && missingScript(m.error)) {
        if (owner.retry && !owner.retry.replayed) return this.retryScripts();
        openNewBuild();
        m.error = scriptMessage();
      }
      if (lazy) {
        this.resourceRequests.delete(m.id);
        if (m.type === 'house-preview' && lazy.house && lazy.sent) this.retained = { id: m.id, world: lazy.sent };
        if (m.type === 'house-preview') lazy.house?.(m.payload);
        else if (m.type === 'resources') lazy.resolve?.(m.payload);
        else if (m.type === 'town-preview') lazy.preview?.(m.payload);
        else if (m.type === 'error') lazy.reject(new Error(m.error));
        return;
      }
      if (m.id !== this.pending?.id) return;
      if (m.type === 'town-batch') {
        (this.pending!.batches ??= []).push(m.batch);
      } else if (m.type === 'progress') {
        if (m.progress.stage === 'runtime-fallback') {
          if (m.progress.detail) markNativeUnavailable(m.progress.detail);
          if (this.runtimePreference) this.recordRuntime(browserRuntimeSettings(this.runtimePreference));
        } else (this.pending!.progress ?? this.onProgress)(m.progress);
      } else if ((m.type === 'result' || m.type === 'local-result') && m.heavy) {
        // A heavy town: free the worker's copy (its whole heap) before materialising the page's, then unpack.
        const p = this.pending!;
        this.pending = null;
        this.replaceEngine();
        void import('../render/cityBuildingsParallel').then(
          module => module.releaseCityBuildingWorkers(),
          () => undefined,
        );
        setTimeout(() => {
          try {
            p.resolve(this.interned(p, m));
          } catch (error) {
            p.reject(error instanceof Error ? error : new Error(String(error)));
          }
        }, HEAVY_RELEASE_MS);
      } else if (m.type === 'result' || m.type === 'local-result') {
        const p = this.pending!;
        this.pending = null;
        try {
          const world = this.interned(p, m);
          this.retained = retainWorld(this.retained, m.id, world, p.local?.base);
          p.resolve(world);
        } catch (error) {
          this.retained = undefined;
          p.reject(error instanceof Error ? error : new Error(String(error)));
        }
      } else if (m.type === 'error') {
        const p = this.pending!;
        this.pending = null;
        p.reject(new Error(m.error));
      }
    };
    this.engine.onerror = e => {
      if (engine !== this.engine) return;
      if (recovering || missingScript(e.message)) {
        if (!recovering && !this.pending?.retry?.replayed && (this.pending?.retry || this.resourceRequests.size)) return this.retryScripts();
        return this.scriptFailure();
      }
      this.failResources(new Error(e.message || 'engine worker error'));
      wasmWorkerFailed(e.message || 'engine worker error');
      this.pending?.reject(new Error(e.message || 'Le moteur de génération a été interrompu.'));
      this.pending = null;
      this.retained = undefined;
      this.engine.terminate();
      this.engine = studioEngineWorker();
      this.attachEngine();
      this.onEngineReset?.();
    };
  }
  /** A fresh engine worker in place of the current one (its retained world and native session caches are dropped). */
  private replaceEngine(): void {
    this.failResources(new Error('The generation worker was replaced.'));
    this.retained = undefined;
    this.engine.terminate();
    this.engine = studioEngineWorker();
    this.attachEngine();
  }
  /** The engine in use changed (native ⇄ browser): Settings shows it; no notice is raised. */
  onRuntimeStatusChange?: () => void;
  runtimeCapabilities?: () => ServiceCapabilities;
  /** Resolves when the startup service probe is done: a run started earlier waits for it to choose its backends. */
  capabilitiesReady?: () => Promise<unknown>;
  readonly runtimeFallback = new RuntimeFallbackState();
  private runtimePreference?: V2Settings;
  /** The native engine answered on this page. */
  private nativeServed = false;
  /** It has just stopped answering. */
  onNativeLost?: () => void;
  private recordRuntime(effective: V2Settings): void {
    const offline = !!this.runtimePreference && this.runtimeFallback.update(this.runtimePreference, effective);
    if (offline && this.nativeServed) this.onNativeLost?.();
    if (offline) this.nativeServed = false;
    this.onRuntimeStatusChange?.();
  }
  run(
    action: Action,
    settings: V2Settings,
    world?: World,
    key?: string,
    townStage?: V2TownStage,
    terrainStage?: string,
    keys?: string[],
    cityOutput?: string,
    progress?: (p: V2Progress) => void,
    keepUrbanLanes = false,
    roadEdit?: 'access' | 'rebuild',
    localEdit = false,
    trace?: LocalEditRunTrace,
  ): Promise<World> {
    if (this.pending) return Promise.reject(new Error('Un calcul est déjà en cours.'));
    // The display's code and GPU preparation do not depend on the result: load them while the engine computes.
    {
      void import('./mapRenderer').catch(() => undefined);
      if (['town', 'towns', 'all'].includes(action))
        void import('../render/cityBuildingsParallel').then(
          module => module.prewarmCityBuildingWorkers(),
          () => undefined,
        );
    }
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending = { id, resolve, reject, progress, base: action === 'towns' || action === 'town' ? world : undefined, ...(localEdit && world && key ? { local: { base: world, key } } : {}), ...(trace ? { trace } : {}) };
      this.runtimePreference = { ...settings, runtime: settings.runtime && { ...settings.runtime }, urban: settings.urban && { ...settings.urban } };
      const dispatch = async () => {
        if (this.runtimeCapabilities && !this.runtimeCapabilities().checked) await this.capabilitiesReady?.();
        const selected = await runtimeForRun(settings, this.runtimeCapabilities?.(), action);
        if (this.pending?.id !== id) return;
        settings = selected.settings;
        this.recordRuntime(selected.nativeOffline ? settings : this.runtimePreference!);
        this.nativeServed ||= settings.runtime?.backend === 'native';
        selected.notes.forEach(label => (progress ?? this.onProgress)({ stage: 'runtime-info', label, completed: 0, total: 0 }));
        if (['terrain', 'all'].includes(action) && settings.runtime?.source === 'neural-wasm' && !settings.options.importedHeight && !settings.decor && !settings.terrain?.sketch?.processing) {
          const controller = new AbortController();
          this.neuralDownload = controller;
          try {
            await prepareBrowserNeuralDownload(new URL(settings.runtime.neuralAssets ?? './neural/', document.baseURI).href, controller.signal, event => (progress ?? this.onProgress)(event), settings.runtime.compute);
          } finally {
            if (this.neuralDownload === controller) this.neuralDownload = undefined;
          }
        }
        if (['terrain', 'all'].includes(action) && settings.runtime?.source === 'neural' && !settings.options.importedHeight && !settings.decor && !settings.terrain?.sketch?.processing) {
          const neuralServer = await ensureDesktopNeuralServer(settings.runtime.neuralServer ?? 'http://127.0.0.1:8792', label => this.onProgress({ stage: 'neural-startup', label, completed: 0, total: 0 }));
          settings = { ...settings, runtime: { ...settings.runtime, neuralServer } };
        }
        // Cancellation may have replaced the worker while native weights were loading.
        if (this.pending?.id !== id) return;
        // A resent world carries its town partitions packed (copies: the page keeps its objects).
        trace?.phase('inputPacking');
        this.postWorld(
          {
            id,
            action,
            settings,
            key,
            keys,
            townStage,
            terrainStage,
            cityOutput,
            ...(world && (action === 'towns' || action === 'town') ? { cultures: placeCultures(world) } : {}),
            keepUrbanLanes,
            roadEdit,
            localEdit,
            assetBase: document.baseURI,
            ...(this.captureRequests ? { captureRequests: true } : {}),
            ...(trace ? { traceLocalEdit: true } : {}),
          },
          world,
          this.pending,
          trace,
        );
      };
      void dispatch().catch(error => {
        if (this.pending?.id === id) {
          this.pending = null;
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    });
  }
  /** The browser engine loads what the first map of `settings` would wait for; nothing when another engine will make it. */
  async prepareEngine(settings: V2Settings): Promise<void> {
    await this.capabilitiesReady?.();
    const capabilities = this.runtimeCapabilities?.(),
      { runtime } = (await runtimeForRun(settings, capabilities, 'terrain')).settings;
    if (this.pending || (runtime?.backend ?? 'rust') !== 'rust') return;
    const gpu = runtime?.compute !== 'cpu' && !!capabilities?.webgpu,
      neural = gpu && runtime?.source === 'neural-wasm';
    this.engine.postMessage({ type: 'prepare', gpu, ...(neural ? { neuralAssets: new URL(runtime?.neuralAssets ?? './neural/', document.baseURI).href } : {}) } satisfies V2PrepareRequest);
  }
  cancel(): void {
    this.neuralDownload?.abort();
    if (!this.pending) return;
    this.pending.reject(new DOMException('Calcul annulé. La carte précédente est conservée.', 'AbortError'));
    this.pending = null;
    this.retained = undefined;
    this.engine.terminate();
    this.engine = studioEngineWorker();
    this.attachEngine();
    // Requests of the terminated worker never answer: settle them instead of caching a promise that hangs.
    this.failResources(new DOMException('Computation cancelled.', 'AbortError'));
    this.onEngineReset?.();
  }
  private failResources(error: Error): void {
    for (const request of this.resourceRequests.values()) request.reject(error);
    this.resourceRequests.clear();
    this.resourceCache = undefined;
  }
  previewTown(world: World, settings: V2Settings, key: string): Promise<TownSketch> {
    const id = ++this.id;
    return new Promise((preview, reject) => {
      const owner = { preview, reject, retry: undefined };
      this.resourceRequests.set(id, owner);
      try {
        this.postWorld({ type: 'town-preview', id, settings, key }, world, owner);
      } catch (error) {
        this.resourceRequests.delete(id);
        reject(error);
      }
    });
  }
  /** The buildings of lot `parcel` of town `key` with `settings`, as an edit of `world` would leave them; nothing on the map changes. */
  async previewHouse(world: World, settings: V2Settings, key: string, parcel: string): Promise<PlacementBatch> {
    await this.capabilitiesReady?.();
    // The settings of the run that follows, so that it takes this result.
    const effective = (await runtimeForRun(settings, this.runtimeCapabilities?.(), 'town')).settings,
      id = ++this.id;
    return new Promise((house, reject) => {
      const owner = { house, reject, retry: undefined };
      this.resourceRequests.set(id, owner);
      try {
        this.postWorld({ type: 'house-preview', id, settings: effective, key, parcel }, world, owner);
      } catch (error) {
        this.resourceRequests.delete(id);
        reject(error);
      }
    });
  }
  /** Resource payload of the world's terrain, fetched once per terrain (lazily: only when a resource layer is drawn). */
  resources(world: World): Promise<ResourcePayload | undefined> {
    const settings = this.appearanceSettings;
    if (!settings) return Promise.resolve(undefined);
    const key = JSON.stringify([world.stats['v2.terrainKey'] ?? null, world.stats['v2.waterEditRevision'] ?? 0, world.mapSize, world.seed, settings.runtime?.backend, engineIdentityOf(settings)]);
    if (this.resourceCache?.key === key) return this.resourceCache.payload;
    const id = ++this.id;
    const payload = new Promise<ResourcePayload | undefined>((resolve, reject) => {
      const owner = { resolve, reject, retry: undefined };
      this.resourceRequests.set(id, owner);
      // Resources read the terrain only: a world the worker does not hold goes without its towns.
      try {
        this.postWorld({ type: 'resources', id, settings }, world, owner);
      } catch (error) {
        this.resourceRequests.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
    this.resourceCache = { key, payload };
    payload.catch(() => {
      if (this.resourceCache?.payload === payload) this.resourceCache = undefined;
    });
    return payload;
  }
  /** End a background pass without dropping the worker's retained map. FIFO behind its last batch. */
  releaseUrbanLanes(): void {
    this.engine.postMessage({ type: 'release-urban-lanes' });
  }
  /** A rename replaced the retained world by `named` (same geometry, new names): the worker's snapshot takes the names, so
   * the next scoped run still sends its id instead of the whole world. */
  updateRetainedNames(previous: World, named: World): void {
    const retained = this.retained;
    if (retained?.world !== previous) return;
    this.engine.postMessage({ type: 'retained-names', id: retained.id, names: named.names } satisfies V2RetainedNamesRequest);
    this.retained = { ...retained, world: named };
  }
  /** Imported projects replace the old worker source; release its heavyweight archives. Nothing to release when `next`, the
   * map an undo or a redo puts back, is one the worker holds: the next edit starts from it. */
  invalidateRetained(next?: World): void {
    if (next && (this.retained?.world === next || this.retained?.base?.world === next)) return;
    this.retained = undefined;
    this.engine.postMessage({ type: 'release' });
  }
  async clear(): Promise<void> {
    this.viewer.clear();
    this.resolutions = [];
    this.presentations = new WeakMap();
    this.resourceCache = undefined;
    this.mapActive = false;
    this.canvas.dataset.viewActivity = 'idle';
    this.appearanceRevision++;
    this.map?.dispose();
    this.map = undefined;
    this.mapSetting = undefined;
    this.invalidateRetained();
    this.world = null;
    ++this.showRequest;
  }
  /** Shows the relief of a brush stroke in progress. False: not now (a show in flight), ask again on a later frame. */
  followRelief(terrain: TerrainData): boolean {
    if (!this.map || !this.mapActive || this.mapSetting || this.exporting || this.mapPreparing) return false;
    return this.map.followRelief(terrain);
  }
  reliefPresented(): boolean {
    return this.map?.reliefPresented ?? true;
  }
  /** `world` is the map on screen with only its names changed (a rename, a moved, hidden or styled label): the names
   * overlay is replaced alone, in the top view and the tilted one, without show(). Falls back to show() whenever the
   * map shown is not that map (another one, a show or export in flight, no renderer yet). */
  async showNames(world: World): Promise<void> {
    const current = this.world,
      a = current?.settlements,
      b = world.settlements,
      samePlaces = a === b || (!!a && !!b && a.length === b.length && a.every((p, i) => p.key === b[i].key && p.urban === b[i].urban && p.center.x === b[i].center.x && p.center.y === b[i].center.y)),
      sameMap =
        !!current &&
        samePlaces &&
        current.terrain === world.terrain &&
        current.roads === world.roads &&
        current.urban === world.urban &&
        current.landuse === world.landuse &&
        current.site === world.site &&
        current.options === world.options &&
        current.seed === world.seed &&
        current.mapSize === world.mapSize;
    if (sameMap && this.map && this.mapActive && !this.mapSetting && !this.exporting && !this.mapPreparing) {
      const presented = this.presentWorld(world);
      if (this.map.updateNames(presented)) {
        this.world = world;
        this.mapMiniRevision = -1;
        return;
      }
    }
    await this.show(world, true);
  }
  /** Set while everything is generated again: the first map with another relief is shown whole. */
  expectsNewLand = false;
  /** The map given to the last `show` was to be shown whole and has not been yet: a newer one, given meanwhile, is. */
  private wholeViewOwed = false;
  async show(world: World, keepView = false, requested?: RenderReadiness): Promise<void> {
    if (this.exporting) await this.exporting.catch(() => {});
    const nextRequest = requested ?? new RenderReadiness('2d');
    this.readiness = nextRequest;
    // A preference redraw (language, units) or a new world may start while a style switch is still preparing its
    // renderer: whichever show() started last owns the map, an older one returns once its await is over.
    const showRequest = ++this.showRequest,
      superseded = (): boolean => showRequest !== this.showRequest;
    const mapChanged = this.world?.mapSize !== world.mapSize;
    // The same map again (another stage of its generation, an edit, a redraw): the camera stays where the user put it.
    // Another land asked for as a whole is shown whole: from close by, one saw the bare ground where the town had been.
    const newLand = this.expectsNewLand && this.world?.stats['v2.terrainKey'] !== world.stats['v2.terrainKey'];
    if (newLand) this.expectsNewLand = false;
    else if (this.world && this.world.seed === world.seed && !mapChanged) keepView = !this.wholeViewOwed;
    this.wholeViewOwed = !keepView || mapChanged;
    const newWorld = this.world !== world;
    if (newWorld) {
      this.mapMiniRevision = -1;
      this.resolutions = [];
      if (this.world?.stats['v2.terrainKey'] !== world.stats['v2.terrainKey']) this.resourceCache = undefined;
    }
    this.world = world;
    // A language/unit change redraws the same retained world with different labels.
    this.mapMiniRevision = -1;
    if (!renderGeometryReady()) {
      await loadRenderGeometry();
      if (superseded()) return;
    }
    world = this.presentWorld(world);
    const settings = this.appearanceSettings ?? defaultSettings();
    const resolved = this.resolve(settings, world, true);
    const { MapRenderer } = await import('./mapRenderer');
    if (superseded()) return;
    this.map ??= new MapRenderer(() => {
      if (this.mapActive && this.world && !this.map?.redrawOnly) {
        this.mapMiniRevision = -1;
      }
      if (this.mapActive) this.viewer.invalidate();
    });
    this.viewer.setRelief(() => this.map?.relief());
    this.viewer.setWalkCollisions(() => this.map?.walkCollisions());
    this.map.resourceSource = w => this.resources(w);
    if (!this.mapActive) {
      // The first picture takes a second or more to prepare: the relief is there meanwhile, not a black page.
      const first = this.map,
        shown = world;
      this.viewer.setDirectSource({
        element: first.element,
        draw: ({ view, w, h }) => {
          first.showRelief(shown, view, w, h);
          return { ms: 0, band: 0, scale: view.scale };
        },
      });
      this.viewer.contentChanged(world.mapSize, false, undefined, world.options.mapDimensions ? mapBounds(world) : undefined);
    }
    // One renderer set() at a time: two interleaved sets (style switch + language redraw) share the renderer's passes and
    // could leave the older look on screen. A newer show() waits for the one in flight; a superseded one gives up.
    while (this.mapSetting || this.exporting) {
      await (this.mapSetting ?? this.exporting)!.catch(() => {});
      if (superseded()) return;
    }
    this.mapPreparing++;
    this.noteViewActivity();
    const renderer = this.map;
    const setting = new Promise<void>(resolve => setTimeout(resolve, 0)).then(() => {
      if (!superseded()) return renderer.set(world, settings, resolved, {}, nextRequest);
    });
    this.mapSetting = setting;
    try {
      await setting;
    } finally {
      this.mapPreparing--;
      if (this.mapSetting === setting) this.mapSetting = undefined;
      this.noteViewActivity();
    }
    // A newer show() already owns the map: never put this older one back.
    if (superseded()) return;
    const activate = !this.mapActive;
    if (activate) {
      this.mapActive = true;
      this.viewer.setDirectSource({ element: this.map.element, draw: frame => this.drawMap(frame) });
    }
    if (activate || newWorld) this.viewer.contentChanged(world.mapSize, !activate && keepView && !mapChanged, undefined, world.options.mapDimensions ? mapBounds(world) : undefined);
    else this.viewer.invalidate();
    this.wholeViewOwed = false;
  }
  private drawMap(frame: FrameRequest): { mini?: HTMLCanvasElement; ms: number; band: number; scale: number } {
    const started = performance.now();
    const renderer = this.map;
    if (!renderer || !this.mapActive) return { ms: 0, band: 0, scale: frame.view.scale };
    let mini: HTMLCanvasElement | undefined;
    // The whole-map miniature costs as much as a full frame: the live view shows first, the miniature follows in a later frame.
    if (frame.mini && !this.mapPreparing && (this.mapMiniRevision !== this.appearanceRevision || this.mapMiniSize !== frame.mini)) {
      if (this.mapMiniDue) {
        this.mapMiniDue = false;
        mini = renderer.drawMini(frame.mini);
        // Content still arriving (progressive display, dirty tiles): keep the revision stale so the miniature is drawn again.
        if (renderer.miniComplete) {
          this.mapMiniRevision = this.appearanceRevision;
          this.mapMiniSize = frame.mini;
        } else if (!this.mapMiniTimer)
          this.mapMiniTimer = setTimeout(() => {
            this.mapMiniTimer = undefined;
            if (!this.mapActive) return;
            this.mapMiniDue = true;
            this.viewer.invalidate();
          }, MINI_DELAY_MS);
      } else if (!this.mapMiniTimer)
        this.mapMiniTimer = setTimeout(() => {
          this.mapMiniTimer = undefined;
          if (!this.mapActive) return;
          this.mapMiniDue = true;
          this.viewer.invalidate();
        }, MINI_DELAY_MS);
    }
    // Restore the live camera after a miniature capture, in this same animation frame.
    renderer.drawLive(frame.view, frame.w, frame.h, frame.dpr);
    this.noteMapStats(renderer);
    renderer.noteFrame(started);
    return { mini, ms: performance.now() - started, band: 0, scale: frame.view.scale };
  }
  private mapStatsAt = 0;
  private mapStatsTimer?: ReturnType<typeof setTimeout>;
  /** Diagnostics of the map renderer on the canvas (`data-*`). Readiness values are exact after every frame and
   * written only when they change. The others are serialized at
   * most every MAP_STATS_MS, and once more after the last frame: written in every frame of a gesture, a dozen
   * attribute mutations (two of them JSON of the town and pass statistics) made the page recompute styles per frame. */
  private noteMapStats(renderer: MapRenderer): void {
    const data = this.canvas.dataset,
      pending = String(renderer.pendingWork()),
      bakePending = String(renderer.initialBakePending());
    if (data.renderPending !== pending) data.renderPending = pending;
    if (data.viewBakePending !== bakePending) data.viewBakePending = bakePending;
    this.noteViewActivity();
    if (performance.now() - this.mapStatsAt >= MAP_STATS_MS) {
      this.writeMapStats(renderer);
      return;
    }
    this.mapStatsTimer ??= setTimeout(() => {
      this.mapStatsTimer = undefined;
      if (this.mapActive && this.map) this.writeMapStats(this.map);
    }, MAP_STATS_MS);
  }
  private noteViewActivity(): void {
    const data = this.canvas.dataset;
    const activity = this.mapPreparing > 0 ? 'drawing' : this.mapActive ? (this.map?.viewActivity() ?? 'idle') : 'idle';
    if (data.viewActivity !== activity) data.viewActivity = activity;
  }
  private writeMapStats(renderer: MapRenderer): void {
    this.mapStatsAt = performance.now();
    const data = this.canvas.dataset,
      set = (key: string, value: string): void => {
        if (data[key] !== value) data[key] = value;
      };
    set('renderer', String(renderer.stats.renderer));
    set('renderStyle', String(renderer.stats.style));
    set('terrainBackend', String(renderer.stats.terrainBackend));
    set('renderRequest', String(renderer.requestId ?? ''));
    set('renderRetainedBytes', String(renderer.retainedBytes()));
    set('cityRender', JSON.stringify(renderer.stats.city ?? {}));
    set('renderPending', String(renderer.pendingWork()));
    set('viewBakePending', String(renderer.initialBakePending()));
    set('renderPasses', JSON.stringify(renderer.stats.passes ?? []));
  }
  /** Test API (`__v2Test.captureRequests`): the engine requests of the next runs are kept, the last run's here. */
  captureRequests = false;
  capturedRequests?: CapturedRequest[];
  /** The last frame on screen (`__v2Test.settled`); undefined while the Minimal or classic path draws the map. */
  frameState(): FrameState | undefined {
    return this.mapActive ? this.map?.frameState() : undefined;
  }
  /** What draws the map (`__v2Test.display`, `?debug=display`). */
  displayReport(): { path: 'composite' | 'none' } & Partial<MapDisplayReport> {
    if (this.mapActive && this.map) return { path: 'composite', ...this.map.displayReport() };
    return { path: 'none' };
  }
  styleReportInput(): StyleReportInput {
    const requested = this.resolutions.find(entry => entry.settings === this.appearanceSettings)?.resolved;
    if (this.mapActive && this.map) {
      const frame = this.map.styleReportInput();
      return { ...frame, requested: requested ?? frame.presentedLook, request: this.readiness?.id };
    }
    return { requested, presentation: { presenter: 'none' }, tier: getDisplayQuality(), view: this.viewer.getView(), request: this.readiness?.id };
  }
  /** Resolves once no appearance change or map setup is queued or running: the requested look is applied (not yet
   * drawn). Rejects when the last appearance change failed. */
  async appearanceIdle(): Promise<void> {
    for (;;) {
      const work = this.appearanceWork,
        setting = this.mapSetting;
      await Promise.all([work, setting?.catch(() => {})]);
      if (work === this.appearanceWork && setting === this.mapSetting) return;
    }
  }
  /** The render request of the last look or map asked of the display (RenderReadiness.id). */
  renderRequest(): number | undefined {
    return this.readiness?.id;
  }
  /** Progressive display finished (captures and test scripts wait for it). `signal` ends the wait early. */
  displaySettled(signal?: AbortSignal): Promise<void> {
    return this.mapActive && this.map ? this.map.settled(signal) : Promise.resolve();
  }
  /** Everything the view shows is on screen (`MapRenderer.covered`). */
  displayCovered(): Promise<void> {
    return this.mapActive && this.map ? this.map.covered() : Promise.resolve();
  }
  initialBakePending(): boolean {
    return !!this.mapActive && !!this.map?.initialBakePending();
  }
  /** The settled map presentation as a picture. */
  async captureView(): Promise<HTMLCanvasElement | undefined> {
    await this.appearanceIdle();
    const map = this.mapActive ? this.map : undefined;
    if (!map) return undefined;
    await this.viewer.waitForFrame();
    await map.settleReadback(() => this.viewer.getView());
    // The compositor reads the frame back only once its in-flight GPU work allows it.
    const limit = performance.now() + CAPTURE_WAIT_MS;
    while (map === this.map && performance.now() < limit) {
      const image = map.captureView();
      if (image) return image;
      await this.viewer.waitForFrame();
    }
    return undefined;
  }
  /** The ground point under the CSS pixel (sx, sy) of the map, in the top view or tilted; undefined in the sky. */
  groundAt(sx: number, sy: number, w: number, h: number): { x: number; y: number } | undefined {
    const view = this.viewer.getView();
    if (!isTilted(view)) {
      const [x, y] = screenToWorld(view, w, h, sx, sy);
      return this.world && !inMap(this.world, { x, y }) ? undefined : { x, y };
    }
    const relief = this.map?.relief(),
      point: [number, number] = [0, 0];
    if (!groundPoint(poseCamera(this.groundPose, view, h, relief), sx, sy, w, h, relief, point)) return;
    const ground = { x: point[0], y: point[1] };
    return this.world && !inMap(this.world, ground) ? undefined : ground;
  }
  private readonly groundPose = createCameraPose();
  /** What lies under the CSS pixel (sx, sy) of the map: the ground point (map metres) and, in a tilted view, the building
   * volume in front of it, with the metres a pixel spans there. Undefined where the pixel shows no ground (the sky of a
   * tilted view). */
  pickAt(sx: number, sy: number, w: number, h: number): MapPick | undefined {
    const view = this.viewer.getView();
    if (this.mapActive && this.map) {
      const pick = this.map.pick(view, w, h, sx, sy);
      return pick && this.world && !inMap(this.world, pick) ? undefined : pick;
    }
    const [x, y] = screenToWorld(view, w, h, sx, sy);
    return this.world && !inMap(this.world, { x, y }) ? undefined : { x, y, metresPerPixel: 1 / view.scale };
  }
  setGroundVeil(veil: import('../render/world/groundVeil').GroundVeil | undefined): void {
    this.map?.setGroundVeil(veil);
  }
  /** Shows these houses with their roof off, on the map itself, in place of the previous ones. */
  openHouses(houses: readonly import('../render/world/openHousesLayer').OpenHouseMesh[]): void {
    this.map?.openHouses(houses);
  }
  /** Tints the volume of the selected building in the tilted view (its volume id; undefined: none). */
  highlightBuilding(id: string | undefined): void {
    this.map?.highlightBuilding(id);
  }
  /** Holds the settled map for a screenshot; when the compositor cannot read it back in this frame, resolves once a
   * later frame could (the caller awaits it before the screenshot). */
  prepareViewportCapture(): Promise<void> | void {
    const map = this.mapActive ? this.map : undefined;
    if (!map || map.prepareCapture()) return;
    return (async () => {
      const limit = performance.now() + CAPTURE_WAIT_MS;
      while (performance.now() < limit) {
        await this.viewer.waitForFrame();
        if (map !== this.map || map.prepareCapture()) return;
      }
      throw new Error('The compositor could not read the settled map back for the capture.');
    })();
  }
  /** Resolve the appearance for the current products. `previewAware`: a stage-preview world is inspected through its elevation. */
  private resolve(settings: V2Settings, world: World | undefined, previewAware: boolean): ResolvedAppearance {
    const preview = previewAware && !!world && !!world.stats['v2.previewStage'];
    const hit = this.resolutions.find(entry => entry.settings === settings && entry.world === world && entry.preview === preview && entry.resolved.quality === getDisplayQuality() && entry.resolved.composition.buildings.roof === buildingDetailFor(entry.resolved.quality));
    if (hit) return hit.resolved;
    const resolved = resolveSettingsAppearance(settings, world, 'view2d', { preview });
    this.resolutions = [{ settings, world, preview, resolved }, ...this.resolutions.slice(0, 3)];
    return resolved;
  }
  /** Appearance changes redraw retained geometry. They never enter the generation worker. */
  setAppearance(settings: V2Settings): Promise<void> {
    const request = ++this.appearanceRequest;
    const readiness = new RenderReadiness('2d');
    const snapshot = { ...settings, appearance: settings.appearance ? structuredClone(settings.appearance) : undefined };
    const work = this.appearanceWork
      .catch(() => {})
      .then(() => {
        if (request !== this.appearanceRequest) return;
        this.readiness = readiness;
        return this.applyAppearance(snapshot);
      });
    this.appearanceWork = work;
    return work;
  }
  private async applyAppearance(settings: V2Settings): Promise<void> {
    const previousSettings = this.appearanceSettings;
    this.appearanceSettings = settings;
    this.appearanceRevision++;
    try {
      if (this.world) await this.show(this.world, true, this.readiness);
    } catch (error) {
      this.appearanceSettings = previousSettings;
      throw error;
    }
  }
  exportMapPng(source: World, settings: V2Settings, resolved: ResolvedAppearance, frame: ExportFrame, layers: Partial<ExportLayers>, groundOnly = false): Promise<Blob> {
    return this.exported(source, settings, (renderer, world) => renderer.exportMap(world, settings, resolved, layers, frame, groundOnly));
  }
  /** The frame seen from straight above its middle, what stands leaning outwards (MapRenderer.exportStanding): the map on screen shows it meanwhile. */
  exportStandingPng(source: World, settings: V2Settings, resolved: ResolvedAppearance, frame: ExportFrame, layers: Partial<ExportLayers>, field: number): Promise<Blob> {
    return this.exported(source, settings, (renderer, world) => renderer.exportStanding(world, settings, resolved, layers, frame, field));
  }
  private exported(source: World, settings: V2Settings, make: (renderer: MapRenderer, world: World) => Promise<Blob>): Promise<Blob> {
    const work = this.appearanceWork.then(async () => {
      const { MapRenderer } = await import('./mapRenderer');
      if (!renderGeometryReady()) await loadRenderGeometry();
      while (this.mapSetting) await this.mapSetting;
      const world = this.presentWorld(source, settings);
      // A view that lost WebGL for good keeps its simplified drawing: an export asks for a context of its own.
      const existing = this.map?.webglUnavailable ? undefined : this.map;
      const renderer = existing ?? new MapRenderer(() => {});
      renderer.resourceSource = w => this.resources(w);
      this.mapPreparing++;
      const output = make(renderer, world);
      this.exporting = output;
      try {
        return await output;
      } finally {
        if (!existing) renderer.dispose();
        this.exporting = undefined;
        this.mapPreparing--;
      }
    });
    this.appearanceWork = work.then(
      () => {},
      () => {},
    );
    return work;
  }
  /** Page unload: the job is dropped, not rejected, so its continuation cannot touch a UI that is being torn down. */
  destroy(): void {
    clearTimeout(this.mapStatsTimer);
    this.neuralDownload?.abort();
    this.pending = null;
    this.retained = undefined;
    this.map?.dispose();
    this.engine.terminate();
    this.viewer.destroy();
  }
}
