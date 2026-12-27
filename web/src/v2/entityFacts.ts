/** The text of the entity sheet: the title, type and key facts of one picked entity, and the names it can be given.
 * Reads retained products only (the same facts as the inspectors' "Local facts"). */
import type { Polygon } from '../../../rust/bridge/housesContract';
import type { RoadClass } from '../../../rust/bridge/settlements';
import type { Layout } from '../../../rust/bridge/urban';
import { blockEditKey } from '../../../rust/bridge/urbanBlockEdits';
import { quarterEditKey } from '../../../rust/bridge/urbanQuarterEdits';
import type { Farmstead, Settlement, Vec2, World } from '../gen/types';
import type { NameEntry, NameKind } from '../gen/names/types';
import { distToPolyline } from '../gen/core/geom';
import { areaWithHoles, pointInRing } from '../gen/geo/poly';
import { sampleGrid } from '../gen/core/grid';
import { populationText } from '../render/cityPopulation';
import type { ReachedPopulation } from '../render/cityPopulation';
import type { V2Settings } from './contracts';
import type { Entity, EntityKind, TownHit } from './entityPick';
import type { RustRegionSnapshot } from './region';
import { activitySitesOf } from './activitySites';
import { AREA_USES, areaUseOf, type AreaUse } from './areaUse';
import { townUrban } from './edits';
import { standaloneBuildingsOf, standaloneIdOf } from './standaloneBuildings';
import { CASTLE } from './standaloneCastle';
import { curtainRing, enclosureOf } from './wallShape';
import { gateApproaches, gateDitchCrossing } from './wallPassages';
import { numberLocale, registerMessages, translate } from './i18n';
import { localFacts } from './localFacts';
import { featureDisplayName, settlementDisplayName } from './mapPresentation';
import { nativeBuildingNameId } from './nativeNames';
import { nativeCityRecords } from './nativeProducts';
import { overrideEntries } from './subdivisionGroup';
import { subdivisionLabelIds, subdivisionNameEntry } from './subdivisionLabel';
import { registerTexts } from './editTexts';
import { displayUnit, formatDistance, getDistanceUnit, unitFactor } from './units';
import { urbanRoleChoices } from './urbanRoleNames';
import { activityKindLabel, activitySiteLabel, urbanCultureLabel } from './urbanLabelNames';

registerMessages(
  Object.fromEntries(
    Object.entries({
      Settlement: 'Localité',
      'Special building': 'Bâtiment remarquable',
      Building: 'Bâtiment',
      Parcel: 'Parcelle',
      Block: 'Îlot',
      Quarter: 'Quartier',
      Street: 'Rue',
      Road: 'Route',
      Bridge: 'Pont',
      'City wall': 'Enceinte',
      'Castle wall': 'Enceinte de château',
      Gate: 'Porte',
      'Water gate': 'Porte d’eau',
      'Water passage end': 'Extrémité de passage sur l’eau',
      Postern: 'Poterne',
      Tower: 'Tour',
      Moat: 'Douve',
      Fort: 'Fort',
      'Street approaches': 'Rues d’accès',
      'Both sides': 'Des deux côtés',
      'Inside only': 'Côté intérieur seulement',
      'Outside only': 'Côté extérieur seulement',
      'Ditch crossing': 'Franchissement de la douve',
      'Ditch crossings': 'Franchissements de la douve',
      River: 'Cours d’eau',
      Lake: 'Lac',
      Sea: 'Mer',
      Farm: 'Ferme',
      'Harbour works': 'Installation portuaire',
      'Isolated building': 'Bâtiment isolé',
      'Placed building': 'Bâtiment posé',
      Population: 'Population',
      Culture: 'Culture',
      Role: 'Rôle',
      Period: 'Période',
      Site: 'Site',
      'Growth phases': 'Phases de croissance',
      Phase: 'Phase',
      Zone: 'Zone',
      Quarters: 'Quartiers',
      Blocks: 'Îlots',
      Parcels: 'Parcelles',
      Buildings: 'Bâtiments',
      Households: 'Foyers',
      Use: 'Usage',
      'House type': 'Type de maison',
      Storeys: 'Étages',
      Height: 'Hauteur',
      Roof: 'Toit',
      Material: 'Matériau',
      Footprint: 'Emprise',
      'Lot area': 'Surface du lot',
      Class: 'Catégorie',
      Paving: 'Revêtement',
      Width: 'Largeur',
      Length: 'Longueur',
      'Steepest grade': 'Pente maximale',
      'Leads to': 'Dessert',
      Towers: 'Tours',
      Gates: 'Portes',
      Area: 'Surface',
      'Flows into': 'Se jette dans',
      Near: 'Près de',
      Residents: 'Habitants',
      Resource: 'Ressource',
      Altitude: 'Altitude',
      Position: 'Position',
    }).map(([en, fr]) => [en, { en, fr }]),
  ),
);

