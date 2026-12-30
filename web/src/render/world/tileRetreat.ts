import type { DrapeTile, DrapeTiles } from './contract';
import { LATTICE } from './patches';
import { tileKey } from './tilePyramid';

const MATERIAL = 1,
  INK = 2,
  FLOOR = 4;
// Keep at least two cells on each edge. Odd vertices still morph in the
// parent grid, so every retained piece shares its neighbours' edge parity.
const DEPTH = Math.log2(LATTICE) - 1;
const empty = (): DrapeTile => ({ page: 0, layer: 0, u0: 0, v0: 0, span: 1 });

export function quadrantOf(out: DrapeTile, parent: DrapeTile, q: number): void {
  Object.assign(out, parent);
  out.span *= 0.5;
  out.u0 += (q & 1) * out.span;
  out.v0 += (q >> 1) * out.span;
  out.bareSpan = parent.bareSpan === undefined ? undefined : parent.bareSpan * 0.5;
  if (out.bareSpan !== undefined) {
    out.bareU0 = parent.bareU0! + (q & 1) * out.bareSpan;
    out.bareV0 = parent.bareV0! + (q >> 1) * out.bareSpan;
  }
}

/** Sparse index of the actual texture addresses presented last frame. A fast
 * retreat can merge several mesh levels in one draw. Keep only the occupied
 * branches, never a layer number or an old world's texture. Bits 0–2 name
 * the images at this address, bits 3–5 the images below it. */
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
    if ((mask & flag) === flag) return;
    this.next.set(key, mask | flag);
    const below = flag << 3;
    for (let d = 1; d <= DEPTH && d < tier; d++) {
      const parent = tileKey(tier - d, x >> d, y >> d);
      const held = this.next.get(parent) ?? 0;
      // Another branch may have set these bits but stopped one level earlier.
      if ((held & below) !== below) this.next.set(parent, held | below);
    }
  }

  shown(tier: number, x: number, y: number, tile: DrapeTile, ink?: DrapeTile): void {
    const floor = tile.crownFree || (tile.bareLayer ?? -1) >= 0;
    const material = floor ? MATERIAL | FLOOR : MATERIAL;
    if (ink?.span === tile.span) return this.remember(tier, x, y, tile.span, material | INK);
    this.remember(tier, x, y, tile.span, material);
    if (ink) this.remember(tier, x, y, ink.span, INK);
  }

  /** A ready replacement ends the hold independently for each layer. */
  missing(tier: number, x: number, y: number, wanted: number, tile: DrapeTile, ink: DrapeTile | undefined, ground: DrapeTiles, drape?: DrapeTiles): number {
    const descendants = (this.last.get(tileKey(tier, x, y)) ?? 0) >> 3;
    if (!descendants) return 0;
    const span = 2 ** (wanted - tier);
    // A replacement may have the right resolution but still paint crowns
    // under standing trees. Retain only branches that showed a forest floor.
    const material = ground.recent ? (tile.span < span ? MATERIAL : tile.floorPending ? FLOOR : 0) : 0;
    return descendants & (material | (drape?.recent && (!ink || ink.span < span) ? INK : 0));
  }

  /** Scratch lasts until the next sibling. The parent's normal resolution
   * already requested the replacement. Never request old tiles again. */
  quadrant(depth: number, mask: number, tier: number, x: number, y: number, q: number, parent: DrapeTile, overlay: DrapeTile | undefined, ground: DrapeTiles, drape?: DrapeTiles) {
    const part = this.scratch[depth];
    const here = mask & (this.last.get(tileKey(tier, x, y)) ?? 0);
    if (!(here & (MATERIAL | FLOOR)) || !ground.recent?.(tier, x, y, part.tile)) quadrantOf(part.tile, parent, q);
    const ink = !!(here & INK) && !!drape?.recent?.(tier, x, y, part.ink);
    if (!ink && overlay) quadrantOf(part.ink, overlay, q);
    part.hasInk = ink || !!overlay;
    return part;
  }
}
