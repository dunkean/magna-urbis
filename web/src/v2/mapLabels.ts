import type { World, Vec2 } from '../gen/types';
import type { NameEntry, NameKind } from '../gen/names/types';
import { nativeCityRecords } from './nativeProducts';
import { roleLabel } from '../render/cityRoles';
import { districtRoleLabel } from '../render/city/model/roles';
import { renameParts } from '../gen/names/rename';
import { presentName, setSettlementName } from '../gen/names';
import type { NamingSettings } from '../gen/names/types';
import { featureNameKey, nameHash } from '../gen/names/identity';
import { lakeNameRegions } from '../gen/names/terrainFeatures';
import { polygonArea, polygonCentroid } from '../gen/core/geom';
import type { LabelTypography } from '../render/labelStyles';
import { POPULATION_MARKER_ZOOM, type RpgPin } from '../render/mapLabels';

export interface LabelEdit {
  text?: string;
  mode?: 'label' | 'proper';
  anchor?: Vec2;
  style?: LabelTypography;
  description?: string;
  activity?: string;
  /** New free labels and names attached to previously unnamed native city objects. */
  kind?: 'free' | 'quarter' | 'parcel' | 'building';
  /** True hides the name, false forces it on, absent lets the style place it automatically. */
  hidden?: boolean;
}
/** The settlement a town or village label names, if any: renaming it renames the settlement. */
export function settlementKeyOf(entry: NameEntry): string | undefined {
  if (entry.reference?.form === 'name' && (entry.kind === 'town' || entry.kind === 'village')) return entry.reference.key;
  if (entry.sub?.startsWith('settlement:')) return entry.sub.slice(11);
  if (entry.kind === 'town' && (entry.entityKey === 'settlement:main' || entry.id === 'settlement:main' || entry.id.startsWith('osm:'))) return 'main';
  return undefined;
}
export interface LabelCandidate {
  id: string;
  text: string;
  anchor: Vec2;
  kind: NameKind | 'district' | 'parcel' | 'free';
  path?: Vec2[];
  cityKey?: string;
}
const center = (points: Vec2[]): Vec2 | undefined => (points.length ? { x: points.reduce((a, p) => a + p.x, 0) / points.length, y: points.reduce((a, p) => a + p.y, 0) / points.length } : undefined);
const centroid = (rings: Vec2[][]): Vec2 | undefined => {
  let a = 0,
    x = 0,
    y = 0;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const c = ring[j].x * ring[i].y - ring[i].x * ring[j].y;
      a += c;
      x += (ring[j].x + ring[i].x) * c;
      y += (ring[j].y + ring[i].y) * c;
    }
  if (Math.abs(a) > 1e-6) return { x: x / (3 * a), y: y / (3 * a) };
  const points = rings.flat();
  if (!points.length) return undefined;
  return { x: (Math.min(...points.map(p => p.x)) + Math.max(...points.map(p => p.x))) / 2, y: (Math.min(...points.map(p => p.y)) + Math.max(...points.map(p => p.y))) / 2 };
};
/** Native objects without generated names are available for naming without changing city geometry. */
function nativeLabelCandidates(world: World, townKey?: string): LabelCandidate[] {
  const out: LabelCandidate[] = [];
  const native = nativeCityRecords(world) ?? {};
  const importedStreets = importedPaths(world, 'street');
  const towns = [{ key: 'main', urban: world.urban }, ...(world.settlements ?? []).filter(s => !s.main && s.key !== 'main')];
  for (const town of towns) {
    if (townKey !== undefined && town.key !== townKey && !(town.key === 'main' && world.settlements?.some(place => place.key === townKey && place.main))) continue;
    const urban = town.urban,
      prefix = town.key === 'main' ? 'classic' : `classic:${encodeURIComponent(town.key)}`;
    if (town.key === 'main' || !native[town.key])
      for (const street of urban?.streets ?? []) {
        if (street.path.length < 2) continue;
        const shape = shapeKey(street.path);
        if (importedStreets.has(shape)) continue;
        const key = featureNameKey(street, 'street', shape);
        const id = town.key === 'main' ? key : `city:${town.key}:${key}`;
        out.push({ id, text: '', anchor: pathCenter(street.path), kind: 'street', path: street.path, cityKey: town.key });
      }
    if (native[town.key]) continue;
    for (const [index, quarter] of (urban?.quarters ?? []).entries()) {
      const anchor = center(quarter.poly.outer);
      if (anchor) out.push({ id: `${prefix}:quarter:${index}`, text: '', anchor, kind: 'quarter' });
    }
    for (const [index, parcel] of (urban?.parcels ?? []).entries()) {
      const anchor = center(parcel.poly);
      if (anchor) out.push({ id: `${prefix}:parcel:${index}`, text: '', anchor, kind: 'parcel' });
    }
    for (const [index, building] of (urban?.buildings ?? []).entries()) {
      const anchor = center(building.poly);
      if (anchor) out.push({ id: `${prefix}:building:${index}`, text: '', anchor, kind: 'building' });
    }
  }
  for (const [cityKey, city] of Object.entries(native)) {
    if (townKey !== undefined && cityKey !== townKey) continue;
    const prefix = encodeURIComponent(cityKey);
    for (const layout of city.layouts ?? []) {
      for (const [index, quarter] of layout.quarters.entries()) {
        const anchor = center(quarter.shape.outer);
        if (anchor) out.push({ id: `urban:${prefix}:quarter:${encodeURIComponent(layout.key)}:${index}`, text: '', anchor, kind: 'quarter' });
      }
      const districtByQuarter = new Map<number, number>();
      const districtRings = new Map<number, Vec2[][]>();
      for (const district of layout.structure?.districts ?? []) for (const quarter of district.quarters) districtByQuarter.set(quarter, district.id);
      for (const block of layout.blocks) {
        if (block.kind.startsWith('reserve') || block.kind === 'deleted') continue;
        const id = districtByQuarter.get(block.quarter);
        if (id === undefined) continue;
        let rings = districtRings.get(id);
        if (!rings) {
          rings = [];
          districtRings.set(id, rings);
        }
        rings.push(block.shape.outer);
      }
      for (const district of layout.structure?.districts ?? []) {
        const anchor = centroid(districtRings.get(district.id) ?? []);
        if (anchor && (district.label || district.role)) out.push({ id: `urban:${prefix}:district:${encodeURIComponent(layout.key)}:${district.id}`, text: districtRoleLabel(district.role ?? '', district.label), anchor, kind: 'district' });
      }
    }
    for (const partition of city.partitions ?? []) {
      const allocations = new Map((partition.programme?.allocations ?? []).map(a => [a.parcelId, a as typeof a & { label?: string; landmark?: boolean; role?: string }]));
      for (const [index, parcel] of partition.parcels.entries()) {
        const allocation = parcel.id ? allocations.get(parcel.id) : undefined;
        const landmark = allocation?.landmark || parcel.use === 'market' || (!!allocation?.role && /^(defence\.(keep|castle|kasbah|fort|fortress)|elite\.palace|worship\.(cathedral|temple\.major)|commerce\.market)(\.|$)/.test(allocation.role));
        const anchor = landmark ? centroid([parcel.shape.outer]) : center(parcel.shape.outer);
        const text = landmark ? (allocation?.role ? roleLabel(allocation.role, undefined, allocation.culture) : allocation?.label || (parcel.use === 'market' ? roleLabel('commerce.market') : 'Monument')) : '';
        if (anchor) out.push({ id: `urban:${prefix}:parcel:${encodeURIComponent(partition.key)}:${encodeURIComponent(parcel.id ?? String(index))}`, text, anchor, kind: 'parcel' });
      }
    }
    for (const building of city.scene?.buildings ?? []) {
      // City volumes carry no placement transform: anchor them on their footprint.
      const anchor = building.recipe_id === 'silhouette' ? building.footprint[0] && center(building.footprint[0].outer) : building.transform?.origin;
      if (anchor) out.push({ id: `urban:${prefix}:building:${encodeURIComponent(building.id)}`, text: '', anchor, kind: 'building' });
    }
  }
  return out;
}