export interface EntityFacts {
  /** Type of the entity (translated). */
  type: string;
  title: string;
  /** Label and value, translated; empty values are left out. */
  facts: [string, string][];
  /** The map name the sheet can rename: the entity's name entry, else (`unnamed`) the label a typed name creates (a
   * `free:` id: an author label bound to the entity, which has no candidate). `town`: a settlement's name; `kind`: the
   * label kind of a city object. */
  name?: { id: string; town?: string; kind?: string; unnamed?: boolean };
}
export interface EntityFactsInput {
  world: World;
  settings: V2Settings;
  reachedPopulation(key: string, target: number): ReachedPopulation | undefined;
}

/** As the road tool names them. */
const ROAD_CLASSES: Record<RoadClass, string> = { highway: 'Highway', main: 'Main road', local: 'Local road', track: 'Track', trail: 'Trail' };

/** The kind of an entity, in English. A building the person placed is kept among the farms of the map: it is none. */
export const typeOf = (world: World, { kind, index }: Entity): string => (isPlaced(world, kind, index) ? 'Placed building' : TYPES[kind]);
export const isPlaced = (world: World, kind: string, index: number): boolean => {
  const farm = kind === 'farm' ? world.landuse?.farmsteads[index] : undefined;
  return !!farm && !!standaloneIdOf(farm);
};
const TYPES: Record<EntityKind, string> = {
  building: 'Building',
  gate: 'Gate',
  tower: 'Tower',
  moat: 'Moat',
  fort: 'Fort',
  wall: 'City wall',
  bridge: 'Bridge',
  harbour: 'Harbour works',
  farm: 'Farm',
  isolated: 'Isolated building',
  street: 'Street',
  road: 'Road',
  river: 'River',
  lake: 'Lake',
  sea: 'Sea',
  parcel: 'Parcel',
  block: 'Block',
  quarter: 'Quarter',
  settlement: 'Settlement',
};
/** Kinds of map names an entity may carry, and how far (metres) its label may stand. */
const NAME_KINDS: Partial<Record<EntityKind, readonly NameKind[]>> = { building: ['building', 'church', 'castle'], gate: ['gate'], bridge: ['bridge'], farm: ['farm'], street: ['street'], road: ['road'], river: ['river'], lake: ['lake'], sea: ['sea'], quarter: ['quarter'] };

