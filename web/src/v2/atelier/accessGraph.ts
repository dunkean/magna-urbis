/** Functional access is stricter than mere connectivity. A room can be a
 * destination without being a valid shortcut to another part of the building. */
import { dist, dot, norm, perp, polygonContains, sub } from '../../gen/core/geom';
import type { InteriorPlan, PlanDoor, PlanRoom, PlanStorey, Point } from '../interiors/contract';
import { outdoorAreas, type Outdoor } from './courts';
import { sameFlight } from './planStairs';
import { openWorkshop, serviceCellar, sleeping, unsuitableNeighbours } from './roomRoles';

export function circulationRoom(room: PlanRoom): boolean {
  return ['passage', 'landing', 'gallery', 'gateway', 'porch', 'court'].includes(room.kind);
}

export interface AccessNode {
  shared?: boolean;
  single?: boolean;
  room: PlanRoom;
  level: number;
  index: number;
  edges: Set<AccessNode>;
  stairs: boolean;
  /** Any physical route, including through private rooms and service doors. */
  reachable: boolean;
  walkBlocked?: boolean;
  incompatible?: boolean;
  cellar?: boolean;
  privateCellar?: boolean;
  depth: number;
  parent?: AccessNode;
  entry?: PlanDoor;
  exits?: Map<number, PlanDoor>;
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

/** For a local repair, start at incoming landings only. Going upstairs and
 * coming back down a second flight is not a ground-floor circulation plan. */
export function accessGraph(storeys: PlanStorey[], ground = 0, local?: { outdoor?: Outdoor; landings?: Point[] }) {
  const floors = storeys.map((s, level) => s.rooms.map((room, index): AccessNode => ({ room, index, level, edges: new Set(), stairs: false, reachable: false, depth: Infinity })));
  const join = (a: AccessNode, b: AccessNode) => {
    a.edges.add(b);
    b.edges.add(a);
  };
  const roots: AccessNode[] = [];
  const physical = new Set<AccessNode>();
  const courts = new Map<number, Set<AccessNode>>();
  const viaCourt = new Map<AccessNode, Set<AccessNode>[]>();
  for (const [level, s] of storeys.entries()) {
    const nodes = floors[level];
    const checked = s.checkedAccess;
    if (checked)
      for (const node of nodes) {
        node.shared = ['hall', 'shop'].includes(node.room.kind) || openWorkshop(node.room);
        node.single = nodes.length === 1;
      }
    if (local?.landings)
      for (const p of local.landings) {
        const start = nodes.find(n => polygonContains(n.room.outline, p));
        if (start) {
          roots.push(start);
          physical.add(start);
        }
      }
    const outdoors = checked && level === ground && (local?.outdoor ?? (s.doors.some(d => d.courtDoor) && outdoorAreas(s)));
    for (const door of s.doors) {
      const {
        rooms: [a, b],
        front,
        courtDoor,
      } = door;
      if (b !== null) {
        join(nodes[a], nodes[b]);
        if (checked && unsuitableNeighbours(nodes[a].room, nodes[b].room)) nodes[a].incompatible = nodes[b].incompatible = true;
      } else if (level === ground) {
        const area = outdoors ? outdoors(door) : 0;
        if (checked && area >= 0 && (front || courtDoor || area > 0)) {
          (nodes[a].exits ??= new Map()).set(area, door);
        }
        if (area === 0) {
          physical.add(nodes[a]);
          if (front || (checked && courtDoor)) {
            roots.push(nodes[a]);
            if (front || !nodes[a].entry) nodes[a].entry = door;
          }
        } else if (area > 0) {
          const group = courts.get(area) ?? new Set();
          courts.set(area, group);
          group.add(nodes[a]);
          const links = viaCourt.get(nodes[a]) ?? [];
          if (!links.includes(group)) links.push(group);
          viaCourt.set(nodes[a], links);
        }
      }
    }
    const zones = new Map<number, AccessNode[]>();
    for (const a of nodes) {
      if (a.room.zone === undefined) continue;
      const peers = zones.get(a.room.zone);
      if (!peers) zones.set(a.room.zone, [a]);
      else {
        for (const b of peers) if (openSeam(a.room, b.room)) join(a, b);
        peers.push(a);
      }
    }
    if (!level) continue;
    for (const f of s.stairs) {
      if (!storeys[level - 1].stairs.some(g => sameFlight(f, g))) continue;
      const low = floors[level - 1].find(n => polygonContains(n.room.outline, f.foot));
      const high = nodes.find(n => polygonContains(n.room.outline, f.head));
      if (!low || !high) continue;
      low.stairs = high.stairs = true;
      // A stair tower is a shared vertical route, including the belfry
      // flights above a nave. Do not treat other tower rooms as passages.
      for (const n of [low, high]) if (n.shared !== undefined && n.room.kind === 'tower') n.shared = true;
      if (level <= ground && high.shared !== undefined) {
        high.cellar = true;
        if (sleeping(high.room)) high.privateCellar = true;
      }
      join(low, high);
    }
  }
  for (const node of physical) {
    node.reachable = true;
    for (const next of node.edges) physical.add(next);
    for (const group of viaCourt.get(node) ?? []) for (const next of group) physical.add(next);
  }
  // A service exit cannot make an isolated corridor look connected.
  const queue = [...roots];
  for (const root of roots) root.depth = 0;
  for (const node of queue) {
    const service = node.cellar && serviceCellar(node.room);
    // The nave and choir may be polygons of the same open floor. It is
    // possible to walk across that seam, not through a locked sacristy.
    const choir = node.shared !== undefined && node.room.kind === 'choir' && node.room.zone !== undefined;
    if (!service && !node.shared && !circulationRoom(node.room) && !choir) continue;
    const visit = (next: AccessNode) => {
      if (choir && (next.level !== node.level || next.room.zone !== node.room.zone || !openSeam(node.room, next.room))) return;
      if (service && next.level >= node.level) return;
      if (next.shared !== undefined && next.level === ground && node.level !== ground) return;
      if (!Number.isFinite(next.depth)) {
        next.parent = node;
        next.depth = node.depth + 1;
        queue.push(next);
      }
    };
    node.edges.forEach(visit);
    for (const group of viaCourt.get(node) ?? []) group.forEach(visit);
  }
  return floors;
}

/** A public toilet is a destination. Only a genuine service dependency
 * (e.g. pantry off kitchen) can use its workplace as the final step. */
export function servicePair(room: PlanRoom, host: PlanRoom) {
  if (room.kind === 'tack') return host.kind === 'stable';
  if (room.kind === 'buttery') return host.kind === 'kitchen';
  if (room.kind === 'parlour' && room.purpose === 'study') return ['chamber', 'host', 'parlour'].includes(host.kind);
  if (room.kind === 'closet') return ['chamber', 'parlour', 'host', 'kitchen'].includes(host.kind);
  return room.kind === 'store' && ['workshop', 'kitchen', 'stable', 'buttery'].includes(host.kind);
}

/** The workplace a service room hangs off. A larder may stand behind the pantry
 * of a kitchen, no further. */
export function serviceHost(n: AccessNode): AccessNode | undefined {
  const hosts = (room: AccessNode) => [...room.edges].filter(h => servicePair(room.room, h.room));
  return hosts(n).find(h => Number.isFinite(h.depth) || (h.room.kind === 'buttery' && hosts(h).some(k => Number.isFinite(k.depth))));
}

/** A service annex may hang off its own workplace, never link two corridors. */
export function accessIssues(nodes: AccessNode[]) {
  const disconnected = nodes.filter(n => circulationRoom(n.room) && !Number.isFinite(n.depth));
  const indirect = nodes.filter(n => {
    if (Number.isFinite(n.depth) || circulationRoom(n.room)) return false;
    if (n.shared !== undefined) return !serviceHost(n);
    const support = ['store', 'buttery', 'closet', 'privy'].includes(n.room.kind);
    return !support || ![...n.edges].some(p => Number.isFinite(p.depth) && ['kitchen', 'workshop', 'parlour', 'hall', 'chamber'].includes(p.room.kind));
  });
  const privateStairs = nodes.filter(n => n.privateCellar || (n.stairs && !n.shared && !circulationRoom(n.room) && !(n.cellar && serviceCellar(n.room)) && !(n.single && n.edges.size === 1)));
  return { disconnected, indirect, privateStairs };
}

export function auditRoutes(plan: InteriorPlan, ground: number) {
  const floors = accessGraph(plan.storeys, ground);
  const nodes = floors.flat();
  const { disconnected, indirect, privateStairs } = accessIssues(nodes);
  const review = new Set([...nodes.filter(n => !n.reachable || n.incompatible), ...disconnected, ...indirect, ...privateStairs]);
  // A pantry has an appropriate terminal leg through its kitchen. Add it
  // for inspection only, never propagate the public BFS through a workplace.
  for (const n of nodes) {
    if (n.shared === undefined || review.has(n) || Number.isFinite(n.depth)) continue;
    n.parent = serviceHost(n);
  }
  return { floors, nodes, review };
}

/** The workshop replaces its display snapshot after each edit. Reuse its
 * route inspection across selections and repaints, never across proposals. */
const displayed = new WeakMap<InteriorPlan, { ground: number; routes: ReturnType<typeof auditRoutes>; blocked: Map<AccessNode, boolean> }>();
export function displayRoutes(plan: InteriorPlan, ground = plan.ground ?? 0, walk?: [number, number][]) {
  let cached = displayed.get(plan);
  if (!cached || cached.ground !== ground) {
    cached = { ground, routes: auditRoutes(plan, ground), blocked: new Map() };
    displayed.set(plan, cached);
  }
  const { routes, blocked } = cached;
  // A repaint keeps the most recent walk. A fresh walk replaces its findings
  // without dropping rooms already flagged by the public route audit.
  if (!walk) return routes;
  for (const [node, alreadyFlagged] of blocked) {
    delete node.walkBlocked;
    if (!alreadyFlagged) routes.review.delete(node);
  }
  blocked.clear();
  for (const [level, index] of walk) {
    const node = routes.floors[level]?.[index];
    if (!node || blocked.has(node)) continue;
    blocked.set(node, routes.review.has(node));
    node.walkBlocked = true;
    routes.review.add(node);
  }
  return routes;
}
