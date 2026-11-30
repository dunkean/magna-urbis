import type { World } from '../../gen/types';
import { PRESET_IDS, isHiddenPreset, presetComposition } from '../../render/composition';
import { resolveStyle } from '../../render/style/resolve';
import type { ResolvedDisplayQuality } from '../../render/displayQuality';
import { SOFTWARE_GL } from '../../render/softwareGl';
import { mapGpuLight } from '../../ui/glContextRecovery';
import { BAKED_PASSES, type BakedPass } from '../../ui/terrain/gl/bakedShaders';
import { bakedGroundLook, GlPrograms } from '../../ui/terrain/gl/programs';
import { needsPaintedWater } from '../../ui/terrain/redraw';
import { hasAuxPass, lookVariant, mapPasses, variantKey } from '../../ui/terrain/variant';
import { defaultSettings } from '../settings';
import { worldCapabilities } from '../nativeProducts';
import { ResourceCache } from '../passes/pass';
import { projectEngineTerrain } from '../terrainProjection';
import type { GraphicsProgress } from '../desktopGraphics';
import { GroundProducts } from './groundProducts';
import { MapState } from './mapState';

function defaultPrograms(quality: ResolvedDisplayQuality) {
  const settings = defaultSettings(),
    n = 8,
    width = 128,
    height = new Float32Array(n * n).fill(12),
    flat = new Float32Array(n * n);
  const terrain = projectEngineTerrain({
    x: 0,
    y: 0,
    width,
    resolution: n,
    minHeight: 12,
    maxHeight: 12,
    globalMinHeight: 12,
    globalMaxHeight: 12,
    motifSize: width,
    height,
    normalX: flat,
    normalY: flat,
    normalZ: new Float32Array(n * n).fill(1),
    caveMask: new Uint8Array(),
    generationMs: 0,
  });
  const world: World = { seed: settings.options.seed, options: settings.options, mapSize: width, terrain, stats: {} };
  const map = new MapState(
    () => {},
    { cache: new ResourceCache() },
    true,
    () => false,
  );
  Object.assign(map, { world, settings, native: terrain.v2NativeTerrain, preparing: true });
  const ground = new GroundProducts(map, () => {}, false);
  const { style: mapStyle, landuse, contours } = settings.options;
  const looks = PRESET_IDS.filter(preset => !isHiddenPreset(preset))
    .map(preset => resolveStyle({ composition: presetComposition(preset), style: mapStyle }, { mapStyle, landuse, contours }, worldCapabilities(world), 'view2d', { biome: settings.options.biome }))
    .filter(look => look.path === 'composite');
  return looks.flatMap(look => {
    map.resolved = look;
    if (ground.mode() !== 'gpu') return [];
    const terrainLook = ground.terrainLook(quality === 'light' || look.quality === 'light');
    const variant = lookVariant(terrainLook, false);
    return [{ variant, painted: needsPaintedWater(terrainLook, 1, 0), baked: bakedGroundLook(terrainLook, variant) }];
  });
}

/** Never use an idle timeout to force work into a busy frame. */
function foregroundFirst(signal: AbortSignal, busy: () => boolean): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    let idle: number, frame: number;
    const abort = () => {
      cancelAnimationFrame(frame);
      cancelIdleCallback(idle);
      reject(signal.reason);
    };
    const nextFrame = () => {
      frame = requestAnimationFrame(() => {
        idle = requestIdleCallback(deadline => {
          if (busy() || deadline.timeRemaining() < 1) return nextFrame();
          signal.removeEventListener('abort', abort);
          resolve();
        });
      });
    };
    signal.addEventListener('abort', abort, { once: true });
    nextFrame();
  });
}

type ProgramJobs = Map<string, () => Promise<void>>;
type WarmOptions = {
  quality: ResolvedDisplayQuality;
  renderer: string;
  webgpu: boolean;
  forceWebGpu: boolean;
  signal: AbortSignal;
  busy: () => boolean;
  glProgress: (renderer: string) => GraphicsProgress;
  gpuProgress: (info: GPUAdapterInfo) => GraphicsProgress;
  progress: (done: number, total: number) => void;
};