const capital = (text: string): string => text.replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase());
/** An engine identifier as text: its registered label, else the identifier itself. */
/** What the engine calls the use of a lot. */
const LOT_USES: Record<string, string> = { plot: 'House lot', garden: 'Garden', place: 'Square', compound: 'Compound', market: 'Market', reserve: 'Open reserve', common: 'Common ground', residual: 'Leftover ground', court: 'Court' };
const STREET_KINDS: Record<string, string> = { radial: 'Main street', ring: 'Ring street', street: 'Street', lane: 'Lane', close: 'Dead end', quay: 'Quay', 'wall-lane': 'Lane along the wall', track: 'Track', boundary: 'Edge of the town' };
registerTexts([...Object.values(LOT_USES), ...Object.values(STREET_KINDS)]);
function humanise(value: string | undefined): string {
  if (!value) return '';
  const label = capital(value),
    translated = translate(label);
  return translated !== label ? translated : capital(translate(value));
}
const number = (value: number, decimals = 0): string => value.toLocaleString(numberLocale(), { maximumFractionDigits: decimals });
const metres = (value: number): string => formatDistance(value, getDistanceUnit(), numberLocale());
/** A square kilometre and more is told as such, and so are the hectares of a field in metres. */
export const surface = (value: number): string => {
  const preference = getDistanceUnit(),
    large = displayUnit('km²', preference);
  if (value >= unitFactor(large)) return `${number(value / unitFactor(large), 2)} ${large}`;
  if (preference === 'm' && value >= 10000) return `${number(value / 10000, 2)} ha`;
  const unit = displayUnit('m²', preference);
  return `${number(value / unitFactor(unit))} ${unit}`;
};
const lengthOf = (path: readonly Vec2[]): number => path.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y) : 0), 0);
export const areaOf = (rings: readonly Vec2[][]): number => (rings.length ? areaWithHoles(rings[0], rings.slice(1)) : 0);

/** The building's lot on either backend, including any holes in a retained native lot. */
export function buildingParcel(world: World, hit: TownHit): Polygon | undefined {
  const { nativeParcelId, parcel } = hit.building as TownHit['building'] & { nativeParcelId?: string };
  const urban = townUrban(world, hit.settlement);
  if (nativeParcelId)
    for (const partition of nativeCityRecords(world)?.[hit.settlement]?.partitions ?? []) {
      const shape = partition.parcels.find(p => p.id === nativeParcelId)?.shape;
      if (shape) return { outer: shape.outer, holes: shape.holes ?? [] };
    }
  const projected = nativeParcelId ? urban?.parcels.find(p => p.nativeId === nativeParcelId) : parcel === undefined ? undefined : urban?.parcels[parcel];
  return projected && { outer: projected.poly, holes: [] };
}

const isSubdivision = (kind: EntityKind): kind is 'quarter' | 'block' | 'parcel' => kind === 'quarter' || kind === 'block' || kind === 'parcel';

/** The map name of an entity: a subdivision's own label, a road's or river's entry by its name key, else the entry of its
 * kind that runs along it or stands inside its outline. */
export function entityNameEntry(world: World, entity: Entity): NameEntry | undefined {
  if (entity.town && isSubdivision(entity.kind)) {
    const exact = subdivisionNameEntry(world, entity.town, entity.kind, entity.index);
    if (exact) return exact;
  }
  const kinds = NAME_KINDS[entity.kind],
    ring = entity.rings[0];
  if (!kinds) return undefined;
  if (entity.kind === 'road' || entity.kind === 'river') {
    // Two roads may share a stretch: the clicked one's name, not the nearest label.
    const key = (entity.kind === 'road' ? world.roads?.[entity.index] : world.terrain.rivers[entity.index])?.nameKey;
    if (key) return world.names?.entries.find(entry => kinds.includes(entry.kind) && entry.entityKey === key);
  }
  if (entity.kind === 'farm') {
    const own = farmNameEntry(world, world.landuse?.farmsteads[entity.index]);
    if (own) return own;
  }
  const roof = entity.kind === 'building' && entity.town && entity.hit ? roofNames(world, entity.town, entity.hit) : undefined;
  if (roof) return world.names?.entries.find(entry => entry.id === roof.label);
  let best: { entry: NameEntry; distance: number } | undefined;
  for (const entry of world.names?.entries ?? []) {
    if (!kinds.includes(entry.kind)) continue;
    let distance = Infinity;
    if (entry.path?.length) distance = distToPolyline(entity.point, entry.path) <= 25 ? distToPolyline(entity.point, entry.path) : Infinity;
    else if (entity.kind === 'sea' || (ring?.length >= 3 && pointInRing(ring, entry.anchor))) distance = 0;
    else if (Math.hypot(entry.anchor.x - entity.point.x, entry.anchor.y - entity.point.y) <= 25 && ['gate', 'bridge', 'farm', 'building'].includes(entity.kind)) distance = Math.hypot(entry.anchor.x - entity.point.x, entry.anchor.y - entity.point.y);
    if (distance < (best?.distance ?? Infinity)) best = { entry, distance };
  }
  return best?.entry;
}

