import type { Polygon, TerrainLayer, Vec2, World } from '../types';
import { bbox, polygonArea, polygonContains } from '../core/geom';
import { GridIndex } from '../geo/spatial';
import { isTerrainToponymKind, type NameEntry, type NameParts, type NamePresentation, type NamingPolicy, type TerrainToponymKind } from './types';
import { generateToponymRecord } from './toponyms';
import { culturalTerrainName, presentName } from './displayNames';
import { featureNameKey, nameHash } from './identity';
import { poleOf } from './pole';

type TerrainSite = { kind: TerrainToponymKind | 'sea'; anchor: Vec2; span?: number };
const terrainSites = new WeakMap<TerrainLayer['height'], { water: Uint8Array; seaLevel: number; mapSize: number; surface: boolean; center: Vec2; reserve: number; sites: TerrainSite[] }>();
const lakeRegions = new WeakMap<Polygon[], { outer: Polygon; holes: Polygon[] }[]>();
const directions = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
] as const;

/** Lake shoreline rings may include dry holes. Name each even-depth water polygon once. */
export function lakeNameRegions(lakes: Polygon[]): { outer: Polygon; holes: Polygon[] }[] {
  const cached = lakeRegions.get(lakes);
  if (cached) return cached;
  const rings = lakes
    .filter(ring => ring.length >= 3)
    .map(outer => ({ outer, holes: [] as Polygon[], area: Math.abs(polygonArea(outer)), bounds: bbox(outer), depth: 0 }))
    .filter(ring => ring.area > 0)
    .sort((a, b) => b.area - a.area);
  for (const [i, ring] of rings.entries()) {
    const { x, y } = ring.outer[0];
    for (let j = i - 1; j >= 0; j--) {
      const parent = rings[j];
      const { minX, minY, maxX, maxY } = parent.bounds;
      if (parent.area <= ring.area || x <= minX || x >= maxX || y <= minY || y >= maxY || !polygonContains(parent.outer, ring.outer[0])) continue;
      ring.depth = parent.depth + 1;
      if (ring.depth % 2) parent.holes.push(ring.outer);
      break;
    }
  }
  const regions = rings.filter(ring => ring.depth % 2 === 0);
  lakeRegions.set(lakes, regions);
  return regions;
}

export function generateTerrainToponyms(world: World, presentation: NamePresentation, policy?: NamingPolicy): NameEntry[] {
  const add = (kind: TerrainSite['kind'] | 'lake', anchor: Vec2, id: string, span?: number): NameEntry => {
    const parts = isTerrainToponymKind(kind) ? terrainToponym(world, kind, id, anchor, policy) : waterToponym(world, kind, id, policy);
    const rank = kind === 'sea' ? 1 : kind === 'lake' ? 2 : kind === 'island' ? 3 : 4;
    return { id, entityKey: id, kind, anchor, span, rank, parts, canonicalText: parts.cultural, text: presentName(parts, presentation), generated: true };
  };
  const { terrain, mapSize } = world;
  const surface = world.options.biome !== 'underdark';
  const center = world.site?.center ?? { x: mapSize / 2, y: mapSize / 2 };
  const reserve = 1.1 * (world.site?.reserveRadius ?? 300);
  const cached = terrainSites.get(terrain.height);
  const reusable = cached && cached.water === terrain.water && cached.seaLevel === terrain.seaLevel && cached.mapSize === mapSize && cached.surface === surface && cached.center.x === center.x && cached.center.y === center.y && cached.reserve === reserve;
  const sites = reusable ? cached.sites : terrainNameSites(terrain, mapSize, surface, center, reserve);
  if (!reusable) terrainSites.set(terrain.height, { water: terrain.water, seaLevel: terrain.seaLevel, mapSize, surface, center: { ...center }, reserve, sites });
  const names = sites.map(({ kind, anchor, span }) => add(kind, anchor, `${kind}:${nameHash(`${anchor.x},${anchor.y}`)}`, span));
  for (const { outer, holes } of lakeNameRegions(world.terrain.lakes)) {
    const pole = poleOf(outer, holes);
    const id = featureNameKey(outer, 'lake', outer.map(p => `${p.x},${p.y}`).join(';'));
    names.push(add('lake', pole.p, id, pole.r * 2.6));
  }
  return names;
}

