/** A building of the workshop on a lot of the town: its frame along the street, its drawing, its fit inside the lot. */
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { Parcel } from '../../../../rust/bridge/urban';
import type { FreePlotRequest } from '../../../../rust/bridge/urbanFreePlot';
import { massingRoofs, type HouseEditConfig } from '../../../../rust/bridge/urbanHouseEdits';
import { poleOf } from '../../gen/names/pole';
import { readMassing } from '../../render/cityMassing';
import { familyOf, isSite } from '../interiors/families';
import { standaloneFarmstead } from '../standaloneBuildings';
import { buildingTypeOf } from '../urbanEditOptions';
import { catalogueExterior } from './catalogueExterior';
import { area } from './geometry';
import { insidePlot, type Plot } from './plotLimit';
import { projectCity } from './projection';
import type { Design, Point } from './types';
import { projectWorkshopEdit } from './workshopEdit';

export type Source = PlacedBuilding & { programme?: { role?: string; atelierSeed?: number; wealth?: number; landmark?: boolean; state?: string; massing?: unknown } };
export interface Fitted {
  building: PlacedBuilding;
  center: Point;
  angle: number;
}

// Fit in the direction of the actual frontage. A parcel's bounding box
// is only a starting point. The full footprint still has to fit the plot.
export function lotFrame(parcel: Parcel, home: PlacedBuilding) {
  const ring = parcel.shape.outer;
  const [a, b] = parcel.front ?? [ring[0], ring[1]];
  let angle = Math.atan2(b.y - a.y, b.x - a.x);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const u = ring.map(p => p.x * c + p.y * s),
    v = ring.map(p => p.y * c - p.x * s);
  const lo = Math.min(...u),
    hi = Math.max(...u),
    back = Math.min(...v),
    front = Math.max(...v);
  const x = (lo + hi) / 2,
    y = (front + back) / 2;
  const center = { x: x * c - y * s, y: x * s + y * c };
  if ((home.entrance.y - center.y) * c - (home.entrance.x - center.x) * s < 0) angle += Math.PI;
  return { center, angle: (angle * 180) / Math.PI, width: hi - lo, depth: front - back };
}

// Use the very same recipe in the city, the house preview and the free plot.
export async function drawExterior(role: string, culture: string, seed: number, lot: NonNullable<Design['lot']>, variant: string, edit?: Pick<FreePlotRequest, 'overrides'>) {
  const d = await catalogueExterior({ version: 1, name: role, role, culture, seed, lot, levels: [] }, variant, true, id => id);
  const style = edit?.overrides;
  if (!style || !Object.values(style).some(v => v != null)) return d;
  // A local edit must also reach the editable surfaces. The kept city shell
  // otherwise wins over them during projection.
  delete d.city;
  if (style.floors && style.floors > 0 && style.floors <= 40 && d.levels.length) {
    const n = style.floors;
    d.levels = d.levels.slice(0, n);
    while (d.levels.length < n) {
      const next = structuredClone(d.levels.at(-1)!);
      next.id = 'extra-' + d.levels.length;
      next.parts = next.parts.map((part, i) => ({ ...part, id: next.id + '-' + i }));
      d.levels.push(next);
    }
  }
  for (const level of d.levels) {
    if (style.infill) level.wallMaterial = style.infill;
    for (const part of level.parts) {
      if (style.cladding) part.coverMaterial = style.cladding;
      if (style.roof && massingRoofs[style.roof]) part.roof = massingRoofs[style.roof] as typeof part.roof;
      if (style.roof_pitch_deg != null) part.pitch = style.roof_pitch_deg;
    }
  }
  return d;
}

// The native feasibility pass can mark a service as open land even
// though siteVisualScene already shows a fully roofed preview on it.
// Classify only that visual copy. The allocation, terrain deficit and
// population remain the native generator's, including on the next run.
export function visualUse(b: Source): PlacedBuilding['function'] | undefined {
  if (b.function !== 'open_space') return b.function;
  const role = b.programme?.role;
  if (!role || isSite(familyOf(role)) || b.domestic_units || !b.diagnostics?.includes('silhouette:preview')) return;
  const mass = readMassing(b.programme, b.footprint);
  if (!mass?.some(p => p.eave_m >= 2 && p.cover !== 'ruin' && !p.yardFrame)) return;
  const use = buildingTypeOf(b.culture.culture, role).function;
  if (use === 'workshop' || use === 'warehouse' || use === 'collective') return use;
}

