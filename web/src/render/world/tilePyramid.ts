/**
 * The table of the tiles of the map drape (mapDrape.ts): which tiles are baked and in which layer of the texture
 * array, which are stale, which the last tilted frame wants, and which layer the next bake takes. No GL: the drape
 * bakes what `next` names into the layer `spare` gives, then says `baked`.
 *
 * The tiling is the ground's (render/live/groundLayer.ts): tier k has 2^k x 2^k tiles over the map. A tile that is
 * not baked is shown by the nearest baked tile holding the square (`findTile`), and the coarse tiers are never evicted, so
 * once tier 0 is baked no square of the map is without a tile. A stale tile (baked for a previous content) keeps
 * showing until it is baked again. Two kinds of stale: `stale` (every input may have changed, another look included)
 * leaves the old tiles to the squares that showed them, and `staleWhere` (the same picture with a region redrawn, a
 * town settling) leaves them to any square, since the nearest of them is closer to the new picture than the coarse
 * tiers. A bake may last several work slices: it never goes into the layer a tile is shown
 * from, so one layer of the table is always kept free for it (`capacity` layers hold `capacity - 1` tiles).
 */
import type { DrapeTile } from './contract';

/** Tiles a tilted frame may ask for: one per square it draws at most. */
const MAX_WANTED = 1024;
/** A wanted tile with nothing drawable within this many tiers above it has its ancestor this many tiers up baked first
 * (`next`): one bake shows 16 such tiles at a quarter of their density, where the coarse tiers of a tilt fresh from the
 * top view had the lines of tier 0 or 1, or no town plan at all. The ground's layer keeps the same rule. */
export const COVER_TIERS = 2;
/** A fast wheel retreat can pass several tiers before another idle slice.
 * Limit the extra work to a small part of the existing full-quality atlas. */
const RETREAT_TIERS = 4;
const RETREAT_TILES = 48;
const RETREAT_KEEP_FRAMES = 60;

interface Tile {
  tier: number;
  ix: number;
  iy: number;
  slot: number;
  generation: number;
  /** A region under it changed since its bake (`staleWhere`): it is baked again, and stands in meanwhile. */
  dirty: boolean;
  coverage: number;
  wantedCoverage: number;
  /** `stamp` of the last frame that showed it. */
  used: number;
  shown: number;
  /** Baked as the cover of other tiles (`next`), not yet shown as a tile a square wants: the first to give its layer
   * to another cover, and never taking the layer of a tile that is not one. */
  cover: boolean;
}

/** Numeric key of a tile (tier <= 20, indices < 2^21): no string, no allocation. */
export const tileKey = (tier: number, ix: number, iy: number): number => (tier * 2097152 + ix) * 2097152 + iy;

/** A terrain mesh can request the same image tile for several patches. Keep its closest request
 * and the order in which that priority was first reached. Variant 1 is the crown-free material. */
export class TileRequests {
  private readonly indices = new Map<number, number>();
  private readonly priority = new Float32Array(MAX_WANTED);
  private readonly order = new Uint16Array(MAX_WANTED);
  readonly tier = new Uint8Array(MAX_WANTED);
  readonly x = new Int32Array(MAX_WANTED);
  readonly y = new Int32Array(MAX_WANTED);
  readonly variant = new Uint8Array(MAX_WANTED);
  count = 0;
  private sequence = 0;
  /** Bumped by every `add` and `clear`, never reset: what is derived from the requests is kept until it moves. */
  revision = 0;
  private readonly ranks = new Uint16Array(MAX_WANTED);
  private rankedView = this.ranks.subarray(0, 0);
  private rankedRevision = -1;

  clear(): void {
    this.indices.clear();
    this.count = this.sequence = 0;
    this.revision++;
  }

  /** True when a new address was recorded. */
  add(tier: number, x: number, y: number, priority: number, variant = 0): boolean {
    this.revision++;
    const key = 2 * tileKey(tier, x, y) + variant;
    const previous = this.indices.get(key);
    const order = this.sequence++;
    priority = Math.fround(priority);
    if (previous !== undefined) {
      if (priority < this.priority[previous]) {
        this.priority[previous] = priority;
        this.order[previous] = order;
      }
      return false;
    }
    if (this.count === MAX_WANTED) return false;
    const i = this.count++;
    this.indices.set(key, i);
    this.tier[i] = tier;
    this.x[i] = x;
    this.y[i] = y;
    this.variant[i] = variant;
    this.priority[i] = priority;
    this.order[i] = order;
    return true;
  }

