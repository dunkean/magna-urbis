import type { SettlementRaster } from '../../../rust/bridge/settlements';
import type { Layout, Partition, Point, Quay } from '../../../rust/bridge/urban';
import harbours from '../../../rust/crates/core/src/urban/harbours.json';
import { add, bbox, dist, lerp, norm, perp, scale, sub } from '../gen/core/geom';
import { ribbon } from '../gen/geo/offset';
import { cleanRing, orientPos } from '../gen/geo/poly';
import { GridIndex } from '../gen/geo/spatial';
import { ringContains } from '../render/ringRows';
import { footprintsOverlap } from './buildingPlacement';
import type { RustTownSnapshot } from './rustUrban';

function basePlan(layout: Layout): Layout {
  const structure = layout.structure;
  if (!structure?.quays?.some(q => q.parcelId)) return layout;
  return { ...layout, structure: { ...structure, quays: structure.quays.filter(q => !q.parcelId) } };
}

/** The plan precedes the programme. Keep the engine's original works when editing an existing town. */
export function withoutParcelQuays(snapshot?: RustTownSnapshot): RustTownSnapshot | undefined {
  if (!snapshot?.layouts.some(l => l.structure?.quays?.some(q => q.parcelId))) return snapshot;
  return { ...snapshot, layouts: snapshot.layouts.map(basePlan) };
}

type Bounds = ReturnType<typeof bbox>;
const bounds = new WeakMap<Point[], Bounds>();
function near(area: Bounds, b: Bounds, margin = 30) {
  return b.minX <= area.maxX + margin && b.minY <= area.maxY + margin && b.maxX >= area.minX - margin && b.maxY >= area.minY - margin;
}
/** Same even-odd water groups as the town planner. A coarse river cell can cover both banks. */
function shore(raster: SettlementRaster, area: Bounds) {
  const { width, n, water, waterLevel, height, geometry, rock } = raster;
  const groups =
    geometry?.water
      .map(group =>
        group.filter(ring => {
          let b = bounds.get(ring);
          if (!b) bounds.set(ring, (b = bbox(ring)));
          return near(area, b);
        }),
      )
      .filter(group => group.length) ?? [];
  const cell = (p: Point) => Math.floor((p.y * n) / width) * n + Math.floor((p.x * n) / width);
  const wet = (p: Point): boolean => {
    if (p.x < 0 || p.y < 0 || p.x >= width || p.y >= width || rock?.[cell(p)]) return false;
    if (!geometry?.water.length) return water[cell(p)] > 0 && water[cell(p)] < 4;
    return groups.some(group => {
      let inside = false;
      for (const ring of group) if (ringContains(ring, p.x, p.y)) inside = !inside;
      return inside;
    });
  };
  // Match macroplan/harbour/navigation.rs. A declared port relaxes the river
  // flow requirement, while even a declared port needs room for a quay.
  const { navigation } = harbours;
  const zones: Record<string, { thread: number; minCatchmentKm2?: number }> = navigation.zones;
  const zone = zones[raster.region?.biome ?? ''];
  function deckLevel(p: Point, channel: number, declared: boolean) {
    if (channel < navigation.minWater) return;
    const i = cell(p);
    if (water[i] === 3 && !declared) {
      const bed = Math.max(channel, raster.riverWidth[i] ?? 0);
      if (bed * (zone?.thread ?? 1) < navigation.minWater || (bed / 2.55) ** (1 / 0.405) < (zone?.minCatchmentKm2 ?? navigation.minCatchmentKm2)) return;
    }
    return (water[i] ? waterLevel[i] : height[i]) + 1;
  }
  return { wet, deckLevel };
}

/** Check the actual footprints, including dry ground between the parcel and the water. */
function occupied(layout: Layout, area: Bounds) {
  const grid = new GridIndex<Point[]>(32);
  function reserve(ring: Point[]) {
    const b = bbox(ring);
    if (near(area, b)) grid.insertBox(b.minX, b.minY, b.maxX, b.maxY, ring);
  }
  for (const block of layout.blocks) reserve(block.shape.outer);
  for (const q of layout.structure?.quays ?? []) reserve(q.shape.outer);
  function reservePath(path: Point[], width: number | number[]) {
    if (!near(area, bbox(path), 50)) return;
    for (let i = 1; i < path.length; i++) {
      const segment = [path[i - 1], path[i]];
      if (near(area, bbox(segment), 50) && dist(segment[0], segment[1]) > 0.01) reserve(ribbon(segment, typeof width === 'number' ? width : [width[i - 1] ?? 2, width[i] ?? 2]));
    }
  }
  for (const wall of layout.enclosures ?? []) reservePath(wall.path, wall.curtain_width_m ?? 1);
  for (const street of layout.streets) reservePath(street.path, street.widths);
  function blocked(ring: Point[]) {
    const b = bbox(ring);
    return grid.query(b.minX, b.minY, b.maxX, b.maxY).some(other => footprintsOverlap(ring, other));
  }
  return { reserve, blocked };
}