/** A building of the workshop for the lot of `b`: the largest that stands inside it. */
export async function fitLot(b: Source, parcel: Parcel, seed: number, edit?: HouseEditConfig): Promise<Fitted | undefined> {
  const role = b.programme!.role!,
    culture = b.culture.culture;
  const use = visualUse(b);
  if (!use) return;
  const frame = lotFrame(parcel, b);
  const { width, depth } = frame;
  if (!Number.isFinite(width + depth) || Math.min(width, depth) < 5) return;
  const wealth = edit?.wealth ?? b.programme?.wealth ?? 0.5;
  // The secondary centre of a tapering lot takes a full polygon search.
  // Defer it until all three ordinary sizes have failed.
  function* trials() {
    for (const ratio of [0.91, 0.78, 0.65]) yield { ...frame, width: width * ratio, depth: depth * ratio };
    if (b.programme?.landmark || !parcel.front || edit?.seed || familyOf(role) === 'stable') {
      const { p, r } = poleOf(parcel.shape.outer, parcel.shape.holes);
      const angle = (Math.atan2(p.x - b.entrance.x, b.entrance.y - p.y) * 180) / Math.PI;
      for (const factor of [2.05, 1.67, 1.405]) yield { center: p, angle, width: r * factor, depth: r * factor };
    }
    yield { ...frame, width: width * 0.53, depth: depth * 0.53 };
  }
  const minimumArea = b.footprint.reduce((sum, p) => sum + area(p), 0) * 0.32;
  for (const { center, angle, width: w, depth: h } of trials()) {
    const lot = { width: Math.min(190, w), depth: Math.min(190, h), wealth };
    if (Math.min(lot.width, lot.depth) < 4) continue;
    const variant = b.programme?.landmark && Math.max(w, h) < 9 && familyOf(role) === 'watch' ? 'tower.round' : 'auto';
    const d = await drawExterior(role, culture, seed, lot, variant, edit);
    // The native lot already drew the necropolis condition before candidate
    // selection. Never draw again when replacing its exterior.
    const model = projectCity(culture === 'necropolis' ? { ...d, condition: undefined } : d, center);
    // A tower on a triangular lot can fit corner first. Limit the search
    // to small free-standing landmarks, retaining the street-facing side.
    const turns = b.programme?.landmark && Math.max(...model.lot) < 13 ? [0, 15, -15, 30, -30, 45, -45] : [0];
    for (const turn of turns) {
      const site = standaloneFarmstead({ ...model, angle: angle + turn });
      if (!site.parts?.length || site.parts.some(p => p.massing?.length !== 1)) continue;
      const footprint = site.parts.map(part => ({ outer: part.poly, holes: part.holes ?? [] }));
      if (!insidePlot(footprint, parcel.shape)) continue;
      const occupied = footprint.reduce((sum, p) => sum + area(p), 0);
      if (occupied < minimumArea) continue;
      const programme = { ...b.programme, atelierSeed: d.massingSeed ?? d.seed, atelierVariant: d.variant, atelierLot: d.lot, atelierCenter: center, atelierOverrides: edit?.overrides, massing: site.parts.map(p => p.massing![0]) };
      // A sublot depends on the other edits on this plot. Save the exact
      // accepted design and frame so replay never depends on draw order.
      const building = (parcel.shape as Plot).neighbours
        ? projectWorkshopEdit(b, parcel, { source: JSON.stringify(d), center, angle: angle + turn, parcel: b.parcel_id })
        : { ...b, function: use, transform: { ...b.transform, orientation_deg: angle + turn }, footprint, roof_footprint: footprint, entrance: site.entry ?? b.entrance, programme };
      return { building, center, angle: angle + turn };
    }
  }
}
