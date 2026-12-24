/**
 * The material revision the live ground layer bakes on the GPU (render/ground): source grids, recipe, light, and the
 * ground family that matches the recipe. Also plans the illustration brush stamps in Rust (stampPlan.worker.ts), once
 * per world and look, and keeps the miniature from the GPU root of each revision.
 */
import { MATERIAL_ROOT_PIXELS, MATERIAL_TILE_GUTTER, type MaterialGroundTiles, type RenderMilestone } from '../../render/live/contract';
import type { GpuStageError } from '../../render/gpu/submission';
import { materialLightKey, type MaterialLight } from '../../render/live/materialLight';
import type { BrushOptions, BrushClearance } from '../../render/live/stampProducts';
import { wasmWorkerOptions } from '../../../../rust/bridge/wasmThreads';
import { gpuFamilyFor } from '../../render/ground/registry';
import type { AnyGroundBakeContext } from '../../render/ground/module';
import type { GroundFamily } from '../../render/ground/assemble';
import type { MaterialConfiguration, MaterialSource } from '../../render/ground/source';
import { groundGeometry } from '../../render/ground/inputs';
import { STAMP_GRIDS, type StampJob, type StampReply } from './stampProtocol';

let nextRevision = 0;
/** The ground bake of the last revision configured on any MaterialTiles (the test hook's ground bench bakes it again). */
let latest: MaterialRevision['gpu'] | undefined;
export const latestGroundBake = (): MaterialRevision['gpu'] | undefined => latest;

interface MaterialRevision {
  id: number;
  configuration: MaterialConfiguration;
  gpu: { context: AnyGroundBakeContext; family: GroundFamily; materialKey: string; coverKey: string; styleKey: string };
}

export class MaterialTiles implements MaterialGroundTiles {
  private current?: MaterialRevision;
  private light!: MaterialLight;
  private lightKey = '';
  private root?: { revision: number; albedo: Uint8Array; side: number; canvas?: HTMLCanvasElement };
  private worker?: Worker;
  private id = 0;
  private readonly jobs = new Map<number, { resolve: (reply: StampReply) => void; reject: (error: Error) => void }>();
  /** The grids the stamp worker holds. */
  private stampSource?: MaterialSource;
  private stampLane = Promise.resolve();
  private disposed = false;

  constructor(
    private readonly events: {
      /** A new revision to bake. */
      invalidate(): void;
      /** The ground layer cannot show a revision on its context (MaterialGroundTiles.bakeFailed). */
      failed(error: GpuStageError): void;
      milestone(event: RenderMilestone): void;
    },
  ) {}

  get backend(): string {
    return 'gpu-material';
  }

  /**
   * Three keys, each invalidating only its own work in the ground layer (render/live/groundLayer.ts):
   * - geometry (terrain grids and height encoding, `groundGeometry`): a new revision whose root retires every tile, or only
   *   those over the edited ground after a noted local edit (render/heightPatch.ts);
   * - appearance (recipe, land use, water channels): a new revision whose root keeps the tiles on screen as stand-ins
   *   and rebakes them in place, centre first; tiles off screen are dropped, and a change of family drops them all;
   * - light (sun, presentation mode, night, cavern lamps): no revision, the lit planes are resolved again.
   */
  configure(source: MaterialSource, configuration: MaterialConfiguration, light: MaterialLight): void {
    const key = `${materialLightKey(light, 'full')}:${light.townGlow?.join(',') ?? ''}`;
    const lightChanged = key !== this.lightKey;
    this.light = light;
    this.lightKey = key;
    const { recipe, heightEncoding } = configuration;
    const context = { recipe, source, configuration, heightEncoding };
    const geometry = groundGeometry(context);
    // Prepared channels include seasonal flow, colour and drawn width. They change the baked appearance without
    // changing the terrain grids or the position of a tile.
    const styleKey = JSON.stringify([recipe, configuration.waterGeometryKey, configuration.riverRegime, configuration.cartographicRivers, configuration.coldDesertPlots]),
      coverKey = `${JSON.stringify(geometry.land)}#${styleKey}`;
    const materialKey = `${geometry.terrain}#${coverKey}`;
    const current = this.current;
    if (current?.gpu.materialKey === materialKey) {
      if (lightChanged) this.events.invalidate();
      return;
    }
    const family = gpuFamilyFor(recipe);
    if (!family) throw new Error(`No ground family bakes the '${configuration.recipe.kind}' material recipe`);
    const id = ++nextRevision;
    this.current = { id, configuration, gpu: { family, context, materialKey, coverKey, styleKey } };
    latest = this.current.gpu;
    performance.mark('material:revision', { detail: { revision: id, recipe: configuration.recipe.kind, family: family.name } });
    this.events.invalidate();
  }

