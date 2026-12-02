/**
 * Results of GPU work that outlive the JavaScript call that queued it.
 *
 * - `GpuStageError`: a failure named by the stage and owner where it happened, tagged with the context generation (and
 *   the content revision when there is one), so a consumer can tell a failure of the current request from a stale one
 *   and show which step broke.
 * - `GpuFence`: a fence after submitted commands, polled without waiting. `pollFence` separates a fence still pending,
 *   a signalled one, one that could not be made or failed (`failed`), and one from a lost or earlier context (`lost`):
 *   only `signaled` means the commands ran.
 */
import { contextGeneration } from './context';

export type GpuStage = 'context' | 'program' | 'link' | 'warm' | 'inputs' | 'allocate' | 'bake' | 'upload' | 'readback' | 'present';

export class GpuStageError extends Error {
  constructor(
    readonly stage: GpuStage,
    readonly owner: string,
    message: string,
    /** Context generation (context.ts) the failure belongs to. */
    readonly generation: number,
    /** Content revision the failing work was for, when the owner has one. */
    readonly revision?: number,
    /** The GL error or framebuffer status, when one was read. */
    readonly code?: number,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'GpuStageError';
  }
}

export type FenceState = 'pending' | 'signaled' | 'failed' | 'lost';

export interface GpuFence {
  /** Null when the driver could not make one: it polls `failed`. */
  readonly sync: WebGLSync | null;
  readonly generation: number;
}

/** A fence after every command queued so far; flushed so that it can signal without a later call. */
export function insertFence(gl: WebGL2RenderingContext): GpuFence {
  const sync = gl.isContextLost() ? null : gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (sync) gl.flush();
  return { sync, generation: contextGeneration(gl) };
}

/** Never waits: a zero-timeout status read. */
export function pollFence(gl: WebGL2RenderingContext, fence: GpuFence): FenceState {
  if (gl.isContextLost() || fence.generation !== contextGeneration(gl)) return 'lost';
  if (!fence.sync) return 'failed';
  const status = gl.clientWaitSync(fence.sync, 0, 0);
  if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) return 'signaled';
  if (status === gl.TIMEOUT_EXPIRED) return 'pending';
  return 'failed';
}

/** Deletes the fence of a live context; a lost one took it along. Safe to call more than once. */
export function deleteFence(gl: WebGL2RenderingContext, fence: GpuFence): void {
  if (fence.sync && !gl.isContextLost() && fence.generation === contextGeneration(gl)) gl.deleteSync(fence.sync);
}
