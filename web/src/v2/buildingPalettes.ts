/**
 * Named palettes of roof and wall colours and materials, and where the user applies them: a town, a quarter, a block,
 * a lot or one house, the closest one winning. Rural sites have their own assignments.
 *
 * Display only. No engine request and no generation key reads them; `buildingPaints` turns them into the paint of each
 * house, which the town items carry to every view (render/city/model/paint.ts).
 */
import type { Farmstead, World } from '../gen/types';
import { featureNameKey, pointKey } from '../gen/names/identity';
import type { Layout } from '../../../rust/bridge/urban';
import { blockEditKey } from '../../../rust/bridge/urbanBlockEdits';
import { quarterEditKey } from '../../../rust/bridge/urbanQuarterEdits';
import { buildingPaintHash } from '../render/buildingPalette';
import { isHouseWear, type HouseWearChoice, type WearSetting } from '../render/houseWear';
import { COVERS, WALLS } from '../render/city3d/materials';
import type { BuildingPaint, BuildingPaints } from '../render/city/model/paint';
import { nativeCityRecords } from './nativeProducts';
import { copyBuildingId, nativeSceneEditsOf } from './nativeSceneEdits';
import { townUrban } from './edits';
import { activityHouse, activitySitesOf } from './activitySites';
import { STANDALONE_TAG } from './standaloneBuildings';
import { farmId } from '../render/farmTrees';

/** One colour of a palette. A material alone has its natural colour; a colour alone keeps the material of the house. */
export interface PaletteSwatch {
  material?: string;
  /** "#rrggbb". */
  color?: string;
  /** How many houses take it, against the other swatches (1). */
  share?: number;
}
/** An empty list leaves the roofs, or the walls, to the culture. */
export interface BuildingPalette {
  id: string;
  name: string;
  roofs: PaletteSwatch[];
  walls: PaletteSwatch[];
}
export type PaletteLevel = 'town' | 'quarters' | 'blocks' | 'parcels' | 'buildings';
/** Palette ids by place. `CULTURE_COLOURS` stops the inheritance: the house keeps the colours of its culture. */
export interface TownPalettes extends Partial<Record<Exclude<PaletteLevel, 'town'>, Record<string, string>>> {
  town?: string;
}
export interface PaletteSettings {
  library: BuildingPalette[];
  towns: Record<string, TownPalettes>;
  /** One assignment per farm, standalone house or isolated activity site. */
  sites?: Record<string, string>;
  /** How worn the houses are, chosen for the same places in the same way (houseWear.ts). */
  wear?: Pick<PaletteSettings, 'towns' | 'sites'>;
}
export type PaletteTarget =
  | {
      town: string;
      level: PaletteLevel;
      /** Of the quarter, block, lot or house. */
      id?: string;
    }
  | { level: 'sites'; id: string; town?: never };
export const CULTURE_COLOURS = 'culture';

const materials = (of: Record<string, unknown>, ...not: string[]): string[] => Object.keys(of).filter(name => !not.includes(name));
export const ROOF_MATERIALS = materials(COVERS, 'snow', 'ruin', 'fungal');
export const WALL_MATERIALS = materials(WALLS, 'wood');

