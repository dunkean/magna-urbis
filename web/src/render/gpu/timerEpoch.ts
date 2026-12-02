/**
 * One disjoint epoch per context for every GPU timer (EXT_disjoint_timer_query_webgl2).
 *
 * The extension's GPU_DISJOINT_EXT flag is context-wide and reading it clears it: when two owners (the compositor's
 * frame timer, the ground baker) each read it, one of them misses the disjoint and keeps a spoiled sample. So only this
 * object reads the flag, and every disjoint it sees starts a new epoch. A sample records the epoch when its query
 * begins and is valid only if the epoch is unchanged once its result is available: pending and arrived samples
 * spanning a disjoint are both dropped.
 */
export interface TimerExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

export interface TimerEpoch {
  /** The extension of this context, or null (no GPU timing: owners fall back to their conservative defaults). */
  readonly extension: TimerExtension | null;
  /** Reads (and so clears) the disjoint flag and returns the current epoch, a new one if a disjoint occurred. Call it
   * when a query begins and again after its result became available; never read GPU_DISJOINT_EXT elsewhere. */
  current(): number;
  /** A sample that began in `epoch` is still valid. Same as `current() === epoch`. */
  valid(epoch: number): boolean;
  /** The context was lost: the extension object died with it. */
  reset(): void;
}

export function createTimerEpoch(gl: WebGL2RenderingContext): TimerEpoch {
  let looked = false,
    extension: TimerExtension | null = null,
    epoch = 0;
  const lookup = (): TimerExtension | null => {
    if (!looked) {
      looked = true;
      extension = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
    }
    return extension;
  };
  const current = (): number => {
    const ext = lookup();
    if (ext && !gl.isContextLost() && gl.getParameter(ext.GPU_DISJOINT_EXT)) epoch++;
    return epoch;
  };
  return {
    get extension() {
      return lookup();
    },
    current,
    valid: begun => current() === begun,
    reset() {
      looked = false;
      extension = null;
      epoch++;
    },
  };
}