/** Submit only missing production program variants. Neither backend needs terrain uploads or draw calls to link. */
export async function warmDefaultTerrainPrograms({ quality, renderer, webgpu, forceWebGpu, signal, busy, glProgress, gpuProgress, progress }: WarmOptions): Promise<void> {
  const idle = async () => {
    await foregroundFirst(signal, busy);
    signal.throwIfAborted();
    if (mapGpuLight()) throw new Error('Graphics preparation paused during GPU recovery');
  };
  const run = async (jobs: ProgramJobs, result: GraphicsProgress) => {
    let done = [...jobs.keys()].filter(key => result.variants.has(key)).length;
    if (done < jobs.size) progress(done, jobs.size);
    for (const [key, compile] of jobs) {
      if (result.variants.has(key)) continue;
      await idle();
      await compile();
      signal.throwIfAborted();
      result.record(key);
      progress(++done, jobs.size);
    }
    result.complete();
  };
  await idle();
  const variants = defaultPrograms(quality);
  if (!variants.length) return;
  if (webgpu) {
    const { sharedGpu } = await import('../../ui/terrain/gpu/device');
    await idle();
    const gpu = await sharedGpu(forceWebGpu).catch(error => {
      if (forceWebGpu) throw error;
      return undefined;
    });
    signal.throwIfAborted();
    if (gpu) {
      const result = gpuProgress(gpu.device.adapterInfo);
      if (result.finished) return;
      const jobs: ProgramJobs = new Map();
      for (const { variant } of variants) {
        for (const pass of mapPasses(variant)) {
          const key = gpu.terrainKey(variant, pass, 'none');
          jobs.set(key, async () => {
            if (gpu.lost) throw new Error('WebGPU device lost during graphics preparation');
            gpu.pipeline(key, () => gpu.terrainDescriptor(variant, pass, 'none'));
            if (!(await gpu.settled(key)) || gpu.lost) throw new Error(`WebGPU program ${key} did not link`);
          });
        }
      }
      await run(jobs, result);
      return;
    }
  }
  if (forceWebGpu || glProgress(renderer).finished) return;
  await idle();
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  if (!gl) return;
  let programs: GlPrograms | undefined;
  let lost = false;
  canvas.addEventListener('webglcontextlost', () => (lost = true), { once: true });
  try {
    if (!gl.getExtension('KHR_parallel_shader_compile')) return;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const activeRenderer = info && String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
    if (!activeRenderer || SOFTWARE_GL.test(activeRenderer)) return;
    const result = glProgress(activeRenderer);
    if (result.finished) return;
    const jobs: ProgramJobs = new Map();
    for (const { variant, baked, painted } of variants) {
      // Check loss before each status poll. A restored context must get a new warm-up on the next launch.
      const queue = (key: string, link: (compiler: GlPrograms) => WebGLProgram | undefined) => {
        jobs.set(key, async () => {
          for (;;) {
            signal.throwIfAborted();
            if (lost || gl.isContextLost()) throw new Error('WebGL context lost during graphics preparation');
            programs ??= new GlPrograms(gl, () => {});
            if (link(programs)) return;
            if (programs.failed(variant, painted, baked)) throw new Error(`WebGL program ${key} did not link`);
            await new Promise(resolve => setTimeout(resolve, 50));
          }
        });
      };
      if (baked) {
        for (const pass of Object.keys(BAKED_PASSES) as BakedPass[]) queue(`baked.${pass}`, compiler => compiler.baked(pass, false));
      } else {
        queue(variantKey(variant), compiler => compiler.map(variant, false));
        if (hasAuxPass(variant)) queue(`aux.${variantKey(variant)}`, compiler => compiler.aux(variant, false));
      }
      if (painted) queue('water.composite', compiler => compiler.water(false));
    }
    await run(jobs, result);
  } finally {
    programs?.dispose();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