const shapeKey = (points: Vec2[]): string => points.map(p => `${p.x},${p.y}`).join(';');
const pathCenter = (path: Vec2[]): Vec2 => center([path[Math.floor((path.length - 1) / 2)], path[Math.floor(path.length / 2)]])!;
function importedPaths(world: World, kind: NameKind): Set<string> {
  return new Set((world.names?.entries ?? []).flatMap(e => (e.kind === kind && e.id.startsWith('osm:') && e.path ? [shapeKey(e.path)] : [])));
}
/** Some editable features are too small for automatic naming or were imported without a label. */
function addRegionalCandidates(world: World, found: Map<string, LabelCandidate>, only?: ReadonlySet<string>): void {
  const kinds = only && labelNamespaces(only);
  const wants = (prefix: string): boolean => !kinds || kinds.has(prefix);
  const needed = (id: string): boolean => !found.has(id) && (!only || only.has(id));
  const add = (id: string, kind: NameKind, anchor: Vec2 | undefined, path?: Vec2[]): void => {
    if (anchor && needed(id)) found.set(id, { id, kind, anchor, text: '', path });
  };
  const addPaths = (paths: Iterable<{ path: Vec2[]; nameKey?: string; urban?: unknown }>, kind: 'road' | 'river'): void => {
    let imported: Set<string> | undefined;
    for (const feature of paths) {
      if (feature.urban || feature.path.length < 2) continue;
      let shape: string | undefined;
      const id = feature.nameKey ?? featureNameKey(feature, kind, (shape = shapeKey(feature.path)));
      if (!needed(id)) continue;
      imported ??= importedPaths(world, kind);
      if (imported.size && imported.has(shape ?? shapeKey(feature.path))) continue;
      add(id, kind, pathCenter(feature.path), feature.path);
    }
  };
  if (wants('road')) addPaths(world.roads ?? [], 'road');
  if (wants('river')) addPaths(world.terrain?.rivers ?? [], 'river');
  if (wants('bridge'))
    for (const bridge of world.bridges ?? []) {
      const points = [bridge.a, bridge.b];
      add(`bridge:${nameHash(shapeKey(points))}`, 'bridge', center(points));
    }
  if (wants('field') || wants('forest'))
    for (const area of world.landuse?.areas ?? []) {
      if ((area.kind !== 'field' && area.kind !== 'forest') || !wants(area.kind) || area.poly.length < 3) continue;
      const id = area.nameKey ?? featureNameKey(area, area.kind, shapeKey(area.poly));
      if (needed(id) && polygonArea(area.poly) !== 0) add(id, area.kind, polygonCentroid(area.poly));
    }
  if (wants('lake'))
    for (const { outer } of lakeNameRegions(world.terrain?.lakes ?? [])) {
      const id = featureNameKey(outer, 'lake', shapeKey(outer));
      if (needed(id)) add(id, 'lake', polygonCentroid(outer));
    }
  if (wants('farm'))
    for (const farm of world.landuse?.farmsteads ?? []) {
      for (const [index, building] of (farm.buildings ?? []).entries()) {
        const id = `${featureNameKey(farm, 'farm', shapeKey([farm.pos]))}:building:${index}`;
        if (needed(id)) add(id, 'building', center(building));
      }
    }
}

