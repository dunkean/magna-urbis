import type { World, Vec2, UrbanLayer } from '../gen/types';
import { mapBounds } from './mapDimensions';
import { pointInRing } from '../gen/geo/poly';
import type { Layout } from '../../../rust/bridge/urban';
import { translateLand, translateBuildingScene } from '../render/translateTown';
import type { RustTownSnapshot } from './rustUrban';
import { translateTownEdits, translateTownKey } from './townMoveKeys';
import { urbanStreetId } from './urbanRoadEditing';
import type { V2Settings } from './contracts';
import { acceptPlacementEdit, keepMovedSettlement } from './settlementAdd';

const ROAD_PREFERENCE_KEY = 'magna-urbis-v2-roads-after-town-move';
export type TownMoveRoadPreference = 'ask' | 'always-yes' | 'always-no';

export function townMoveRoadPreference(): TownMoveRoadPreference {
  try {
    const stored = globalThis.localStorage?.getItem(ROAD_PREFERENCE_KEY);
    if (stored === 'always-yes' || stored === 'always-no') return stored;
  } catch {
    /* Local preferences are optional. */
  }
  return 'ask';
}

export function setTownMoveRoadPreference(preference: TownMoveRoadPreference): void {
  try {
    globalThis.localStorage?.setItem(ROAD_PREFERENCE_KEY, preference);
  } catch {
    /* The current move still uses the selected action. */
  }
}

export type TownMoveRoadChoice = { value?: 'yes' | 'no'; remember: boolean };

export function clampTownPosition(point: Vec2, world: World): Vec2 {
  const { minX, minY, maxX, maxY } = mapBounds(world);
  return { x: Math.max(minX, Math.min(maxX - 0.01, point.x)), y: Math.max(minY, Math.min(maxY - 0.01, point.y)) };
}
/** A town travels by whole centimetres: the names of its lots, minted to a tenth of a millimetre, stay readable. */
function townShift(from: Vec2, to: Vec2, world: World): { center: Vec2; dx: number; dy: number } {
  const target = clampTownPosition(to, world),
    dx = Math.trunc((target.x - from.x) * 100) / 100,
    dy = Math.trunc((target.y - from.y) * 100) / 100;
  return { center: { x: from.x + dx, y: from.y + dy }, dx, dy };
}

/** Apply the new centres and translated city geometry before asking about regional roads. */
export async function commitTownMoves(source: World, settings: V2Settings, positions: ReadonlyMap<string, Vec2>, actions: { apply(world: World): Promise<void>; askRoads(): Promise<TownMoveRoadChoice>; generate(action: 'roads'): Promise<boolean> }): Promise<void> {
  let next = source;
  for (const [key, center] of positions) next = moveTown(next, key, center);
  if (next === source) return;

  for (const town of source.settlements ?? []) {
    const center = positions.get(town.key);
    if (!center) continue;
    const { center: target, dx, dy } = townShift(town.center, center, source);
    if (!dx && !dy) continue;
    keepMovedSettlement(settings, town, target);
    const local = settings.local[town.key];
    if (local?.center) local.center = target;
    const scope = settings.urban?.local?.[town.key];
    for (const edits of new Set([scope?.layout?.overrides, scope?.parcels?.overrides])) translateTownEdits(edits, dx, dy);
  }
  const oldNames = new Map(source.names?.entries.map(name => [name.id, name.anchor]));
  for (const name of next.names?.entries ?? []) {
    const previous = oldNames.get(name.id),
      edit = settings.naming?.labels?.[name.id];
    if (edit?.anchor && previous && (previous.x !== name.anchor.x || previous.y !== name.anchor.y)) edit.anchor = { ...name.anchor };
  }
  await actions.apply(acceptPlacementEdit(next, settings, false));

  if (!settings.runtime || settings.runtime.backend === 'typescript') return;
  const preference = townMoveRoadPreference();
  if (preference === 'always-no') return;
  if (preference === 'ask') {
    const { value, remember } = await actions.askRoads();
    if (remember && value) setTownMoveRoadPreference(value === 'yes' ? 'always-yes' : 'always-no');
    if (value !== 'yes') return;
  }
  await actions.generate('roads');
}

