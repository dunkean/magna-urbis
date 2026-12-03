/**
 * The table of the tiles of the map drape (mapDrape.ts): which tiles are baked and in which layer of the texture
 * array, which are stale, which the last tilted frame wants, and which layer the next bake takes. No GL: the drape
 * bakes what `next` names into the layer `spare` gives, then says `baked`.
 *
 * The tiling is the ground's (render/live/groundLayer.ts): tier k has 2^k x 2^k tiles over the map. A tile that is
 * not baked is shown by the nearest baked tile holding the square (`findTile`), and the coarse tiers are never evicted, so
 * once tier 0 is baked no square of the map is without a tile. A stale tile (baked for a previous content) keeps
 * showing until it is baked again. A bake may last several work slices: it never goes into the layer a tile is shown
 * from, so one layer of the table is always kept free for it (`capacity` layers hold `capacity - 1` tiles).
 */
import type { DrapeTile } from './contract';

/** Tiles a tilted frame may ask for: one per square it draws at most. */
const MAX_WANTED = 1024;

interface Tile {
  tier: number;
  ix: number;
  iy: number;
  slot: number;
  generation: number;
  /** `stamp` of the last frame that showed it. */
  used: number;
  shown: number;
}

/** Numeric key of a tile (tier <= 20, indices < 2^21): no string, no allocation. */
export const tileKey = (tier: number, ix: number, iy: number): number => (tier * 2097152 + ix) * 2097152 + iy;

/** The baked tile that shows the square (squareTier, sx, sy) of a tilted frame, wanted at `tier` (<= squareTier):
 * that tile, else the nearest baked tier, a finer one first at each distance (it holds the square too), then a
 * coarser one. `out` gets the part of the tile under the square (its page and layer are the caller's).
 * The finer side comes first because a square whose wanted tier just dropped (the camera moved away, turned) was
 * shown by the finer tile: it keeps it rather than falling to a distant ancestor until the coarser tile is baked,
 * which made the map drape blink away and back as squares crossed tiers. A tile `accept` refuses (a tile of another
 * look) is passed over as if it were not baked. */
export function findTile<T>(tiles: ReadonlyMap<number, T>, squareTier: number, sx: number, sy: number, tier: number, out: DrapeTile, accept?: (tile: T) => boolean, minTier = 0): T | undefined {
  for (let d = 0; tier + d <= squareTier || tier - d >= minTier; d++) {
    for (let side = d ? 0 : 1; side < 2; side++) {
      const t = side ? tier - d : tier + d;
      if (t < minTier || t > squareTier) continue;
      const shift = squareTier - t,
        tx = sx >> shift,
        ty = sy >> shift,
        tile = tiles.get(tileKey(t, tx, ty));
      if (tile === undefined || (accept && !accept(tile))) continue;
      const span = 1 / 2 ** shift;
      out.u0 = (sx - (tx << shift)) * span;
      out.v0 = (sy - (ty << shift)) * span;
      out.span = span;
      return tile;
    }
  }
  return undefined;
}

export class TilePyramid {
  /** Bumped whenever `resolve` could answer differently: a tile baked, evicted or made stale. */
  revision = 0;
  /** The tile `next` found. */
  tier = 0;
  ix = 0;
  iy = 0;
  private readonly tiles = new Map<number, Tile>();
  private readonly free: number[] = [];
  private generation = 0;
  private rootGeneration = -1;
  /** Frame counter: the tiles the last frame showed (`used === stamp`) are never evicted. */
  private stamp = 0;
  private readonly wantedTier = new Uint8Array(MAX_WANTED);
  private readonly wantedX = new Int32Array(MAX_WANTED);
  private readonly wantedY = new Int32Array(MAX_WANTED);
  private readonly wantedPriority = new Float32Array(MAX_WANTED);
  private wantedCount = 0;
  private capacity = 0;

  /** `coarseTiers`: tiers 0..coarseTiers-1 are baked whatever the view and never evicted. */
  constructor(private readonly coarseTiers: number) {}

  /** Forgets every tile (and a bake under way); the table then has `capacity` layers. */
  reset(capacity: number): void {
    this.capacity = capacity;
    this.tiles.clear();
    this.rootGeneration = -1;
    this.free.length = 0;
    for (let slot = capacity - 1; slot >= 0; slot--) this.free.push(slot);
    this.wantedCount = 0;
    this.revision++;
  }
  get size(): number {
    return this.tiles.size;
  }