  /** Another light on the same ground (a sun that moves), without a look at the ground's inputs. */
  relight(light: MaterialLight): void {
    this.light = light;
    this.lightKey = `${materialLightKey(light, 'full')}:${light.townGlow?.join(',') ?? ''}`;
    this.events.invalidate();
  }

  contentRevision(): number {
    return this.current?.id ?? 0;
  }

  lighting(): MaterialLight {
    return this.light;
  }

  groundBake(): MaterialRevision['gpu'] | undefined {
    return this.disposed ? undefined : this.current?.gpu;
  }

  /** A copy that arrives after a later revision's changes nothing: the miniature never goes back to an older ground. */
  rootBaked(revision: number, albedo: Uint8Array, side: number): void {
    if (this.disposed || (this.root && revision < this.root.revision)) return;
    this.root = { revision, albedo, side };
  }

  bakeFailed(error: GpuStageError): void {
    if (!this.disposed) this.events.failed(error);
  }

  milestone(event: RenderMilestone): void {
    if (!this.disposed) this.events.milestone(event);
  }

  /** The albedo of the last baked root without its gutter, for the miniature. */
  preview(): HTMLCanvasElement | undefined {
    const root = this.root;
    if (!root) return undefined;
    if (root.canvas) return root.canvas;
    const n = MATERIAL_ROOT_PIXELS,
      pad = MATERIAL_TILE_GUTTER;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = n;
    const image = canvas.getContext('2d')!.createImageData(n, n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const at = ((y + pad) * root.side + x + pad) * 4,
          i = (y * n + x) * 4;
        image.data[i] = root.albedo[at];
        image.data[i + 1] = root.albedo[at + 1];
        image.data[i + 2] = root.albedo[at + 2];
        image.data[i + 3] = 255;
      }
    canvas.getContext('2d')!.putImageData(image, 0, 0);
    return (root.canvas = canvas);
  }

  /** The stamp plan of the current revision's illustration recipe over `source`. */
  async brushStamps(source: MaterialSource, options: BrushOptions, geometry: BrushClearance, signal: AbortSignal): Promise<Float32Array> {
    const recipe = this.current?.configuration.recipe;
    if (recipe?.kind !== 'illustration') throw new Error('Brush stamps belong to the illustration recipe');
    const plan = this.stampLane.then(async () => {
      signal.throwIfAborted();
      const held = this.stampSource;
      if (held !== source) {
        const changed = STAMP_GRIDS.filter(kind => source[kind] !== held?.[kind]);
        // Same height grid: only the changed rasters are registered again (a fork shares the rest).
        const rasters = Object.fromEntries((held?.height === source.height ? changed : STAMP_GRIDS).map(kind => [kind, source[kind]]));
        if (held?.height === source.height) await this.call({ kind: 'rasters', rasters });
        else await this.call({ kind: 'source', height: source.height, rasters });
        this.stampSource = source;
      }
      signal.throwIfAborted();
      const reply = await this.call({ kind: 'stamps', seed: recipe.seed, options, geometry });
      if (reply.kind !== 'stamps') throw new Error('The stamp planner did not return a plan');
      return reply.plan;
    });
    this.stampLane = plan.then(
      () => {},
      () => {},
    );
    return plan;
  }

  private call(job: StampJob): Promise<StampReply> {
    if (this.disposed) return Promise.reject(new DOMException('Material revision disposed', 'AbortError'));
    if (!this.worker) {
      const worker = (this.worker = new Worker(new URL('./stampPlan.worker.ts', import.meta.url), { ...wasmWorkerOptions('magna-stamps'), type: 'module' }));
      worker.onmessage = ({ data }: MessageEvent<StampReply>) => {
        const pending = this.jobs.get(data.id);
        if (!pending) return;
        this.jobs.delete(data.id);
        if (data.kind === 'error') pending.reject(new Error(data.error));
        else pending.resolve(data);
      };
      worker.onerror = event => this.stop(new Error(event.message || 'Brush stamp worker stopped'));
    }
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.jobs.set(id, { resolve, reject });
      this.worker!.postMessage({ ...job, id });
    });
  }

  private stop(error: Error): void {
    this.worker?.terminate();
    this.worker = this.stampSource = undefined;
    for (const job of this.jobs.values()) job.reject(error);
    this.jobs.clear();
  }

  releaseStampWorker(): void {
    if (this.worker) this.stop(new DOMException('Brush stamps are inactive', 'AbortError'));
  }

  dispose(): void {
    this.disposed = true;
    // The test hook's ground bench must not keep this map's source grids alive.
    if (latest === this.current?.gpu) latest = undefined;
    this.current = this.root = undefined;
    this.stop(new DOMException('Material revision disposed', 'AbortError'));
  }
}
