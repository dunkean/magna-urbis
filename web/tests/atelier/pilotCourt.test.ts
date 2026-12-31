import { describe, expect, it } from 'vitest';
import { outdoorAreas } from '../../src/v2/atelier/pilotCourt';
import { entranceFacet } from '../../src/v2/atelier/massing';
import { moveBlockedEntries } from '../../src/v2/atelier/pilotInterfaces';
import type { PlanDoor, PlanRoom, PlanStorey } from '../../src/v2/interiors/contract';

function room(x: number, y: number, right: number, bottom: number): PlanRoom {
  return {
    body: 0,
    kind: 'hall',
    area: (right - x) * (bottom - y),
    outline: [
      { x, y },
      { x: right, y },
      { x: right, y: bottom },
      { x, y: bottom },
    ],
  };
}

const front: PlanDoor = { at: { x: 3, y: 2 }, along: { x: 1, y: 0 }, rooms: [0, null], width: 1, front: true };
const candidate: PlanDoor = { at: { x: 9, y: 2 }, along: { x: -1, y: 0 }, rooms: [0, null], width: 1, front: false };

function courtReachability(s: PlanStorey, entry: PlanDoor) {
  const area = outdoorAreas(s);
  const a = area(entry);
  return (candidate: PlanDoor) => a >= 0 && area(candidate) === a;
}

// Two doors in the north range look into the same enclosed court before edits.
function court(...edits: PlanRoom[]): PlanStorey {
  return { rooms: [room(0, 0, 12, 2), room(0, 2, 2, 8), room(10, 2, 12, 8), room(0, 8, 12, 10), ...edits], doors: [front], windows: [], stairs: [], hearths: [] };
}

describe('pilot court access', () => {
  it('reserves one door-sized chord away from the long side of a nearby hall', () => {
    const ring = Array.from({ length: 16 }, (_, i) => ({ x: 1.15 * Math.cos((i * Math.PI) / 8), y: 1.15 * Math.sin((i * Math.PI) / 8) }));
    const hall = { outer: room(-12, 1.3, 12, 5).outline, holes: [] };
    const cut = entranceFacet(ring, [hall]);
    const edges = cut.filter((p, i) => {
      const q = cut[(i + 1) % cut.length];
      return Math.hypot(q.x - p.x, q.y - p.y) >= 1.15;
    });
    expect(edges).toHaveLength(1);
    expect(edges[0].y).toBeLessThan(0);
    const full = ring.map(p => ({ x: p.x * 4, y: p.y * 4 }));
    expect(entranceFacet(full, [])).toBe(full);
  });

  it('moves a blocked yard door within its room and leaves the public entrance intact', () => {
    const street = { ...front, at: { x: 3, y: 0 } };
    const side: PlanDoor = { ...front, rooms: [1, null], front: false, pilotCourt: true, at: { x: 3, y: 2.3 } };
    const s: PlanStorey = { ...court(), rooms: [room(0, 0, 6, 2), room(0, 2.3, 6, 6)], doors: [street, side], wall: 0.2 };
    expect(outdoorAreas(s)(side)).toBe(-1);
    expect(moveBlockedEntries(s)).toBe(true);
    expect(s.doors[0]).toBe(street);
    expect(s.doors[1]).toMatchObject({ rooms: [1, null], front: false, pilotCourt: true });
    expect(outdoorAreas(s)(s.doors[1])).toBe(0);
  });

  it('joins nominally identical Rust edges despite floating point drift', () => {
    const s = court();
    s.rooms.pop();
    s.rooms[1].outline[0].y += 1e-15;
    s.rooms[1].outline[1].y += 1e-15;
    expect(outdoorAreas(s)(candidate)).toBe(0);
  });

  it('accepts a proposed door around a 90 cm detour and excludes the street', () => {
    const s = court(room(5, 2, 7, 7.1));
    const reachable = courtReachability(s, front);
    expect(reachable(front)).toBe(true);
    expect(reachable(candidate)).toBe(true);
    expect(reachable({ ...candidate, at: { x: 9, y: 0 } })).toBe(false);
    expect(s.doors).toEqual([front]);
  });

  it.each([0, 0.2, 0.6])('blocks a court split by a wing leaving %s m', gap => {
    const s = court(room(5, 2, 7, 8 - gap));
    const installed: PlanDoor = { ...candidate, pilotCourt: true };
    s.doors.push(installed);
    const reachable = courtReachability(s, front);
    expect(reachable(front)).toBe(true);
    expect(reachable(installed)).toBe(false);
  });

  it.each([0, 0.4])('does not squeeze diagonally between corners offset by %s m on each axis', gap => {
    const s = court(room(4, 2, 6, 5), room(6 + gap, 5 + gap, 8, 8));
    const reachable = courtReachability(s, front);
    expect(reachable(front)).toBe(true);
    expect(reachable(candidate)).toBe(false);
  });

  it('allows a route around the outside of an open court', () => {
    const s = court();
    s.rooms.pop();
    const street = { ...front, at: { x: 3, y: 0 } };
    expect(courtReachability(s, street)(candidate)).toBe(true);
  });

  it('rejects covered thresholds and internal doors', () => {
    const s = court(room(8, 2, 10, 4));
    expect(courtReachability(s, front)(candidate)).toBe(false);
    expect(courtReachability(s, candidate)(front)).toBe(false);
    expect(courtReachability(court(), front)({ ...candidate, rooms: [0, 1] })).toBe(false);
  });
});
