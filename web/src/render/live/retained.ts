/** A drawing is published only by the request that prepared it. The shown value stays drawable through
 * cancellation, retry and failure. Readiness checks and repeated requests for the same inputs allocate nothing. */
export class Retained<K, V> {
  shown?: V;
  private installed?: { key: K; version: unknown; detail: unknown };
  private wanted?: { key: K; version: unknown; detail: unknown };
  private sequence = 0;
  private rejected = false;
  private steps?: Generator<unknown, V | undefined>;

  get current(): boolean {
    return !!this.wanted && this.wanted === this.installed;
  }
  get status(): 'empty' | 'held' | 'current' | 'failed' {
    return this.rejected ? 'failed' : this.current ? 'current' : this.shown !== undefined ? 'held' : 'empty';
  }
  get key(): K | undefined {
    return this.installed?.key;
  }
  get version(): unknown {
    return this.installed?.version;
  }
  matches(key: K, version?: unknown, detail?: unknown): boolean {
    const s = this.installed;
    return !!s && s.key === key && s.version === version && s.detail === detail;
  }
  request(key: K, version?: unknown, detail?: unknown): number {
    const w = this.wanted;
    if (!w || w.key !== key || w.version !== version || w.detail !== detail) {
      this.cancel();
      this.wanted = this.matches(key, version, detail) ? this.installed : { key, version, detail };
    }
    return this.sequence;
  }
  promote(ticket: number, value: V | undefined): boolean {
    if (ticket !== this.sequence || !this.wanted || this.rejected) return false;
    this.shown = value;
    this.installed = this.wanted;
    return true;
  }
  reject(ticket: number): void {
    if (ticket === this.sequence) {
      this.cancel();
      this.rejected = true;
    }
  }
  /** One recording/upload generator per request. A worker yield waits for the next slice. */
  advance(ticket: number, make: () => Generator<unknown, V | undefined>, deadline: number, now: () => number): boolean {
    if (ticket !== this.sequence || !this.wanted || this.rejected) return false;
    const steps = (this.steps ??= make());
    do {
      const result = steps.next();
      if (ticket !== this.sequence) return false;
      if (result.done) {
        this.steps = undefined;
        this.promote(ticket, result.value);
        return false;
      }
      if (result.value === 'worker') break;
    } while (now() < deadline);
    return true;
  }
  private cancel(): void {
    this.sequence++;
    this.steps?.return(undefined);
    this.steps = undefined;
    this.rejected = false;
  }
  invalidate(): void {
    this.cancel();
    this.installed = this.wanted = undefined;
  }
  reset(): void {
    this.invalidate();
    this.shown = undefined;
  }
}