/** The name of a farm, wherever it was moved to: by its key, else by the place it was named at. */
export function farmNameEntry(world: World, farm: Farmstead | undefined): NameEntry | undefined {
  const key = (farm as { nameKey?: string } | undefined)?.nameKey;
  return farm && world.names?.entries.find(entry => entry.kind === 'farm' && (key ? entry.entityKey === key : entry.anchor.x === farm.pos.x && entry.anchor.y === farm.pos.y));
}

/** The names of one roof of an engine town. A house and its outbuildings are one building of the engine: its name goes to
 * the first of them, the house; an outbuilding only has the label written for it. */
function roofNames(world: World, town: string, hit: TownHit): { label: string; part: boolean } | undefined {
  type Native = TownHit['building'] & { nativeId?: string };
  const { nativeId } = hit.building as Native;
  if (!nativeId || !nativeCityRecords(world)?.[town]) return undefined;
  const roofs = ((townUrban(world, town)?.buildings ?? []) as Native[]).slice(0, hit.index),
    part = roofs.filter(b => b.nativeId === nativeId).length,
    scope = encodeURIComponent(town);
  if (part) {
    const label = `free:entity:${scope}:building:${encodeURIComponent(nativeId)}:${part}`;
    return { label, part: true };
  }
  return { label: nativeBuildingNameId(world, town, nativeId), part: false };
}

