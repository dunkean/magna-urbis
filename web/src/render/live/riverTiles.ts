/** Which tiles of the map hold a running river. The ground bakes them first when a place is seen for the first time: a blurred meadow passes unnoticed for a few frames, a river of the
 * wrong width does not (its least drawn width follows the texel of the coarser tile that stands in). */
import type { AnyGroundBakeContext } from '../ground/module';

const DEEPEST = 9;
/** One bit map per tier down to DEEPEST: a finer tile asks its ancestor there. */
class RiverTiles {
  private readonly tiers = Array.from({ length: DEEPEST + 1 }, (_, tier) => new Uint8Array(4 ** tier));
  constructor(rivers: Float32Array, side: number) {
    const n = 2 ** DEEPEST,
      cell = side / n,
      finest = this.tiers[DEEPEST];
    // Records of nine numbers: both ends, both widths, then the regime.
    for (let at = 0; at + 8 < rivers.length; at += 9) {
      const [x0, y0, x1, y1, w0, w1] = rivers.subarray(at, at + 6),
        reach = Math.max(w0, w1) / 2,
        steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / cell));
      for (let k = 0; k <= steps; k++) {
        const x = x0 + ((x1 - x0) * k) / steps,
          y = y0 + ((y1 - y0) * k) / steps;
        for (let iy = Math.max(0, Math.floor((y - reach) / cell)); iy <= Math.min(n - 1, Math.floor((y + reach) / cell)); iy++) for (let ix = Math.max(0, Math.floor((x - reach) / cell)); ix <= Math.min(n - 1, Math.floor((x + reach) / cell)); ix++) finest[iy * n + ix] = 1;
      }
    }
    for (let tier = DEEPEST; tier > 0; tier--) {
      const m = 2 ** tier,
        above = this.tiers[tier - 1];
      this.tiers[tier].forEach((held, i) => held && (above[(Math.floor(i / m) >> 1) * (m / 2) + ((i % m) >> 1)] = 1));
    }
  }
  has(tier: number, ix: number, iy: number): boolean {
    const up = Math.max(0, tier - DEEPEST),
      t = tier - up;
    return !!this.tiers[t][(iy >> up) * 2 ** t + (ix >> up)];
  }
}

const maps = new WeakMap<Float32Array, RiverTiles>();
/** Undefined when the ground draws no river itself. */
export function riverTilesOf(context: AnyGroundBakeContext | undefined): RiverTiles | undefined {
  const rivers = context?.configuration.rivers,
    recipe = context?.recipe;
  if (!rivers?.length || !recipe || !('water' in recipe) || !recipe.water?.visible) return;
  let map = maps.get(rivers);
  if (!map) maps.set(rivers, (map = new RiverTiles(rivers, context!.source.height.width)));
  return map;
}
