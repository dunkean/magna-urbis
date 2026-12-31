import { rememberCity } from './citySource';
import type { ArchitectureVolume, PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { FreePlotBuilding } from '../../../../rust/bridge/urbanFreePlot';
import { Rng } from '../../gen/core/rng';
import { bbox } from '../../gen/core/geom';
import type { UrbanBuilding, World } from '../../gen/types';
import { readMassing, type MassingPiece, type MassingRoof } from '../../render/cityMassing';
import { cultureHouseLook } from '../../render/farmRoofs';
import type { V2Project } from '../contracts';
import { applyBuildingEdits, townUrban } from '../edits';
import { groupRoofShape } from '../houseGroupEdit';
import { houseOf, placedHouse, roleOf, shownScene } from '../interiors/card';
import type { InteriorCard } from '../interiors/contract';
import { familyOf, isSite } from '../interiors/families';
import { nativeCityRecords } from '../nativeProducts';
import { transformMassing } from '../nativeSceneEdits';
import { massingRoof, plainRoof } from '../plainMassing';
import { MAX_JSON_PROJECT_BYTES, parsedProject, reviveProject } from '../project';
import { isBinaryProject, MAX_BINARY_PROJECT_BYTES, parseProjectBinary } from '../projectBinary';
import { standaloneBuildingsOf, validateStandaloneBuilding, type StandaloneBuilding } from '../standaloneBuildings';
import { CASTLE, castlePart } from '../standaloneCastle';
import { t, uses } from './catalogue';
import { fromPlan, readDesign } from './document';
import { validateDesign } from './geometry';
import { intactCastleParts, storeysOf } from './massing';
import { clip, size } from './planFootprint';
import type { Design, InteriorPlan, IsolatedSite, Point, Shape } from './types';

interface BuildingImport {
  name: string;
  atelierPilot?: unknown;
  load: () => Design;
}
type Body = FreePlotBuilding['parts'][number];
const DEFAULT_CULTURE = 'european-organic';
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const title = (role: string): string => (Object.hasOwn(uses, role) ? uses[role] : role);
const invalid = (): Error => new Error(t('Fichier de bâtiment Magna Urbis invalide.', 'Invalid Magna Urbis building file.'));

function importMassing(name: string, role: string, culture: string, seed: string, bodies: Body[], entrance?: Point, open = false, isolated?: IsolatedSite): Design {
  if (!bodies.length) throw invalid();
  const floors = Math.max(...bodies.map(b => b.massing.floors));
  const height = Math.max(...bodies.map(b => b.massing.eave_m + b.massing.rise_m));
  const native = { pack: culture, function: 'collective' as const, floors, height, parts: bodies };
  const editable = isolated ? bodies.filter((_, i) => !isolated.bodies[i].installation) : bodies;
  if (!editable.length) throw Error(t('Ce site ne contient que des installations.', 'This site contains only installations.'));
  const levels = storeysOf({ ...native, parts: editable }, !isolated && isSite(familyOf(role)), !isolated && familyOf(role) === 'shipyard');
  if (isolated) {
    const assigned = new Set<number>();
    for (const level of levels)
      for (const part of level.parts) {
        const overlap = bodies.map((b, i) => ({ i, area: isolated.bodies[i].installation ? 0 : size(clip([part], [b.shape], 'intersection')) })).sort((a, b) => b.area - a.area);
        if (!overlap[0]?.area || overlap[0].area - (overlap[1]?.area ?? 0) < 1e-5) throw Error(t('Un corps ne peut pas être associé au site.', 'A body cannot be matched to the site.'));
        part.siteBody = overlap[0].i;
        assigned.add(part.siteBody);
      }
    if (assigned.size !== editable.length) throw Error(t('Certains corps se superposent dans le site.', 'Some site bodies overlap.'));
  }
  if (open) for (const level of levels) for (const part of level.parts) part.roof = 'none';
  const design = validateDesign({ version: 1, name: name.slice(0, 90), role, culture, seed: new Rng(seed).next(), levels, entrance, isolated });
  if (bodies.every(b => b.massing.cover === 'ruin')) design.condition = 'ruin';
  if (isolated) return rememberCity(design, native);
  if (open || isSite(familyOf(role)) || role === CASTLE) return design;
  // Some town records include terrain-only footings or exceed the limits of
  // a standalone placement. Preserve their editable levels in that case.
  try {
    return rememberCity(design, native);
  } catch {
    design.generationNote = t('Volumes importés sans le modèle de carte.', 'Imported levels without the map model.');
    return design;
  }
}

function standalone(building: StandaloneBuilding): BuildingImport {
  const copy = building.atelier;
  if (copy)
    return {
      name: `${copy.name} · ${building.id}`,
      load: () => {
        const design = readDesign(copy.source);
        // A placement can collapse or be restored after its workshop export.
        if (building.ruin) design.condition = 'ruin';
        else if (building.neglected) design.condition = 'neglected';
        else if (design.condition === 'ruin') design.condition = 'maintained';
        return design;
      },
    };
  const name = `${title(building.role)} · ${building.id}`;
  return {
    name,
    load: () => {
      const angle = (building.angle * Math.PI) / 180;
      const move = ({ x, y }: Point): Point => ({ x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) });
      const named = building.pieces;
      const look = cultureHouseLook(building.culture);
      const bodies = building.rings.map((ring, i): Body => {
        const outer = ring.map(move);
        if (building.role === CASTLE && !named?.[i]) {
          const p = castlePart(outer, i, false, building.seed);
          return { label: i === 0 ? 'keep' : i === 1 ? 'hall' : i < 8 ? 'tower' : 'wall', shape: { outer, holes: [] }, massing: p.massing![0] as MassingPiece };
        }
        const piece = named?.[i];
        const shape = { outer, holes: piece?.holes.map(hole => hole.map(move)) ?? [] };
        if (piece) {
          const massing = transformMassing(piece.massing, { dx: 0, dy: 0, angle: building.angle }, (x, y) => {
            const p = move({ x, y });
            return [p.x, p.y];
          });
          return { label: piece.label, shape, massing };
        }
        const floors = Math.max(1, Math.round(building.storeys ?? 1));
        const roof = building.roof ? massingRoof(building.roof) : look.roof;
        const height = building.height ?? floors * 3.2;
        return { label: building.role, shape, massing: { floors, ...plainRoof(outer, angle, height, roof, look.pitch), wall: look.wall, cover: look.cover } };
      });
      const parts = building.role === CASTLE && !named ? intactCastleParts(bodies) : bodies;
      const design = importMassing(name, building.role, building.culture, building.seed, parts, building.entrance && move(building.entrance), building.roof === 'none');
      if (building.ruin) design.condition = 'ruin';
      else if (building.neglected) design.condition = 'neglected';
      return design;
    },
  };
}