export function entityFacts(entity: Entity, input: EntityFactsInput): EntityFacts {
  const { world, settings } = input,
    town = world.settlements?.find(s => s.key === entity.town),
    urban = entity.town ? townUrban(world, entity.town) : undefined,
    native = entity.town ? nativeCityRecords(world)?.[entity.town] : undefined,
    layout = native?.layouts?.[0],
    region = world.debug?.v2RustRegion as RustRegionSnapshot | undefined;
  const facts: [string, string][] = [],
    add = (label: string, value: string | number | undefined) => {
      if (value !== undefined && value !== '') facts.push([translate(label), typeof value === 'number' ? number(value) : value]);
    };
  const placeName = (key: string | undefined): string | undefined => (key ? (settlementDisplayName(world, key, settings) ?? key) : undefined);
  const entry = entityNameEntry(world, entity);
  let type = translate(typeOf(world, entity)),
    title = (entry && featureDisplayName(world, entry.id, settings)) || '';
  let name: EntityFacts['name'] = entry ? { id: entry.id, ...(title ? {} : { unnamed: true }) } : unnamedLabel(world, entity);

  /** The shared facts of a town or one of its quarters and blocks. */
  const local = (place: Settlement, selection?: { kind: 'quarter' | 'block'; index: number }) => localFacts({ settlement: place, urban, native, selection });
  switch (entity.kind) {
    case 'settlement': {
      if (!town) break;
      const own = local(town),
        config = layout?.config?.programme;
      type = humanise(town.cls);
      title = placeName(town.key)!;
      name = { id: `settlement:${town.key}`, town: town.key };
      add('Population', populationText(town.population, input.reachedPopulation(town.key, town.population), { t: translate, locale: numberLocale() }));
      add('Culture', own.culture && translate(urbanCultureLabel(own.culture)));
      add('Site', translate(town.archetype));
      if (config && !['auto', 'settlement'].includes(config.intent)) add('Role', humanise(config.intent));
      add('Period', humanise(config?.period));
      if (layout?.phases?.length) add('Growth phases', layout.phases.length);
      add('Quarters', own.quarters);
      add('Buildings', own.buildings);
      add('Area', own.area === undefined ? undefined : surface(own.area));
      break;
    }
    case 'parcel': {
      title ||= `${type} ${entity.index + 1}`;
      add('Use', translate(LOT_USES[urban?.parcels[entity.index]?.use ?? ''] ?? ''));
      add('Area', surface(areaOf(entity.rings)));
      break;
    }
    case 'quarter':
    case 'block': {
      if (!town) break;
      const own = local(town, { kind: entity.kind, index: entity.index }),
        quarter = entity.kind === 'quarter' ? entity.index : urban?.blockInfo[entity.index]?.quarter,
        district = layout?.structure?.districts.find(d => quarter !== undefined && d.quarters.includes(quarter)),
        use = chosenUse(entity, input, layout);
      title ||= `${type} ${entity.index + 1}`;
      add('Culture', own.culture && translate(urbanCultureLabel(own.culture)));
      if (use) add('Role', translate(use));
      else if (district?.role) add('Role', roleName(district.role, true));
      add('Zone', humanise(own.zone));
      add('Phase', own.phase);
      if (entity.kind === 'quarter') add('Blocks', own.blocks);
      add('Parcels', own.parcels);
      add('Buildings', own.buildings);
      add('Households', own.households);
      add('Area', own.area === undefined ? undefined : surface(own.area));
      break;
    }
    case 'building': {
      const hit = entity.hit!,
        building = hit.building as TownHit['building'] & { nativeId?: string; nativeParcelId?: string },
        placed = building.nativeId ? native?.scene?.buildings.find(b => b.id === building.nativeId) : undefined,
        // The displayed pieces of this house, edits included: the engine's record keeps the generated size.
        pieces = building.nativeId ? urban?.buildings.filter(b => (b as typeof building).nativeId === building.nativeId) : undefined,
        allocation = building.nativeParcelId ? native?.programmePartitions?.[0]?.programme?.allocations.find(a => a.parcelId === building.nativeParcelId) : undefined,
        special = !!allocation && !['domestic', 'auto'].includes(allocation.function ?? 'domestic'),
        culture = allocation?.culture ?? placed?.culture.culture ?? urban?.culture ?? town?.culture,
        lot = buildingParcel(world, hit);
      if (special) type = translate('Special building');
      title ||= special && allocation?.role ? roleName(allocation.role) : `${type} ${entity.index + 1}`;
      add('Use', allocation?.role ? roleName(allocation.role) : humanise(building.kind));
      add('House type', building.arch === 'silhouette' ? undefined : humanise(building.arch));
      add('Culture', culture && translate(urbanCultureLabel(culture)));
      add('Households', allocation?.households);
      add('Storeys', building.storeys);
      add('Height', building.height === undefined ? undefined : metres(building.height));
      add('Roof', humanise(building.roof));
      add('Material', humanise(building.material));
      add('Footprint', surface(pieces?.length ? pieces.reduce((sum, b) => sum + areaWithHoles(b.poly, b.courtyards ?? []), 0) : areaOf(entity.rings)));
      add('Lot area', lot && surface(areaWithHoles(lot.outer, lot.holes)));
      break;
    }
    case 'gate':
    case 'tower':
    case 'moat':
    case 'fort':
    case 'wall': {
      const wall = urban?.walls?.[entity.index];
      if (!wall) break;
      const enclosure = entity.town && entity.fortification ? enclosureOf(world, entity.town, entity.fortification.key) : undefined;
      if (entity.kind === 'gate' && enclosure) {
        const gate = enclosure.gate_records?.find(g => g.state === 'open' && g.id === entity.fortification?.gateId);
        if (gate?.kind === 'water') type = translate('Water gate');
        else if (gate?.kind === 'passage-end') type = translate('Water passage end');
        else if (gate) {
          if (gate.kind === 'postern') type = translate('Postern');
          const access = gateApproaches(native?.layouts[0]?.streets ?? [], curtainRing(enclosure.path), gate.at);
          add('Street approaches', translate(access.inside && access.outside ? 'Both sides' : access.inside ? 'Inside only' : access.outside ? 'Outside only' : 'None'));
          const crossing = gateDitchCrossing(enclosure, gate.at);
          if (crossing) add('Ditch crossing', humanise(crossing.kind));
        }
      }
      if (entity.kind === 'tower') {
        const tower = enclosure?.towers_detail?.[entity.fortification?.towerIndex ?? -1];
        if (tower) {
          add('Height', metres(tower.height_m));
          add('Area', surface(areaOf(entity.rings)));
        }
        break;
      }
      if (entity.kind === 'moat') {
        add('Width', enclosure?.moat?.width_m && metres(enclosure.moat.width_m));
        add('Ditch crossings', enclosure?.moat?.crossings?.length);
        break;
      }
      if (entity.kind === 'wall' || entity.kind === 'fort') {
        if (entity.kind === 'wall' && wall.role === 'castle') type = translate('Castle wall');
        add('Length', metres(lengthOf(wall.closed && wall.path.length ? [...wall.path, wall.path[0]] : wall.path)));
        add('Towers', wall.towers.length);
        add('Gates', wall.gates.length);
        add('Area', wall.closed ? surface(areaWithHoles(wall.path, [])) : undefined);
      }
      add('Width', metres(wall.thickness));
      break;
    }
    case 'harbour': {
      const quay = layout?.structure?.quays?.[entity.index];
      add('Class', humanise(quay?.kind));
      add('Material', humanise(quay?.material));
      add('Area', surface(areaOf(entity.rings)));
      break;
    }
    case 'street': {
      const street = urban?.streets[entity.index];
      if (!street) break;
      add('Class', translate(STREET_KINDS[street.role ?? ''] ?? ''));
      add('Width', metres(street.width));
      add('Length', metres(lengthOf(street.path)));
      break;
    }
    case 'road': {
      const road = world.roads![entity.index],
        segments = region?.roads?.segments,
        segment = segments?.length === world.roads!.length ? segments[entity.index] : undefined,
        ends = segment ? [segment.a, segment.b].map(i => region!.roads!.junctions[i]?.site).filter((key): key is string => !!key && !!world.settlements?.some(s => s.key === key)) : [];
      add('Class', segment ? translate(ROAD_CLASSES[segment.class]) : humanise(road.kind));
      add('Paving', humanise(segment?.surface));
      add('Width', metres(road.width));
      add('Length', metres(lengthOf(road.path)));
      add('Steepest grade', segment ? `${number(segment.grade * 100, 1)} %` : undefined);
      add('Leads to', ends.map(placeName).join(' – '));
      break;
    }
    case 'bridge': {
      const bridge = world.bridges![entity.index];
      add('Length', metres(Math.hypot(bridge.b.x - bridge.a.x, bridge.b.y - bridge.a.y)));
      add('Width', metres(bridge.width));
      break;
    }
    case 'river': {
      const river = world.terrain.rivers[entity.index],
        at = river.path.reduce((best, p, i) => (Math.hypot(p.x - entity.point.x, p.y - entity.point.y) < Math.hypot(river.path[best].x - entity.point.x, river.path[best].y - entity.point.y) ? i : best), 0);
      add('Class', humanise(river.cls));
      add('Width', metres(river.width[at] ?? 0));
      add('Length', metres(lengthOf(river.path)));
      add('Flows into', humanise(river.mouth));
      break;
    }
    case 'lake':
      add('Area', surface(areaOf(entity.rings)));
      break;
    case 'farm': {
      const farm = world.landuse!.farmsteads[entity.index];
      const placed = standaloneIdOf(farm),
        made = placed && standaloneBuildingsOf(input.settings).find(b => b.id === placed);
      if (made) title ||= made.role === CASTLE ? translate('European castle') : roleName(made.role);
      add('House type', humanise(farm.type));
      add('Class', humanise(farm.size));
      add('Culture', farm.culture && translate(urbanCultureLabel(farm.culture)));
      add('Buildings', farm.buildings.length);
      add('Area', surface(areaOf(entity.rings)));
      break;
    }
    case 'isolated': {
      const site = activitySitesOf(world)[entity.index];
      if (!site) break;
      title ||= translate(activitySiteLabel(site.template));
      add('Class', translate(activityKindLabel(site.kind)));
      add('Resource', humanise(site.resource));
      add('Culture', translate(urbanCultureLabel(site.culture)));
      add('Buildings', site.buildings.length);
      add('Residents', site.residents || undefined);
      add('Near', placeName(site.parent));
      break;
    }
  }
  add('Altitude', `${number(sampleGrid(world.terrain.height, entity.point.x, entity.point.y), 1)} m`);
  add('Position', `${number(Math.round(entity.point.x))} · ${number(Math.round(entity.point.y))}`);
  return { type, title: title || type, facts, name };
}
/** The uses that take a whole quarter; the others stand on one block of it. */
const WHOLE_QUARTER: readonly AreaUse[] = ['garden', 'crafts', 'harbour', 'nothing'];
/** What a quarter or a block was turned into by hand, when that is no longer what its district is called. */
function chosenUse(entity: Entity, { world, settings }: EntityFactsInput, layout: Layout | undefined): string | undefined {
  const { kind, town, index } = entity;
  if (!town || !layout || (kind !== 'quarter' && kind !== 'block')) return undefined;
  const id = kind === 'quarter' ? quarterEditKey(layout, index) : blockEditKey(layout, index, overrideEntries(settings, town, 'block'));
  const use = id && areaUseOf(settings, world, { town, kind, id, index });
  return use && use !== 'automatic' && use !== 'housing' && (kind === 'block' || WHOLE_QUARTER.includes(use)) ? AREA_USES.find(choice => choice.id === use)?.label : undefined;
}
function roleName(role: string, district = false): string {
  const label = urbanRoleChoices(district).find(choice => choice.value === role)?.label;
  return label ? translate(label) : humanise(role);
}
/** The short name of a parent in the sheet's breadcrumb. */
export function entityLabel(entity: Entity, input: EntityFactsInput): string {
  if (entity.kind === 'settlement' && entity.town) return settlementDisplayName(input.world, entity.town, input.settings) ?? entity.town;
  const entry = entityNameEntry(input.world, entity);
  const named = entry && featureDisplayName(input.world, entry.id, input.settings);
  return named || `${translate(typeOf(input.world, entity))}${['parcel', 'block', 'quarter', 'building'].includes(entity.kind) ? ` ${entity.index + 1}` : ''}`;
}
/** The label a name typed for an unnamed entity goes to: the native or generated candidate of a quarter, parcel or
 * building (the names panel lists the same), an author label bound to a block, the name key of a road or river. */
function unnamedLabel(world: World, entity: Entity): EntityFacts['name'] {
  const { kind, town, index } = entity;
  if (town && isSubdivision(kind)) {
    const { candidate, attached } = subdivisionLabelIds(world, town, kind, index);
    return candidate ? { id: candidate, kind, unnamed: true } : { id: attached, unnamed: true };
  }
  if (kind === 'building' && town && entity.hit) {
    if (nativeCityRecords(world)?.[town]) {
      const roof = roofNames(world, town, entity.hit);
      return roof && { id: roof.label, ...(roof.part ? {} : { kind }), unnamed: true };
    }
    const host = town === 'main' || world.settlements?.some(s => s.key === town && s.main) ? 'classic' : `classic:${encodeURIComponent(town)}`;
    return { id: `${host}:building:${entity.hit.index}`, kind, unnamed: true };
  }
  if (kind === 'road' || kind === 'river') {
    const feature = kind === 'road' ? world.roads?.[index] : world.terrain.rivers[index];
    // Town streets projected as roads are named by their town.
    if (feature?.nameKey && !(feature as { urban?: unknown }).urban) return { id: feature.nameKey, kind, unnamed: true };
  }
}
