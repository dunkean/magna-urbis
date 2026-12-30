import { describe, it, expect } from 'vitest';
import { frontageMotion, innerStreet, reshapeStreet, streetFronts } from '../../src/v2/streetDrag';
import { roadBlockScope } from '../../src/v2/urbanRoadBlocks';
import { checkRoadEndpoint } from '../../src/v2/roadNetworkCheck';
import { connectedRoadControls } from '../../src/v2/roadEditing';
import { streetMoves } from '../../src/v2/urbanRoadEditing';
import { settingsForContourEdits, type ContourTarget } from '../../src/v2/contourEdits';
import { followBoundary } from '../../src/v2/shapeBoundary';
import { defaultSettings } from '../../src/v2/settings';
import { mpArea, intersectionS } from '../../src/gen/geo/bool';
import type { World, Polyline } from '../../src/gen/types';
import type { Layout, Street } from '../../../rust/bridge/urban';

const p = (x: number, y: number) => ({ x, y });
const lot = (x: number, y: number, w = 20, h = 20) => ({ outer: [p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h)], holes: [] });
const street = (path: Polyline): Street => ({ path, role: 'street', rank: 2, widths: path.map(() => 4) });
const road = (path: Polyline): NonNullable<World['roads']>[number] => ({
  kind: 'minor',
  width: 4,
  path,
  urban: { id: 's', layout: 't', key: 't', part: '0', rank: 2, role: 'street', original: street(path), access: false },
});
const old = [p(20, 50), p(60, 50)],
  next = [p(20, 50), p(40, 54), p(60, 50)];
const move = { layout: 't', width: 4, old, next };
const above = lot(20, 28, 40),
  below = lot(20, 52, 40),
  remote = lot(100, 100);
const world = {
  mapSize: 1000,
  options: {},
  stats: {},
  debug: {},
  roads: [road(old), road([p(60, 50), p(80, 50)]), road([p(60, 50), p(60, 20)])],
  settlements: [{ main: true, key: 't', center: p(300, 300) }],
  urban: { parcels: [above, below, remote].map(s => ({ poly: s.outer })) },
} as unknown as World;

describe('direct street and lot controls', () => {
  it('lets a junction move two metres without re-snapping to itself or either arm', () => {
    const result = checkRoadEndpoint(world, 0, 1, p(62, 50));
    expect(result).toEqual({ ok: true, point: p(62, 50) });
    const changes = connectedRoadControls(world, 0, [p(20, 50), p(40, 50), p(62, 50)]);
    expect(changes).toHaveLength(3);
    for (const c of changes.slice(1)) expect(c.controls[0]).toEqual(p(62, 50));
    expect(world.roads![1].path[0]).toEqual(p(60, 50));
  });

  it('retains the unsampled bends and excludes approaches', () => {
    const path = [p(20, 50), p(30, 49), p(40, 50), p(50, 49), p(60, 50)];
    const original = road(path);
    expect(innerStreet(original)).toBe(true);
    expect(innerStreet({ ...original, urban: { ...original.urban!, access: true } })).toBe(false);
    expect(reshapeStreet(original, next, 1000).path).toEqual([p(20, 50), p(30, 51), p(40, 54), p(50, 51), p(60, 50)]);
  });

  it('moves both facing frontages and inserts the new bend even on a long lot edge', () => {
    const geometry = reshapeStreet(world.roads![0], next, 1000);
    const fronts = streetFronts(world, world.roads![0])(geometry);
    expect(fronts).toHaveLength(2);
    expect(fronts[0]).toContainEqual(p(40, 52));
    expect(fronts[1]).toContainEqual(p(40, 56));
    expect(frontageMotion(move)(remote.outer)).toBe(remote.outer);
  });

  it('reclaims ground on the retreating side and trims the other side without moving the next block', () => {
    const layout: Layout = {
      key: 't',
      culture: 'european-organic',
      center: p(40, 50),
      warnings: [],
      quarters: [],
      streets: [street(next)],
      blocks: [above, below, remote].map(shape => ({ shape, kind: 'block', quarter: 0, axis: p(1, 0) })),
    };
    const edits = [{ layout: 't', id: 's', original: street(old), parts: [{ street: street(next), part: '0' }] }];
    const moves = streetMoves([], edits);
    expect(moves).toEqual([move]);
    expect(streetMoves(edits, edits)).toEqual([]);
    const { layout: updated, affected } = roadBlockScope(layout, { old: [old], next: [next], moves });
    expect([...affected]).toEqual([0, 1]);
    expect(updated.blocks[2]).toBe(layout.blocks[2]);
    const [a, b] = updated.blocks.map(b => b.shape);
    expect(mpArea([a])).toBeGreaterThan(mpArea([above]) + 60);
    expect(mpArea([b])).toBeLessThan(mpArea([below]) - 60);
    expect(mpArea(intersectionS(a, b))).toBe(0);
  });

  it('clips instead of stretching a block through the opposite street when a move would turn it inside out', () => {
    const largeMove = { ...move, next: [p(20, 80), p(60, 80)] };
    expect(frontageMotion(largeMove)(below.outer)).toBe(below.outer);
  });
  it('records a shared boundary as one recipe edit with no leftover strip or overlap', () => {
    const original = lot(0, 0),
      right = lot(20, 0),
      moved = lot(0, 0, 16);
    const target = (shape: typeof original, id: string): ContourTarget => ({ shape, index: 0, id, name: 't', town: 't', kind: 'parcel', layout: { key: 't' } as Layout });
    const neighbour = { outer: followBoundary(right.outer, original.outer, moved.outer)!, holes: [] };
    const settings = defaultSettings();
    const before = JSON.stringify(settings);
    const result = settingsForContourEdits(settings, [
      { target: target(original, 'a'), shape: moved },
      { target: target(right, 'b'), shape: neighbour },
    ]);
    const entries = result.urban!.local!.t.parcels!.overrides!.parcels!;
    expect(entries.a.shape).toEqual(moved);
    expect(entries.b.shape).toEqual(neighbour);
    expect(mpArea([moved, neighbour])).toBeCloseTo(800);
    expect(mpArea(intersectionS(moved, neighbour))).toBe(0);
    expect(JSON.stringify(settings)).toBe(before);
  });
});
