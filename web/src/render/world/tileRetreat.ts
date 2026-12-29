import type { DrapeTile, DrapeTiles } from './contract';
import { LATTICE } from './patches';
import { tileKey } from './tilePyramid';

const MATERIAL = 1,
  INK = 2;
// Keep at least two cells on each edge. Odd vertices still morph in the
// parent grid, so every retained piece shares its neighbours' edge parity.
const DEPTH = Math.log2(LATTICE) - 1;
const empty = (): DrapeTile => ({ page: 0, layer: 0, u0: 0, v0: 0, span: 1 });

export function quadrantOf(out: DrapeTile, parent: DrapeTile, q: number): void {
  Object.assign(out, parent);
  out.span *= 0.5;
  out.u0 += (q & 1) * out.span;
  out.v0 += (q >> 1) * out.span;
}

/** Sparse index of the actual texture addresses presented last frame. A fast
 * retreat can merge several mesh levels in one draw. Keep only the occupied
 * branches, never a layer number or an old world's texture. Bits 0–1 name
 * the images at this address, bits 2–3 the images below it. */
export class TileRetreat {
  private last = new Map<number, number>();
  private next = new Map<number, number>();
  private readonly scratch = Array.from({ length: DEPTH }, () => ({ tile: empty(), ink: empty(), hasInk: false }));

  begin(): void {
    const saved = this.last;
    this.last = this.next;
    this.next = saved;
    this.next.clear();
  }

  clear(): void {
    this.last.clear();
    this.next.clear();
  }

  private remember(tier: number, x: number, y: number, span: number, flag: number): void {
    const shift = -Math.log2(span);
    tier -= shift;
    if (tier <= 1) return;
    x >>= shift;
    y >>= shift;
    const key = tileKey(tier, x, y);
    const mask = this.next.get(key) ?? 0;
    if (mask & flag) return;
    this.next.set(key, mask | flag);
    for (let d = 1; d <= DEPTH && d < tier; d++) {
      const parent = tileKey(tier - d, x >> d, y >> d);
      this.next.set(parent, (this.next.get(parent) ?? 0) | (flag << 2));
    }
  }

  shown(tier: number, x: number, y: number, tile: DrapeTile, ink?: DrapeTile): void {
    this.remember(tier, x, y, tile.span, MATERIAL);
    if (ink) this.remember(tier, x, y, ink.span, INK);
  }

  /** A ready replacement ends the hold independently for each layer. */
  missing(tier: number, x: number, y: number, wanted: number, tile: DrapeTile, ink: DrapeTile | undefined, ground: DrapeTiles, drape?: DrapeTiles): number {
    const descendants = (this.last.get(tileKey(tier, x, y)) ?? 0) >> 2;
    if (!descendants) return 0;
    const span = 2 ** (wanted - tier);
    return descendants & ((ground.recent && tile.span < span ? MATERIAL : 0) | (drape?.recent && (!ink || ink.span < span) ? INK : 0));
  }

  /** Scratch lasts until the next sibling. The parent's normal resolution
   * already requested the replacement. Never request old tiles again. */
  quadrant(depth: number, mask: number, tier: number, x: number, y: number, q: number, parent: DrapeTile, overlay: DrapeTile | undefined, ground: DrapeTiles, drape?: DrapeTiles) {
    const part = this.scratch[depth];
    const here = mask & (this.last.get(tileKey(tier, x, y)) ?? 0);
    if (!(here & MATERIAL) || !ground.recent?.(tier, x, y, part.tile)) quadrantOf(part.tile, parent, q);
    const ink = !!(here & INK) && !!drape?.recent?.(tier, x, y, part.ink);
    if (!ink && overlay) quadrantOf(part.ink, overlay, q);
    part.hasInk = ink || !!overlay;
    return part;
  }
}