const swatches = (...list: [material: string, color: string, share?: number][]): PaletteSwatch[] => list.map(([material, color, share]) => ({ material, color, ...(share ? { share } : {}) }));
const preset = (id: string, name: string, roofs: PaletteSwatch[], walls: PaletteSwatch[]): BuildingPalette => ({ id: `preset:${id}`, name, roofs, walls });
/** Ready-made palettes; their names are texts of the page. */
export const PRESET_PALETTES: readonly BuildingPalette[] = [
  preset('terracotta', 'Terracotta and lime', swatches(['tile', '#b5694a', 3], ['tile', '#a0563c', 2], ['tile', '#c27f5c']), swatches(['plaster', '#ece2cc', 3], ['plaster', '#dfcda8', 2], ['plaster', '#d9b596'])),
  preset('slate', 'Slate and granite', swatches(['slate', '#59636c', 3], ['slate', '#6b757c', 2], ['slate', '#4a525a']), swatches(['stone', '#a9a69c', 3], ['stone', '#928f88', 2], ['plaster', '#d8d4c8'])),
  preset('thatch', 'Thatch and cob', swatches(['thatch', '#b89f6a', 3], ['thatch', '#9c875d', 2], ['reed', '#8a7b5c']), swatches(['earth', '#cdb48a', 3], ['wattle', '#b99a72', 2], ['plaster', '#e4d8bd'])),
  preset('baltic', 'Baltic brick', swatches(['tile', '#9a4a38', 3], ['tile', '#7e3b30', 2], ['slate', '#56595c']), swatches(['brick', '#a65744', 4], ['brick', '#8a4538', 2], ['plaster', '#e3d6b8'])),
  preset('island', 'Whitewash and blue roofs', swatches(['plaster', '#3f74a8', 2], ['plaster', '#5a90bd'], ['plaster', '#efece2', 3]), swatches(['plaster', '#f5f2ea', 4], ['plaster', '#e6ecef'])),
  preset('medina', 'Ochre medina', swatches(['earth', '#c69a68', 3], ['earth', '#b58353', 2], ['plaster', '#d9bd92']), swatches(['earth', '#c98f5e', 3], ['earth', '#b87549', 2], ['plaster', '#dfb98a'])),
  preset('fishing', 'Painted timber harbour', swatches(['shingle', '#5b5a55', 2], ['slate', '#474d52', 2], ['turf', '#76834f']), swatches(['timber', '#a23b2e', 3], ['timber', '#d6a441', 2], ['timber', '#e9e4d6', 2], ['timber', '#4f7488'])),
  preset('copper', 'Copper and pale stone', swatches(['metal', '#6fa08c', 3], ['metal', '#86b09c', 2], ['lead', '#737d80']), swatches(['ashlar', '#ddd2b8', 3], ['ashlar', '#cbbd9f', 2])),
];

export const findPalette = (settings: PaletteSettings | undefined, id: string | undefined): BuildingPalette | undefined => (id === undefined ? undefined : (settings?.library.find(palette => palette.id === id) ?? PRESET_PALETTES.find(palette => palette.id === id)));
export const assignedPalette = (settings: PaletteSettings | undefined, { town, level, id }: PaletteTarget): string | undefined => {
  if (level === 'sites') return settings?.sites?.[id];
  const own = settings?.towns[town];
  return level === 'town' ? own?.town : own?.[level]?.[id ?? ''];
};

// ---------------------------------------------------------------- changes: each returns new settings (the painted houses are kept by identity)
const EMPTY: PaletteSettings = { library: [], towns: {} };
/** `palette`: an id, or nothing to inherit. */
export function assignPalette(settings: PaletteSettings = EMPTY, { town, level, id }: PaletteTarget, palette?: string): PaletteSettings {
  if (level === 'sites') {
    const { sites, ...rest } = settings;
    const next = { ...sites };
    if (palette === undefined) delete next[id];
    else next[id] = palette;
    return Object.keys(next).length ? { ...rest, sites: next } : rest;
  }
  const next: TownPalettes = { ...settings.towns[town] };
  if (level === 'town') next.town = palette;
  else {
    const { [id ?? '']: _, ...others } = next[level] ?? {};
    next[level] = palette === undefined ? others : { ...others, [id ?? '']: palette };
    if (!Object.keys(next[level]!).length) delete next[level];
  }
  if (next.town === undefined) delete next.town;
  const { [town]: _, ...towns } = settings.towns;
  return { ...settings, towns: Object.keys(next).length ? { ...towns, [town]: next } : towns };
}
/** The degree of wear chosen for a place: `choice`, or nothing to inherit. */
export function assignWear(settings: PaletteSettings = EMPTY, target: PaletteTarget, choice?: HouseWearChoice): PaletteSettings {
  const { towns, sites } = assignPalette({ ...EMPTY, ...settings.wear }, target, choice),
    { wear: _, ...rest } = settings;
  return Object.keys(towns).length || sites ? { ...rest, wear: { towns, ...(sites ? { sites } : {}) } } : rest;
}
const wearSettings = (settings: PaletteSettings | undefined): PaletteSettings | undefined => settings?.wear && { library: [], ...settings.wear };
export function assignedWear(settings: PaletteSettings | undefined, target: PaletteTarget): HouseWearChoice | undefined {
  const choice = assignedPalette(wearSettings(settings), target);
  return isHouseWear(choice) ? choice : undefined;
}
/** What `target` shows without a choice of its own. */
export function inheritedWear(world: World | undefined, settings: PaletteSettings | undefined, target: PaletteTarget): HouseWearChoice {
  for (const place of palettePath(world, target)) {
    const choice = assignedWear(settings, place);
    if (choice) return choice;
  }
  return 'auto';
}
export function savePalette(settings: PaletteSettings = EMPTY, palette: BuildingPalette): PaletteSettings {
  const known = settings.library.some(each => each.id === palette.id);
  return { ...settings, library: known ? settings.library.map(each => (each.id === palette.id ? palette : each)) : [...settings.library, palette] };
}
/** Where it was applied inherits again. */
export function removePalette(settings: PaletteSettings = EMPTY, palette: string): PaletteSettings {
  let next: PaletteSettings = { ...settings, library: settings.library.filter(each => each.id !== palette) };
  for (const [id, applied] of Object.entries(settings.sites ?? {})) if (applied === palette) next = assignPalette(next, { level: 'sites', id });
  for (const [town, { town: own, ...levels }] of Object.entries(settings.towns)) {
    if (own === palette) next = assignPalette(next, { town, level: 'town' });
    for (const [level, places] of Object.entries(levels)) for (const [id, applied] of Object.entries(places)) if (applied === palette) next = assignPalette(next, { town, level: level as PaletteLevel, id });
  }
  return next;
}

