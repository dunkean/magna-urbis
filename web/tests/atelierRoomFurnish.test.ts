import { describe, expect, it } from 'vitest';
import { canPlace, furnishRoom, inRoom } from '../src/v2/atelier/roomFurnish';
import type { FittingKind, PlanFitting, PlanStorey, Point, RoomUse } from '../src/v2/interiors/contract';

const p = (x: number, y: number): Point => ({ x, y });
const rect = (x: number, y: number, w: number, h: number) => [p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h)];
const fixture = (kind: FittingKind, x: number, y: number, w = 0.6, h = 0.6): PlanFitting => ({ kind, outline: rect(x, y, w, h) });
const storey = (kind: RoomUse, purpose?: string): PlanStorey => ({
  rooms: [{ kind, purpose, body: 0, outline: rect(0, 0, 10, 8), area: 69.56 }],
  doors: [{ at: p(5, 0), along: p(1, 0), width: 1, rooms: [0, null], front: true }],
  windows: [{ at: p(2, 8), along: p(-1, 0), width: 1.2, room: 0 }],
  stairs: [],
  hearths: [],
});

describe('Atelier room furnishings', () => {
  it('rerolls only loose contents, counting pinned essentials and keeping open-zone neighbours', () => {
    const s = storey('chamber');
    s.rooms[0].zone = 1;
    s.rooms.push({ kind: 'hall', zone: 1, body: 0, outline: rect(10, 0, 6, 8), area: 40 });
    const bed = { ...fixture('bed', 1, 1, 2, 1), pinned: true };
    const neighbour = fixture('bench', 11, 3);
    const old = fixture('altar', 4, 4);
    s.furniture = [old, bed, neighbour];
    expect(inRoom(s, 0, neighbour)).toBe(false);
    expect(inRoom(s, 1, neighbour)).toBe(true);
    expect(furnishRoom(s, 0, 42)).toEqual([]);
    expect(s.furniture).not.toContain(old);
    expect(s.furniture).toContain(neighbour);
    expect(s.furniture).toContain(bed);
    expect(s.furniture.filter(f => f.kind === 'bed')).toHaveLength(1);
    const first = structuredClone(s);
    furnishRoom(s, 0, 42);
    expect(s).toEqual(first);
    furnishRoom(s, 0, 43);
    expect(s.furniture).not.toEqual(first.furniture);
    expect(s.furniture).toContain(neighbour);
    expect(s.furniture).toContain(bed);
  });

  it('places the functional furniture first and recognises an existing hearth', () => {
    const library = storey('parlour', 'library');
    expect(furnishRoom(library, 0, 2)).toEqual([]);
    expect(library.furniture?.slice(0, 2).map(f => f.kind)).toEqual(['shelf', 'desk']);
    const kitchen = storey('kitchen');
    kitchen.hearths.push({ outline: rect(1, 1, 1, 1) });
    expect(furnishRoom(kitchen, 0, 2)).toEqual([]);
    expect(kitchen.furniture?.[0].kind).toBe('table');
    expect(kitchen.furniture?.some(f => f.kind === 'fire')).toBe(false);
  });

  it('leaves room for circulation in a concave room with stairs and freestanding partitions', () => {
    const s = storey('dormitory');
    s.rooms[0].outline = [p(0, 0), p(10, 0), p(10, 8), p(8, 8), p(8, 5), p(7.7, 5), p(7.7, 8), p(0, 8)].reverse();
    s.doors.push({ at: p(5, 8), along: p(1, 0), width: 1, rooms: [0, null], front: false });
    s.looseWalls = [{ a: p(1, 2), b: p(1, 5) }];
    s.stairs.push({ outline: rect(2, 2, 1, 3), foot: p(2.5, 1.6), head: p(2.5, 5.4) });
    expect(canPlace(s, 0, fixture('table', 6, 6, 3, 0.7))).toBe(false);
    expect(canPlace(s, 0, fixture('stool', 0.7, 4))).toBe(false);
    expect(canPlace(s, 0, fixture('stool', 2, 3))).toBe(false);
    expect(canPlace(s, 0, fixture('stool', 2.2, 5.2))).toBe(false);
    expect(furnishRoom(s, 0, 3)).toEqual([]);
    expect(s.furniture?.[0].kind).toBe('bed');
    for (const item of s.furniture!) {
      expect(canPlace(s, 0, item, item)).toBe(true);
      expect(item.outline.every(pt => pt.x < 4.6) || item.outline.every(pt => pt.x > 5.4)).toBe(true);
    }
  });

  it('checks wall thickness, door swings, high fittings at windows and rotated footprints by identity', () => {
    const s = storey('parlour', 'office');
    const desk = fixture('desk', 2, 2, 2, 0.8);
    s.furniture = [desk, fixture('shelf', 3.8, 3)];
    expect(canPlace(s, 0, fixture('bench', 0.1, 3))).toBe(false);
    expect(canPlace(s, 0, fixture('bench', 4.2, 0.6))).toBe(false);
    expect(canPlace(s, 0, fixture('shelf', 1.8, 7))).toBe(false);
    expect(canPlace(s, 0, fixture('desk', 1.8, 7))).toBe(true);
    expect(canPlace(s, 0, desk, structuredClone(desk))).toBe(false);
    expect(canPlace(s, 0, { ...desk, outline: rect(2.6, 1.4, 0.8, 2) }, desk)).toBe(true);
    const rotated = { ...desk, outline: [p(3, 1.5), p(4.5, 3), p(4, 3.5), p(2.5, 2)] };
    expect(canPlace(s, 0, rotated, desk)).toBe(false);
  });

  it('reports unmet needs in a tiny room and caps the draw in a very large one', () => {
    const s = storey('chamber');
    s.rooms[0].outline = rect(0, 0, 1.2, 1.2);
    s.rooms[0].area = 0.36;
    expect(furnishRoom(s, 0, 1).join(' ')).toContain('lit');
    expect(s.furniture ?? []).toHaveLength(0);
    s.rooms[0].outline = rect(0, 0, 300, 200);
    s.rooms[0].area = 59000;
    expect(furnishRoom(s, 0, 1)).toEqual([]);
    expect(s.furniture!.length).toBeLessThanOrEqual(16);
  });
});
