/** The road surface of a place, shared by every road painter (roadStyle.ts, canvas.ts, tileNetworks.ts, cityCanvas.ts):
 * trodden earth and gravel, or asphalt. It is display only: paths, widths and ranks are never touched.
 *
 * The rule, from data:
 * - a culture is paved by its `era` when the engine sends one, else by the table below;
 * - a town street follows the culture of the `streets` facet of its quarter in the town's style sheet (quarter, then
 *   growth zone, then whole place; the heaviest culture of the mix), else the town's culture;
 * - a regional road follows, point by point, the nearest settlement: it changes surface half-way between a paved
 *   town and an unpaved one. Tracks and paths stay earth everywhere.
 * With no paved culture on the map every function answers 'earth' without any work, so nothing changes. */
import { cultureEra } from '../gen/options';
import { contributorCultureBase } from '../gen/contributorCultures';
import { regionalStreetKind } from './roadSurfaces';
import { streetPaving, type StreetPaving } from './city/streetPaving';
import type { Layout, Point } from '../../../rust/bridge/urban';
import type { StyleMix, StyleSheet } from '../../../rust/bridge/urbanConfig';

export type RoadPavement = 'earth' | 'asphalt';

/** Surface by era of a culture: the place's own `era` where it carries one, else the culture's (gen/options cultureEra). */
const ERA_PAVEMENT: Readonly<Record<string, RoadPavement>> = { modern: 'asphalt', contemporary: 'asphalt', futuristic: 'asphalt' };
/** Surface by culture id, until every culture carries an era. The only place to list a paved culture. */
const CULTURE_PAVEMENT: Readonly<Record<string, RoadPavement>> = { 'american-grid': 'asphalt' };

/** Shared with the variant editor. A contributor can override its base's road surface. */
export function culturePavement(culture: string | undefined, era?: string): RoadPavement {
  const base = culture && contributorCultureBase(culture);
  return (culture && CULTURE_PAVEMENT[culture]) || ERA_PAVEMENT[era ?? cultureEra(culture) ?? ''] || (base && CULTURE_PAVEMENT[base]) || 'earth';
}

/** A settlement as the regional roads see it. */
interface PavementSite {
  x: number;
  y: number;
  pavement: RoadPavement;
}
/** The settlements of a map, or undefined when none of them is paved. `key` identifies the set. */
export interface PavementSites {
  key: string;
  sites: readonly PavementSite[];
}
type Place = { center: { x: number; y: number }; culture?: string; era?: string };
export function pavementSites(places: readonly Place[]): PavementSites | undefined {
  const sites = places.map(p => ({ x: p.center.x, y: p.center.y, pavement: culturePavement(p.culture, p.era) }));
  if (!sites.some(s => s.pavement !== 'earth')) return undefined;
  return { key: sites.map(s => `${Math.round(s.x)},${Math.round(s.y)},${s.pavement}`).join(';'), sites };
}
/** Surface of a regional road at one point: that of the nearest settlement. */
function pavementAt(sites: PavementSites | undefined, x: number, y: number): RoadPavement {
  if (!sites) return 'earth';
  let best = Infinity,
    out: RoadPavement = 'earth';
  for (const s of sites.sites) {
    const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
    if (d < best) {
      best = d;
      out = s.pavement;
    }
  }
  return out;
}
/** A path cut where its surface changes. One piece, the path itself, when the map has no paved settlement. */
export function splitByPavement<P extends { x: number; y: number }>(path: readonly P[], sites: PavementSites | undefined): { path: readonly P[]; pavement: RoadPavement }[] {
  if (!sites || path.length < 2) return [{ path, pavement: 'earth' }];
  const out: { path: P[]; pavement: RoadPavement }[] = [];
  let pavement = pavementAt(sites, path[0].x, path[0].y),
    piece: P[] = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const b = path[i],
      next = pavementAt(sites, b.x, b.y);
    if (next !== pavement) {
      // The change lies on this segment: a few bisections place it.
      let lo = 0,
        hi = 1;
      const a = path[i - 1];
      for (let k = 0; k < 7; k++) {
        const t = (lo + hi) / 2;
        if (pavementAt(sites, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t) === pavement) lo = t;
        else hi = t;
      }
      const cut = { ...a, x: a.x + (b.x - a.x) * hi, y: a.y + (b.y - a.y) * hi };
      piece.push(cut);
      out.push({ path: piece, pavement });
      piece = [cut];
      pavement = next;
    }
    piece.push(b);
  }
  out.push({ path: piece, pavement });
  return out;
}