  /** Request indices from nearest to farthest. Ties preserve request order. Sorted once per change. */
  ranked(): Uint16Array {
    if (this.rankedRevision !== this.revision) {
      const ranks = (this.rankedView = this.ranks.subarray(0, this.count)),
        { priority, order } = this;
      for (let i = 0; i < ranks.length; i++) ranks[i] = i;
      ranks.sort((a, b) => priority[a] - priority[b] || order[a] - order[b] || a - b);
      this.rankedRevision = this.revision;
    }
    return this.rankedView;
  }

  has(tier: number, x: number, y: number, variant = 0): boolean {
    return this.indices.has(2 * tileKey(tier, x, y) + variant);
  }

  priorityAt(index: number): number {
    return this.priority[index];
  }

  /** The priority a tile is asked for with; Infinity when it is not. */
  priorityOf(tier: number, x: number, y: number, variant = 0): number {
    const index = this.indices.get(2 * tileKey(tier, x, y) + variant);
    return index === undefined ? Infinity : this.priority[index];
  }
}

/** Sparse quadtree of resident addresses. A zoom-out can walk just the populated branches,
 * even when a gesture jumps several tiers. Payloads and slot allocation belong to each renderer. */
export class TileTable<T extends { tier: number; ix: number; iy: number }> extends Map<number, T> {
  private branches = new Map<number, number>();
  hasChildren(tier: number, x: number, y: number): boolean {
    return this.branches.has(tileKey(tier, x, y));
  }
  private count(tile: T, delta: number): void {
    let { tier, ix, iy } = tile;
    while (tier > 0) {
      const parent = tileKey(--tier, (ix >>= 1), (iy >>= 1));
      const n = (this.branches.get(parent) ?? 0) + delta;
      if (n) this.branches.set(parent, n);
      else this.branches.delete(parent);
    }
  }
  override set(key: number, tile: T): this {
    if (!this.has(key)) this.count(tile, 1);
    return super.set(key, tile);
  }
  override delete(key: number): boolean {
    const tile = this.get(key);
    if (!tile) return false;
    this.count(tile, -1);
    return super.delete(key);
  }
  override clear(): void {
    super.clear();
    this.branches.clear();
  }
}

/** The baked tile that shows the square (squareTier, sx, sy) of a tilted frame, wanted at `tier` (<= squareTier):
 * that tile, else the nearest baked tier, a finer one first at each distance (it holds the square too), then a
 * coarser one. `out` gets the part of the tile under the square (its page and layer are the caller's).
 * The finer side comes first because a square whose wanted tier just dropped (the camera moved away, turned) was
 * shown by the finer tile: it keeps it rather than falling to a distant ancestor until the coarser tile is baked,
 * which made the map drape blink away and back as squares crossed tiers. A tile `accept` refuses (a tile of another
 * look) is passed over as if it were not baked. */