function architectureRoof(system: string): MassingRoof {
  switch (system) {
    case 'RF-SHED':
      return 'shed';
    case 'RF-VAULT':
    case 'RF-THATCH-VAULT':
      return 'barrel';
    case 'RF-TENT':
      return 'tent';
    case 'RF-RING':
      return 'ring';
    case 'RF-DOME-CONE':
      return 'dome';
    case 'RF-GAMBREL':
    case 'RF-SALTBOX':
      return 'gable';
    case 'RF-MANSARD':
    case 'RF-GABLET':
    case 'RF-HALFHIP':
      return 'hip';
    default:
      return massingRoof(groupRoofShape(system));
  }
}

export function fromPlaced(name: string, building: PlacedBuilding, role: string, culture: string, isolated?: IsolatedSite, planOrigin?: Point): Design {
  if (!Array.isArray(building.footprint) || !building.footprint[0]?.outer?.length) throw invalid();
  const house = placedHouse(building, []);
  if (!house) throw invalid();
  const bounds = isolated && bbox(building.footprint.flatMap(p => p.outer));
  const origin = bounds ? { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 } : (planOrigin ?? house.footprint[0].outer[0]);
  const move = (p: Point): Point => ({ x: p.x - origin.x, y: p.y - origin.y });
  const local = (shape: Shape): Shape => ({ outer: shape.outer.map(move), holes: (shape.holes ?? []).map(hole => hole.map(move)) });
  const look = cultureHouseLook(culture);
  const templates = readMassing((building as PlacedBuilding & { programme?: unknown }).programme, building.footprint, building.id);
  if (isolated && (!templates || isolated.bodies.length !== building.footprint.length)) throw invalid();
  const bodies: Body[] = [];
  if (templates) {
    for (const [i, shape] of building.footprint.entries()) {
      const massing = transformMassing({ ...templates[i], ridges: templates[i].ridges ?? [] }, { dx: -origin.x, dy: -origin.y, angle: 0 }, (x, y) => [x - origin.x, y - origin.y]);
      bodies.push({ label: isolated?.bodies[i].form ?? role, shape: local(shape), massing });
    }
  } else {
    const volumes: ArchitectureVolume[] = Array.isArray(building.volumes) ? building.volumes : [];
    for (const volume of volumes) {
      if (!volume || !Array.isArray(volume.footprint) || !Number.isFinite(volume.wall_height_m)) continue;
      const floors = Array.isArray(volume.levels) && volume.levels.length ? volume.levels.length : Math.max(1, Math.round(volume.wall_height_m / 3.2));
      const roof = architectureRoof(volume.roof_system ?? '');
      const eave_m = volume.wall_height_m + Math.max(0, Number.isFinite(volume.z_m - building.ground_z_m) ? volume.z_m - building.ground_z_m : 0);
      const rise_m = Number.isFinite(volume.roof_height_m) ? volume.roof_height_m : 0;
      for (const shape of volume.footprint) {
        const footprint = local(shape);
        const orientation = ((building.transform?.orientation_deg ?? 0) * Math.PI) / 180;
        const { ridges } = plainRoof(footprint.outer, orientation, eave_m + rise_m, roof, volume.roof_pitch_deg || 35);
        bodies.push({ label: volume.role || role, shape: footprint, massing: { roof, eave_m, rise_m, floors, ridges, wall: look.wall, cover: look.cover } });
      }
    }
    if (!bodies.length)
      building.footprint.forEach((shape, i) => {
        const floors = house.card.bodies[i]?.floors ?? 1;
        const eave_m = house.card.bodies[i]?.eave ?? floors * 3.2;
        const roof = architectureRoof(building.cartographic?.roof_system ?? '');
        const rise_m = Math.max(0, (building.cartographic?.height_m ?? eave_m) - eave_m);
        bodies.push({ label: role, shape: local(shape), massing: { floors, eave_m, rise_m, roof, ridges: [], wall: look.wall, cover: look.cover } });
      });
  }
  return importMassing(name, role, culture, building.id, bodies, move(house.card.entrance), false, isolated);
}

