/** Activity sites (Rust `settlements/activities.rs`, catalogue P3) as a native building
 * scene: each building's massing (`urban/massing.rs`, its archetype look) becomes roof
 * faces, so the V2 city map draws mills, quarries and huts with the town-house renderer.
 * Display only: nothing is generated here. */
import type { World } from '../gen/types';
import type { ActivitySite } from '../../../rust/bridge/settlements';
import type { PlacedBuilding, PlacementBatch, PlacementRequest } from '../../../rust/bridge/urbanArchitecture';
import type { HouseMaterial, MaterialPattern, Point, Surface, Vertex3 } from '../../../rust/bridge/housesContract';
import type { ActivityGround } from '../render/city/model/contract';
import { roadSurface } from '../render/roadSurface';
import { buildingRoof, readMassing } from '../render/cityMassing';
import type { SiteBuilding } from '../render/siteArchitecture';
import type { V2Settings } from './contracts';
import { nativeCityRecords } from './nativeProducts';

const PATTERN: Record<string, MaterialPattern> = {
  tile: 'tile',
  slate: 'stone',
  stone: 'stone',
  thatch: 'thatch',
  reed: 'thatch',
  shingle: 'wood',
  wood: 'wood',
  bark: 'wood',
  plank: 'wood',
  earth: 'earth',
  turf: 'earth',
  clay: 'earth',
  mud: 'earth',
  plaster: 'plain',
  felt: 'fabric',
  hide: 'fabric',
  snow: 'snow',
};
const material = (cover: string): HouseMaterial => ({ id: `activity:${cover}`, label: cover, roles: ['roof'], pattern: PATTERN[cover] ?? 'plain', origin: 'activity', source_ref: null });

type RegionSites = { placement?: { activities?: ActivitySite[] }; roads?: { nodes?: ActivitySite[]; approaches?: { key: string; points: Point[] }[] } | null };
const siteLists = new WeakMap<object, readonly ActivitySite[]>();
const NONE: readonly ActivitySite[] = [];
/** A remote place whose access line (stair, tunnel, causeway) the road network cut where it meets a road (Rust `RoadOutput::approaches`):
 * the line ends on that road, or goes when the road passes at the door. Same line rule as settlements.ts accessLineOf. */
function cutAccess(site: ActivitySite, cut: ReadonlyMap<string, Point[]>): ActivitySite {
  const points = cut.get(site.id);
  if (!points || site.kind !== 'remote') return site;
  const line = site.installations?.find(g => !g.closed && g.points.length >= 2 && g.points[g.points.length - 1].x === site.access.x && g.points[g.points.length - 1].y === site.access.y);
  if (!line) return site;
  return { ...site, access: points[points.length - 1] ?? site.access, installations: site.installations.flatMap(g => (g !== line ? [g] : points.length >= 2 ? [{ ...g, points }] : [])) };
}
/** Activity sites of the retained regional placement (remote access lines cut by the roads), then the network nodes of its roads. */
export function activitySitesOf(world: World | undefined): readonly ActivitySite[] {
  const region = world?.debug?.v2RustRegion as RegionSites | undefined;
  if (!region) return NONE;
  let list = siteLists.get(region);
  if (!list) {
    const cut = new Map((region.roads?.approaches ?? []).map(a => [a.key, a.points]));
    const placed = region.placement?.activities ?? [];
    siteLists.set(region, (list = [...(cut.size ? placed.map(site => cutAccess(site, cut)) : placed), ...(region.roads?.nodes ?? [])]));
  }
  return list;
}