function labelNamespaces(ids: Iterable<string>): Set<string> {
  return new Set(Array.from(ids, id => id.split(':', 1)[0]));
}

export function labelCandidates(world: World): LabelCandidate[] {
  const found = new Map<string, LabelCandidate>();
  for (const entry of world.names?.entries ?? []) {
    const { id, text, anchor, sub, path, cityKey } = entry;
    const kind = sub === 'free' || sub === 'parcel' || sub === 'district' ? sub : id.startsWith('urban:') && id.split(':')[2] === 'district' ? 'district' : entry.kind;
    found.set(id, { id, text, anchor, kind, path, cityKey });
  }
  for (const candidate of nativeLabelCandidates(world)) if (!found.has(candidate.id)) found.set(candidate.id, candidate);
  addRegionalCandidates(world, found);
  return [...found.values()];
}
export function pinPosition(pin: RpgPin, anchor?: Vec2): Vec2 {
  return pin.place && anchor ? { x: anchor.x + pin.place.dx, y: anchor.y + pin.place.dy } : { x: pin.x, y: pin.y };
}

/** Preserve annotation settings independently of regeneration, using the current feature and settlement positions. */
export function applyRpgPins(world: World, naming: NamingSettings | undefined): void {
  const showPopulation = naming?.populationMarkers?.enabled !== false && !!world.settlements?.length;
  if (!naming?.rpgLabels && !naming?.labelTypography && !showPopulation) {
    delete world.mapAnnotations;
    return;
  }
  naming ??= {};
  const annotations: NonNullable<World['mapAnnotations']> = { enabled: !!naming.rpgLabels, typography: naming.labelTypography };
  if (naming.rpgLabels && naming.rpgPins?.length) {
    const linked = naming.rpgPins.flatMap(pin => (pin.place ? [pin.place.id] : []));
    const anchors = linked.length ? new Map(world.names?.entries.map(c => [c.id, c.anchor])) : undefined;
    if (anchors && linked.some(id => !anchors.has(id))) for (const candidate of labelCandidates(world)) anchors.set(candidate.id, candidate.anchor);
    annotations.pins = naming.rpgPins.map(pin => (pin.place ? { ...pin, ...pinPosition(pin, anchors?.get(pin.place.id)) } : pin));
  }
  if (showPopulation) {
    const { minScale, maxScale, icons } = naming.populationMarkers ?? {};
    const byPlace = new Map<string, NameEntry>();
    for (const entry of world.names?.entries ?? []) {
      const key = settlementKeyOf(entry);
      if (key) byPlace.set(key, entry);
    }
    const places = (world.settlements ?? []).filter(p => Number.isFinite(p.population) && p.population > 0);
    annotations.population = {
      zoom: { minScale: minScale ?? POPULATION_MARKER_ZOOM.minScale, maxScale: maxScale ?? POPULATION_MARKER_ZOOM.maxScale },
      ...(icons ? { icons } : {}),
      places: places.flatMap(p => {
        const entry = byPlace.get(p.key) ?? (p.main ? byPlace.get('main') : undefined);
        if (entry?.hidden) return [];
        return [{ key: p.key, nameId: entry?.id, name: entry?.text ?? p.name, population: p.population, ...(entry?.labelAnchor ?? entry?.anchor ?? p.core ?? p.center) }];
      }),
    };
  }
  world.mapAnnotations = annotations;
}
/** Applied after generation so author text remains independent of display-language recomposition. */
export function applyLabelEdits(world: World, edits?: Record<string, LabelEdit>, townKey?: string): void {
  if (!world.names || !edits || !Object.keys(edits).length) return;
  const originals = new Map(world.names.entries.map(e => [e.id, e]));
  const missing = Object.keys(edits).filter(id => !originals.has(id) && edits[id].kind !== 'free');
  const namespaces = labelNamespaces(missing);
  const extra = new Map<string, LabelCandidate>();
  if (['urban', 'classic', 'street', 'city'].some(prefix => namespaces.has(prefix))) {
    for (const candidate of nativeLabelCandidates(world, townKey)) if (edits[candidate.id] && !originals.has(candidate.id)) extra.set(candidate.id, candidate);
  }
  if (townKey === undefined) {
    // Regional candidates have no default text. A stale visibility or style edit cannot create a label.
    const authored = new Set(missing.filter(id => !extra.has(id) && edits[id].text?.trim()));
    if (authored.size) addRegionalCandidates(world, extra, authored);
  }
  for (const [id, edit] of Object.entries(edits)) {
    const existing = originals.get(id),
      candidate = extra.get(id);
    if (existing) {
      if (edit.text?.trim()) {
        if (edit.mode === 'proper' && existing.parts) {
          if (existing.reference?.form === 'name') setSettlementName(world, existing.reference.key, edit.text);
          else {
            existing.parts = renameParts(existing.parts, edit.text);
            existing.canonicalText = existing.parts.cultural;
            existing.text = presentName(existing.parts, world.names.presentation);
            setSettlementName(world, existing.entityKey ?? existing.id, edit.text);
          }
        } else {
          existing.text = edit.text;
          existing.canonicalText = edit.text;
          existing.parts = { kind: existing.kind, proper: edit.text, cultural: edit.text, opaque: true };
          existing.reference = undefined;
          existing.generated = false;
        }
      }
      existing.labelAnchor = edit.anchor;
      existing.labelStyle = edit.style;
      existing.description = edit.description;
      existing.activity = edit.activity;
      existing.hidden = edit.hidden || undefined;
      existing.forceVisible = edit.hidden === false || undefined;
      continue;
    }
    const text = edit.text?.trim() || candidate?.text;
    const anchor = candidate?.anchor ?? edit.anchor;
    if (text && anchor && (candidate || edit.kind === 'free')) {
      const entry: NameEntry = {
        id,
        kind: candidate?.kind === 'district' ? 'quarter' : candidate && candidate.kind !== 'free' && candidate.kind !== 'parcel' ? candidate.kind : 'square',
        text,
        rank: 0,
        anchor,
        labelAnchor: candidate ? edit.anchor : undefined,
        path: candidate?.path,
        cityKey: candidate?.cityKey,
        manual: edit.kind === 'free' || undefined,
        forceVisible: edit.hidden === false || undefined,
        hidden: edit.hidden || undefined,
        labelStyle: edit.style,
        description: edit.description,
        activity: edit.activity,
        sub: candidate?.kind ?? 'free',
        ...(candidate?.text ? { replacedAnchor: candidate.anchor } : {}),
      };
      world.names.entries.push(entry);
    }
  }
}
