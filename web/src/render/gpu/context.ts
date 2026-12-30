/**
 * What belongs to a WebGL2 context as a whole rather than to one of its owners: its loss generation, its byte ledger
 * (allocation.ts), its timer epoch (timerEpoch.ts), its device limits and optional GL error diagnostics.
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
  /** The anisotropy limit is fixed for the life of this context generation. */
  anisotropy(): { parameter: number; max: number } | null;
  /** Driver name, read once after each context restoration. */
  renderer(): string;
  /** Error flags require an ANGLE round trip. Read them for `?debug=gl` and unit tests. */
  readonly debugErrors: boolean;
  readDebugError(): number;
  drainDebugErrors(): void;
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
  const debugErrors = import.meta.env.MODE === 'test' || (typeof location !== 'undefined' && new URLSearchParams(location.search).getAll('debug').includes('gl'));
  let generation = 0,
    limits: GpuLimits | undefined,
    anisotropy: { parameter: number; max: number } | null | undefined,
    renderer: string | undefined,
    unattributed: number[] = [];
  const ledger = createAllocationLedger(FULL_CONTEXT_BYTES),
    timer = createTimerEpoch(gl);
  (gl.canvas as HTMLCanvasElement | OffscreenCanvas | undefined)?.addEventListener?.('webglcontextlost', () => {
    generation++;
    ledger.clear();
    timer.reset();
    limits = undefined;
    anisotropy = undefined;
    renderer = undefined;
    unattributed = [];
  });
  const context: GpuContext = {
    get generation() {
      return generation;
    },
    ledger,
    timer,
    anisotropy() {
      if (gl.isContextLost()) return null;
      if (anisotropy !== undefined) return anisotropy;
      const ext = gl.getExtension('EXT_texture_filter_anisotropic');
      return (anisotropy = ext ? { parameter: ext.TEXTURE_MAX_ANISOTROPY_EXT, max: Number(gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) } : null);
    },
    renderer() {
      if (gl.isContextLost()) return '';
      if (renderer !== undefined) return renderer;
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return (renderer = String((info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || ''));
    },
    debugErrors,
    readDebugError: () => (debugErrors ? gl.getError() : gl.NO_ERROR),
    drainDebugErrors() {
      if (!debugErrors) return;
      for (let i = 0; i < 8; i++) {
        const code = context.readDebugError();
        if (code === gl.NO_ERROR || code === gl.CONTEXT_LOST_WEBGL) break;
        context.noteUnattributed(code);
      }
    },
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
  return context;
}
