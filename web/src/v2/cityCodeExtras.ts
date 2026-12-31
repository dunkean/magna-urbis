import { deflateSync, inflateSync } from 'fflate';
import { ROAD_CLASSES, type ExitCounts, type LandRoads, type SettlementSpec } from '../../../rust/bridge/settlements';
import type { MapPin, V2Settings } from './contracts';
import { isLabelTypography } from '../render/labelStyles';
import { setMapDimensions } from './mapDimensions';
import type { RoadOverrides } from './roadOverrides';
import { MAX_REGIONAL_EXITS, REGIONAL_EXIT_CLASSES } from './regionalExits';
import { defaultProgrammeContext, MAX_ROLE_COUNT, type ProgrammeContext } from '../../../rust/bridge/urbanConfig';

type PinDisplay = Pick<MapPin, 'showText' | 'typography'>;
type SiteOptions = Partial<Pick<V2Settings['options'], 'center' | 'siteType' | 'sitePrefs' | 'roads' | 'population'>>;

interface Extras {
  dimensions?: [number, number];
  count?: number;
  sites?: [string, SiteOptions][];
  main?: Partial<SettlementSpec>;
  list?: SettlementSpec[];
  custom?: SettlementSpec[];
  resolution?: number;
  erosion?: number;
  /** Off-grid numeric controls, addressed only by registered parameter ID. */
  exact?: [string, number, number][];
  variations?: Record<string, string | number>;
  names?: Pick<NonNullable<V2Settings['naming']>, 'title' | 'places' | 'labels' | 'features' | 'variations' | 'rpgLabels' | 'rpgPins' | 'labelTypography' | 'populationMarkers'>;
  places?: [string, string][];
  pins?: [number, string][];
  pinLabels?: [number, PinDisplay][];
  roads?: RoadOverrides;
  exits?: Partial<ExitCounts> | null;
  /** Roads made before the places. */
  land?: LandRoads;
  housing?: Pick<ProgrammeContext, 'minHousingOccupancy' | 'portPopulation' | 'quarterInfillVariation'>;
  buildingCounts?: Pick<ProgrammeContext, 'counts' | 'countMode'>;
}