// ---------------------------------------------------------------- the paint of each house
/** An even draw between 0 and 1 from the house's id alone: the same in every view and after any edit elsewhere. */
function draw(id: string): number {
  let h = buildingPaintHash(id);
  h = Math.imul(h ^ (h >>> 16), 0x21f0aaad);
  h = Math.imul(h ^ (h >>> 15), 0x735a2d97);
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
}
function pick(list: readonly PaletteSwatch[], id: string): PaletteSwatch | undefined {
  let left = draw(id) * list.reduce((sum, swatch) => sum + (swatch.share ?? 1), 0);
  return list.find(swatch => (left -= swatch.share ?? 1) < 0) ?? list.at(-1);
}
/** One object per paint: the views compare paints by identity. */
const paints = new Map<string, BuildingPaint>();
function shared(paint: BuildingPaint): BuildingPaint {
  const key = JSON.stringify([paint.cover, paint.roof, paint.wall, paint.wallColor, paint.wear, paint.ownWear, paint.strain]);
  let held = paints.get(key);
  if (!held) paints.set(key, (held = paint));
  return held;
}
export function housePaint(palette: BuildingPalette, building: string): BuildingPaint | undefined {
  const roof = pick(palette.roofs, building + '/roof'),
    wall = pick(palette.walls, building + '/wall'),
    paint: BuildingPaint = { cover: roof?.material, roof: roof?.color, wall: wall?.material, wallColor: wall?.color };
  return Object.values(paint).some(Boolean) ? shared(paint) : undefined;
}

export const quarterPaletteId = (layout: Layout, index: number): string => quarterEditKey(layout, index);
export const blockPaletteId = (layout: Layout, index: number): string => blockEditKey(layout, index) ?? String(index);
/** The places that hold `target`, the closest first: what it inherits from. */
export function palettePath(world: World | undefined, { town, level, id }: PaletteTarget): PaletteTarget[] {
  if (level === 'sites') return [];
  const city = nativeCityRecords(world)?.[town],
    layout = city?.layouts[0],
    path: PaletteTarget[] = [],
    copied = level === 'buildings' && world ? nativeSceneEditsOf(townUrban(world, town))?.copies.find(part => copyBuildingId(part.nativeId ?? 'house', part.copyId) === id) : undefined,
    lot = level === 'buildings' ? city?.scene?.buildings.find(building => building.id === (copied?.nativeId ?? id))?.parcel_id : id;
  if (copied?.paletteSource) path.push({ town, level: 'buildings', id: copied.paletteSource });
  if (copied?.nativeId) path.push({ town, level: 'buildings', id: copied.nativeId });
  if (level === 'buildings' && lot) path.push({ town, level: 'parcels', id: lot });
  const block = level === 'buildings' || level === 'parcels' ? city?.partitions?.[0]?.parcels.find(parcel => parcel.id === lot)?.block : level === 'blocks' ? layout?.blocks.findIndex((_, i) => blockPaletteId(layout, i) === id) : undefined,
    quarter = block === undefined ? undefined : layout?.blocks[block]?.quarter;
  if (layout && block !== undefined && level !== 'blocks' && layout.blocks[block]) path.push({ town, level: 'blocks', id: blockPaletteId(layout, block) });
  if (layout && quarter !== undefined) path.push({ town, level: 'quarters', id: quarterPaletteId(layout, quarter) });
  if (level !== 'town') path.push({ town, level: 'town' });
  return path;
}
/** The palette `target` shows without one of its own. */
export function inheritedPalette(world: World | undefined, settings: PaletteSettings | undefined, target: PaletteTarget): BuildingPalette | undefined {
  for (const place of palettePath(world, target)) {
    const id = assignedPalette(settings, place),
      palette = findPalette(settings, id);
    if (palette || id === CULTURE_COLOURS) return palette;
  }
  return undefined;
}