function mapOutline(name: string, b: UrbanBuilding, role: string, culture: string): Design {
  const footprint = [{ outer: b.poly, holes: b.courtyards ?? [] }];
  const house = houseOf({ id: name, footprint, culture: { culture } }, role, [], b.storeys, b.height);
  if (!house) throw invalid();
  const origin = b.poly[0];
  const move = (p: Point): Point => ({ x: p.x - origin.x, y: p.y - origin.y });
  const shape = { outer: b.poly.map(move), holes: (b.courtyards ?? []).map(hole => hole.map(move)) };
  const look = cultureHouseLook(culture);
  const floors = Math.max(1, Math.round(b.storeys ?? 1));
  const roof = b.roof ? massingRoof(b.roof) : look.roof;
  const massing = { ...plainRoof(shape.outer, b.orientation ?? 0, b.height ?? floors * 3.2, roof, look.pitch), floors, wall: b.material ?? look.wall, cover: look.cover };
  return importMassing(name, role, culture, name, [{ label: b.arch || role, shape, massing }], move(house.card.entrance), b.roof === 'none');
}

function townBuildings(world: World): BuildingImport[] {
  const out: BuildingImport[] = [];
  const towns = Array.isArray(world.settlements) ? world.settlements.filter(s => s && typeof s.key === 'string') : [];
  const keys = new Set([towns.find(s => s.main)?.key ?? 'main', ...towns.map(s => s.key), ...Object.keys(nativeCityRecords(world) ?? {})]);
  for (const key of keys) {
    const town = towns.find(s => s.key === key);
    const scene = shownScene(world, key);
    const nativeIds = new Set<string>();
    const city = town?.name || (key === 'main' ? t('Ville principale', 'Main town') : key);
    const candidateName = (role: string, id: number): string => `${city} · ${title(role)} ${id}`;
    for (const building of Array.isArray(scene?.buildings) ? scene.buildings : []) {
      if (!building || typeof building.id !== 'string' || nativeIds.has(building.id) || !building.footprint?.[0]?.outer?.length) continue;
      nativeIds.add(building.id);
      const role = roleOf(building);
      const name = candidateName(role, nativeIds.size);
      out.push({ name, load: () => fromPlaced(name, building, role, building.culture?.culture || town?.culture || DEFAULT_CULTURE) });
    }
    const layer = townUrban(world, key);
    for (const [i, building] of (Array.isArray(layer?.buildings) ? layer.buildings : []).entries()) {
      const b = building as UrbanBuilding & { nativeId?: string };
      if (!b || !Array.isArray(b.poly) || b.poly.length < 3 || typeof b.kind !== 'string' || (b.nativeId && nativeIds.has(b.nativeId))) continue;
      const role = b.historicalCondition === 'ruined' || b.historicalCondition === 'partial-ruin' ? 'ruin' : typeof b.arch === 'string' && b.arch.includes('.') ? b.arch : b.roof === 'none' ? 'open.common' : roleOf({ function: b.kind });
      const name = candidateName(role, nativeIds.size + i + 1);
      out.push({ name, load: () => mapOutline(name, b, role, town?.culture || DEFAULT_CULTURE) });
    }
  }
  return out;
}