function waterToponym(world: World, kind: 'lake' | 'sea', key: string, policy?: NamingPolicy): NameParts {
  const { proper, cultural, opaque, profile, sourceMode, diagnostic } = generateToponymRecord({ seed: world.seed, key, kind, culture: world.options.culture, language: policy?.profile ?? world.options.language, source: policy?.source ?? world.options.nameSource });
  return { kind, proper, cultural, opaque, profile, sourceMode, diagnostic };
}

export function terrainToponym(world: World, kind: TerrainToponymKind, key: string, anchor: Vec2, policy?: NamingPolicy): NameParts {
  let distance = Infinity;
  let nearest: NonNullable<World['settlements']>[number] | undefined;
  for (const place of world.settlements ?? []) {
    const center = place.core ?? place.center;
    const d = (anchor.x - center.x) ** 2 + (anchor.y - center.y) ** 2;
    if (d < distance || (d === distance && nearest && place.key < nearest.key)) {
      nearest = place;
      distance = d;
    }
  }
  const record = generateToponymRecord({
    seed: world.seed,
    key,
    kind: 'place',
    culture: nearest?.culture ?? world.options.culture,
    language: policy?.profile && policy.profile !== 'auto' ? policy.profile : (nearest?.options?.language ?? world.options.language),
    source: policy?.source ?? nearest?.options?.nameSource ?? world.options.nameSource,
  });
  const parts: NameParts = { kind, proper: record.proper, cultural: record.proper, opaque: false, profile: record.profile, sourceMode: record.sourceMode, diagnostic: record.diagnostic };
  parts.cultural = culturalTerrainName(parts);
  return parts;
}
function tooClose(index: GridIndex<Vec2>, anchor: Vec2): boolean {
  const r = index.cell;
  return index.queryPt(anchor, r).some(p => (p.x - anchor.x) ** 2 + (p.y - anchor.y) ** 2 < r * r);
}