// The volume id follows the position. The assignment and the swatch follow the farm through a move.
export const farmPaletteId = (farm: Farmstead): string => farm.tags?.find(tag => tag.startsWith(`${STANDALONE_TAG}:`)) ?? farm.nameKey ?? featureNameKey({ ...farm }, 'farm', pointKey(farm.pos));
export function sitePaletteTarget(world: World | undefined, kind: 'farm' | 'isolated', index: number): PaletteTarget | undefined {
  if (kind === 'farm') {
    const farm = world?.landuse?.farmsteads[index];
    return farm?.buildings.length ? { level: 'sites', id: farmPaletteId(farm) } : undefined;
  }
  const site = activitySitesOf(world)[index];
  return site?.buildings.some(activityHouse) ? { level: 'sites', id: `activity:${site.id}` } : undefined;
}

/** A paint with the age chosen for its house. */
const aged = (paint: BuildingPaint | undefined, { wear, ownWear, strain }: WearSetting): BuildingPaint | undefined => (wear || strain ? shared({ ...paint, wear, ...(wear && ownWear ? { ownWear } : {}), strain }) : paint);
/** Farms have their own flat drawing pass. Its cached recording changes only with these paints. */
const rural = new WeakMap<World, { settings: PaletteSettings; paints: BuildingPaints; key: string }>();
export function farmPaints(world: World, settings: PaletteSettings | undefined) {
  if (!settings?.sites && !settings?.wear?.sites) return;
  const held = rural.get(world);
  if (held?.settings === settings) return held;
  const paints = new Map<string, BuildingPaint>();
  for (const farm of world.landuse?.farmsteads ?? []) {
    const key = farmPaletteId(farm),
      palette = findPalette(settings, settings.sites?.[key]),
      wear = assignedWear(settings, { level: 'sites', id: key });
    if (!palette && !wear) continue;
    const id = farmId(farm);
    // All the wings of a single placed house share a swatch. Farm outbuildings have their own draws.
    (farm.parts?.length ? farm.parts : farm.buildings).forEach((_, i) => {
      const paint = aged(palette && housePaint(palette, key.startsWith(`${STANDALONE_TAG}:`) ? key : `${key}:${i}`), { wear, ownWear: true });
      if (paint) paints.set(`${id}:${i}`, paint);
    });
  }
  const next = { settings, paints, key: paints.size ? JSON.stringify([...paints]) : '' };
  rural.set(world, next);
  return next;
}

