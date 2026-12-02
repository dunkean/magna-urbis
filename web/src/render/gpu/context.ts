/**
 * What belongs to a WebGL2 context as a whole rather than to one of its owners: its loss generation, its byte ledger
 * (allocation.ts), its timer epoch (timerEpoch.ts), its device limits and the GL errors no owner claimed.
 *
 * Kept per context object (a WeakMap: it dies with the context), because every owner is handed only `gl`. It holds no
 * programs, uniforms or other mutable caches: those stay with the owner that binds them.
 *
 * A `webglcontextlost` event on the canvas starts a new generation: the ledger forgets every charge, the timer epoch
 * advances and pending errors are dropped. Work tagged with an older generation is stale and must not be published.
 */
import { createAllocationLedger, type AllocationLedger } from './allocation';
import { createTimerEpoch, type TimerEpoch } from './timerEpoch';

const MIB = 1048576;
/** Accounted allocations the whole context may hold: the phone budget on the light profile; on full, a cap above the
 * present desktop peak (about 1 GiB with nine ground pages, scratch, drape and world fields) that still bounds it. */
export const LIGHT_CONTEXT_BYTES = 288 * MIB;
export const FULL_CONTEXT_BYTES = 1536 * MIB;
export const contextBudget = (quality: 'full' | 'light'): number => (quality === 'light' ? LIGHT_CONTEXT_BYTES : FULL_CONTEXT_BYTES);

/** Errors kept for the context when nobody owns them; older ones are dropped. */
const UNATTRIBUTED_KEPT = 16;

export interface GpuLimits {
  maxTextureSize: number;
  maxArrayLayers: number;
  maxRenderbufferSize: number;
  maxSamples: number;
}

export interface GpuContext {
  /** Context losses seen so far. */
  readonly generation: number;
  readonly ledger: AllocationLedger;
  readonly timer: TimerEpoch;
  /** Device limits, read once per generation. */
  limits(): GpuLimits;
  /** A GL error found before an owner's checked operation (targets.ts): queued by someone else, reported context-wide. */
  noteUnattributed(code: number): void;
  /** The unattributed errors since the last call, oldest first (the compositor reports them as a context error). */
  takeUnattributed(): number[];
}

const contexts = new WeakMap<WebGL2RenderingContext, GpuContext>();

export function gpuContext(gl: WebGL2RenderingContext): GpuContext {
  let context = contexts.get(gl);
  if (!context) contexts.set(gl, (context = createGpuContext(gl)));
  return context;
}

export const contextGeneration = (gl: WebGL2RenderingContext): number => gpuContext(gl).generation;

function createGpuContext(gl: WebGL2RenderingContext): GpuContext {
  let generation = 0,
    limits: GpuLimits | undefined,
    unattributed: number[] = [];
  const ledger = createAllocationLedger(FULL_CONTEXT_BYTES),
    timer = createTimerEpoch(gl);
  (gl.canvas as HTMLCanvasElement | OffscreenCanvas | undefined)?.addEventListener?.('webglcontextlost', () => {
    generation++;
    ledger.clear();
    timer.reset();
    limits = undefined;
    unattributed = [];
  });
  return {
    get generation() {
      return generation;
    },
    ledger,
    timer,
    limits() {
      return (limits ??= {
        maxTextureSize: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),
        maxArrayLayers: Number(gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS)),
        maxRenderbufferSize: Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)),
        maxSamples: Number(gl.getParameter(gl.MAX_SAMPLES)),
      });
    },
    noteUnattributed(code) {
      unattributed.push(code);
      if (unattributed.length > UNATTRIBUTED_KEPT) unattributed.shift();
    },
    takeUnattributed() {
      const taken = unattributed;
      unattributed = [];
      return taken;
    },
  };
}
