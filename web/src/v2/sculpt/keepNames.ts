/**
 * Names across a change of the relief. A river, a lake or a sea is named after its own geometry, so a new shore would
 * rename them all: each one found again near its old place takes back the name, and the author's edits of it.
 */
import type { NameEntry } from '../../gen/names/types';
import type { Polygon, Polyline, Vec2, World } from '../../gen/types';
import type { V2Settings } from '../contracts';
import { featureNameKey } from '../../gen/names/identity';
import { generateTerrainToponyms, lakeNameRegions } from '../../gen/names/terrainFeatures';
import { bbox } from '../zoneLayers';

/** Points compared along a river. */
const SAMPLES = 12;
const ringKey = (ring: readonly Vec2[]): string => ring.map(p => `${p.x},${p.y}`).join(';');
const gap = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
const centre = (ring: Polygon): Vec2 => {
  const [x0, y0, x1, y1] = bbox(ring);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
};

function along(path: Polyline): Vec2[] {
  return Array.from({ length: SAMPLES }, (_, k) => path[Math.round((k * (path.length - 1)) / (SAMPLES - 1))]);
}

/** Pairs of the best scores first, each side used once. */
function pair<A, B>(now: readonly A[], old: readonly B[], score: (a: A, b: B) => number | undefined): [A, B][] {
  const scored: { a: A; b: B; s: number }[] = [];
  for (const a of now)
    for (const b of old) {
      const s = score(a, b);
      if (s !== undefined) scored.push({ a, b, s });
    }
  scored.sort((p, q) => p.s - q.s);
  const taken = new Set<unknown>(),
    out: [A, B][] = [];
  for (const { a, b } of scored) {
    if (taken.has(a) || taken.has(b)) continue;
    taken.add(a).add(b);
    out.push([a, b]);
  }
  return out;
}

/** Gives the water and summits of `after` the names they had in `before`. `after.terrain` must be fresh: its rivers and
 * lakes receive their keys. Returns the world with its name bank, and the naming settings with the author's edits. */
export function keepNames(before: World, after: World, settings: V2Settings): { world: World; naming: V2Settings['naming'] } {
  const names = before.names;
  if (!names) return { world: after, naming: settings.naming };
  const near = Math.max(4 * after.terrain.height.cell, after.mapSize * 0.01);

  const oldRivers = before.terrain.rivers.filter(river => river.path.length > 1).map(river => ({ key: featureNameKey(river, 'river', ringKey(river.path)), path: river.path, box: bbox(river.path) }));
  const rivers = after.terrain.rivers.filter(river => river.path.length > 1);
  for (const [river, old] of pair(rivers, oldRivers, (river, old) => {
    const points = along(river.path).filter(p => p.x > old.box[0] - near && p.y > old.box[1] - near && p.x < old.box[2] + near && p.y < old.box[3] + near);
    if (points.length < SAMPLES / 2) return undefined;
    const close = points.filter(p => old.path.some(q => gap(p, q) < near)).length;
    return close < SAMPLES / 2 ? undefined : -close;
  }))
    (river as { nameKey?: string }).nameKey = old.key;

  const oldLakes = lakeNameRegions(before.terrain.lakes).map(lake => ({ key: featureNameKey(lake.outer, 'lake', ringKey(lake.outer)), at: centre(lake.outer) }));
  for (const [lake, old] of pair(lakeNameRegions(after.terrain.lakes), oldLakes, (lake, old) => {
    const [x0, y0, x1, y1] = bbox(lake.outer),
      far = gap(centre(lake.outer), old.at);
    return far < Math.max(near, (x1 - x0 + y1 - y0) / 4) ? far : undefined;
  }))
    (lake.outer as { nameKey?: string }).nameKey = old.key;

  // Seas, islands, coves and summits are keyed by their anchor, which moves with the shore.
  const bank = { ...names.bank },
    moved = new Map<string, string>(),
    sites = generateTerrainToponyms(after, names.presentation ?? {}).filter(entry => entry.kind !== 'lake'),
    kinds = new Set<string>(sites.map(entry => entry.kind)),
    current = new Set(sites.map(entry => entry.id)),
    gone = names.entries.filter(entry => kinds.has(entry.kind) && !current.has(entry.id)),
    known = new Set(names.entries.map(entry => entry.id));
  for (const [entry, old] of pair<NameEntry, NameEntry>(
    sites.filter(entry => !known.has(entry.id)),
    gone,
    (entry, old) => {
      const far = gap(entry.anchor, old.anchor);
      return entry.kind === old.kind && (entry.kind === 'sea' || far < 4 * near) ? far : undefined;
    },
  )) {
    moved.set(old.id, entry.id);
    if (bank[old.id]) bank[entry.id] = bank[old.id];
  }
  const carry = <T>(edits: Record<string, T> | undefined): Record<string, T> | undefined => edits && Object.fromEntries(Object.entries(edits).map(([id, edit]) => [moved.get(id) ?? id, edit]));
  const naming = settings.naming && { ...settings.naming, labels: carry(settings.naming.labels), features: carry(settings.naming.features) };
  return { world: { ...after, names: { ...names, bank } }, naming };
}