function projectImports(project: V2Project): BuildingImport[] {
  const list = standaloneBuildingsOf(project.settings).map(standalone);
  return project.world ? list.concat(townBuildings(applyBuildingEdits(project.world, project.mods).world)) : list;
}

/** Read the same files as the map and convert only the building the user picks. */
export async function importBuildings(file: File): Promise<BuildingImport[]> {
  if (file.size > MAX_BINARY_PROJECT_BYTES) throw invalid();
  const binary = isBinaryProject(new Uint8Array(await file.slice(0, 8).arrayBuffer()));
  if (binary) return projectImports(await parseProjectBinary(await file.arrayBuffer()));
  if (file.size > MAX_JSON_PROJECT_BYTES) throw invalid();
  const text = await file.text();
  if (/\.mub\.json$/i.test(file.name)) {
    const design = readDesign(text);
    const meta = import.meta.env.VITE_ATELIER_PILOT === '1' ? JSON.parse(text).atelierPilot : undefined;
    return [{ name: design.name, ...(meta && { atelierPilot: meta }), load: () => structuredClone(design) }];
  }
  const value: unknown = JSON.parse(text);
  if (!record(value)) throw invalid();
  if (value.format === 'magna-urbis-v2') return projectImports(parsedProject(reviveProject(value)));
  if (value.version === 1 && Array.isArray(value.levels)) {
    const design = readDesign(text);
    const meta = import.meta.env.VITE_ATELIER_PILOT === '1' ? value.atelierPilot : undefined;
    return [{ name: design.name, ...(meta ? { atelierPilot: meta } : {}), load: () => structuredClone(design) }];
  }
  if (record(value.card) && record(value.plan)) {
    const name = typeof value.name === 'string' && value.name.trim() ? value.name.trim() : file.name.replace(/\.json$/i, '');
    try {
      const design = fromPlan(value.card as unknown as InteriorCard, value.plan as unknown as InteriorPlan, name);
      return [{ name: design.name, load: () => structuredClone(design) }];
    } catch {
      throw invalid();
    }
  }
  if (Array.isArray(value.standaloneBuildings)) return standaloneBuildingsOf(value).map(standalone);
  if (typeof value.id === 'string' && Array.isArray(value.rings)) return [standalone(validateStandaloneBuilding(value))];
  throw invalid();
}