/** Work in cells so small maps and coarser terrain use the same neighbourhood tests. */
function terrainNameSites(terrain: TerrainLayer, mapSize: number, surface: boolean, center: Vec2, reserve: number): TerrainSite[] {
  const { height, water } = terrain;
  const { w, h, cell } = height;
  const point = (x: number, y: number): Vec2 => ({ x: (x + 0.5) * cell, y: (y + 0.5) * cell });
  const features: TerrainSite[] = [];

  if (surface) {
    const radius = Math.max(2, Math.min(12, Math.round(Math.max(160, mapSize * 0.012) / cell)));
    // Scale prominence with map width so minor relief does not crowd the map with summits.
    const minRise = Math.max(10, mapSize * 0.0025);
    const margin = mapSize * 0.06;
    const peaks: { anchor: Vec2; prominence: number }[] = [];
    for (let y = radius; y < h - radius; y++)
      for (let x = radius; x < w - radius; x++) {
        const i = y * w + x;
        if (water[i] !== 0) continue;
        const summit = height.data[i];
        let localMax = true;
        let risesOnLand = false;
        for (const [dx, dy] of directions) {
          const j = i + dy * w + dx;
          if (water[j] !== 0) continue;
          const neighbour = height.data[j];
          risesOnLand ||= neighbour < summit;
          if (neighbour > summit || (neighbour === summit && j < i)) {
            localMax = false;
            break;
          }
        }
        if (!localMax || !risesOnLand) continue;
        const anchor = point(x, y);
        if (anchor.x < margin || anchor.y < margin || anchor.x > mapSize - margin || anchor.y > mapSize - margin || (anchor.x - center.x) ** 2 + (anchor.y - center.y) ** 2 < reserve ** 2) continue;
        // The highest low point on the eight sampled rays approximates the escape saddle.
        let saddle = -Infinity;
        for (const [dx, dy] of directions) {
          let low = summit;
          for (let step = 1; step <= radius; step++) {
            const j = i + (dy * w + dx) * step;
            const elevation = water[j] === 1 ? terrain.seaLevel : height.data[j];
            low = Math.min(low, elevation);
            if (elevation > summit) break;
          }
          saddle = Math.max(saddle, low);
        }
        if (summit - saddle >= minRise) peaks.push({ anchor, prominence: summit - saddle });
      }
    peaks.sort((a, b) => b.prominence - a.prominence);
    const chosen = new GridIndex<Vec2>(Math.max(radius * cell, mapSize * 0.025));
    for (const { anchor } of peaks) {
      if (tooClose(chosen, anchor)) continue;
      chosen.insertSeg(anchor, anchor, anchor);
      features.push({ kind: 'peak', anchor });
    }
  }

  if (!water.includes(1)) return features;
  const component = new Uint32Array(w * h);
  const cells = new Int32Array(w * h);
  // Name seas spanning at least 0.25% of the map area and at least four cells.
  const minSeaCells = Math.max(4, 0.0025 * (mapSize / cell) ** 2);
  // Sea follows Rust's eight neighbours. Land stays cardinal and includes freshwater,
  // so a river through an island does not split it in two.
  for (let start = 0; start < component.length; start++) {
    if (component[start]) continue;
    const sea = water[start] === 1;
    let tail = 0;
    const visit = (i: number): void => {
      if (!component[i] && (water[i] === 1) === sea) {
        component[i] = start + 1;
        cells[tail++] = i;
      }
    };
    visit(start);
    let sx = 0,
      sy = 0,
      edge = false,
      dry = 0;
    for (let head = 0; head < tail; head++) {
      const i = cells[head],
        x = i % w,
        y = Math.floor(i / w);
      sx += x;
      sy += y;
      if (water[i] === 0) dry++;
      edge ||= x === 0 || x === w - 1 || y === 0 || y === h - 1;
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
      if (sea) {
        if (y > 0 && x > 0) visit(i - w - 1);
        if (y > 0 && x < w - 1) visit(i - w + 1);
        if (y < h - 1 && x > 0) visit(i + w - 1);
        if (y < h - 1 && x < w - 1) visit(i + w + 1);
      }
    }
    if (sea && tail < minSeaCells) continue;
    if (!sea && (!surface || edge || dry < Math.max(4, ((mapSize * 0.006) / cell) ** 2))) continue;
    const mx = sx / tail,
      my = sy / tail;
    let best = Infinity,
      anchor = point(mx, my);
    for (let k = 0; k < tail; k++) {
      const i = cells[k];
      if (!sea && water[i] !== 0) continue;
      const x = i % w,
        y = Math.floor(i / w),
        d = (x - mx) ** 2 + (y - my) ** 2;
      if (d < best) {
        best = d;
        anchor = point(x, y);
      }
    }
    features.push({ kind: sea ? 'sea' : 'island', anchor, span: Math.sqrt(sea ? tail : dry) * cell * 0.8 });
  }
  if (!surface) return features;

  // A cove has a dry back and opposing shores near its head, widening into an open sea mouth.
  const wetAt = (x: number, y: number): number | undefined => (x >= 0 && x < w && y >= 0 && y < h ? water[y * w + x] : undefined);
  const base = Math.max(2, Math.round(Math.min(w, h) * 0.012));
  const widths = [base, 2 * base, 4 * base];
  const coves: { anchor: Vec2; span: number }[] = [];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      if (water[y * w + x] !== 1) continue;
      for (const [dx, dy] of directions) {
        const back = (y - dy) * w + x - dx;
        if (water[back] !== 0) continue;
        for (const r of widths) {
          const sample = (forward: number, across = 0): number | undefined => wetAt(x + dx * forward - dy * across, y + dy * forward + dx * across);
          const inner = Math.floor(r / 2);
          if (sample(inner) !== 1 || sample(inner, -r) !== 0 || sample(inner, r) !== 0 || sample(r) !== 1) continue;
          const head = (y + dy * inner) * w + x + dx * inner;
          const across = (dx * w - dy) * r;
          if (component[head - across] !== component[back] || component[head + across] !== component[back]) continue;
          if (sample(2 * r) !== 1 || sample(2 * r, -r) !== 1 || sample(2 * r, r) !== 1) continue;
          let open = true;
          for (let step = 1; step < 2 * r && open; step++) open = sample(step) === 1;
          if (!open) continue;
          coves.push({ anchor: point(x + dx * inner, y + dy * inner), span: 2 * r * cell });
          break;
        }
      }
    }
  coves.sort((a, b) => b.span - a.span);
  const chosen = new GridIndex<Vec2>(Math.max(mapSize * 0.06, 8 * base * cell));
  let count = 0;
  for (const { anchor, span } of coves) {
    if (tooClose(chosen, anchor)) continue;
    chosen.insertSeg(anchor, anchor, anchor);
    features.push({ kind: 'cove', anchor, span });
    if (++count === 12) break;
  }
  return features;
}