/** What a house takes from its places: its own, its lot's, its block's, its quarter's, its town's. Each block is asked once. */
function handedDown(own: TownPalettes, applied: (id: string | undefined) => string | undefined, layout: Layout | undefined): (id: string, parcel: string, block: number | undefined) => string | undefined {
  const blocks = new Map<number | undefined, string | undefined>();
  const fromBlock = (index: number | undefined): string | undefined => {
    if (!blocks.has(index)) {
      const block = index === undefined ? undefined : layout?.blocks[index],
        known = (level: 'quarters' | 'blocks', id: () => string): string | undefined => (own[level] && block ? applied(own[level][id()]) : undefined);
      blocks.set(index, known('blocks', () => blockPaletteId(layout!, index!)) ?? known('quarters', () => quarterPaletteId(layout!, block!.quarter)) ?? applied(own.town));
    }
    return blocks.get(index);
  };
  return (id, parcel, block) => applied(own.buildings?.[id]) ?? applied(own.parcels?.[parcel]) ?? fromBlock(block);
}
/** How much a town that loses its people lets its houses go: its state, or the share of empty houses it was given. */
const strainOf = (context: { state?: string; decay?: number | null } | undefined): number | undefined => {
  const state = context?.state === 'declining' ? 0.6 : context?.state === 'abandoned' || context?.state === 'ruined' ? 1 : 0;
  return state ? Math.max(state, Math.min(1, 0.4 + (context?.decay ?? 0))) : undefined;
};
const made = new WeakMap<World, { settings: PaletteSettings | undefined; paints: BuildingPaints | undefined }>();
/** The paint of every painted house of the map, by building id: house > lot > block > quarter > town > culture. */
export function buildingPaints(world: World, settings: PaletteSettings | undefined): BuildingPaints | undefined {
  const held = made.get(world);
  if (held && held.settings === settings) return held.paints;
  const result = new Map<string, BuildingPaint>(farmPaints(world, settings)?.paints);
  if (settings?.sites || settings?.wear?.sites) {
    for (const site of activitySitesOf(world)) {
      const palette = findPalette(settings, settings.sites?.[`activity:${site.id}`]),
        wear = assignedWear(settings, { level: 'sites', id: `activity:${site.id}` });
      if (!palette && !wear) continue;
      site.buildings.forEach((part, i) => {
        if (!activityHouse(part)) return;
        const id = `${site.id}/${i}`,
          paint = aged(palette && housePaint(palette, id), { wear, ownWear: true });
        if (paint) result.set(id, paint);
      });
    }
  }
  // A palette that no longer exists is no choice.
  const palettes = (id: string | undefined): string | undefined => (id === CULTURE_COLOURS || findPalette(settings, id) ? id : undefined),
    degrees = (id: string | undefined): string | undefined => (isHouseWear(id) ? id : undefined);
  for (const [key, city] of Object.entries(nativeCityRecords(world) ?? {})) {
    const own = settings?.towns[key] ?? {},
      old = settings?.wear?.towns[key] ?? {},
      strain = strainOf(city.layouts[0]?.programme?.context);
    if (!city.scene || (!settings?.towns[key] && !settings?.wear?.towns[key] && !strain)) continue;
    const layout = city.layouts[0],
      blockOf = new Map(city.partitions?.[0]?.parcels.map(parcel => [parcel.id, parcel.block])),
      colours = handedDown(own, palettes, layout),
      ages = handedDown(old, degrees, layout);
    for (const { id, parcel_id } of city.scene.buildings) {
      const block = blockOf.get(parcel_id),
        palette = findPalette(settings, colours(id, parcel_id, block)),
        chosen = degrees(old.buildings?.[id]),
        paint = aged(palette && housePaint(palette, id), { wear: (chosen ?? ages(id, parcel_id, block)) as HouseWearChoice | undefined, ownWear: !!chosen, strain });
      if (paint) result.set(id, paint);
    }
    // Copy edits live outside the generated scene. Inherit the exact source swatch until the copy is painted.
    for (const part of nativeSceneEditsOf(townUrban(world, key))?.copies ?? []) {
      const id = copyBuildingId(part.nativeId ?? 'house', part.copyId),
        ownId = palettes(own.buildings?.[id]),
        source = ownId ? id : part.paletteSource,
        selected = source && palettes(own.buildings?.[source]),
        palette = findPalette(settings, selected),
        first = part.nativeId ? result.get(part.nativeId) : undefined,
        chosen = degrees(old.buildings?.[id]) as HouseWearChoice | undefined,
        paint = aged(selected ? palette && housePaint(palette, source!) : first, chosen ? { wear: chosen, ownWear: true, strain } : (first ?? { wear: degrees(old.town) as HouseWearChoice | undefined, strain }));
      if (paint) result.set(id, paint);
    }
  }
  const shown = result.size ? result : undefined;
  made.set(world, { settings, paints: shown });
  return shown;
}

// ---------------------------------------------------------------- a project file
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, longest: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= longest;
const idMap = (value: unknown): boolean => value === undefined || (record(value) && Object.values(value).every(id => text(id, 80)));
export const PALETTE_NAME_LENGTH = 60;
export function validPalettes(value: unknown): value is PaletteSettings {
  if (!record(value) || !Array.isArray(value.library) || value.library.length > 500 || !record(value.towns)) return false;
  const list = (swatches: unknown, known: readonly string[]): boolean =>
    Array.isArray(swatches) &&
    swatches.length <= 24 &&
    swatches.every(
      swatch =>
        record(swatch) &&
        (swatch.material === undefined || known.includes(swatch.material as string)) &&
        (swatch.color === undefined || (typeof swatch.color === 'string' && /^#[0-9a-f]{6}$/i.test(swatch.color))) &&
        (swatch.share === undefined || (Number.isInteger(swatch.share) && (swatch.share as number) >= 1 && (swatch.share as number) <= 99)),
    );
  const towns = (of: Record<string, unknown>): boolean => Object.values(of).every(town => record(town) && (town.town === undefined || text(town.town, 80)) && [town.quarters, town.blocks, town.parcels, town.buildings].every(idMap)),
    wear = value.wear;
  return (
    idMap(value.sites) &&
    (wear === undefined || (record(wear) && idMap(wear.sites) && record(wear.towns) && towns(wear.towns))) &&
    value.library.every(palette => record(palette) && text(palette.id, 80) && text(palette.name, PALETTE_NAME_LENGTH) && list(palette.roofs, ROOF_MATERIALS) && list(palette.walls, WALL_MATERIALS)) &&
    towns(value.towns)
  );
}
