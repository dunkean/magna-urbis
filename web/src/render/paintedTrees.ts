/** Painted map town trees: which brush of the painted tree atlas (assets/painted-trees/runtime) a town tree takes, and
 * its tint. The Rust ground kernel samples the same atlas for the woods, orchards and hedges outside the towns.
 *
 * A family grows where the manifest says: the map's biome first, then the town culture, the tree's placement and land
 * use. Bare winter crowns stand in for the deciduous families as the leaves fall; the flowering garden trees only
 * come out in spring. */
import atlas from './assets/painted-trees/runtime/atlas.json';
import { winterLeaf, AUTUMN_LEAF, SPRING_LEAF } from './cityGrove';
import { mapCrownSeason, mapGroundSnow, mapSeasonKey } from './seasonPalette';
import { VEGETATION_BRUSH_SCALE, vegetationPick } from './ground/modules/vegetationMix';
import { climateZoneOf, type ClimateZone } from '../../../rust/bridge/terrainClimate';
import { forestHash } from '../../../rust/bridge/terrainForest';

type Rgb = [number, number, number];
/** Where a town tree stands. */
export type TreeSite = 'yard' | 'court' | 'park' | 'square' | 'grove' | 'dwelling';
/** The manifest's placements (best first) and land use of each site. */
const SITES: Readonly<Record<TreeSite, { placements: readonly string[]; landUse?: string }>> = {
  yard: { placements: ['yard', 'plot'], landUse: 'garden' },
  court: { placements: ['court', 'yard'], landUse: 'garden' },
  park: { placements: ['park'], landUse: 'commons' },
  square: { placements: ['street', 'park'] },
  grove: { placements: ['town-grove'], landUse: 'forest' },
  dwelling: { placements: ['tree-dwelling', 'town-grove'], landUse: 'forest' },
};
interface Family {
  name: string;
  first: number;
  count: number;
  /** Cell side over the crown radius. */
  side: number;
  tint: Rgb;
  biomes: ReadonlySet<string>;
  cultures: ReadonlySet<string>;
  landUses: ReadonlySet<string>;
  placements: readonly string[];
  /** A crown with a trunk under it (the manifest's renderer kinds); shrubs, clumps and succulents have none. */
  tree: boolean;
  deciduous: boolean;
  conifer: boolean;
  palm: boolean;
}
const rgbOf = (hex: string): Rgb => {
  const v = parseInt(hex.slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};
const FAMILIES: readonly Family[] = Object.entries(atlas.families).map(([name, f]) => ({
  name,
  first: f.first,
  count: f.count,
  side: 1 / f.radius,
  tint: rgbOf(f.tint),
  biomes: new Set(f.biomes),
  cultures: new Set(f.cultures),
  landUses: new Set(f.landUses),
  placements: f.placements,
  tree: f.crownKinds.length > 0,
  // Olive keeps its leaves; a poplar shares its brushes with the evergreen cypress.
  deciduous: f.crownKinds.length === 1 && f.crownKinds[0] === 'broadleaf' && name !== 'olive',
  conifer: f.crownKinds[0] === 'conifer',
  palm: f.crownKinds[0] === 'palm',
}));
const family = (name: string): Family => FAMILIES.find(f => f.name === name)!;
const BARE = family('bare-winter'),
  FLOWERING = family('flowering-garden');
/** Families a town never plants on its own: the seasonal stand-in and the hedgerows of the ground. */
const UNPLANTED = new Set([BARE, family('hedge-clump')]);
export const TREE_ATLAS = { columns: atlas.columns, rows: Math.ceil(atlas.brushes / atlas.columns), cell: 64 } as const;

function mix(seed: number, salt: number): number {
  let h = Math.imul(seed ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The families of the best fit: culture over placement over land use, and a tree over a shrub. */
const tiers = new Map<string, readonly Family[]>();
function candidates(biome: string, culture: string, site: TreeSite, spring: boolean): readonly Family[] {
  const key = `${biome}|${culture}|${site}|${spring ? 1 : 0}`;
  const held = tiers.get(key);
  if (held) return held;
  const { placements, landUse } = SITES[site];
  const planted = FAMILIES.filter(f => !UNPLANTED.has(f) && f.placements.length && (spring || f !== FLOWERING));
  const local = planted.filter(f => f.biomes.has(biome));
  let best = -1,
    list: Family[] = [];
  for (const f of local.length ? local : planted) {
    const score = (f.cultures.has(culture) ? 8 : 0) + (placements.some(p => f.placements.includes(p)) ? 4 : 0) + (landUse && f.landUses.has(landUse) ? 2 : 0) + (f.tree ? 3 : 0);
    if (score > best) [best, list] = [score, []];
    if (score === best) list.push(f);
  }
  tiers.set(key, list);
  return list;
}

/** The season of the town trees: leaf cover, the spring and autumn tints, the snow on the crowns. */
export interface TreeSeason {
  key: string;
  leaf: number;
  spring: number;
  autumn: number;
  snow: number;
}
export function treeSeason(altitude: number): TreeSeason {
  const s = mapCrownSeason(),
    ground = mapGroundSnow(altitude),
    leaf = Math.max(0, Math.min(1, s.leaf));
  return { key: `${mapSeasonKey()}|${ground.toFixed(3)}`, leaf, spring: s.spring, autumn: s.autumn, snow: Math.min(1, ground * s.crownSnow * 1.25) };
}

export interface TreeBrush {
  /** Atlas cell, in manifest order. */
  brush: number;
  /** Half the side of the cell on the ground, per metre of crown radius. */
  half: number;
  /** Display colour the neutral shade multiplies, 0..1. */
  tint: Rgb;
  /** Snow settled on the lit clumps, 0..1. */
  snow: number;
  /** Turn of the stamp (radians) and its mirror across the northwest–southeast diagonal: the brushes carry their
   * northwest light, which a small turn and this mirror keep. */
  turn: number;
  mirror: boolean;
}
const TOWN_ZONES: Readonly<Record<string, ClimateZone>> = { forest: 'nordic', desert: 'desert', tropical: 'tropical', steppe: 'steppe', tundra: 'arctic' };

/** One specimen for both the inked town stamp and its billboard. Brush and leaf-fall draw are stable across seasons. */
export function inkedTownSpecimen(tree: { seed: number; site: TreeSite }, biome: string | undefined, value: number) {
  const hash = forestHash(tree.seed | 0, 17, 0, 0x5eed) >>> 0;
  const pick = vegetationPick(climateZoneOf(biome) ?? TOWN_ZONES[biome ?? ''] ?? 'temperate', tree.site === 'park' || tree.site === 'square' ? 0 : 3, 0, hash);
  const shade = value * (0.92 + 0.16 * mix(tree.seed, 4));
  return { ...pick, draw: (hash >>> 24) & 255, tint: pick.tint.map(c => Math.min(1, c * shade)) as Rgb };
}

export function inkedTownTreeBrush(tree: { seed: number; site: TreeSite }, biome: string | undefined, season: TreeSeason, value: number): TreeBrush {
  const pick = inkedTownSpecimen(tree, biome, value);
  const bare = pick.sheds && pick.draw / 256 >= season.leaf;
  const tint = pick.sheds && !bare ? seasonalTint(pick.tint, season) : pick.tint;
  return { brush: bare ? pick.bare : pick.index, half: 0.5 / VEGETATION_BRUSH_SCALE, tint, snow: season.snow, turn: pick.turn, mirror: pick.mirror };
}

function seasonalTint(tint: Readonly<Rgb>, season: TreeSeason): Rgb {
  const k = 0.35 * season.autumn,
    j = 0.15 * season.spring;
  return tint.map((c, i) => (c + (AUTUMN_LEAF[i] - c) * k) * (1 - j) + SPRING_LEAF[i] * j) as Rgb;
}

/** The family of a town tree; `flowering`: with the garden trees that come out in spring. */
export const townTreeFamily = (tree: { seed: number; culture: string; site: TreeSite }, biome: string | undefined, flowering = false): Readonly<Family> => {
  const list = candidates(biome ?? 'temperate', tree.culture, tree.site, flowering);
  return list[Math.floor(mix(tree.seed, 1) * list.length)] ?? FAMILIES[0];
};

/** The brush and tint of a town tree. `value`: the palette's display-space value. */
export function townTreeBrush(tree: { seed: number; culture: string; site: TreeSite }, biome: string | undefined, season: TreeSeason, value: number, flowering = season.spring >= 0.5): TreeBrush {
  let f = townTreeFamily(tree, biome, flowering);
  const deciduous = f.deciduous;
  // The leaves fall tree by tree, not all at one date.
  // The trees a forest town lives in keep theirs (cityGrove.ts winterLeaf).
  const kept = tree.site === 'grove' || tree.site === 'dwelling';
  if (deciduous && !kept && mix(tree.seed, 2) >= season.leaf) f = BARE;
  const variant = Math.floor(mix(tree.seed, 3) * f.count);
  const leaves = deciduous && f !== BARE ? seasonalTint(f.tint, season) : f.tint,
    tint = kept && deciduous ? winterLeaf(leaves, season.leaf) : leaves;
  // The per-tree colour variation of the woods: a little lighter or darker, never another hue.
  const shade = value * (0.92 + 0.16 * mix(tree.seed, 4));
  return { brush: f.first + variant, half: f.side / 2, tint: tint.map(c => Math.min(1, c * shade)) as Rgb, snow: season.snow * (deciduous && !kept ? 0.55 + 0.45 * season.leaf : 1), turn: (mix(tree.seed, 5) - 0.5) * 0.7, mirror: mix(tree.seed, 6) < 0.5 };
}