export function findTile<T>(tiles: ReadonlyMap<number, T>, squareTier: number, sx: number, sy: number, tier: number, out: DrapeTile, accept?: (tile: T) => boolean, minTier = 0, maxTier = squareTier): T | undefined {
  for (let d = 0; tier + d <= maxTier || tier - d >= minTier; d++) {
    for (let side = d ? 0 : 1; side < 2; side++) {
      const t = side ? tier - d : tier + d;
      if (t < minTier || t > maxTier) continue;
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

/** Resolve an address shared by the material and ink pages. A recently shown root must never mask
 * a sharp resident ancestor on the other side of a tile boundary. */
export function selectTile<T>(
  tiles: ReadonlyMap<number, T>,
  square: number,
  x: number,
  y: number,
  wanted: number,
  out: DrapeTile,
  exact: (tile: T) => boolean,
  recent: (tile: T) => boolean,
  drawable: (tile: T) => boolean,
  minTier = 0,
  retainFiner?: (tile: T) => boolean,
): T | undefined {
  // A small motion can lower the requested tier for just one frame. Keep
  // the last sharp sample while it is still valid, without requesting it.
  if (retainFiner && wanted < square && wanted + 1 >= minTier) {
    const finer = findTile(tiles, square, x, y, wanted + 1, out, retainFiner, wanted + 1, wanted + 1);
    if (finer) return finer;
  }
  return (
    findTile(tiles, square, x, y, wanted, out, exact, wanted, wanted) ??
    findTile(tiles, square, x, y, square, out, recent, Math.max(1, wanted, minTier)) ??
    findTile(tiles, square, x, y, wanted, out, drawable, Math.max(1, minTier)) ??
    (minTier === 0 ? findTile(tiles, square, x, y, 0, out, drawable, 0, 0) : undefined)
  );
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
  private victim?: number;
  /** The cover `next` named last, and whether the layer `spare` gave goes to it. */
  private coverKey = -1;
  private spareCover = false;
  /** A parent prepared speculatively becomes hot once a tile in its view is drawn. */
  private parentKey = -1;
  private spareParent = false;
  /** Projection and eviction exclusions depend on the ranked requests and
   * orbit target, not on the bakes that fill the cache between calls. */
  private readonly forecast = new Set<number>();
  private readonly projected = Array.from({ length: RETREAT_TILES }, () => ({ key: 0, tier: 0, ix: 0, iy: 0 }));
  private projectedCount = 0;
  private projectedRevision = -1;
  private projectedX = 0;
  private projectedY = 0;
  private forecastVictim?: number;
  private rootGeneration = -1;
  /** Frame counter: the tiles the last frame showed (`used === stamp`) are never evicted. */
  private stamp = 0;
  private readonly wanted = new TileRequests();
  hasMissingRequests = false;
  hasMagnifiedInk = false;
  /** Tiles a source could not start yet (mapDrape.ts): `next`, `nextCoarse` and `nextParent` pass over them until the
   * drape clears the set, so one tile waiting for a town plan does not hold every other tile of the view. */
  readonly deferred = new Set<number>();
  private capacity = 0;
  /** `next` walks the ranked requests from these ranks: the ones before `nearestRank` need no bake, the ones before
   * `coverRank` no cover. Baking only ends needs and makes stand-ins drawable, so the ranks hold until the requests
   * change (`rankedFor`) or a table change can bring a need or a cover back (`rescan`). */
  private rankedFor = -1;
  private nearestRank = 0;
  private coverRank = 0;
  /** `requestedCapacity` for the table and requests of (`measuredRevision`, `measuredRequests`, `measuredFinest`):
   * the view's layers, and with the cached current tiles. */
  private measuredRevision = -1;
  private measuredRequests = -1;
  private measuredFinest = -1;
  private viewLayers = 0;
  private cachedLayers = 0;
  /** Scratch keys of `requestedCapacity` and `missingCovers`, neither of which calls the other. */
  private readonly scratch = new Set<number>();
  /** The coverage mask of the last `updateCoverage`, for the tiles baked after it. */
  private mask?: (tier: number, x: number, y: number, held: number, channels?: number) => number;

  /** `coarseTiers`: tiers 0..coarseTiers-1 are baked whatever the view and never evicted. */
  constructor(private readonly coarseTiers: number) {}

  /** Forgets every tile (and a bake under way); the table then has `capacity` layers. */
  reset(capacity: number): void {
    this.capacity = capacity;
    this.victim = undefined;
    this.tiles.clear();
    this.rootGeneration = -1;
    this.free.length = 0;
    for (let slot = capacity - 1; slot >= 0; slot--) this.free.push(slot);
    this.wanted.clear();
    this.deferred.clear();
    this.hasMagnifiedInk = false;
    this.hasMissingRequests = false;
    this.rescan();
    this.revision++;
  }
  get size(): number {
    return this.tiles.size;
  }

  /** Resizes between bakes. The old locations stay published until the new storage has their contents. */
  resize(capacity: number, copy: (slots: readonly number[]) => boolean): boolean {
    if (capacity >= this.capacity) {
      for (let slot = capacity - 1; slot >= this.capacity; slot--) this.free.push(slot);
      this.capacity = capacity;
      return true;
    }
    const retained = [...this.tiles.values()];
    retained.sort((a, b) => Number(b.tier < this.coarseTiers) - Number(a.tier < this.coarseTiers) || b.shown - a.shown || b.used - a.used || a.tier - b.tier);
    retained.length = Math.min(retained.length, capacity - 1);
    if (!copy(retained.map(tile => tile.slot))) return false;
    this.capacity = capacity;
    this.free.length = 0;
    for (let slot = capacity - 1; slot >= retained.length; slot--) this.free.push(slot);
    this.tiles.clear();
    for (let i = 0; i < retained.length; i++) {
      const tile = retained[i];
      tile.slot = i;
      this.tiles.set(tileKey(tile.tier, tile.ix, tile.iy), tile);
    }
    this.rescan();
    this.revision++;
    return true;
  }

  /** By the time the table fills, the coarsest tiles, visible stand-ins and distinct requests need room together.
   * With `cacheBudget`, the current tiles kept for other views too, up to twice the larger of that budget and the view's
   * own need. Both counts come from one pass, kept while the table, the requests and `finest` stay the same: a tilted
   * slice asks for them several times, and a still view every slice. */
  requestedCapacity(finest: number, cacheBudget = 0): number {
    const { wanted } = this;
    if (this.measuredRevision !== this.revision || this.measuredRequests !== wanted.revision || this.measuredFinest !== finest) {
      const keys = this.scratch;
      keys.clear();
      for (let tier = 0; tier < this.coarseTiers && tier <= finest; tier++) {
        const n = 2 ** tier;
        for (let iy = 0; iy < n; iy++) for (let ix = 0; ix < n; ix++) keys.add(tileKey(tier, ix, iy));
      }
      for (const [key, tile] of this.tiles) if (tile.used === this.stamp) keys.add(key);
      for (let i = 0; i < wanted.count; i++) {
        keys.add(tileKey(wanted.tier[i], wanted.x[i], wanted.y[i]));
        const cover = wanted.tier[i] - COVER_TIERS;
        if (cover >= this.coarseTiers) keys.add(tileKey(cover, wanted.x[i] >> COVER_TIERS, wanted.y[i] >> COVER_TIERS));
      }
      this.viewLayers = keys.size + 1;
      for (const [key, tile] of this.tiles) if (tile.generation === this.generation && !tile.dirty) keys.add(key);
      this.cachedLayers = keys.size + 1;
      keys.clear();
      this.measuredRevision = this.revision;
      this.measuredRequests = wanted.revision;
      this.measuredFinest = finest;
    }
    return cacheBudget ? Math.min(this.cachedLayers, 2 * Math.max(cacheBudget, this.viewLayers)) : this.viewLayers;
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
    this.rescan();
    this.revision++;
  }
  /** Invalidate only current squares whose paint bounds meet the changed regions. They stay drawable for any square:
   * dropped to "recently shown only", a zoom-out or a pan fell to tier 0 or 1 over every town while its parent tiles,
   * resident and one redraw behind, waited for their turn after the whole wanted footprint. */
  staleWhere(changed: (tier: number, x: number, y: number) => boolean): void {
    let any = false;
    for (const tile of this.tiles.values())
      if (tile.generation === this.generation && !tile.dirty && changed(tile.tier, tile.ix, tile.iy)) {
        tile.dirty = true;
        any = true;
      }
    if (any) {
      this.rescan();
      this.revision++;
    }
  }
  /** The coverage of the tiles changes with the camera (trees standing near the target, enclosures drawn whole). A tile
   * baked with another coverage stays drawable and is baked again in place, as a dirty one: dropping it made the
   * square fall to an ancestor, often the root, and blurred the roads and streets sharing the tile for a tuft of trees
   * or a fence. The price is a few frames of a tile without (or with doubled) flat crowns or fences. */
  updateCoverage(mask: (tier: number, x: number, y: number, held: number, channels?: number) => number): void {
    this.mask = mask;
    if (this.coverageDeferred && this.liveCoverage) return;
    let changed = false;
    for (const tile of this.tiles.values()) {
      const next = mask(tile.tier, tile.ix, tile.iy, tile.wantedCoverage);
      if (next !== tile.wantedCoverage) {
        tile.wantedCoverage = next;
        changed = true;
      }
    }
    if (changed) {
      this.rescan();
      this.revision++;
    }
  }
  coverageFor(tier: number, ix: number, iy: number): number {
    const tile = this.tiles.get(tileKey(tier, ix, iy));
    if (this.coverageDeferred && tile) return tile.wantedCoverage;
    return this.mask?.(tier, ix, iy, tile?.wantedCoverage ?? 0) ?? 0;
  }

  /** The tile is missing or stale. */
  needs(tier: number, ix: number, iy: number): boolean {
    const tile = this.tiles.get(tileKey(tier, ix, iy));
    return !tile || !this.current(tile);
  }

  /** Replacing a stale tile can use the spare layer without evicting another tile. */
  needsRoom(tier: number, ix: number, iy: number): boolean {
    return this.tiles.size >= this.capacity - 1 && !this.tiles.has(tileKey(tier, ix, iy));
  }

  /** A frame is about to name the tiles it shows (DrapeTiles.begin). */
  begin(): void {
    this.stamp++;
    this.wanted.clear();
    this.hasMagnifiedInk = false;
    this.hasMissingRequests = false;
  }
  private coverageDeferred = false;
  private liveCoverage = 0;

  /** Camera-only changes normally wait for the end of a gesture. Channels
   * with an independent moving layer can opt in on visible addresses only. */
  deferCoverage(defer: boolean, live = 0): void {
    if (this.coverageDeferred === defer && this.liveCoverage === live) return;
    const resume = this.coverageDeferred && this.liveCoverage && !defer;
    this.coverageDeferred = defer;
    this.liveCoverage = live;
    if (resume && this.mask) this.updateCoverage(this.mask);
    this.rescan();
  }

  private readonly painted = (tile: Tile): boolean => tile.generation === this.generation && !tile.dirty;
  private readonly current = (tile: Tile): boolean => this.painted(tile) && !((tile.coverage ^ tile.wantedCoverage) & (this.coverageDeferred ? this.liveCoverage : -1));
  private readonly recentlyShown = (tile: Tile): boolean => tile.shown >= Math.max(0, this.stamp - 1);
  private readonly retained = (tile: Tile): boolean => this.painted(tile) && this.recentlyShown(tile) && tile.coverage === tile.wantedCoverage;
  private readonly drawable = (tile: Tile): boolean => tile.tier === 0 || tile.generation === this.generation || (this.rootGeneration >= 0 && tile.generation === this.rootGeneration) || this.recentlyShown(tile);

  /** Captures can read the atlas without changing the last presented view's requests or holds. */
  read(squareTier: number, sx: number, sy: number, tier: number, out: DrapeTile): boolean {
    return !!this.pick(squareTier, sx, sy, tier, out);
  }
  /** A fine piece of a merged square. Never revive a tile from a different
   * publication or a slot reassigned while the camera moved. */
  recent(tier: number, x: number, y: number, out: DrapeTile): boolean {
    const tile = this.tiles.get(tileKey(tier, x, y));
    if (!tile || tile.generation !== this.generation || !this.recentlyShown(tile)) return false;
    tile.used = tile.shown = this.stamp;
    out.page = out.u0 = out.v0 = 0;
    out.layer = tile.slot;
    out.span = 1;
    out.source = tile;
    out.coverage = tile.coverage;
    return true;
  }
  private pick(squareTier: number, sx: number, sy: number, tier: number, out: DrapeTile, retainFiner = false): Tile | undefined {
    // Keep at most one finer tier visible through a moving camera's retreat. The requested tier still warms underneath,
    // and a completed draw cannot jump to a different road texture just because it backed across a tier boundary.
    const tile = selectTile(this.tiles, squareTier, sx, sy, tier, out, this.painted, this.recentlyShown, this.drawable, 0, retainFiner ? this.retained : undefined);
    if (!tile) return undefined;
    out.page = 0;
    out.layer = tile.slot;
    out.coverage = tile.coverage;
    out.source = tile;
    return tile;
  }
  /** DrapeTiles.hold. */
  hold({ source }: DrapeTile, slot: number): boolean {
    const tile = source as Tile | undefined;
    if (!tile || tile.slot !== slot || this.tiles.get(tileKey(tile.tier, tile.ix, tile.iy)) !== tile) return false;
    tile.used = this.stamp;
    return true;
  }
  /** DrapeTiles.resolve, for a table of one page. */
  resolve(squareTier: number, sx: number, sy: number, tier: number, priority: number, out: DrapeTile, retainFiner = false): boolean {
    const tile = this.pick(squareTier, sx, sy, tier, out, retainFiner);
    const shift = squareTier - tier,
      ix = sx >> shift,
      iy = sy >> shift;
    // A source can invalidate a currently exact tile between draws. Keep the whole footprint so
    // the work slice can schedule it even when no new camera frame has registered a miss.
    // During a gesture, a magnified stand-in needs detail before a similarly
    // placed square that already has sharp ink but wants a coverage repaint
    // or a parent. Keep relative depth order within each group.
    const blurred = retainFiner && (!tile || tile.tier < tier);
    this.hasMagnifiedInk ||= blurred;
    if (this.wanted.add(tier, ix, iy, blurred ? priority * 0.25 : priority)) {
      // The gesture can still show a child over its ready parent. Protect
      // the requested address too, otherwise a neighbouring bake can steal
      // that unseen layer and the roads blur again when the gesture ends.
      const requested = tile?.tier === tier ? tile : this.tiles.get(tileKey(tier, ix, iy));
      if (requested) {
        requested.used = this.stamp;
        if (this.coverageDeferred && this.liveCoverage && this.mask) {
          const next = this.mask(tier, ix, iy, requested.wantedCoverage, this.liveCoverage);
          requested.wantedCoverage ^= (next ^ requested.wantedCoverage) & this.liveCoverage;
        }
      }
      this.hasMissingRequests ||= !requested || !this.current(requested);
      // Touch the parents once per requested address, even when several
      // mesh patches share the same image. Exact requests can reclaim them.
      for (let up = 1; up <= COVER_TIERS && tier - up >= this.coarseTiers; up++) {
        const parent = this.tiles.get(tileKey(tier - up, ix >> up, iy >> up));
        if (parent) parent.used = this.stamp;
      }
    }
    if (!tile) return false;
    tile.used = tile.shown = this.stamp;
    if (tile.tier === tier) tile.cover = false;
    return true;
  }

  /** The next tile to bake, into `tier`, `ix`, `iy`: tier 0 (one tile: no hole after it), the cover of what the last
   * frame wanted (`coverOf`), then what it wanted, lowest priority value first, then the other
   * coarse tiers up to `finest`. False: nothing. */
  next(finest: number): boolean {
    const { deferred } = this;
    if (this.needs(0, 0, 0) && !deferred.has(tileKey(0, 0, 0))) return this.found(0, 0, 0);
    const { wanted } = this,
      ranked = wanted.ranked();
    if (this.rankedFor !== wanted.revision) {
      this.rankedFor = wanted.revision;
      this.nearestRank = this.coverRank = 0;
    }
    // The first ranked request still missing, and the first whose cover is missing too: what a scan of every request
    // for the best of each would find, from where the last call stopped.
    let rank = this.nearestRank;
    while (rank < ranked.length && !this.needs(wanted.tier[ranked[rank]], wanted.x[ranked[rank]], wanted.y[ranked[rank]])) rank++;
    this.nearestRank = rank;
    // The resumed ranks stop at a deferred tile (it is still missing); the search goes on past it.
    while (rank < ranked.length && deferred.size && (!this.needs(wanted.tier[ranked[rank]], wanted.x[ranked[rank]], wanted.y[ranked[rank]]) || deferred.has(tileKey(wanted.tier[ranked[rank]], wanted.x[ranked[rank]], wanted.y[ranked[rank]])))) rank++;
    const nearest = rank < ranked.length ? ranked[rank] : -1;
    for (rank = Math.max(this.nearestRank, this.coverRank); rank < ranked.length; rank++) {
      const i = ranked[rank];
      if (this.needs(wanted.tier[i], wanted.x[i], wanted.y[i]) && this.coverOf(wanted.tier[i], wanted.x[i], wanted.y[i])) break;
    }
    this.coverRank = rank;
    // Past a deferred cover without moving the resumed rank.
    let cover = -1;
    for (; rank < ranked.length; rank++) {
      const i = ranked[rank];
      if (this.needs(wanted.tier[i], wanted.x[i], wanted.y[i]) && this.coverOf(wanted.tier[i], wanted.x[i], wanted.y[i]) && !deferred.has(tileKey(wanted.tier[i] - COVER_TIERS, wanted.x[i] >> COVER_TIERS, wanted.y[i] >> COVER_TIERS))) {
        cover = i;
        break;
      }
    }
    this.coverKey = -1;
    if (cover >= 0 && this.coverRoom()) {
      const tier = wanted.tier[cover] - COVER_TIERS,
        ix = wanted.x[cover] >> COVER_TIERS,
        iy = wanted.y[cover] >> COVER_TIERS;
      this.coverKey = tileKey(tier, ix, iy);
      return this.found(tier, ix, iy);
    }
    if (nearest >= 0) return this.found(wanted.tier[nearest], wanted.x[nearest], wanted.y[nearest]);
    return this.nextCoarse(finest);
  }
  /** The missing wanted tile (tier, ix, iy) has no drawable tile from its own tier up to its cover (COVER_TIERS up, above
   * the coarse tiers, which are always baked), and the cover is not baked. */
  private coverOf(tier: number, ix: number, iy: number): boolean {
    const cover = tier - COVER_TIERS;
    if (cover < this.coarseTiers || !this.needs(cover, ix >> COVER_TIERS, iy >> COVER_TIERS)) return false;
    for (let t = tier; t >= cover; t--) {
      const tile = this.tiles.get(tileKey(t, ix >> (tier - t), iy >> (tier - t)));
      if (tile && this.drawable(tile)) return false;
    }
    return true;
  }
  /** A cover can also reclaim an unused speculative parent. Never take a tile
   * kept for another view (revisiting it would bake it again); when there is none, the
   * wanted tile goes first and the atlas grows as before. */
  private coverRoom(): boolean {
    if (this.tiles.size < this.capacity - 1) return true;
    for (const tile of this.tiles.values()) if ((tile.cover || tile.used < 0) && tile.used < this.stamp) return true;
    return false;
  }
  /** The covers of the wanted tiles still missing: the stand-ins of their squares until they are baked, kept from an
   * exact tile's eviction (`spare`), which otherwise gave the squares left the lines of tier 0 or 1 again. */
  private missingCovers(): Set<number> {
    const covers = this.scratch,
      { wanted } = this;
    covers.clear();
    for (let i = 0; i < wanted.count; i++) {
      const tier = wanted.tier[i],
        cover = tier - COVER_TIERS;
      if (cover >= this.coarseTiers && this.needs(tier, wanted.x[i], wanted.y[i])) covers.add(tileKey(cover, wanted.x[i] >> COVER_TIERS, wanted.y[i] >> COVER_TIERS));
    }
    return covers;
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
          if (this.needs(tier, ix, iy) && !this.deferred.has(tileKey(tier, ix, iy))) return this.found(tier, ix, iy);
        }
    }
    return false;
  }
  /** At rest, warm the two parent levels a zoom-out crosses, into spare layers only. */
  nextParent(): boolean {
    if (this.tiles.size >= this.capacity - 1) return false;
    const { wanted } = this,
      ranked = wanted.ranked();
    for (let up = 1; up <= COVER_TIERS; up++)
      for (const i of ranked) {
        const tier = wanted.tier[i] - up;
        if (tier < this.coarseTiers) continue;
        const ix = wanted.x[i] >> up,
          iy = wanted.y[i] >> up;
        if (this.needs(tier, ix, iy) && !this.deferred.has(tileKey(tier, ix, iy))) {
          this.found(tier, ix, iy);
          this.parentKey = tileKey(tier, ix, iy);
          return true;
        }
      }
    return false;
  }
  /** Parents alone cover only the old footprint. For a stationary orbit
   * target, halving the scale doubles the distance of each ground point
   * from that target. In the next tier's grid this is just a translation.
   * Cover the whole footprint at half density before refining the foreground. */
  private projectRetreat(cx: number, cy: number): void {
    const { wanted, forecast } = this;
    this.projectedRevision = wanted.revision;
    this.projectedX = cx;
    this.projectedY = cy;
    this.projectedCount = 0;
    forecast.clear();
    // The requests can still belong to a prior camera or a cropped view.
    let centred = false;
    for (let i = 0; i < wanted.count; i++) {
      const side = 2 ** wanted.tier[i];
      if (wanted.x[i] === Math.floor(cx * side) && wanted.y[i] === Math.floor(cy * side)) {
        centred = true;
        break;
      }
    }
    if (!centred) return;
    project: for (let half = 1; half >= 0; half--) {
      for (const i of wanted.ranked()) {
        const n = 2 ** wanted.tier[i];
        for (let up = 1; up <= RETREAT_TIERS; up++) {
          const tier = wanted.tier[i] - up - half;
          if (tier < this.coarseTiers) break;
          const side = n >> up;
          const ix = (wanted.x[i] - Math.round(cx * (n - side))) >> half;
          const iy = (wanted.y[i] - Math.round(cy * (n - side))) >> half;
          if (ix < 0 || iy < 0 || ix >= side >> half || iy >= side >> half) continue;
          const key = tileKey(tier, ix, iy);
          if (forecast.has(key)) continue;
          forecast.add(key);
          const entry = this.projected[this.projectedCount++];
          entry.key = key;
          entry.tier = tier;
          entry.ix = ix;
          entry.iy = iy;
          if (this.projectedCount === RETREAT_TILES) break project;
        }
      }
    }
  }
  /** Recheck residency, deferrals and the oldest victim on every call.
   * A full cache can recycle old predictions without cycling through this
   * view's forecast, parents or recently visited addresses. */
  nextRetreat(cx: number, cy: number): boolean {
    if (this.projectedRevision !== this.wanted.revision || this.projectedX !== cx || this.projectedY !== cy) this.projectRetreat(cx, cy);
    for (let i = 0; i < this.projectedCount; i++) {
      const { key, tier, ix, iy } = this.projected[i];
      if (this.tiles.has(key) || this.deferred.has(key)) continue;
      this.found(tier, ix, iy);
      this.parentKey = key;
      return this.tiles.size < this.capacity - 1 || this.chooseForecastVictim();
    }
    return false;
  }
  private chooseForecastVictim(): boolean {
    const { wanted, forecast } = this;
    // Only a full table needs to exclude the parents baked since the last draw.
    if (forecast.size === this.projectedCount) {
      for (let i = 0; i < wanted.count; i++) {
        for (let up = 1; up <= COVER_TIERS && wanted.tier[i] - up >= this.coarseTiers; up++) forecast.add(tileKey(wanted.tier[i] - up, wanted.x[i] >> up, wanted.y[i] >> up));
      }
    }
    let oldest = Math.max(0, this.stamp - RETREAT_KEEP_FRAMES);
    for (const [key, tile] of this.tiles) {
      if (tile.tier < this.coarseTiers || tile.used >= oldest || forecast.has(key) || wanted.has(tile.tier, tile.ix, tile.iy)) continue;
      oldest = tile.used;
      this.forecastVictim = key;
      if (oldest < 0) break;
    }
    return this.forecastVictim !== undefined;
  }
  /** A table change may have brought back a need or a cover before the ranks `next` resumes from. */
  private rescan(): void {
    this.rankedFor = -1;
  }
  private found(tier: number, ix: number, iy: number): boolean {
    this.forecastVictim = undefined;
    this.parentKey = -1;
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
    const { wanted } = this;
    for (let i = 0; i < wanted.count; i++) if (wanted.tier[i] >= this.coarseTiers && this.needs(wanted.tier[i], wanted.x[i], wanted.y[i])) count++;
    return count;
  }

  /** Reserves the spare layer, and when full selects an old tile to retire after the new paint arrives. If everything
   * is on screen, an unrequested stand-in can give way to an exact requested tile. Coarse coverage stays resident. */
  spare(tier: number, ix: number, iy: number): number {
    const key = tileKey(tier, ix, iy);
    this.spareCover = key === this.coverKey;
    this.spareParent = key === this.parentKey;
    if (!this.needsRoom(tier, ix, iy)) return this.free.pop() ?? -1;
    if (this.spareParent && this.forecastVictim !== undefined) {
      const slot = this.free.pop();
      if (slot === undefined) return -1;
      this.victim = this.forecastVictim;
      return slot;
    }
    let victim: Tile | undefined,
      victimKey = 0,
      victimRank = Infinity;
    const wanted = this.wanted;
    const exact = wanted.has(tier, ix, iy),
      covers = exact ? this.missingCovers() : undefined;
    for (const [key, tile] of this.tiles) {
      if (tile.tier < this.coarseTiers || (this.spareCover && !tile.cover && tile.used >= 0) || (tile.used >= this.stamp && (!exact || wanted.has(tile.tier, tile.ix, tile.iy) || covers!.has(key)))) continue;
      // Take speculation, then off-screen tiles. If the screen fills the
      // atlas, trade a child for its incoming parent before taking a tile
      // elsewhere that still has no replacement. Publication is atomic.
      const shift = tile.tier - tier;
      const replaced = shift > 0 && tile.ix >> shift === ix && tile.iy >> shift === iy;
      const rank = tile.shown < 0 ? 0 : tile.shown < this.stamp ? 1 : replaced ? 2 : 3;
      if (!victim || rank < victimRank || (rank === victimRank && tile.used < victim.used)) {
        victim = tile;
        victimKey = key;
        victimRank = rank;
      }
    }
    if (!victim) return -1;
    const slot = this.free.pop();
    if (slot === undefined) return -1;
    this.victim = victimKey;
    return slot;
  }
  /** The tile was baked into `slot` (from `spare`) with the current content: it is shown from there, and the layer
   * it was shown from is free. */
  baked(tier: number, ix: number, iy: number, slot: number, coverage = 0): boolean | undefined {
    if (this.victim !== undefined) {
      const victim = this.tiles.get(this.victim)!;
      // The camera can also start requesting the victim mid-bake, before
      // it actually displays it (a moving retreat can retain finer ink).
      if (this.wanted.has(victim.tier, victim.ix, victim.iy) || (victim.shown === this.stamp && !this.wanted.has(tier, ix, iy))) {
        this.discard(slot);
        return undefined;
      }
      this.free.push(victim.slot);
      this.tiles.delete(this.victim);
      this.victim = undefined;
      this.rescan();
    }
    const key = tileKey(tier, ix, iy),
      existing = this.tiles.get(key);
    if (existing) {
      this.free.push(existing.slot);
      existing.slot = slot;
      existing.generation = this.generation;
      existing.dirty = false;
      // The wanted coverage is the camera's, not the bake's: a coverage that moved during the bake leaves it to bake again.
      existing.coverage = coverage;
      existing.cover &&= this.spareCover;
    } else this.tiles.set(key, { tier, ix, iy, slot, coverage, wantedCoverage: this.mask ? this.coverageFor(tier, ix, iy) : coverage, generation: this.generation, dirty: false, used: this.spareParent ? -1 : this.stamp, shown: -1, cover: this.spareCover });
    // Another root generation leaves the tiles of the previous one undrawable: covers may be missing again.
    if (tier === 0 && this.rootGeneration !== this.generation) {
      this.rootGeneration = this.generation;
      this.rescan();
    }
    this.revision++;
    return existing !== undefined;
  }
  /** The bake into `slot` (from `spare`) was given up: the layer is free again. */
  discard(slot: number): void {
    this.victim = undefined;
    this.free.push(slot);
  }
}
