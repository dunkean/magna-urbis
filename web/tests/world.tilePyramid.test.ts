import { describe, expect, it } from 'vitest';
import { CROWN_COVERAGE, DrapeCoverage, type DrapeTile } from '../src/render/world/contract';
import { selectTile, TilePyramid, TileRequests, tileKey } from '../src/render/world/tilePyramid';

const tile = (): DrapeTile => ({ page: 0, layer: 0, u0: 0, v0: 0, span: 1 });
/** Bakes whatever `next` names until nothing is left or no layer is free; returns the tiles baked, in order. */
function bakeAll(pyramid: TilePyramid, finest: number): string[] {
  const baked: string[] = [];
  while (pyramid.next(finest)) {
    const slot = pyramid.spare(pyramid.tier, pyramid.ix, pyramid.iy);
    if (slot < 0) break;
    pyramid.baked(pyramid.tier, pyramid.ix, pyramid.iy, slot);
    baked.push(`${pyramid.tier}/${pyramid.ix}/${pyramid.iy}`);
  }
  return baked;
}

describe('tile pyramid of the map drape', () => {
  it('keeps only a valid last-frame ground sample one level sharper while moving', () => {
    const tiles = new Map([
      [tileKey(1, 0, 0), 1],
      [tileKey(2, 1, 1), 2],
      [tileKey(3, 3, 2), 3],
    ]);
    const out = tile(),
      ready = () => true;
    const pick = (wanted: number, last?: number) => selectTile(tiles, 3, 3, 2, wanted, out, ready, ready, ready, 0, last === undefined ? undefined : t => t === last);
    expect(pick(2, 3)).toBe(3);
    expect(out.span).toBe(1);
    expect(pick(2)).toBe(2);
    expect(out).toMatchObject({ span: 0.5, u0: 0.5, v0: 0 });
    expect(pick(2, 1)).toBe(2);
    expect(pick(1, 3)).toBe(1);
  });

  it('bakes tier 0 first, then what the frame wants nearest first, then the coarse tiers', () => {
    const pyramid = new TilePyramid(2);
    pyramid.reset(16);
    const out = tile();
    pyramid.begin();
    expect(pyramid.resolve(3, 5, 2, 3, 900, out)).toBe(false);
    expect(pyramid.resolve(3, 4, 2, 3, 300, out)).toBe(false);
    expect(bakeAll(pyramid, 8)).toEqual(['0/0/0', '3/4/2', '3/5/2', '1/0/0', '1/1/0', '1/0/1', '1/1/1']);
    expect(pyramid.pending(8)).toBe(0);
  });

  it('queues one tile for several patches while keeping their nearest priority and tie order', () => {
    const pyramid = new TilePyramid(1);
    pyramid.reset(8);
    const out = tile();
    bakeAll(pyramid, 0);
    pyramid.begin();
    // The patches at x=0, 1, 2 and 3 all request tile (2, 0, 0). Its best
    // priority ties the right tile, which reached that priority earlier.
    pyramid.resolve(4, 0, 0, 2, 5, out);
    pyramid.resolve(4, 4, 0, 2, 1, out);
    pyramid.resolve(4, 1, 0, 2, 1, out);
    pyramid.resolve(4, 2, 0, 2, 4, out);
    pyramid.resolve(4, 3, 0, 2, 5, out);
    pyramid.resolve(4, 8, 0, 2, 2, out);
    expect(pyramid.pending(0)).toBe(3);
    expect(bakeAll(pyramid, 0)).toEqual(['2/1/0', '2/0/0', '2/2/0']);

    pyramid.begin();
    pyramid.resolve(4, 0, 0, 2, 1, out);
    pyramid.resolve(4, 3, 0, 2, 2, out);
    expect(pyramid.pending(0)).toBe(0);
    // An exact tile touched by the current view must still get repainted
    // if the source changes without a new camera frame.
    pyramid.staleWhere((tier, x) => tier === 2 && x === 0);
    expect(pyramid.pending(0)).toBe(1);
    expect(bakeAll(pyramid, 0)).toEqual(['2/0/0']);
  });

  it('shows a missing tile by the matching part of its nearest baked ancestor', () => {
    const pyramid = new TilePyramid(2);
    pyramid.reset(16);
    const out = tile();
    pyramid.baked(0, 0, 0, pyramid.spare(0, 0, 0));
    pyramid.baked(2, 3, 1, pyramid.spare(2, 3, 1));
    pyramid.begin();
    // Tile (4, 13, 6) lies in (2, 3, 1): its quarter of a quarter, at (1/4, 2/4) of it.
    expect(pyramid.resolve(4, 13, 6, 4, 1, out)).toBe(true);
    expect(out).toMatchObject({ page: 0, layer: 1, u0: 0.25, v0: 0.5, span: 0.25 });
    // Elsewhere only tier 0 holds it.
    expect(pyramid.resolve(4, 2, 9, 4, 1, out)).toBe(true);
    expect(out).toMatchObject({ layer: 0, u0: 2 / 16, v0: 9 / 16, span: 1 / 16 });
  });

  it('retains the shown ink through a moving one-tier retreat even when its parent is already baked', () => {
    const pyramid = new TilePyramid(1),
      out = tile();
    pyramid.reset(8);
    const parent = pyramid.spare(2, 1, 1);
    pyramid.baked(2, 1, 1, parent);
    const child = pyramid.spare(3, 2, 2);
    pyramid.baked(3, 2, 2, child);
    pyramid.begin();
    expect(pyramid.resolve(3, 2, 2, 3, 1, out)).toBe(true);
    expect(out.layer).toBe(child);
    pyramid.begin();
    expect(pyramid.resolve(3, 2, 2, 2, 1, out, true)).toBe(true);
    expect(out.layer).toBe(child);
    pyramid.begin();
    expect(pyramid.resolve(3, 2, 2, 2, 1, out)).toBe(true);
    expect(out.layer).toBe(parent);
  });

  it('keeps the requested parent resident under retained fine ink while a neighbour bakes', () => {
    const p = new TilePyramid(1),
      out = tile();
    p.reset(5);
    bakeAll(p, 0);
    for (const [t, x] of [
      [2, 1],
      [3, 2],
      [2, 3],
    ])
      p.baked(t, x, 0, p.spare(t, x, 0));
    p.begin();
    p.resolve(3, 2, 0, 3, 1, out);
    p.resolve(2, 3, 0, 2, 2, out);
    p.begin();
    p.resolve(3, 2, 0, 2, 1, out, true);
    expect(out.span).toBe(1);
    p.resolve(2, 0, 0, 2, 2, out, true);
    expect(bakeAll(p, 2)).toEqual(['2/0/0']);
    expect(p.needs(2, 3, 0)).toBe(true);
    p.begin();
    p.resolve(3, 2, 0, 2, 1, out);
    expect(out.span).toBe(0.5);
    expect(p.pending(2)).toBe(0);
  });

  it('protects the retained parent even when the neighbour started baking before the retreat', () => {
    const p = new TilePyramid(1),
      out = tile();
    p.reset(4);
    bakeAll(p, 0);
    for (const [t, x] of [
      [2, 1],
      [3, 2],
    ])
      p.baked(t, x, 0, p.spare(t, x, 0));
    p.begin();
    p.resolve(3, 2, 0, 3, 1, out);
    p.resolve(2, 0, 0, 2, 2, out);
    const inFlight = p.spare(2, 0, 0);
    expect(inFlight).toBeGreaterThanOrEqual(0);
    p.begin();
    p.resolve(3, 2, 0, 2, 1, out, true);
    expect(out.span).toBe(1);
    p.resolve(2, 0, 0, 2, 2, out, true);
    expect(p.baked(2, 0, 0, inFlight)).toBeUndefined();
    expect(p.needs(2, 1, 0)).toBe(false);
    expect(bakeAll(p, 2)).toEqual(['2/0/0']);
  });

  it('holds a recently shown descendant without requesting it and rejects superseded worlds or recycled slots', () => {
    const pyramid = new TilePyramid(1),
      out = tile();
    pyramid.reset(4);
    const bake = (x: number) => pyramid.baked(6, x, 1, pyramid.spare(6, x, 1));
    bakeAll(pyramid, 0);
    bake(3);
    bake(4);
    pyramid.begin();
    pyramid.resolve(7, 6, 3, 6, 1, out);
    const slot = out.layer;
    pyramid.begin();
    expect(pyramid.recent(6, 4, 1, out)).toBe(false);
    expect(pyramid.recent(6, 3, 1, out)).toBe(true);
    expect(out).toMatchObject({ layer: slot, span: 1, u0: 0, v0: 0 });
    expect(pyramid.pending(8)).toBe(0);
    pyramid.stale();
    expect(pyramid.recent(6, 3, 1, out)).toBe(false);
    pyramid.reset(4);
    bakeAll(pyramid, 0);
    bake(3);
    expect(pyramid.recent(6, 3, 1, out)).toBe(false);
  });

  it('trades the incoming parent for its own fine tile first when every slot is on screen', () => {
    const pyramid = new TilePyramid(1),
      out = tile();
    pyramid.reset(4);
    bakeAll(pyramid, 0);
    for (const x of [0, 4]) pyramid.baked(6, x, 0, pyramid.spare(6, x, 0));
    pyramid.begin();
    for (const x of [0, 4]) pyramid.resolve(6, x, 0, 5, 1, out);
    const slot = pyramid.spare(5, 2, 0);
    expect(slot).toBeGreaterThanOrEqual(0);
    expect(pyramid.needs(6, 4, 0)).toBe(false);
    pyramid.baked(5, 2, 0, slot);
    expect(pyramid.needs(6, 0, 0)).toBe(false);
    expect(pyramid.needs(6, 4, 0)).toBe(true);
    expect(pyramid.needs(5, 2, 0)).toBe(false);
  });

  it('keeps a tile whose region changed as the stand-in of a square that had not shown it', () => {
    const pyramid = new TilePyramid(1);
    pyramid.reset(8);
    const out = tile();
    pyramid.baked(0, 0, 0, pyramid.spare(0, 0, 0));
    pyramid.baked(2, 1, 1, pyramid.spare(2, 1, 1));
    // Two selections pass without showing (2, 1, 1): a zoom-out or a pan comes back to it later.
    pyramid.begin();
    pyramid.begin();
    pyramid.staleWhere(tier => tier === 2);
    pyramid.begin();
    // Square (3, 2, 2) is the north-west quarter of (2, 1, 1): the tile one redraw behind shows it, not tier 0.
    expect(pyramid.resolve(3, 2, 2, 2, 1, out)).toBe(true);
    expect(out).toMatchObject({ layer: 1, u0: 0, v0: 0, span: 0.5 });
    expect(pyramid.pending(0)).toBe(1);
    expect(bakeAll(pyramid, 0)).toEqual(['2/1/1']);
  });

  it('covers a tilt fresh from the top view two tiers up first, never with the layer of a tile kept for another view', () => {
    const pyramid = new TilePyramid(2);
    pyramid.reset(8);
    const out = tile();
    bakeAll(pyramid, 1);
    // A tile of another view, kept, not shown now.
    pyramid.baked(4, 0, 0, pyramid.spare(4, 0, 0));
    pyramid.begin();
    // Two foreground blocks of tier 5 with only the coarse tiers over them; the first block first.
    for (const [x0, priority] of [
      [16, 1],
      [24, 2],
    ])
      for (let x = x0; x < x0 + 2; x++) for (let y = x0; y < x0 + 2; y++) pyramid.resolve(5, x, y, 5, priority, out);
    expect(pyramid.next(8)).toBe(true);
    expect([pyramid.tier, pyramid.ix, pyramid.iy]).toEqual([3, 4, 4]);
    pyramid.baked(3, 4, 4, pyramid.spare(3, 4, 4));
    // The table is full: the second block's cover would take the kept tile's layer, so the first wanted tile goes first.
    expect(pyramid.next(8)).toBe(true);
    expect([pyramid.tier, pyramid.ix, pyramid.iy]).toEqual([5, 16, 16]);
    pyramid.begin();
    expect(pyramid.resolve(5, 17, 17, 5, 1, out)).toBe(true);
    expect(out.span).toBe(1 / 4);
  });

  it('resumes the ranked requests only while bakes end needs, and recounts capacity when the table or requests move', () => {
    const pyramid = new TilePyramid(1);
    pyramid.reset(16);
    const out = tile();
    pyramid.begin();
    pyramid.resolve(2, 0, 0, 2, 1, out);
    pyramid.resolve(2, 1, 0, 2, 2, out);
    // Tier 0 and the two requests, plus the layer of a bake.
    expect(pyramid.requestedCapacity(8)).toBe(4);
    expect(bakeAll(pyramid, 8)).toEqual(['0/0/0', '2/0/0', '2/1/0']);
    // A redraw under the first request: `next` must find it again, before the ranks it had walked past.
    pyramid.staleWhere((tier, x) => tier === 2 && x === 0);
    expect(pyramid.next(8)).toBe(true);
    expect([pyramid.tier, pyramid.ix, pyramid.iy]).toEqual([2, 0, 0]);
    pyramid.resolve(2, 2, 0, 2, 3, out);
    expect(pyramid.requestedCapacity(8)).toBe(5);
    // A new frame wants one tile: the root stands in for it; the current tile kept from the last view counts as cache only.
    pyramid.begin();
    pyramid.resolve(2, 2, 0, 2, 1, out);
    expect(pyramid.requestedCapacity(8)).toBe(3);
    expect(pyramid.requestedCapacity(8, 1)).toBe(4);
  });

  it('tells the crown-free request of an address from the crowned one', () => {
    const requests = new TileRequests();
    requests.add(4, 3, 2, 1, 1);
    expect(requests.has(4, 3, 2)).toBe(false);
    expect(requests.has(4, 3, 2, 1)).toBe(true);
  });

  it('B1 keeps sharp roads when the previous frame used the root in an adjacent square', () => {
    const p = new TilePyramid(1),
      out = tile();
    p.reset(5);
    const put = (t: number, x: number) => {
      const layer = p.spare(t, x, 0);
      p.baked(t, x, 0, layer);
      return layer;
    };
    const root = put(0, 0),
      road = put(3, 4);
    p.begin();
    p.resolve(6, 0, 0, 6, 0, out);
    expect(out.layer).toBe(root);
    p.begin();
    p.resolve(6, 33, 0, 4, 0, out);
    expect(out.layer).toBe(road);
    expect(out.span).toBe(1 / 8);
  });

  it('keeps a tile whose coverage moved on screen and preserves a displayed victim across a refused upload and reversal', () => {
    const p = new TilePyramid(1),
      out = tile();
    p.reset(4);
    p.baked(0, 0, 0, p.spare(0, 0, 0));
    const yard = p.spare(3, 1, 1);
    p.baked(3, 1, 1, yard, 2);
    const adjacent = p.spare(3, 2, 1);
    p.baked(3, 2, 1, adjacent);
    p.begin();
    p.updateCoverage((_t, x) => (x === 1 ? 2 : 0));
    p.resolve(3, 1, 1, 3, 0, out);
    expect(out.layer).toBe(yard);
    // The yard trees left the view: the tile still shows its roads (not the root) and is baked again in place.
    p.updateCoverage(() => 0);
    p.resolve(3, 1, 1, 3, 0, out);
    expect(out.layer).toBe(yard);
    expect(out.span).toBe(1);
    expect(p.needs(3, 1, 1)).toBe(true);
    const candidate = p.spare(3, 4, 1);
    expect(candidate).toBeGreaterThanOrEqual(0);
    p.discard(candidate);
    p.begin();
    const inFlight = p.spare(3, 4, 1);
    p.resolve(3, 2, 1, 3, 0, out);
    expect(out.layer).toBe(adjacent);
    p.updateCoverage((_t, x) => (x === 1 ? 2 : 0));
    p.resolve(3, 1, 1, 3, 0, out);
    expect(out.layer).toBe(yard);
    expect(p.baked(3, 4, 1, inFlight)).toBeUndefined();
    expect(p.needs(3, 4, 1)).toBe(true);
    expect(p.needs(3, 2, 1)).toBe(false);
  });

  it('U1 lands a bake whose coverage moved during it, and keeps the camera coverage wanted', () => {
    const p = new TilePyramid(1),
      out = tile();
    p.reset(8);
    let standing = 2;
    p.updateCoverage(t => (t ? standing : 0));
    p.baked(0, 0, 0, p.spare(0, 0, 0));
    const first = p.spare(3, 1, 1);
    // Painted with the trees standing; they fell before the bake landed.
    standing = 0;
    p.updateCoverage(t => (t ? standing : 0));
    p.baked(3, 1, 1, first, 2);
    p.begin();
    expect(p.resolve(3, 1, 1, 3, 0, out)).toBe(true);
    expect(out.layer).toBe(first);
    expect(p.needs(3, 1, 1)).toBe(true);
    const again = p.spare(3, 1, 1);
    p.baked(3, 1, 1, again, 0);
    expect(p.needs(3, 1, 1)).toBe(false);
    p.resolve(3, 1, 1, 3, 0, out);
    expect(out.layer).toBe(again);
  });

  it('holds a yard coverage repaint during a gesture while preparing the newly visible road tiles', () => {
    const p = new TilePyramid(1),
      out = tile();
    p.reset(8);
    bakeAll(p, 0);
    const yard = p.spare(3, 1, 1);
    p.baked(3, 1, 1, yard, 2);
    p.updateCoverage(() => 0);
    p.deferCoverage(true);
    p.begin();
    p.resolve(3, 1, 1, 3, 0, out);
    expect(out.layer).toBe(yard);
    p.resolve(3, 2, 1, 3, 10, out);
    expect(bakeAll(p, 8)).toEqual(['1/0/0', '3/2/1']);
    p.deferCoverage(false);
    expect(p.next(8)).toBe(true);
    expect([p.tier, p.ix, p.iy]).toEqual([3, 1, 1]);
  });

  it('refreshes only visible tree stamps during a gesture and reconciles the rest at release', () => {
    const p = new TilePyramid(1),
      out = tile();
    const trees = 1 << DrapeCoverage.YardTrees,
      walls = 1 << DrapeCoverage.Enclosures;
    p.reset(8);
    bakeAll(p, 0);
    p.baked(3, 1, 1, p.spare(3, 1, 1));
    p.deferCoverage(true, CROWN_COVERAGE);
    p.updateCoverage(tier => (tier ? trees | walls : 0));
    p.begin();
    p.resolve(3, 1, 1, 3, 0, out);
    expect(p.next(8)).toBe(true);
    expect(p.coverageFor(3, 1, 1)).toBe(trees);
    p.baked(3, 1, 1, p.spare(3, 1, 1), trees);
    expect(p.next(8)).toBe(false);
    p.deferCoverage(false);
    expect(p.next(8)).toBe(true);
    expect(p.coverageFor(3, 1, 1)).toBe(trees | walls);
  });

  it('U4 bakes the parents of a settled view into free layers only, and gives them up first', () => {
    const p = new TilePyramid(2),
      out = tile();
    p.reset(12);
    bakeAll(p, 1);
    p.begin();
    // Tier 3 over coarse tiers 0 and 1: no cover two tiers up takes a layer.
    for (let x = 0; x < 4; x++) p.resolve(3, x, 0, 3, x, out);
    expect(bakeAll(p, 8)).toEqual(['3/0/0', '3/1/0', '3/2/0', '3/3/0']);
    // Nearest first, until the 11 tiles of the table are there.
    const parents: string[] = [];
    while (p.nextParent()) {
      p.baked(p.tier, p.ix, p.iy, p.spare(p.tier, p.ix, p.iy));
      parents.push(`${p.tier}/${p.ix}/${p.iy}`);
    }
    expect(parents).toEqual(['2/0/0', '2/1/0']);
    expect(p.nextParent()).toBe(false);
    // A zoom-out finds its square baked.
    p.begin();
    expect(p.resolve(2, 1, 0, 2, 0, out)).toBe(true);
    expect(out.span).toBe(1);
    expect(p.needs(2, 1, 0)).toBe(false);
    // A new exact tile takes the layer of the parent no square showed, not a visited tile.
    p.begin();
    p.resolve(3, 4, 0, 3, 0, out);
    expect(p.next(8)).toBe(true);
    expect([p.tier, p.ix, p.iy]).toEqual([3, 4, 0]);
    expect(p.baked(3, 4, 0, p.spare(3, 4, 0))).toBe(false);
    expect(p.needs(2, 0, 0)).toBe(true);
    expect(p.needs(2, 1, 0)).toBe(false);
    expect(p.needs(3, 0, 0)).toBe(false);
  });

  it('prepares both tiers crossed by a warm zoom-out', () => {
    const p = new TilePyramid(2),
      out = tile();
    p.reset(12);
    bakeAll(p, 1);
    p.baked(5, 10, 4, p.spare(5, 10, 4));
    p.begin();
    p.resolve(5, 10, 4, 5, 0, out);
    const parents: number[] = [];
    while (p.nextParent()) {
      parents.push(p.tier);
      p.baked(p.tier, p.ix, p.iy, p.spare(p.tier, p.ix, p.iy));
    }
    expect(parents).toEqual([4, 3]);
    p.begin();
    expect(p.resolve(3, 2, 1, 3, 0, out)).toBe(true);
    expect(out.span).toBe(1);
  });

  it('prepares the newly exposed foreground beyond the old parents, within spare layers', () => {
    const p = new TilePyramid(2),
      out = tile();
    p.reset(14);
    bakeAll(p, 1);
    p.begin();
    for (const x of [32, 34]) {
      p.baked(6, x, 32, p.spare(6, x, 32));
      p.resolve(6, x, 32, 6, x === 34 ? 1 : 2, out);
    }
    // Two immediate parents, one common grandparent. Three layers remain.
    while (p.nextParent()) p.baked(p.tier, p.ix, p.iy, p.spare(p.tier, p.ix, p.iy));
    expect(p.nextRetreat(0, 0)).toBe(false);
    for (const address of [
      [4, 9, 8],
      [3, 5, 4],
      [2, 3, 2],
    ]) {
      expect(p.nextRetreat(0.5, 0.5)).toBe(true);
      expect([p.tier, p.ix, p.iy]).toEqual(address);
      p.baked(p.tier, p.ix, p.iy, p.spare(p.tier, p.ix, p.iy));
    }
    expect(p.nextRetreat(0.5, 0.5)).toBe(false);
    p.begin();
    expect(p.resolve(5, 18, 16, 5, 1, out, true)).toBe(true);
    expect(out.span).toBe(0.5);
    expect(p.pending(6)).toBe(1);
    expect(p.needs(6, 34, 32)).toBe(false);
    // A shifted focus can reuse an unvisited prediction, then stops. No
    // loop trading the same layers and no eviction of the old viewpoint.
    p.begin();
    for (const x of [32, 34]) p.resolve(6, x, 32, 6, 1, out);
    let shifted = 0;
    while (shifted < 10 && p.nextRetreat(34 / 64, 0.5)) {
      p.baked(p.tier, p.ix, p.iy, p.spare(p.tier, p.ix, p.iy));
      shifted++;
    }
    expect(shifted).toBeGreaterThan(0);
    expect(shifted).toBeLessThan(10);
    expect(p.needs(6, 32, 32)).toBe(false);
    expect(p.needs(6, 34, 32)).toBe(false);
  });

  it('rechecks deferred predictions and follows a new orbit target or foreground priority within a selection', () => {
    const p = new TilePyramid(2),
      out = tile();
    p.reset(16);
    bakeAll(p, 1);
    p.begin();
    p.resolve(6, 32, 32, 6, 2, out);
    p.resolve(6, 34, 32, 6, 1, out);
    const next = (cx = 0.5) => {
      expect(p.nextRetreat(cx, 0.5)).toBe(true);
      return [p.tier, p.ix, p.iy];
    };
    expect(next()).toEqual([4, 9, 8]);
    p.deferred.add(tileKey(4, 9, 8));
    expect(next()).toEqual([3, 5, 4]);
    p.deferred.clear();
    expect(next()).toEqual([4, 9, 8]);
    expect(next(34 / 64)).toEqual([4, 8, 8]);
    p.resolve(6, 32, 32, 6, 0, out);
    expect(next(34 / 64)).toEqual([4, 7, 8]);
  });

  it('sharpens exposed roads before replacing a finer tile during the same gesture', () => {
    const p = new TilePyramid(2),
      out = tile();
    p.reset(10);
    bakeAll(p, 1);
    p.baked(4, 4, 0, p.spare(4, 4, 0));
    p.begin();
    p.resolve(4, 4, 0, 4, 1, out);
    p.begin();
    p.resolve(4, 4, 0, 3, 1, out, true);
    expect(out.span).toBe(1);
    expect(p.hasMagnifiedInk).toBe(false);
    p.resolve(4, 6, 0, 3, 2, out, true);
    expect(out.span).toBeLessThan(0.5);
    expect(p.hasMagnifiedInk).toBe(true);
    expect(bakeAll(p, 8)).toEqual(['3/3/0', '3/2/0']);
    p.begin();
    expect(p.hasMagnifiedInk).toBe(false);
  });

  it('passes over a deferred tile without losing it, and names it again once cleared', () => {
    const p = new TilePyramid(1),
      out = tile();
    p.reset(8);
    bakeAll(p, 0);
    p.begin();
    p.resolve(2, 0, 0, 2, 0, out);
    p.resolve(2, 1, 0, 2, 1, out);
    p.deferred.add(tileKey(2, 0, 0));
    expect(p.next(8)).toBe(true);
    expect([p.tier, p.ix, p.iy]).toEqual([2, 1, 0]);
    p.baked(2, 1, 0, p.spare(2, 1, 0));
    expect(p.next(8)).toBe(false);
    expect(p.pending(8)).toBe(1);
    p.deferred.clear();
    expect(p.next(8)).toBe(true);
    expect([p.tier, p.ix, p.iy]).toEqual([2, 0, 0]);
  });

  it('keeps showing stale tiles and bakes them again in place', () => {
    const pyramid = new TilePyramid(1);
    pyramid.reset(4);
    const out = tile();
    pyramid.begin();
    pyramid.resolve(2, 1, 1, 2, 10, out);
    bakeAll(pyramid, 8);
    const revision = pyramid.revision;
    pyramid.stale();
    expect(pyramid.revision).toBeGreaterThan(revision);
    expect(pyramid.needs(2, 1, 1)).toBe(true);
    pyramid.begin();
    expect(pyramid.resolve(2, 1, 1, 2, 10, out)).toBe(true);
    const layer = out.layer;
    expect(out.span).toBe(1);
    // Baked again into another layer (the one it shows from is on screen meanwhile), which then takes its place.
    const slot = pyramid.spare(2, 1, 1);
    expect(slot).not.toBe(layer);
    expect(slot).toBeGreaterThanOrEqual(0);
    pyramid.resolve(2, 1, 1, 2, 10, out);
    expect(out.layer).toBe(layer);
    pyramid.baked(2, 1, 1, slot);
    pyramid.resolve(2, 1, 1, 2, 10, out);
    expect(out.layer).toBe(slot);
    expect(pyramid.needs(2, 1, 1)).toBe(false);
    expect(bakeAll(pyramid, 8)).toEqual(['0/0/0']);
    expect(pyramid.size).toBe(2);
  });

  it('holds presented fine tiles through motion and replaces a look without reusing unseen stale tiles', () => {
    const pyramid = new TilePyramid(1);
    pyramid.reset(8);
    const out = tile();
    const put = (tier: number, x: number): number => {
      const slot = pyramid.spare(tier, x, 0);
      pyramid.baked(tier, x, 0, slot);
      return slot;
    };
    put(0, 0);
    const left = put(2, 0);
    put(2, 3);
    pyramid.begin();
    pyramid.resolve(2, 0, 0, 2, 0, out);
    expect(out.layer).toBe(left);
    pyramid.begin();
    // One tier coarser wanted: the sharper tile on screen stands in, and the wanted tier is asked for.
    pyramid.resolve(2, 0, 0, 1, 0, out);
    expect(out.layer).toBe(left);
    expect(pyramid.pending(0)).toBe(1);
    pyramid.stale();
    expect(pyramid.read(2, 3, 0, 2, out)).toBe(true);
    const root = put(0, 0);
    pyramid.begin();
    pyramid.resolve(2, 0, 0, 2, 0, out);
    expect(out.layer).toBe(left);
    pyramid.resolve(2, 3, 0, 2, 1, out);
    expect(out.layer).toBe(root);
    const replacement = put(2, 0);
    pyramid.begin();
    pyramid.resolve(2, 0, 0, 2, 0, out);
    expect(out.layer).toBe(replacement);
  });

  it('keeps one layer free for the bake under way, and takes back the layer of a bake given up', () => {
    const pyramid = new TilePyramid(1);
    pyramid.reset(3);
    const out = tile();
    pyramid.begin();
    pyramid.resolve(2, 0, 0, 2, 1, out);
    pyramid.resolve(2, 1, 0, 2, 2, out);
    // Three layers hold two tiles: tier 0 and the nearest one.
    expect(bakeAll(pyramid, 8)).toEqual(['0/0/0', '2/0/0']);
    expect(pyramid.size).toBe(2);
    pyramid.stale();
    const slot = pyramid.spare(0, 0, 0);
    expect(slot).toBeGreaterThanOrEqual(0);
    expect(pyramid.spare(2, 0, 0)).toBe(-1);
    pyramid.discard(slot);
    expect(pyramid.spare(2, 0, 0)).toBe(slot);
  });

  it('evicts the least recently shown tile, never a coarse one nor one the last frame shows', () => {
    const pyramid = new TilePyramid(1);
    pyramid.reset(4);
    const out = tile();
    // Tier 2, one above the coarse tier: no cover (COVER_TIERS) takes a layer. Frame 1 shows (2, 0, 0), frame 2 shows
    // (2, 1, 0): the table is full with tier 0.
    pyramid.begin();
    pyramid.resolve(2, 0, 0, 2, 1, out);
    bakeAll(pyramid, 8);
    pyramid.begin();
    pyramid.resolve(2, 1, 0, 2, 1, out);
    bakeAll(pyramid, 8);
    expect(pyramid.size).toBe(3);
    // Frame 3 shows (2, 1, 0) and wants two more: one takes the layer of (2, 0, 0), the other finds none.
    pyramid.begin();
    pyramid.resolve(2, 1, 0, 2, 1, out);
    pyramid.resolve(2, 2, 0, 2, 2, out);
    pyramid.resolve(2, 3, 0, 2, 3, out);
    expect(bakeAll(pyramid, 8)).toEqual(['2/2/0']);
    expect(pyramid.needs(2, 0, 0)).toBe(true);
    expect(pyramid.needs(2, 1, 0)).toBe(false);
    expect(pyramid.needs(0, 0, 0)).toBe(false);
    expect(pyramid.spare(2, 3, 0)).toBe(-1);
  });

  it('shows a square whose wanted tier is missing by the nearest baked tier, finer first, and asks for the wanted one', () => {
    const pyramid = new TilePyramid(1);
    pyramid.reset(8);
    const out = tile();
    pyramid.baked(0, 0, 0, pyramid.spare(0, 0, 0));
    pyramid.baked(4, 13, 6, pyramid.spare(4, 13, 6));
    pyramid.begin();
    // Square (5, 26, 13) wants tier 3, which is missing: tier 4 holds it (one tier away), not tier 0.
    expect(pyramid.resolve(5, 26, 13, 3, 1, out)).toBe(true);
    expect(out).toMatchObject({ layer: 1, u0: 0, v0: 0.5, span: 0.5 });
    expect(pyramid.pending(0)).toBe(1);
    // Two tiers coarser is nearer than four: tier 2 once baked.
    pyramid.baked(2, 3, 1, pyramid.spare(2, 3, 1));
    pyramid.begin();
    pyramid.resolve(5, 26, 13, 4, 1, out);
    expect(out.layer).toBe(1);
    pyramid.begin();
    pyramid.resolve(5, 26, 13, 1, 1, out);
    expect(out).toMatchObject({ layer: 1, u0: 0, v0: 0.5, span: 0.5 });
    pyramid.begin();
    pyramid.begin();
    pyramid.resolve(5, 26, 13, 1, 1, out);
    expect(out).toMatchObject({ layer: 2, u0: 2 / 8, v0: 5 / 8, span: 1 / 8 });
  });
});
