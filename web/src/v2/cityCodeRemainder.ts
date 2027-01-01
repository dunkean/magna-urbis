/** The part of a recipe that the compact sections of a short code (cityCode.ts) do not give back. The encoder reads its own
 * code again, compares the result with the recipe and carries each difference by its path, so that a setting nobody
 * thought of still travels. Only the paths listed here stay out of a code, each for a stated reason. */
import type { V2Settings } from './contracts';
import { GEOMETRY_KEYS, WALL_GEOMETRY_KEYS } from './cityCodeGeometry';

/** A setting and its value; without a value, the recipe does not have the setting that the code alone would give. */
export type RemainderEntry = [path: string[], value?: unknown];
interface LeftOut {
  /** Setting paths ('*' = any key), with everything under them. */
  paths: string[];
  why: string;
  /** The map is not the same without it: the page says so (mapNotInCode). */
  changesMap?: true;
}
const URBAN = ['urban', 'urban.local.*'];
export const NOT_IN_CODE = {
  relief: {
    paths: ['options.importedHeight', 'decor', ...['sketch', 'zones', 'modification', 'harbourApron', 'coastTrace', 'importedRiver'].map(key => `terrain.${key}`)],
    why: 'Imported or drawn relief, coast and rivers: rasters and long traces. The * marker flags them.',
    changesMap: true,
  },
  documents: { paths: ['landEdits', 'standaloneBuildings', 'workshopBuildings'], why: 'Drawn land shapes and whole building documents: too large for a code.', changesMap: true },
  header: { paths: ['options.seed', 'options.relief', 'options.coast', 'terrain.relief', 'terrain.climate', 'terrain.coastMask', 'terrain.islandMode', 'generation'], why: 'In the seed and header of the code, under one name for each choice.' },
  seeds: { paths: ['local.*.seed', ...URBAN.flatMap(root => [`${root}.seed`, `${root}.seeds`])], why: 'In the variations of the root seed (portableGenerationSeed).' },
  pins: { paths: ['pins'], why: 'Places, texts and styles of the open pins have their own section, in whole metres. Their notes stay in the project.' },
  machine: { paths: ['runtime', 'urban.backend'], why: 'Engine, compute and server addresses of this computer. The relief source is in the header.' },
  display: { paths: ['appearance', 'scene', 'tracing', ...['style', 'contours', 'landuse', 'labels', 'legend', 'distanceUnit'].map(key => `options.${key}`)], why: 'How the map is looked at. The display biome alone travels, as a parameter.' },
  provenance: { paths: ['terrain.heightmap', 'options.heightScale', 'options.importSea', 'region.fmgSource'], why: 'Where an import came from and the scale of its heightmap: nothing reads them without the import.' },
  run: { paths: ['urban.local.*.growth.protectedBuildings', ...URBAN.flatMap(root => ['blockEdits', 'quarterEdits', 'moved', 'retainedQuarterPlan', 'growthCircuit', 'growthBase'].map(key => `${root}.layout.${key}`))], why: 'Computed for one run of the engine.' },
} as const satisfies Record<string, LeftOut>;