  /** Resizes between bakes. The old locations stay published until the new storage has their contents. */
  resize(capacity: number, copy: (slots: readonly number[]) => boolean): boolean {
    const shrinking = capacity < this.capacity;
    const retained = [...this.tiles.values()];
    if (shrinking) {
      retained.sort((a, b) => Number(b.tier < this.coarseTiers) - Number(a.tier < this.coarseTiers) || b.shown - a.shown || b.used - a.used || a.tier - b.tier);
      retained.length = Math.min(retained.length, capacity - 1);
    }
    // The array index is the new slot; a hole on growth keeps the old slot numbers intact.
    const slots = new Array<number>(shrinking ? retained.length : this.capacity).fill(-1);
    for (let i = 0; i < retained.length; i++) slots[shrinking ? i : retained[i].slot] = retained[i].slot;
    if (!copy(slots)) return false;
    this.capacity = capacity;
    this.free.length = 0;
    for (let slot = capacity - 1; slot >= 0; slot--) if ((slots[slot] ?? -1) < 0) this.free.push(slot);
    if (shrinking) {
      this.tiles.clear();
      for (let i = 0; i < retained.length; i++) {
        const tile = retained[i];
        tile.slot = i;
        this.tiles.set(tileKey(tile.tier, tile.ix, tile.iy), tile);
      }
      this.revision++;
    }
    return true;
  }

  /** By the time the table fills, the coarsest tiles, visible stand-ins and distinct requests need room together. */
  requestedCapacity(finest: number): number {
    const keys = new Set<number>();
    for (let tier = 0; tier < this.coarseTiers && tier <= finest; tier++) {
      const n = 2 ** tier;
      for (let iy = 0; iy < n; iy++) for (let ix = 0; ix < n; ix++) keys.add(tileKey(tier, ix, iy));
    }
    for (const [key, tile] of this.tiles) if (tile.used === this.stamp) keys.add(key);
    for (let i = 0; i < this.wantedCount; i++) keys.add(tileKey(this.wantedTier[i], this.wantedX[i], this.wantedY[i]));
    return keys.size + 1;
  }
  /** Shrinking needs room for the visible picture even if the planning budget fell between frames. */
  presentedCapacity(): number {
    let layers = 1;
    for (const tile of this.tiles.values()) if (tile.tier < this.coarseTiers || tile.shown === this.stamp) layers++;
    return layers;
  }
  /** Every tile baked so far shows a previous content. */
  stale(): void {
    this.generation++;
    this.revision++;
  }
  /** Invalidate only current squares whose paint bounds meet the changed regions. */
  staleWhere(changed: (tier: number, x: number, y: number) => boolean): void {
    let any = false;
    for (const tile of this.tiles.values())
      if (tile.generation === this.generation && changed(tile.tier, tile.ix, tile.iy)) {
        tile.generation = -1;
        any = true;
      }
    if (any) this.revision++;
  }
  /** The tile is missing or stale. */
  needs(tier: number, ix: number, iy: number): boolean {
    return this.tiles.get(tileKey(tier, ix, iy))?.generation !== this.generation;
  }

  /** Replacing a stale tile can use the spare layer without evicting another tile. */
  needsRoom(tier: number, ix: number, iy: number): boolean {
    return this.tiles.size >= this.capacity - 1 && !this.tiles.has(tileKey(tier, ix, iy));
  }

  /** A frame is about to name the tiles it shows (DrapeTiles.begin). */
  begin(): void {
    this.stamp++;
    this.wantedCount = 0;
  }
  private readonly recentlyShown = (tile: Tile): boolean => tile.shown >= Math.max(0, this.stamp - 1);
  /** The tier `pick` wants, for the two predicates below (no closure per square). */
  private wantedTierOf = 0;
  private readonly wantedFresh = (tile: Tile): boolean => tile.tier === this.wantedTierOf && tile.generation === this.generation;
  private readonly finerShown = (tile: Tile): boolean => tile.tier === this.wantedTierOf + 1 && this.recentlyShown(tile);
  private readonly drawable = (tile: Tile): boolean => tile.tier === 0 || tile.generation === this.generation || (this.rootGeneration >= 0 && tile.generation === this.rootGeneration) || this.recentlyShown(tile);

  /** Captures can read the atlas without changing the last presented view's requests or holds. */
  read(squareTier: number, sx: number, sy: number, tier: number, out: DrapeTile): boolean {
    return !!this.pick(squareTier, sx, sy, tier, out);
  }
  private pick(squareTier: number, sx: number, sy: number, tier: number, out: DrapeTile): Tile | undefined {
    // The wanted tier once baked with the current content; until then the picture one tier sharper already on screen
    // stands in (a square whose tier dropped keeps its resolution while the wanted tile bakes, never more than one
    // tier of excess texels), then any drawable tile, nearest tier first.
    this.wantedTierOf = tier;
    const tile =
      findTile(this.tiles, squareTier, sx, sy, tier, out, this.wantedFresh, tier) ??
      (squareTier > tier ? findTile(this.tiles, squareTier, sx, sy, tier + 1, out, this.finerShown, tier + 1) : undefined) ??
      findTile(this.tiles, squareTier, sx, sy, tier, out, this.drawable);
    if (!tile) return undefined;
    out.page = 0;
    out.layer = tile.slot;
    return tile;
  }
  /** DrapeTiles.resolve, for a table of one page. */
  resolve(squareTier: number, sx: number, sy: number, tier: number, priority: number, out: DrapeTile): boolean {
    const tile = this.pick(squareTier, sx, sy, tier, out);
    const shift = squareTier - tier,
      ix = sx >> shift,
      iy = sy >> shift;
    if (this.wantedCount < MAX_WANTED && this.needs(tier, ix, iy)) {
      const i = this.wantedCount++;
      this.wantedTier[i] = tier;
      this.wantedX[i] = ix;
      this.wantedY[i] = iy;
      this.wantedPriority[i] = priority;
    }
    if (!tile) return false;
    tile.used = tile.shown = this.stamp;
    return true;
  }

