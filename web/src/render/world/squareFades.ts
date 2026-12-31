/** The tile that shows a square of the tilted ground changes while the camera moves: a sharper one was baked, or the
 * square wants another tier. Swapped in one frame, whole squares of the ground blinked. The square is drawn with its new
 * tile at once, and for a moment once more over it with the tile it showed before, fading away. */
import { CROWN_COVERAGE, type DrapeTile, type DrapeTiles } from './contract';

/** Length of a fade, and the most extra squares drawn together. */
export const SQUARE_FADE_MS = 180;
export const MAX_SQUARE_FADES = 24;

interface Shown {
  tile: DrapeTile;
  ink?: DrapeTile;
  slot: number;
  inkSlot: number;
}
interface Square extends Shown {
  from?: Shown;
  since: number;
  /** The last frame that showed the square. */
  seen: number;
}
/** The same part of the same bake; its page may have been renumbered. */
const same = (a: DrapeTile | undefined, slot: number, b: DrapeTile | undefined): boolean => a === b || (!!a && !!b && a.source === b.source && slot === (b.source?.slot ?? -1) && a.u0 === b.u0 && a.v0 === b.v0 && a.span === b.span);
const quarter = (tile: DrapeTile, q: number): DrapeTile => ({ ...tile, span: tile.span * 0.5, u0: tile.u0 + (q & 1) * tile.span * 0.5, v0: tile.v0 + (q >> 1) * tile.span * 0.5 });

export class SquareFades {
  private readonly squares = new Map<number, Square>();
  private readonly active: Square[] = [];
  private frame = 0;
  private count = 0;
  private readonly answer = { from: undefined as unknown as Shown, strength: 0 };

  begin(): void {
    // Squares out of view are dropped now and then, not in every frame.
    if (this.squares.size > 2 * this.count + 256) for (const [key, square] of this.squares) if (square.seen < this.frame) this.squares.delete(key);
    this.frame++;
    this.count = 0;
    this.active.length = 0;
  }

  /** Base terrain wins when the instance stream fills. An overlay that
   * wasn't actually drawn must never bring back an old texture later. */
  trim(room: number): number {
    while (this.active.length > room) this.active.pop()!.from = undefined;
    return this.active.length;
  }

  /** The square, if the last frame showed it. */
  private before(key: number): Square | undefined {
    const square = this.squares.get(key);
    return square && square.seen >= this.frame - 1 ? square : undefined;
  }

  /** Square `key`, quadrant `q` of the square `parent`, shows `tile` and `ink`. Answers what it showed before and is still
   * to be drawn over it with `strength` (0..1); undefined: nothing. A resting view does not fade. */
  shows(key: number, parent: number, q: number, tile: DrapeTile, ink: DrapeTile | undefined, now: number, moving: boolean, ground: DrapeTiles, drape: DrapeTiles | undefined): { from: Shown; strength: number } | undefined {
    let square = this.before(key);
    const above = square ? undefined : this.before(parent);
    const was: Shown | undefined = square ?? (above && { tile: quarter(above.tile, q), ink: above.ink && quarter(above.ink, q), slot: above.slot, inkSlot: above.inkSlot });
    const changed = !!was && (!same(was.tile, was.slot, tile) || !same(was.ink, was.inkSlot, ink));
    this.count++;
    if (!square || changed) {
      // Copy only the two samples, never a chain of previous fades.
      let from: Shown | undefined = moving && was ? { tile: was.tile, ink: was.ink, slot: was.slot, inkSlot: was.inkSlot } : undefined;
      let since = now;
      if (moving && square?.from) {
        const old = square.from,
          elapsed = now - square.since;
        if (elapsed < SQUARE_FADE_MS && same(old.tile, old.slot, tile) && same(old.ink, old.inkSlot, ink)) {
          // Reverse at the current opacity. Smoothstep is symmetric.
          since = now - (SQUARE_FADE_MS - elapsed);
        } else if (elapsed < SQUARE_FADE_MS / 2) {
          // Ground and ink often arrive a frame apart. Join their fades.
          from = old;
          since = square.since;
        }
      }
      square = { tile: { ...tile }, ink: ink && { ...ink }, slot: tile.source?.slot ?? -1, inkSlot: ink?.source?.slot ?? -1, from, since, seen: 0 };
      this.squares.set(key, square);
    }
    square.seen = this.frame;
    const from = square.from,
      strength = 1 - (now - square.since) / SQUARE_FADE_MS;
    if (!from) return undefined;
    // A refinement can arrive mid-fade, including immediately after a parent
    // split. Never paint the previous representation over the current stand.
    if (!!from.tile.crownFree !== !!tile.crownFree || ((from.ink?.coverage ?? 0) ^ (ink?.coverage ?? 0)) & CROWN_COVERAGE) {
      square.from = undefined;
      return undefined;
    }
    // Both samples cover this exact square. A larger UV span means more
    // ink texels: never draw a magnified road over its sharper replacement.
    // Where the ground is also changing, fade it under the same new ink.
    if (ink && from.ink && ink.span > from.ink.span) {
      if (same(from.tile, from.slot, tile)) {
        square.from = undefined;
        return undefined;
      }
      from.ink = square.ink;
      from.inkSlot = square.inkSlot;
    }
    // The layer of a tile baked again or evicted meanwhile holds something else.
    if (!moving || strength <= 0 || this.active.length >= MAX_SQUARE_FADES || !ground.hold?.(from.tile, from.slot) || (from.ink && !drape?.hold?.(from.ink, from.inkSlot))) {
      square.from = undefined;
      return undefined;
    }
    this.active.push(square);
    this.answer.from = from;
    this.answer.strength = strength * strength * (3 - 2 * strength);
    return this.answer;
  }
}
