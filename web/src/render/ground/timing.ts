import { gpuContext } from '../gpu/context';
import type { TimerEpoch } from '../gpu/timerEpoch';

interface TileAddress {
  level: number;
  x: number;
  y: number;
}

type Sample = { kind: 'pass'; family: string; pass: string; address?: TileAddress } | { kind: 'tile'; family: string; address: TileAddress };

export type GroundTiming = Sample & { ms: number };
export interface GroundBakeDiagnostics {
  timing(sample: GroundTiming): void;
}

const active = new WeakMap<WebGL2RenderingContext, GroundTimer>();

interface TileSample {
  sample: Extract<Sample, { kind: 'tile' }>;
  pending: number;
  ms: number;
  invalid: boolean;
}

interface Pending {
  query: WebGLQuery;
  epoch: number;
  sample: Sample;
  tile?: TileSample;
}

/** Live scheduling samples whole tiles. Only a diagnostic consumer pays for one query per pass. */
export class GroundTimer {
  private readonly detailed: boolean;
  private readonly clock: TimerEpoch;
  private readonly pending: Pending[] = [];
  private readonly free: WebGLQuery[] = [];
  private readonly limit: number;
  private epoch?: number;
  private tile?: TileSample;
  private open?: Pending;
  private liveSamples = 2;
  tileMs?: number;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly diagnostics?: GroundBakeDiagnostics,
  ) {
    this.clock = gpuContext(gl).timer;
    this.detailed = !!diagnostics;
    this.limit = this.detailed ? 256 : 16;
  }

  startSlice(): void {
    this.liveSamples = 2;
  }

  beginTile(family: string, address: TileAddress): Pending | undefined {
    if (!this.clock.extension) return;
    const sample = { kind: 'tile' as const, family, address };
    if (this.detailed) {
      this.tile = { sample, pending: 0, ms: 0, invalid: false };
      return;
    }
    if (!this.liveSamples) return;
    const pending = this.begin(sample);
    if (pending) this.liveSamples--;
    return pending;
  }

  beginPass(family: string, pass: string): Pending | undefined {
    if (!this.detailed || !this.clock.extension) return;
    const tile = this.tile;
    const pending = this.begin({ kind: 'pass', family, pass, address: tile?.sample.address }, tile);
    if (tile) {
      if (pending) tile.pending++;
      else tile.invalid = true;
    }
    return pending;
  }

  private begin(sample: Sample, tile?: TileSample): Pending | undefined {
    const extension = this.clock.extension;
    if (!extension || active.has(this.gl) || this.pending.length >= this.limit) return;
    const query = this.free.pop() ?? this.gl.createQuery();
    if (!query) return;
    const epoch = this.clock.current();
    this.invalidate(epoch);
    try {
      this.gl.beginQuery(extension.TIME_ELAPSED_EXT, query);
    } catch (error) {
      this.gl.deleteQuery(query);
      throw error;
    }
    active.set(this.gl, this);
    return (this.open = { query, epoch, sample, tile });
  }

  end(pending: Pending | undefined, complete: boolean): void {
    if (!pending || this.open !== pending) return;
    this.open = undefined;
    active.delete(this.gl);
    this.gl.endQuery(this.clock.extension!.TIME_ELAPSED_EXT);
    if (complete) this.pending.push(pending);
    else {
      if (pending.tile) pending.tile.invalid = true;
      this.gl.deleteQuery(pending.query);
    }
  }

  endTile(pending: Pending | undefined, complete: boolean): void {
    if (!complete && this.tile) this.tile.invalid = true;
    this.end(pending, complete);
    this.tile = undefined;
  }

  poll(): number {
    const gl = this.gl;
    // Nothing measured: asking the epoch would wait for the graphics process for no answer.
    if (!this.pending.length || !this.clock.extension || gl.isContextLost()) return 0;
    this.invalidate(this.clock.current());
    let done = 0;
    for (const { query, epoch, sample, tile } of this.pending) {
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
      if (!this.clock.valid(epoch)) {
        this.pending.splice(0, done);
        this.invalidate(this.clock.current());
        return this.pending.length;
      }
      const ms = Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6;
      this.free.push(query);
      done++;
      if (!Number.isFinite(ms) || ms < 0) {
        if (tile) tile.invalid = true;
        continue;
      }
      if (sample.kind === 'tile') {
        this.tileMs = this.tileMs === undefined ? ms : this.tileMs * 0.7 + ms * 0.3;
        continue;
      }
      this.diagnostics?.timing({ ...sample, ms });
      if (tile && !tile.invalid) {
        tile.ms += ms;
        if (!--tile.pending) this.diagnostics?.timing({ ...tile.sample, ms: tile.ms });
      }
    }
    this.pending.splice(0, done);
    return this.pending.length;
  }

  private invalidate(epoch: number): void {
    if (this.epoch === epoch) return;
    this.epoch = epoch;
    for (const pending of this.pending) {
      if (pending.tile) pending.tile.invalid = true;
      this.gl.deleteQuery(pending.query);
    }
    if (this.tile) this.tile.invalid ||= this.tile.pending > 0;
    this.pending.length = 0;
    this.tileMs = undefined;
  }

  dispose(lost: boolean): void {
    if (this.open) {
      if (!lost) this.end(this.open, false);
      else {
        this.open = undefined;
        if (active.get(this.gl) === this) active.delete(this.gl);
      }
    }
    if (!lost) {
      for (const { query } of this.pending) this.gl.deleteQuery(query);
      for (const query of this.free) this.gl.deleteQuery(query);
    }
    this.pending.length = 0;
    this.free.length = 0;
    this.tile = undefined;
  }
}