export function cityCodeExtras(settings: V2Settings, namedPlaces: NonNullable<Extras['places']>, base: V2Settings): Extras | undefined {
  const { title, places, labels, features, variations, rpgLabels, rpgPins, labelTypography, populationMarkers } = settings.naming ?? {};
  const editedLabels = Object.entries(labels ?? {}).filter(([id, edit]) => edit.text !== undefined || edit.style || edit.description || edit.activity || (id.startsWith('free:') && edit.anchor));
  const names: Extras['names'] = {};
  if (title !== undefined) names.title = title;
  if (Object.keys(places ?? {}).length) names.places = places;
  if (editedLabels.length) names.labels = Object.fromEntries(editedLabels);
  if (Object.keys(features ?? {}).length) names.features = features;
  if (Object.keys(variations ?? {}).length) names.variations = variations;
  if (rpgLabels) names.rpgLabels = rpgLabels;
  if (rpgPins?.length) names.rpgPins = rpgPins;
  if (Object.keys(labelTypography ?? {}).length) names.labelTypography = labelTypography;
  if (populationMarkers) names.populationMarkers = populationMarkers;

  const extras: Extras = {};
  const size = settings.options.mapDimensions;
  if (size) extras.dimensions = [size.width, size.height];
  else if (settings.extent !== 'auto' && settings.extent !== base.extent) extras.dimensions = [settings.extent, settings.extent];
  if (settings.settlementCount !== base.settlementCount) extras.count = settings.settlementCount;
  if (settings.terrain?.resolution === undefined && settings.runtime?.resolution !== undefined) extras.resolution = settings.runtime.resolution;
  if (settings.terrain?.erosion === undefined && settings.runtime?.erosion !== undefined) extras.erosion = settings.runtime.erosion;
  const placement = settings.region?.placement;
  if (placement?.list) extras.list = placement.list;
  if (placement?.main) {
    const { key, name, population, culture, sitePrefs } = placement.main;
    const emptyPrefs = sitePrefs && !Object.keys(sitePrefs).length ? sitePrefs : undefined;
    if ([key, name, population, culture, emptyPrefs].some(v => v !== undefined)) extras.main = { key, name, population, culture, sitePrefs: emptyPrefs };
  }
  const site = (key: string, options: SiteOptions, defaults: SiteOptions) => {
    const delta: SiteOptions = {};
    for (const field of ['center', 'siteType', 'sitePrefs', 'roads', 'population'] as const) {
      if (field === 'population' && key) continue; // Local populations already have an integer action.
      if (options[field] !== undefined && options[field] !== defaults[field]) Object.assign(delta, { [field]: options[field] });
    }
    if (Object.keys(delta).length) (extras.sites ??= []).push([key, delta]);
  };
  site('', settings.options, base.options);
  for (const key of Object.keys(settings.local).sort()) site(key, settings.local[key], {});
  const programme = settings.urban?.layout?.programme;
  if (programme?.counts && Object.keys(programme.counts).length) extras.buildingCounts = { counts: programme.counts, ...(programme.countMode ? { countMode: programme.countMode } : {}) };
  if (programme?.minHousingOccupancy !== undefined || programme?.portPopulation !== undefined || programme?.quarterInfillVariation !== undefined) {
    const { minHousingOccupancy, portPopulation, quarterInfillVariation } = programme;
    extras.housing = { minHousingOccupancy, portPopulation, quarterInfillVariation };
  }
  if (Object.keys(names).length) extras.names = names;
  if (namedPlaces.length) extras.places = namedPlaces;
  const pins = (settings.pins ?? []).flatMap((pin, i) => (pin.text !== undefined ? [[i, pin.text] as [number, string]] : []));
  if (pins.length) extras.pins = pins;
  const pinLabels = (settings.pins ?? []).flatMap(({ showText, typography }, i): [number, PinDisplay][] => (showText !== undefined || typography !== undefined ? [[i, { showText, typography }]] : []));
  if (pinLabels.length) extras.pinLabels = pinLabels;

  const { routes, towns, exits, fromDisabled } = settings.roadOverrides ?? {};
  if (Object.keys(routes ?? {}).length || Object.values(towns ?? {}).some(edits => edits.length) || Object.keys(exits ?? {}).length || fromDisabled) {
    extras.roads = settings.roadOverrides;
  }
  const roads = settings.region?.roads;
  if (roads === null) extras.exits = null;
  else if (roads?.exits && Object.keys(roads.exits).length) extras.exits = roads.exits;
  if (settings.region?.roads?.land) {
    extras.land = settings.region.roads.land;
    if (settings.region.roads.exits) extras.exits = settings.region.roads.exits;
  }
  return Object.keys(extras).length ? extras : undefined;
}

export function applyCityCodeExtras(settings: V2Settings, extras: Extras): void {
  if (extras.dimensions) setMapDimensions(settings, ...extras.dimensions);
  if (extras.count !== undefined) settings.settlementCount = extras.count;
  if (extras.resolution !== undefined) settings.runtime!.resolution = extras.resolution;
  if (extras.erosion !== undefined) settings.runtime!.erosion = extras.erosion;
  if (extras.list || extras.main) {
    const placement = ((settings.region ??= {}).placement ??= {});
    if (extras.list) placement.list = extras.list;
    if (extras.main) placement.main = { ...placement.main, ...extras.main } as SettlementSpec;
  }
  if (extras.custom) (settings.region ??= {}).customPlaces = extras.custom;
  for (const [key, options] of extras.sites ?? []) {
    if (key) settings.local[key] = { ...settings.local[key], ...options };
    else Object.assign(settings.options, options);
  }
  if (extras.housing) {
    settings.urban ??= {};
    settings.urban.layout = { ...settings.urban.layout, programme: { ...defaultProgrammeContext(), ...settings.urban.layout?.programme, ...extras.housing } };
  }
  if (extras.buildingCounts) {
    settings.urban ??= {};
    settings.urban.layout = { ...settings.urban.layout, programme: { ...defaultProgrammeContext(), ...settings.urban.layout?.programme, ...extras.buildingCounts } };
  }
  if (extras.names) settings.naming = { ...settings.naming, ...extras.names };
  for (const [key, name] of extras.places ?? []) {
    const place = settings.region?.customPlaces?.find(p => p.key === key);
    if (!place) throw new Error('Unknown named place');
    place.name = name;
  }
  for (const [index, text] of extras.pins ?? []) {
    const pin = settings.pins?.[index];
    if (!pin || pin.text !== undefined) throw new Error('Invalid pin text index');
    pin.text = text;
  }
  for (const [index, { showText, typography }] of extras.pinLabels ?? []) {
    const pin = settings.pins?.[index];
    if (!pin || pin.showText !== undefined || pin.typography !== undefined) throw new Error('Invalid pin label index');
    if (showText !== undefined) pin.showText = showText;
    if (typography !== undefined) pin.typography = typography;
  }
  if (extras.roads) settings.roadOverrides = extras.roads;
  if (extras.exits !== undefined) {
    const region = (settings.region ??= {});
    region.roads = extras.exits === null ? null : { ...region.roads, exits: extras.exits };
  }
  if (extras.land) {
    const region = (settings.region ??= {});
    region.roads = { ...region.roads, land: extras.land };
  }
}