/** Muted ground palette per installation kind (fill, stroke, open-line width in m). */
const GROUND: Record<string, { fill?: string; stroke: string; width: number }> = {
  excavation: { fill: '#857565', stroke: '#5c5045', width: 2 },
  mound: { fill: '#9b9893', stroke: '#76726c', width: 2 },
  water_structure: { fill: '#93a7b3', stroke: '#647d8c', width: 2.5 },
  enclosure: { stroke: '#6d5c42', width: 0.7 },
  industrial_ground: { fill: '#8e6c4d', stroke: '#6a4f37', width: 1.2 },
  landing: { fill: '#a07d55', stroke: '#6f5338', width: 2 },
  open_surface: { fill: '#cbbb8e', stroke: '#a8976a', width: 1 },
  engineered_path: { stroke: '#a69d8c', width: 3 },
  terrace: { fill: '#aaa673', stroke: '#86824f', width: 1 },
  underground_work: { stroke: '#7b6f61', width: 1.5 },
  crossing: { stroke: '#7b5b3b', width: 1.5 },
};
const groundBySite = new WeakMap<readonly ActivitySite[], readonly ActivityGround[]>();
/** Installation ground uses its surveyed rings and metric access widths at every camera. */
export function activityGround(sites: readonly ActivitySite[]): readonly ActivityGround[] {
  const held = groundBySite.get(sites);
  if (held) return held;
  const out: ActivityGround[] = [];
  const strip = (points: readonly Point[], width: number, color: string): void => {
    for (const { ring } of roadSurface([{ path: points, widths: [width], role: 'installation', rank: 0 }])) {
      out.push({ shape: { outer: ring, holes: [] }, fill: color });
    }
  };
  const bars = (points: readonly Point[], step: number, width: number, thickness: number, color: string): void => {
    let next = step / 2;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      const dx = b.x - a.x,
        dy = b.y - a.y,
        length = Math.hypot(dx, dy);
      if (length < 0.001) continue;
      const ux = dx / length,
        uy = dy / length,
        nx = (-uy * width) / 2,
        ny = (ux * width) / 2;
      for (; next < length; next += step) {
        const x = a.x + next * ux,
          y = a.y + next * uy;
        const at = (side: number, along: number): Point => ({ x: x + side * nx + (along * ux * thickness) / 2, y: y + side * ny + (along * uy * thickness) / 2 });
        out.push({ shape: { outer: [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], holes: [] }, fill: color });
      }
      next -= length;
    }
  };
  for (const site of sites)
    for (const g of site.installations ?? []) {
      if (!g || typeof g !== 'object' || g.points.length < 2) continue;
      const style = GROUND[g.kind] ?? GROUND.industrial_ground;
      if (g.closed) {
        if (g.points.length < 3) continue;
        const shape = { outer: g.points, holes: [] };
        out.push({ shape, fill: style.fill, stroke: style.stroke });
        if (g.kind === 'excavation') {
          const x = g.points.reduce((n, p) => n + p.x / g.points.length, 0),
            y = g.points.reduce((n, p) => n + p.y / g.points.length, 0);
          for (const scale of [0.82, 0.66, 0.5]) {
            const outer = g.points.map(p => ({ x: x + (p.x - x) * scale, y: y + (p.y - y) * scale }));
            out.push({ shape: { outer, holes: [] }, stroke: style.stroke });
          }
        }
        continue;
      }
      switch (g.archetype) {
        case 'cliff_stair':
        case 'rock_steps':
          strip(g.points, 2.6, '#705d45');
          strip(g.points, 2.2, '#c2b18e');
          bars(g.points, 1.65, 2.2, 0.16, '#86775c');
          break;
        case 'rope_bridge':
          strip(g.points, 1.65, '#4d3e2e');
          bars(g.points, 0.75, 1.4, 0.58, '#a78c67');
          break;
        case 'rock_tunnel':
          strip(g.points, 2.6, '#51483b');
          bars(g.points, 5, 2.6, 3.2, '#97876e');
          break;
        default:
          strip(g.points, style.width, style.stroke);
      }
    }
  groundBySite.set(sites, out);
  return out;
}

