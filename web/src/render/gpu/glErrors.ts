/**
 * With GL diagnostics enabled, the vector rasterizers sample the WebGL error flags. Reading them is a synchronous round trip: the page waits
 * until the graphics process has run everything queued, this replay and any other canvas's work. The flags are
 * sticky, so an error still reaches the caller when they are read later. Two policies:
 * - `SampledErrorRead` (tile rasterizer, tileRasterizer.ts): the first replays of a context read at once (a broken
 *   program or state shows at once), then at most once per interval: an error is thrown one interval late at most.
 * - `IdleErrorRead` (live compositor): reads the shared context after drawing and preparation stop. Sticky errors
 *   can come from any layer, so only checked operations with bounded ownership can name a layer.
 */
import { GpuRasterError } from './contract';
import { gpuContext } from './context';

/** Replays of a context that read the GL error flags at once, and the longest time between two reads afterwards (ms). */
const ERROR_READ_FIRST = 2,
  ERROR_READ_MS = 2000;
/** A read waits for queued GPU work, so let an active view finish before reading. */
const ERROR_IDLE_MS = 1500;

export class SampledErrorRead {
  private replays = 0;
  private lastRead = 0;
  /** After a replay that started at `start`: reads the flags when due and throws on an error. True when it read. */
  check(gl: WebGL2RenderingContext, start: number, lost: boolean): boolean {
    if (!gpuContext(gl).debugErrors) return false;
    const first = this.replays++ < ERROR_READ_FIRST;
    if (!first && start - this.lastRead < ERROR_READ_MS) return false;
    this.lastRead = start;
    const error = gpuContext(gl).readDebugError();
    if (error !== gl.NO_ERROR) throw new GpuRasterError(`Vector WebGL2 error 0x${error.toString(16)}`, lost);
    return true;
  }
}

export class IdleErrorRead {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readAfter = 0;
  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly report: (codes: readonly number[]) => void,
  ) {}

  schedule(): void {
    if (!gpuContext(this.gl).debugErrors) return;
    this.readAfter = performance.now() + ERROR_IDLE_MS;
    this.timer ??= setTimeout(this.read, ERROR_IDLE_MS);
  }

  private read = (): void => {
    this.timer = undefined;
    if (this.gl.isContextLost()) return;
    const remaining = this.readAfter - performance.now();
    if (remaining > 0) {
      this.timer = setTimeout(this.read, remaining);
      return;
    }
    const context = gpuContext(this.gl);
    context.drainDebugErrors();
    const codes = context.takeUnattributed();
    if (codes.length) this.report(codes);
  };

  cancel(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
