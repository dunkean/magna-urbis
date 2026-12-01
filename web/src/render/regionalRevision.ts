/** Tracks whole-map and regional revisions of retained products. */
import type { Rect4 } from './view';

/** Revisions whose changed region is remembered (changesSince); older ones count as whole-map changes. */
const KEPT = 16;

export class RegionalRevision {
  private revision = 0;
  /** The world boxes (map metres) each recent revision changed, by revision; undefined: the whole map. */
  private readonly regions = new Map<number, readonly Rect4[] | undefined>();
  /** `region`: the world boxes whose pixels changed (a local forest edit); undefined: any pixel may have changed. */
  bump(region?: readonly Rect4[]): void {
    this.revision++;
    this.regions.set(this.revision, region);
    this.regions.delete(this.revision - KEPT);
  }
  value(): number {
    return this.revision;
  }
  /** The world boxes changed after `since`, or undefined when a whole-map change intervened or the history expired. */
  changesSince(since: number): readonly Rect4[] | undefined {
    const current = this.value();
    if (!(since <= current) || current - since > KEPT - 1) return undefined;
    const out: Rect4[] = [];
    for (let r = since + 1; r <= current; r++) {
      const region = this.regions.get(r);
      if (!region) return undefined;
      out.push(...region);
    }
    return out;
  }
}