const heaviest = (mix: StyleMix | undefined): string | undefined => {
  let best: string | undefined,
    weight = 0;
  for (const s of mix?.styles ?? [])
    if (s.culture && s.weight > weight) {
      best = s.culture;
      weight = s.weight;
    }
  return best;
};
const inRing = (ring: readonly Point[], x: number, y: number): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a.y > y !== b.y > y && x < a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)) inside = !inside;
  }
  return inside;
};
/** Attach only after generation so a change of finish cannot change the road plan.
 * Reuse the list and each untouched layout for the renderer's identity caches. */
export function withStreetSurface(layouts: Layout[], surface?: RoadPavement): Layout[] {
  if (layouts.every(layout => layout.streetSurface === surface)) return layouts;
  return layouts.map(layout => {
    if (layout.streetSurface === surface) return layout;
    const updated = { ...layout };
    if (surface) updated.streetSurface = surface;
    else delete updated.streetSurface;
    return updated;
  });
}
/** Culture of each street of a town: that of its quarter's `streets` facet, else the town's. Computed once per layout. */
const streetCultures = new WeakMap<Layout, readonly (string | undefined)[]>();
function layoutStreetCultures(layout: Layout): readonly (string | undefined)[] {
  let out = streetCultures.get(layout);
  if (out) return out;
  const facet = (layout.config as { styleSheet?: StyleSheet } | undefined)?.styleSheet?.streets;
  const city = heaviest(facet?.city) ?? layout.culture;
  const quarters = layout.quarters.map((q, i) => heaviest(facet?.quarters?.[String(i)]) ?? heaviest(q.zone ? facet?.zones?.[q.zone] : undefined) ?? city);
  out = quarters.every(c => c === city) ? layout.streets.map(() => city) : layout.streets.map(s => quarterOf(layout, s.path, quarters, city));
  streetCultures.set(layout, out);
  return out;
}
/** Whether a stretch of a regional road runs outside the town: between its quarters it is the main street, laid like one. */
function throughCountry(layout: Layout, s: Layout['streets'][number]): boolean {
  const region = regionalStreetKind(s.role, s.rank);
  if (!region) return false;
  return (
    region === 'track' ||
    quarterOf(
      layout,
      s.path,
      layout.quarters.map(() => true),
      false,
    ) === false
  );
}
/** A street belongs to the quarter that holds its middle. */
function quarterOf<T>(layout: Layout, path: readonly Point[], quarters: readonly T[], city: T): T {
  const a = path[(path.length - 1) >> 1],
    b = path[path.length >> 1];
  if (!a || !b) return city;
  const x = (a.x + b.x) / 2,
    y = (a.y + b.y) / 2,
    q = layout.quarters.findIndex(k => inRing(k.shape.outer, x, y));
  return q < 0 ? city : quarters[q];
}
const streetPavings = new WeakMap<Layout, readonly (StreetPaving | undefined)[]>();
/** What each street of a town is laid with, by street index. A surface chosen by the user for the whole town takes it away. */
export function layoutStreetPavings(layout: Layout | undefined): readonly (StreetPaving | undefined)[] | undefined {
  if (!layout || layout.streetSurface) return undefined;
  let out = streetPavings.get(layout);
  if (!out) {
    const cultures = layoutStreetCultures(layout),
      population = layout.programme?.population;
    streetPavings.set(layout, (out = layout.streets.map((s, i) => (throughCountry(layout, s) ? undefined : streetPaving(cultures[i], s, population)))));
  }
  return out;
}
const streetPavements = new WeakMap<Layout, readonly RoadPavement[] | null>();
/** Surface of each street of a town, by street index; undefined when the town paves nothing. Computed once per layout. */
export function layoutStreetPavements(layout: Layout | undefined): readonly RoadPavement[] | undefined {
  if (!layout) return undefined;
  let out = streetPavements.get(layout);
  if (out !== undefined) return out ?? undefined;
  const era = (layout as { era?: string }).era,
    own = culturePavement(layout.culture, era);
  const facet = (layout.config as { styleSheet?: StyleSheet } | undefined)?.styleSheet?.streets;
  const ofMix = (mix: StyleMix | undefined): RoadPavement | undefined => {
    const c = heaviest(mix);
    return c ? culturePavement(c) : undefined;
  };
  const city = layout.streetSurface ?? ofMix(facet?.city) ?? own;
  const quarters = layout.quarters.map((q, i) => ofMix(facet?.quarters?.[String(i)]) ?? ofMix(q.zone ? facet?.zones?.[q.zone] : undefined) ?? city);
  if (city === 'earth' && quarters.every(p => p === 'earth')) out = null;
  else if (quarters.every(p => p === city)) out = layout.streets.map(() => city);
  else out = layout.streets.map(s => quarterOf(layout, s.path, quarters, city));
  streetPavements.set(layout, out);
  return out ?? undefined;
}