/** Direct translation of one city: terrain and all other cities remain shared. */
export function moveTown(source: World, key: string, target: Vec2): World {
  const town = source.settlements?.find(s => s.key === key);
  if (!town || !Number.isFinite(target.x) || !Number.isFinite(target.y)) throw new Error('Invalid town position.');
  const { center, dx, dy } = townShift(town.center, target, source);
  if (!dx && !dy) return source;
  const point = (p: Vec2) => ({ x: p.x + dx, y: p.y + dy });
  const urban = (u: UrbanLayer | undefined) => u && translateLand(u, dx, dy);
  const moved = {
    ...town,
    center,
    ...(town.core ? { core: point(town.core) } : {}),
    extent: translateLand(town.extent, dx, dy),
    urban: urban(town.main ? source.urban : town.urban),
    fixed: true,
    crossing: town.crossing && point(town.crossing),
    harbor: town.harbor && point(town.harbor),
  };
  const debug = { ...source.debug },
    cities = debug.v2RustCities as Record<string, RustTownSnapshot> | undefined;
  if (cities?.[key]) {
    const original = cities[key],
      snapshot = { ...original };
    for (const field of ['layouts', 'compositionLayouts', 'importedLayout', 'partitions', 'cadastralPartitions', 'programmePartitions', 'requests', 'sites', 'parcelEdits', 'roadSources', 'streetEdits', 'pendingRoadChanges'] as const) {
      if (original[field]) Object.assign(snapshot, { [field]: translateLand(original[field], dx, dy) });
    }
    // An earlier shift was a point of the plan: it has just been carried too.
    const carried = (layout: Layout): Layout => (layout.config ? { ...layout, config: { ...layout.config, moved: layout.config.moved ?? { x: dx, y: dy } } } : layout);
    snapshot.layouts = snapshot.layouts.map(carried);
    if (snapshot.compositionLayouts) snapshot.compositionLayouts = snapshot.compositionLayouts.map(carried);
    // The engine still holds the sites of the former place.
    snapshot.siteQuery = undefined;
    if (snapshot.streetEdits) snapshot.streetEdits = snapshot.streetEdits.map(e => ({ ...e, id: e.original ? urbanStreetId(e.layout, e.original) : e.id }));
    const ids = new Map(original.streetEdits?.map((e, i) => [e.id, snapshot.streetEdits![i].id]));
    const keyed = (value: string) => translateTownKey(value, dx, dy, town.center, ids);
    for (const field of ['layoutKey', 'compositionKey', 'parcelKey', 'parcelBaseKey', 'programmeKey', 'requestKey', 'siteBaseKey', 'buildingKey', 'capacityKey'] as const) if (original[field]) snapshot[field] = keyed(original[field]);
    if (original.editState) {
      const { rest, quarters, blocks, parcels } = original.editState;
      const each = (edits: Record<string, string>) => Object.fromEntries(Object.entries(edits).map(([id, edit]) => [id, keyed(edit)]));
      snapshot.editState = { ...original.editState, rest: keyed(rest), quarters: each(quarters), blocks: each(blocks), parcels: each(parcels) };
    }
    // Architectural resolved plans are local opaque records. Move their world surfaces only.
    if (original.scene) snapshot.scene = translateBuildingScene(original.scene, dx, dy);
    if (original.houseBaseline && original.scene)
      snapshot.houseBaseline = {
        key: keyed(original.houseBaseline.key),
        originals: Object.fromEntries(
          Object.entries(original.houseBaseline.originals).map(([id, s]) => {
            const b = translateBuildingScene({ ...original.scene!, ...s }, dx, dy);
            return [id, { ...s, buildings: b.buildings, open_spaces: b.open_spaces }];
          }),
        ),
      };
    debug.v2RustCities = { ...cities, [key]: snapshot };
  }
  const regional = debug.v2RustRegion as { placement?: { settlements?: { key: string; center: Vec2 }[] } } | undefined;
  if (regional?.placement) debug.v2RustRegion = { ...regional, placement: { ...regional.placement, settlements: regional.placement.settlements?.map(s => (s.key === key ? { ...s, center } : s)) } };
  const bridges = debug.v2TownBridges as Record<string, NonNullable<World['bridges']>> | undefined;
  if (bridges?.[key]) debug.v2TownBridges = { ...bridges, [key]: translateLand(bridges[key], dx, dy) };
  // The road editor rebuilds its graph when opened. Keep the existing regional paths until a roads run.
  delete debug.v2UrbanRoadStamp;
  const next: World = {
    ...source,
    debug,
    settlements: source.settlements!.map(s => (s.key === key ? moved : s)),
    roads: source.roads?.map(road => (road.urban?.key === key ? translateLand(road, dx, dy) : road)),
    ...(town.main || key === 'main'
      ? {
          urban: moved.urban,
          site: source.site && {
            ...source.site,
            center: point(source.site.center),
            crossing: source.site.crossing && point(source.site.crossing),
            harbor: source.site.harbor && point(source.site.harbor),
            feature: source.site.feature && point(source.site.feature),
            citadelSpot: source.site.citadelSpot && point(source.site.citadelSpot),
          },
        }
      : {}),
    // The fields and woods still surround the former site, until the land is drawn again (`finishTowns`).
    stats: { ...source.stats, 'v2.townMove': Number(source.stats['v2.townMove'] ?? 0) + 1, 'v2.landLeft': 1 },
  };
  if (bridges) {
    const base = next.debug?.v2BaseBridges as NonNullable<World['bridges']> | undefined;
    next.bridges = [...(base ?? []), ...Object.values(next.debug!.v2TownBridges as typeof bridges).flat()];
  }
  if (source.names) {
    const local = new Set(['quarter', 'street', 'square', 'church', 'castle', 'gate']);
    const encoded = encodeURIComponent(key);
    const prefixes = [`urban:${encoded}:`, `city:${key}:`, `free:entity:${encoded}:`];
    const classic = town.main || key === 'main' ? /^classic:(?:quarter|parcel|building):/ : undefined;
    next.names = {
      ...source.names,
      entries: source.names.entries.map(e => {
        const addressed = /^(urban:|classic:|city:|free:entity:|settlement:)/.test(e.id);
        const cityKey = e.cityKey ?? (e.reference?.form === 'name' ? e.reference.key : undefined);
        const own = addressed
          ? e.id === `settlement:${key}` || prefixes.some(prefix => e.id.startsWith(prefix)) || e.id.startsWith(`classic:${encoded}:`) || classic?.test(e.id)
          : cityKey
            ? cityKey === key
            : (['town', 'village', 'farm'].includes(e.kind) && Math.hypot(e.anchor.x - (town.core ?? town.center).x, e.anchor.y - (town.core ?? town.center).y) < 1) || (local.has(e.kind) && pointInRing(town.extent, e.anchor));
        return own ? { ...e, anchor: point(e.anchor), labelAnchor: e.labelAnchor && point(e.labelAnchor), path: e.path?.map(point), replacedAnchor: e.replacedAnchor && point(e.replacedAnchor) } : e;
      }),
    };
  }
  return next;
}