/** Ground height (m) of an installation body (its massing piece carries `ground_m` and `object`), undefined for a yard building. */
function objectGround(b: ActivitySite['buildings'][number]): number | undefined {
  const piece = Array.isArray(b.massing) ? (b.massing[0] as { object?: boolean; ground_m?: number } | undefined) : undefined;
  return piece?.object && typeof piece.ground_m === 'number' ? piece.ground_m : undefined;
}
/** Heaps, kilns and racks share the building renderer, but do not have a house's roof or walls. */
export const activityHouse = (b: ActivitySite['buildings'][number]): boolean => objectGround(b) === undefined;
const scenes = new WeakMap<readonly ActivitySite[], PlacementBatch>();
export function activityScene(world: World | undefined): PlacementBatch | undefined {
  const sites = activitySitesOf(world);
  if (!sites.length) return undefined;
  return massingScene(sites);
}
function massingScene(sites: readonly ActivitySite[]): PlacementBatch {
  const cached = scenes.get(sites);
  if (cached) return cached!;
  const buildings: PlacedBuilding[] = [],
    covers = new Set<string>();
  for (const site of sites)
    site.buildings.forEach((b, k) => {
      const footprint: Surface = [{ outer: b.ring, holes: [] }];
      const massing = readMassing({ massing: b.massing }, footprint);
      if (!massing) return;
      // An installation's body (heap, kiln, rack: Rust `installations::raise`) stands on its own ground.
      const ground = objectGround(b) ?? site.ground;
      const vertices: Vertex3[] = [],
        faces: { vertices: number[]; normal: [number, number, number]; material: string; kind: string }[] = [];
      let top = 0;
      for (const face of buildingRoof(footprint, massing)) {
        const start = vertices.length;
        for (const p of face.points) {
          vertices.push({ x: p.x, y: p.y, z: ground + p.z });
          top = Math.max(top, p.z);
        }
        faces.push({ vertices: face.points.map((_, i) => start + i), normal: face.normal, material: `activity:${face.cover}`, kind: 'roof' });
        covers.add(face.cover);
      }
      const cover = `activity:${massing[0].cover}`,
        eave = massing[0].eave_m,
        id = `${site.id}/${k}`;
      covers.add(massing[0].cover);
      const slots = { frame: cover, infill: cover, coating: cover, cladding: cover, base: cover, roof_frame: cover };
      const [a, c] = [b.ring[0], b.ring[1]];
      buildings.push({
        id,
        parcel_id: site.id,
        function: 'workshop',
        culture: { culture: site.culture, pack: '', mode: 'historical_inspired', borrowing: null },
        recipe_id: `activity:${b.archetype}`,
        variant_id: b.look,
        sitePart: { use: b.archetype, form: b.look, installation: objectGround(b) !== undefined },
        transform: { origin: { x: site.x, y: site.y }, orientation_deg: (Math.atan2(c.y - a.y, c.x - a.x) * 180) / Math.PI },
        ground_z_m: ground,
        footprint,
        roof_footprint: footprint,
        courtyards: [],
        circulation: [],
        entrance: { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 },
        access_id: '',
        volumes: [
          {
            id: `${id}/v`,
            footprint,
            levels: [],
            z_m: ground,
            wall_height_m: eave,
            roof_height_m: Math.max(0, top - eave),
            roof_system: massing[0].roof.toUpperCase(),
            roof_pitch_deg: 0,
            overhang_m: 0,
            materials: slots,
            role: 'main',
            roof_mesh: { vertices, faces },
            foundation: { footprint, z_min_m: ground, z_max_m: ground },
          },
        ],
        useful_area_m2: 0,
        domestic_units: 0,
        structural_features: [],
        simplification: 'recipe_volumes',
        diagnostics: [],
        resolved: null,
        programme: { massing: b.massing, archetype: b.archetype, activity: site.template, parent: site.parent },
      } as unknown as PlacedBuilding);
    });
  const scene: PlacementBatch = { schema_version: '1', generator_version: 'activity-sites-1', materials: [...covers].map(material), buildings, refusals: [], open_spaces: [] };
  scenes.set(sites, scene);
  return scene;
}