  /** The next tile to bake, into `tier`, `ix`, `iy`: tier 0 (one tile: no hole after it), what the last frame wanted,
   * lowest priority value first (the square nearest the centre of the view), then the other coarse tiers up to `finest`. False: nothing. */
  next(finest: number): boolean {
    if (this.needs(0, 0, 0)) return this.found(0, 0, 0);
    let nearest = -1;
    for (let i = 0; i < this.wantedCount; i++) if ((nearest < 0 || this.wantedPriority[i] < this.wantedPriority[nearest]) && this.needs(this.wantedTier[i], this.wantedX[i], this.wantedY[i])) nearest = i;
    if (nearest >= 0) return this.found(this.wantedTier[nearest], this.wantedX[nearest], this.wantedY[nearest]);
    return this.nextCoarse(finest);
  }
  /** The permanent coverage gets the first use of a coarse-only atlas. */
  nextCoarse(finest: number, x = 0, y = 0): boolean {
    for (let tier = 0; tier < this.coarseTiers && tier <= finest; tier++) {
      const n = 2 ** tier,
        nearX = Math.max(0, Math.min(n - 1, Math.floor(x * n))),
        nearY = Math.max(0, Math.min(n - 1, Math.floor(y * n)));
      for (let dy = 0; dy < n; dy++)
        for (let dx = 0; dx < n; dx++) {
          const ix = (nearX + dx) % n,
            iy = (nearY + dy) % n;
          if (this.needs(tier, ix, iy)) return this.found(tier, ix, iy);
        }
    }
    return false;
  }
  private found(tier: number, ix: number, iy: number): boolean {
    this.tier = tier;
    this.ix = ix;
    this.iy = iy;
    return true;
  }
  /** Tiles the last frame wanted and coarse tiles still to bake (a count for the stats). */
  pending(finest: number): number {
    let count = 0;
    for (let tier = 0; tier < this.coarseTiers && tier <= finest; tier++) {
      const n = 2 ** tier;
      for (let iy = 0; iy < n; iy++) for (let ix = 0; ix < n; ix++) if (this.needs(tier, ix, iy)) count++;
    }
    for (let i = 0; i < this.wantedCount; i++) if (this.wantedTier[i] >= this.coarseTiers && this.needs(this.wantedTier[i], this.wantedX[i], this.wantedY[i])) count++;
    return count;
  }

  /** A layer to bake the tile into, which no tile is shown from: a free one, or, when the table is full and the tile
   * is a new one, that of the least recently shown tile that is neither coarse nor shown by the last frame, which is
   * evicted. -1: none. The caller then says `baked` or `discard`. */
  spare(tier: number, ix: number, iy: number): number {
    if (!this.needsRoom(tier, ix, iy)) return this.free.pop() ?? -1;
    let victim: Tile | undefined,
      victimKey = 0;
    for (const [key, tile] of this.tiles) {
      if (tile.tier < this.coarseTiers || tile.used >= this.stamp) continue;
      if (!victim || tile.used < victim.used) {
        victim = tile;
        victimKey = key;
      }
    }
    if (!victim) return -1;
    this.tiles.delete(victimKey);
    this.revision++;
    return victim.slot;
  }
  /** The tile was baked into `slot` (from `spare`) with the current content: it is shown from there, and the layer
   * it was shown from is free. */
  baked(tier: number, ix: number, iy: number, slot: number): boolean {
    const key = tileKey(tier, ix, iy),
      existing = this.tiles.get(key);
    if (existing) {
      this.free.push(existing.slot);
      existing.slot = slot;
      existing.generation = this.generation;
    } else this.tiles.set(key, { tier, ix, iy, slot, generation: this.generation, used: this.stamp, shown: -1 });
    if (tier === 0) this.rootGeneration = this.generation;
    this.revision++;
    return existing !== undefined;
  }
  /** The bake into `slot` (from `spare`) was given up: the layer is free again. */
  discard(slot: number): void {
    this.free.push(slot);
  }
}