/** A harbour block can be designated after the native quay streets have been laid out.
 * Serve one usable water-facing edge per occupied harbour lot. Never promote a dry lot
 * just because another part of its quarter happens to be near the sea. */
export function withParcelQuays(source: Layout, partition: Partition | undefined, terrain: () => SettlementRaster): Layout {
  const layout = basePlan(source);
  const { structure, config } = layout;
  const programme = partition?.programme;
  if (!structure || !partition || !programme?.allocations?.length || config?.portType === 'bare' || ['abandoned', 'ruined'].includes(programme.context?.state ?? '')) return layout;
  const demands = new Set((programme.demands ?? []).filter(d => d.site === 'quay').map(d => d.id));
  // areaUse's Harbour on a block sets its default role. Rust remaps split blocks to
  // parcel.block in the retained config. A warehouse chosen on a single lot is not a port.
  const blocks = partition.config?.overrides?.blocks;
  const port = new Set<string>(),
    warehouses = new Set<string>();
  for (const a of programme.allocations) {
    if (a.districtRole === 'port' || demands.has(a.demandId)) port.add(a.parcelId);
    else if (blocks && a.role === 'commerce.warehouse') warehouses.add(a.parcelId);
  }
  if (!port.size && !warehouses.size) return layout;
  const lots = partition.parcels.filter(p => p.id && (port.has(p.id) || (warehouses.has(p.id) && blocks?.[p.block]?.role === 'commerce.warehouse')));
  if (!lots.length) return layout;
  const area = bbox(lots.flatMap(p => p.shape.outer));
  const { wet, deckLevel } = shore(terrain(), area);
  const declared = config?.programme?.navigableAccess ?? programme.context?.navigableAccess ?? false;
  const additions: Quay[] = [];
  let taken: ReturnType<typeof occupied> | undefined;
  for (const parcel of lots) {
    const ring = orientPos(cleanRing(parcel.shape.outer, 0.01, 0.01, 0.001, false));
    const edges = ring
      .map((a, i) => {
        const b = ring[(i + 1) % ring.length];
        return { a, b, length: dist(a, b) };
      })
      .sort((a, b) => b.length - a.length);
    for (const { a, b, length } of edges) {
      if (length < 4.5) break;
      const mid = lerp(a, b, 0.5),
        along = norm(sub(b, a)),
        out = scale(perp(along), -1);
      const at = (u: number, d: number) => add(mid, add(scale(along, u), scale(out, d)));
      const half = Math.min(9, length / 2 - 0.25);
      if ([-half, 0, half].some(u => wet(at(u, -0.5)))) continue;
      // Allow a short bank between the cadastral edge and open water. The quay must reach water across its face.
      let face = 1.5;
      while (face <= 6.5 && ![-half, 0, half].every(u => wet(at(u, face)))) face += 0.5;
      if (face > 6.5) continue;
      // Leave at least two thirds of the clear channel for navigation and the opposite bank.
      let depth = 0;
      while (depth < 18 && [-1, 0, 1].every(u => wet(at(u, face + depth + 0.5)))) depth += 0.5;
      if (depth < 6) continue;
      let channel = depth + 0.5;
      for (let d = face - 0.5; d > 0 && wet(at(0, d)); d -= 0.5) channel += 0.5;
      const deck = deckLevel(at(0, face + depth / 3), channel, declared);
      if (deck === undefined || !Number.isFinite(deck)) continue;
      const strip = (w: number, start: number, end: number) => [at(-w, start), at(-w, end), at(w, end), at(w, start)];
      const quay = strip(half, 0, face),
        jetty = strip(1, face, face + depth / 3);
      taken ??= occupied(layout, area);
      if (taken.blocked(quay) || taken.blocked(jetty)) continue;
      for (const [kind, outer] of [
        ['quay', quay],
        ['jetty', jetty],
      ] as const) {
        taken.reserve(outer);
        additions.push({ kind, shape: { outer, holes: [] }, material: 'timber', deck_z_m: deck, parcelId: parcel.id });
      }
      break;
    }
  }
  return additions.length ? { ...layout, structure: { ...structure, quays: [...(structure.quays ?? []), ...additions] } } : layout;
}