const split = (paths: readonly string[]) => paths.map(path => path.split('.'));
const matches = (patterns: readonly string[][], path: readonly string[]): boolean => patterns.some(pattern => pattern.length === path.length && pattern.every((key, i) => key === '*' || key === path[i]));
const LEFT_OUT = split(Object.values(NOT_IN_CODE).flatMap(entry => entry.paths));
/** Containers that an undone edit leaves empty. Elsewhere an empty object is a choice (`programme.functions`: no specialisation). */
const HOLDERS = split([
  ...['local', 'local.*', 'region', 'region.*', 'naming', 'naming.*', 'interiors', 'roadOverrides', 'roadOverrides.*', 'urban', 'urban.local', 'urban.local.*', 'urban.buildings', 'urban.buildings.*'],
  ...URBAN.flatMap(root => ['layout', 'layout.programme', 'layout.programme.counts', 'parcels', 'houses', ...['layout', 'parcels'].flatMap(stage => ['overrides', 'overrides.*', 'overrides.*.*'].map(key => `${stage}.${key}`))].map(key => `${root}.${key}`)),
]);
/** Outlines and gates of the edits of a town, which their records (cityCodeRecords.ts) write on a half-metre grid. */
const DRAWN = split([...['layout.overrides.quarters', 'parcels.overrides.blocks', 'parcels.overrides.parcels'].flatMap(edits => GEOMETRY_KEYS.map(key => `urban.local.*.${edits}.*.${key}`)), ...WALL_GEOMETRY_KEYS.map(key => `urban.local.*.layout.overrides.walls.*.${key}`)]);

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => !!value && typeof value === 'object' && !Array.isArray(value) && !ArrayBuffer.isView(value);
/** Equal as JSON, whatever the order of the keys. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, i) => same(value, b[i]));
  return isFields(a) && isFields(b) && [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key => same(a[key], b[key]));
}
/** The value without what stays out of a code; undefined when nothing is left to say. */
function portable(value: unknown, path: string[]): unknown {
  if (value === undefined || matches(LEFT_OUT, path)) return undefined;
  if (ArrayBuffer.isView(value)) throw new Error(`Edit not in the share code: ${path.join('.')}`);
  if (!isFields(value)) return value;
  const kept: Fields = {};
  for (const key of Object.keys(value)) {
    const child = portable(value[key], [...path, key]);
    if (child !== undefined) kept[key] = child;
  }
  return Object.keys(kept).length || (!Object.keys(value).length && !matches(HOLDERS, path)) ? kept : undefined;
}

/** What `decoded`, the recipe read back from the compact sections, lacks or has in excess. */
export function codeRemainder(settings: V2Settings, decoded: V2Settings): RemainderEntry[] {
  const out: RemainderEntry[] = [];
  const compare = (wanted: unknown, got: unknown, path: string[]): void => {
    if (wanted === got || matches(LEFT_OUT, path) || (got !== undefined && matches(DRAWN, path))) return;
    const value = portable(wanted, path),
      read = portable(got, path);
    // Group by group, except a group to add, empty or remove at once: one that holds header choices is never replaced.
    if (isFields(got) && (wanted === undefined || isFields(wanted)) && (Object.keys(wanted ?? {}).length || !same(read, got))) {
      for (const key of [...new Set([...Object.keys(wanted ?? {}), ...Object.keys(got)])].sort()) compare(wanted?.[key], got[key], [...path, key]);
      return;
    }
    if (!same(value, read)) out.push(value === undefined ? [path] : [path, value]);
  };
  compare(settings, decoded, []);
  return out;
}

const INHERITED = new Set(['__proto__', 'constructor', 'prototype']);
const isKey = (key: unknown): key is string => typeof key === 'string' && key.length > 0 && key.length <= 500 && !INHERITED.has(key);
/** Every setting of the value may travel: a code never sets a server address or a raster. */
const allowed = (value: unknown, path: string[]): boolean => !matches(LEFT_OUT, path) && (!isFields(value) || Object.keys(value).every(key => isKey(key) && allowed(value[key], [...path, key])));
export const isRemainder = (value: unknown): value is RemainderEntry[] =>
  Array.isArray(value) &&
  value.every(
    entry =>
      Array.isArray(entry) && (entry.length === 1 || entry.length === 2) && Array.isArray(entry[0]) && entry[0].length > 0 && entry[0].length <= 40 && entry[0].every(isKey) && entry[0].every((_, i) => !matches(LEFT_OUT, entry[0].slice(0, i + 1))) && allowed(entry[1], entry[0]),
  );

export function applyRemainder(settings: V2Settings, remainder: readonly RemainderEntry[]): void {
  for (const [path, value] of remainder) {
    let at = settings as unknown as Fields;
    for (const key of path.slice(0, -1)) {
      const next = (at[key] ??= {});
      if (!isFields(next)) throw new Error(`Not a group of settings: ${path.join('.')}`);
      at = next;
    }
    const last = path[path.length - 1];
    if (value === undefined) delete at[last];
    else at[last] = value;
  }
}

/** The recipe has one of these settings, and it says something. */
export function holdsAny(settings: V2Settings, { paths }: LeftOut): boolean {
  return paths.some(path => {
    const value = path.split('.').reduce<unknown>((at, key) => (isFields(at) ? at[key] : undefined), settings);
    return isFields(value) || Array.isArray(value) ? Object.keys(value).length > 0 : !!value;
  });
}