// Geometry identities and junctions use exact coordinates. Compress their JSON without rounding road points.
const MAX_BYTES = 4 * 1024 * 1024;
export const SHARE_CODE_TOO_LARGE = 'These edits are too large for a share code. Export the project to share them.';
const utf8 = new TextEncoder();
export function writeExtras(extras: Extras): string {
  const raw = utf8.encode(JSON.stringify(extras));
  if (raw.length > MAX_BYTES) throw new Error(SHARE_CODE_TOO_LARGE);
  const compressed = deflateSync(raw);
  const useCompressed = compressed.length + 3 < raw.length;
  let text = useCompressed ? String.fromCharCode(raw.length >>> 16, (raw.length >>> 8) & 255, raw.length & 255) : '';
  const bytes = useCompressed ? compressed : raw;
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return (useCompressed ? 'z' : 'r') + btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const string = (v: unknown) => typeof v === 'string';
const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const natural = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const boolean = (v: unknown) => typeof v === 'boolean';
const optional = (v: unknown, check: (value: unknown) => boolean) => v === undefined || check(v);
const nullable = (v: unknown, check: (value: unknown) => boolean) => v === null || check(v);
const list = (v: unknown, check: (value: unknown) => boolean) => Array.isArray(v) && v.every(check);
const dict = (v: unknown, check: (value: unknown) => boolean) => record(v) && Object.entries(v).every(([key, value]) => key !== '__proto__' && check(value));
const point = (v: unknown) => record(v) && finite(v.x) && finite(v.y);
const siteKey = (key: unknown) => typeof key === 'string' && /^[\w:-]{0,80}$/.test(key) && !Object.hasOwn(Object.prototype, key);
const siteOptions = (v: unknown) =>
  record(v) &&
  Object.keys(v).every(k => ['center', 'siteType', 'sitePrefs', 'roads', 'population'].includes(k)) &&
  optional(v.center, point) &&
  optional(v.sitePrefs, prefs => record(prefs) && Object.entries(prefs).every(([k, n]) => (k === 'weights' ? dict(n, finite) : k === 'waterSide' || k === 'hillSide' ? typeof n === 'string' && /^[NESW]$/.test(n) : finite(n))));
const path = (v: unknown) => list(v, point);
const roadClass = (v: unknown) => (ROAD_CLASSES as readonly unknown[]).includes(v);
const pair = (v: unknown, a: (value: unknown) => boolean, b: (value: unknown) => boolean) => Array.isArray(v) && v.length === 2 && a(v[0]) && b(v[1]);
const pinDisplay = (v: unknown) => record(v) && (v.showText !== undefined || v.typography !== undefined) && optional(v.showText, boolean) && optional(v.typography, isLabelTypography);
const street = (v: unknown) => record(v) && path(v.path) && list(v.widths, finite) && natural(v.rank) && string(v.role);
const roadPart = (v: unknown) => record(v) && street(v.street) && string(v.part) && optional(v.editorId, string) && optional(v.controls, path) && optional(v.controlIndices, indices => list(indices, natural)) && optional(v.routingVariant, natural);
const roadPiece = (v: unknown) =>
  record(v) &&
  path(v.path) &&
  finite(v.width) &&
  roadClass(v.cls) &&
  optional(v.controls, path) &&
  optional(v.routingVariant, natural) &&
  optional(v.sites, sites =>
    pair(
      sites,
      site => nullable(site, string),
      site => nullable(site, string),
    ),
  );
const streetEdit = (v: unknown) => record(v) && string(v.id) && string(v.layout) && nullable(v.original, street) && list(v.parts, roadPart);
const report = (v: unknown) => record(v) && roadClass(v.requested) && nullable(v.class, roadClass) && nullable(v.gateway, string) && nullable(v.point, point) && nullable(v.reason, string) && optional(v.connected, boolean);
const exitEdit = (v: unknown) => record(v) && boolean(v.present) && report(v.report);
const roadEdits = (v: unknown) =>
  record(v) &&
  optional(v.on, string) &&
  optional(v.routes, routes => dict(routes, pieces => list(pieces, roadPiece))) &&
  optional(v.towns, towns => dict(towns, edits => list(edits, streetEdit))) &&
  optional(v.exits, exits => dict(exits, exitEdit)) &&
  optional(v.fromDisabled, boolean);
const exitCounts = (v: unknown) => record(v) && Object.entries(v).every(([key, count]) => (REGIONAL_EXIT_CLASSES as readonly string[]).includes(key) && natural(count) && count <= MAX_REGIONAL_EXITS);

export function readExtras(code: string): Extras {
  const mode = code[0];
  if (code.length > Math.ceil((MAX_BYTES * 4) / 3) + 1 || (mode !== 'r' && mode !== 'z')) throw new Error('Invalid share code payload');
  let bytes = Uint8Array.from(atob(code.slice(1).replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  if (mode === 'z') {
    const length = (bytes[0] << 16) | (bytes[1] << 8) | bytes[2];
    if (bytes.length < 4 || length > MAX_BYTES) throw new Error('Invalid compressed share code');
    bytes = inflateSync(bytes.subarray(3), { out: new Uint8Array(length + 1) });
    if (bytes.length !== length) throw new Error('Invalid inflated length');
  }
  const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const side = (n: unknown) => natural(n) && Number(n) >= 500 && Number(n) <= 200000;
  if (
    !record(value) ||
    !optional(value.dimensions, v => pair(v, side, side)) ||
    !optional(value.count, natural) ||
    !optional(value.resolution, finite) ||
    !optional(value.erosion, finite) ||
    !optional(value.sites, v => list(v, p => pair(p, siteKey, siteOptions))) ||
    !optional(value.exact, v => list(v, p => Array.isArray(p) && p.length === 3 && siteKey(p[0]) && natural(p[1]) && finite(p[2]))) ||
    !optional(
      value.variations,
      v => record(v) && Object.keys(v).length <= 2000 && Object.entries(v).every(([key, n]) => key.length <= 160 && !['__proto__', 'constructor', 'prototype'].includes(key) && (typeof n === 'string' ? n.length <= 4096 : natural(n) && n <= 0xffffffff)),
    ) ||
    // validateSettings validates the complete assembled region, including every spec and position.
    !optional(value.list, Array.isArray) ||
    !optional(value.main, record) ||
    !optional(value.custom, Array.isArray) ||
    !optional(value.names, record) ||
    !optional(value.places, v => list(v, p => pair(p, string, string))) ||
    !optional(value.pins, v => list(v, p => pair(p, natural, string))) ||
    !optional(value.pinLabels, v => list(v, p => pair(p, natural, pinDisplay))) ||
    !optional(value.roads, roadEdits) ||
    !optional(value.exits, v => nullable(v, exitCounts)) ||
    !optional(value.land, v => record(v) && string(v.culture) && exitCounts(v.exits)) ||
    !optional(
      value.buildingCounts,
      v =>
        record(v) &&
        Object.keys(v).every(k => ['counts', 'countMode'].includes(k)) &&
        optional(v.countMode, mode => mode === 'force' || mode === 'suggest') &&
        optional(v.counts, counts => record(counts) && Object.entries(counts).every(([role, count]) => /^[a-z]+(\.[a-z0-9-]+)+$/.test(role) && natural(count) && Number(count) <= MAX_ROLE_COUNT)),
    ) ||
    !optional(
      value.housing,
      v =>
        record(v) &&
        Object.keys(v).every(k => ['minHousingOccupancy', 'portPopulation', 'quarterInfillVariation'].includes(k)) &&
        optional(v.minHousingOccupancy, n => finite(n) && Number(n) >= 0 && Number(n) <= 20) &&
        optional(v.portPopulation, n => natural(n) && Number(n) <= 5e6) &&
        optional(v.quarterInfillVariation, n => finite(n) && Number(n) >= 0 && Number(n) <= 0.25),
    )
  )
    throw new Error('Invalid share code payload');
  return value as Extras;
}
