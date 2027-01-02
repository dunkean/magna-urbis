import type { FreePlotBuilding } from '../../../../rust/bridge/urbanFreePlot';
import type { PlacementBatch, PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import { standaloneVolume, validateStandaloneBuilding, type StandaloneBuilding } from '../standaloneBuildings';
import type { Design, InteriorPlan, Point } from './types';

// A level is an editable approximation of a city volume. It cannot encode
// tree_seed, body_scale, stilt decks, mesh panels or secondary roof features.
// Preserve those separately while the exterior matches, including on disk.
function shell(d: Design) {
  const levels = d.levels.slice(d.basements ?? 0);
  const signature: unknown[] = [d.role, d.culture, levels.map(l => [l.height, l.wallMaterial, l.coverMaterial, l.windows, l.parts.map(p => [p.outer, p.holes, p.roof, p.pitch, p.turn, p.extra, p.windows, p.coverMaterial, p.roofGroup])])];
  if (d.isolated) signature.push(levels.map(l => l.parts.map(p => p.siteBody)));
  return JSON.stringify(signature);
}

export function keptCity(d: Design) {
  return d.city && d.city.shell === shell(d) ? d.city.building : undefined;
}

/** Whether the map draws the building with the street front of its type, or from a plan of its own. */
const ownHome = (b: StandaloneBuilding): boolean => !!b.pieces?.some(({ massing }) => ('front' in massing && massing.front) || massing.volumes?.some(v => v.plan));

type KeptPart = [outer: Point[], holes: Point[][], ...roof: unknown[]];
/** The storeys of the building as it came to the workshop, its map model in the same metres; nothing once it has another use or another culture. */
export function cameFrom(d: Design): { height: number; parts: KeptPart[] }[] | undefined {
  if (!d.city || d.city.building.culture !== d.culture || d.city.building.role !== d.role) return undefined;
  const levels = (JSON.parse(d.city.shell)[2] as [number, unknown, unknown, unknown, KeptPart[]][]).map(([height, , , , parts]) => ({ height, parts }));
  return d.city.attic && levels.length > 1 ? levels.slice(0, -1) : levels;
}

/** The rooms under the roof are no storey of the silhouette. A document with fewer storeys than it came with has lost them already. */
export function withoutAttic(d: Design): Design {
  if (!d.city?.attic) return d;
  const came = (JSON.parse(d.city.shell)[2] as unknown[]).length,
    now = d.levels.length - (d.basements ?? 0);
  return came > 1 && now >= came ? { ...d, levels: d.levels.slice(0, -1) } : d;
}

/** The doors and windows of the outside walls by storey, from the ground up, to the nearest 5 cm. */
const openingsOf = (plan: InteriorPlan): string[] => {
  const at = (p: Point) => `${Math.round(p.x * 20)},${Math.round(p.y * 20)}`;
  return plan.storeys.slice(plan.ground ?? 0).map(s => [...s.doors.filter(door => door.rooms.includes(null)), ...s.windows].map(o => at(o.at)).join(' '));
};

/** The first plan of a map building: what its rooms say of its front is what the map shows. */
export function firstOpenings(d: Design, plan: InteriorPlan): void {
  if (d.city && d.city.openings === undefined) d.city.openings = openingsOf(plan).join('/');
}

/** Whether `city`, the building the map will have, shows the front or the shape of its own home: nobody moved the openings of the storeys it came with. */
export function ownFront(city: StandaloneBuilding, d: Design, plan: InteriorPlan | undefined): boolean {
  if (!ownHome(city)) return false;
  const now = plan && openingsOf(plan);
  return !now || !d.city?.openings || d.city.openings.split('/').every((storey, i) => now[i] === undefined || now[i] === storey);
}

/** Rebuild the same silhouette input in workshop metres, including the compound
 * programme the renderer uses to associate rural details with native pieces. */
export function keptIsolatedScene(d: Design): PlacementBatch | undefined {
  const site = d.isolated;
  const native = keptCity(d);
  if (!site || !native?.pieces?.length || native.pieces.length !== site.bodies.length) return undefined;
  const footprint = native.rings.map((outer, i) => ({ outer, holes: native.pieces![i].holes }));
  const zero = { x: 0, y: 0 };
  const source: PlacedBuilding & { programme: object } = {
    id: site.id,
    parcel_id: site.id,
    function: site.function,
    culture: { culture: native.culture, pack: '', mode: 'historical_inspired', borrowing: null },
    recipe_id: 'silhouette',
    variant_id: 'silhouette',
    transform: { origin: zero, orientation_deg: 0 },
    ground_z_m: 0,
    footprint,
    roof_footprint: footprint,
    courtyards: [],
    circulation: [],
    entrance: d.entrance ?? footprint[0].outer[0],
    access_id: '',
    volumes: [],
    useful_area_m2: 0,
    domestic_units: 0,
    structural_features: [],
    simplification: 'recipe_volumes',
    diagnostics: ['silhouette:preview'],
    resolved: null,
    programme: {
      role: native.role,
      landmark: site.landmark,
      archetype: site.archetype,
      ...(site.activity && { activity: { template: site.template, archetypes: site.bodies.map(b => b.archetype), forms: site.bodies.map(b => b.form) } }),
      ...(site.outbuildings && { farmstead: { outbuildings: site.outbuildings } }),
      massing: native.pieces.map(p => p.massing),
    },
  };
  return { schema_version: '1', generator_version: 'silhouette', buildings: [source], refusals: [], open_spaces: [] };
}

/** The map model a document came with. A change of the outside drops it, except for a home with a front or a shape of its own, rebuilt from it
 * at its new size; another use or another culture always does. */
export function readCity(d: Design, value: unknown): Design {
  if (!value || typeof value !== 'object' || !('shell' in value) || !('building' in value) || typeof value.shell !== 'string' || value.shell.length > 8_000_000) return d;
  const building = validateStandaloneBuilding(value.building);
  if (building.culture !== d.culture || building.role !== d.role || (!d.isolated && !ownHome(building) && value.shell !== shell(d))) return d;
  if (!building.pieces || building.atelier || building.ruin || building.angle || building.center.x || building.center.y || (d.isolated && building.pieces.length !== d.isolated.bodies.length)) throw Error('Invalid MU exterior');
  const openings = 'openings' in value && typeof value.openings === 'string' && value.openings.length < 200_000 ? value.openings : undefined;
  return { ...d, city: { shell: value.shell, building, ...(openings !== undefined && { openings }), ...('attic' in value && value.attic === true && { attic: true as const }) } };
}

/** The plan of a map building keeps the model the map has of it, `native` being the same building read from its volumes. */
export function keepMapModel(plan: Design, native: Design, attic: boolean): Design {
  return native.city ? readCity(plan, { shell: shell(plan), building: native.city.building, ...(attic && { attic }) }) : plan;
}

export function rememberCity(d: Design, source: FreePlotBuilding) {
  const b: StandaloneBuilding = { ...standaloneVolume(source), id: 'standalone-preview', angle: 0, ruin: false, center: { x: 0, y: 0 }, role: d.role, culture: d.culture, seed: String(d.seed), lot: [d.lot?.width ?? 1, d.lot?.depth ?? 1] };
  return readCity(d, { shell: shell(d), building: b });
}
