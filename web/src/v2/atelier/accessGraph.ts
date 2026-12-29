/** Functional access is stricter than mere connectivity. A room can be a
 * destination without being a valid shortcut to another part of the building. */
import { dist, dot, norm, perp, polygonContains, sub } from '../../gen/core/geom';
import type { PlanRoom, PlanStorey } from '../interiors/contract';
import { sameFlight } from './planStairs';

export function circulationRoom(room: PlanRoom): boolean {
  return ['passage', 'landing', 'gallery', 'gateway', 'porch', 'court'].includes(room.kind);
}

export interface AccessNode {
  room: PlanRoom;
  level: number;
  index: number;
  edges: Set<AccessNode>;
  stairs: boolean;
  /** Any physical route, including through private rooms and service doors. */
  reachable: boolean;
  depth: number;
  parent?: AccessNode;
}

// One zone can include several distant polygons. Like the wall renderer,
// collapse only an actual open seam, never a shared corner or a courtyard.
export function openSeam(a: PlanRoom, b: PlanRoom) {
  return a.outline.some((p, i) => {
    const end = a.outline[(i + 1) % a.outline.length];
    const axis = norm(sub(end, p)),
      normal = perp(axis);
    return b.outline.some((q, j) => {
      const r = b.outline[(j + 1) % b.outline.length];
      const x = sub(q, p),
        y = sub(r, p);
      if (Math.max(Math.abs(dot(normal, x)), Math.abs(dot(normal, y))) > 0.06) return false;
      const from = dot(axis, x),
        to = dot(axis, y);
      return Math.min(dist(p, end), Math.max(from, to)) - Math.max(0, Math.min(from, to)) >= 0.6;
    });
  });
}

export function accessGraph(storeys: PlanStorey[], ground = 0) {
  const floors = storeys.map((s, level) => s.rooms.map((room, index): AccessNode => ({ room, index, level, edges: new Set(), stairs: false, reachable: false, depth: Infinity })));
  const join = (a: AccessNode, b: AccessNode) => {
    a.edges.add(b);
    b.edges.add(a);
  };
  const roots: AccessNode[] = [];
  const physical = new Set<AccessNode>();
  for (const [level, s] of storeys.entries()) {
    const nodes = floors[level];
    for (const {
      rooms: [a, b],
      front,
    } of s.doors) {
      if (b !== null) join(nodes[a], nodes[b]);
      else if (level === ground) {
        physical.add(nodes[a]);
        if (front) roots.push(nodes[a]);
      }
    }
    for (const a of nodes) {
      if (a.room.zone === undefined) continue;
      for (const b of nodes.slice(0, a.index)) if (a.room.zone === b.room.zone && openSeam(a.room, b.room)) join(a, b);
    }
    if (!level) continue;
    for (const f of s.stairs) {
      if (!storeys[level - 1].stairs.some(g => sameFlight(f, g))) continue;
      const low = floors[level - 1].find(n => polygonContains(n.room.outline, f.foot));
      const high = nodes.find(n => polygonContains(n.room.outline, f.head));
      if (!low || !high) continue;
      low.stairs = high.stairs = true;
      join(low, high);
    }
  }
  for (const node of physical) {
    node.reachable = true;
    for (const next of node.edges) physical.add(next);
  }
  // A service exit cannot make an isolated corridor look connected.
  const queue = [...roots];
  for (const root of roots) root.depth = 0;
  for (const node of queue) {
    if (!circulationRoom(node.room)) continue;
    for (const next of node.edges)
      if (!Number.isFinite(next.depth)) {
        next.parent = node;
        next.depth = node.depth + 1;
        queue.push(next);
      }
  }
  return floors;
}

/** A service annex may hang off its own workplace, never link two corridors. */
export function accessIssues(nodes: AccessNode[]) {
  const disconnected = nodes.filter(n => circulationRoom(n.room) && !Number.isFinite(n.depth));
  const indirect = nodes.filter(n => {
    if (Number.isFinite(n.depth) || circulationRoom(n.room)) return false;
    const support = ['store', 'buttery', 'closet', 'privy'].includes(n.room.kind);
    return !support || ![...n.edges].some(p => Number.isFinite(p.depth) && ['kitchen', 'workshop', 'parlour', 'hall', 'chamber'].includes(p.room.kind));
  });
  const privateStairs = nodes.filter(n => n.stairs && !circulationRoom(n.room));
  return { disconnected, indirect, privateStairs };
}
