/** Painted map town trees: which brush of the painted tree atlas (assets/painted-trees/runtime) a town tree takes, and
 * its tint. The Rust ground kernel samples the same atlas for the woods, orchards and hedges outside the towns.
 *
 * A family grows where the manifest says: the map's climate and the tree's place first, then what the town culture prefers
 * among those. Bare winter crowns stand in for the deciduous families as the leaves fall; the flowering garden trees only
 * come out in spring. */
import atlas from './assets/painted-trees/runtime/atlas.json';
import { winterLeaf, AUTUMN_LEAF, SPRING_LEAF } from './cityGrove';
import { mapCrownSeason, mapGroundSnow, mapSeasonKey, mapClimateZone } from './seasonPalette';
import { VEGETATION_BRUSH_SCALE, vegetationMarks, vegetationPick } from './ground/modules/vegetationMix';
import { VEGETATION_FAMILIES } from './ground/modules/vegetationAtlas';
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
  FLOWERING = family('flowering-garden'),
  FRUIT = family('fruit-orchard');
/** Families a town never plants on its own: the seasonal stand-in and the hedgerows of the ground. */
const UNPLANTED = new Set([BARE, family('hedge-clump')]);
export const TREE_ATLAS = { columns: atlas.columns, rows: Math.ceil(atlas.brushes / atlas.columns), cell: 64 } as const;

function mix(seed: number, salt: number): number {
  let h = Math.imul(seed ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Families that only grow in some climates, closer than the biomes of the manifest say: fir in the cold, olive and umbrella pine in the south. */
const COLD: ReadonlySet<string> = new Set(['forest', 'tundra', 'nordic', 'alpine', 'arctic']),
  SOUTH: ReadonlySet<string> = new Set(['desert', 'steppe', 'mediterranean']),
  CLIMATES: Readonly<Record<string, ReadonlySet<string>>> = { spruce: COLD, olive: SOUTH, 'umbrella-pine': new Set(['mediterranean']), baobab: new Set(['savanna', 'tropical']), bamboo: new Set(['tropical']) },
  /** Hardy families a town brings to other climates when they belong to its culture. */
  BROUGHT: ReadonlySet<string> = new Set(['bamboo']);
/** What a garden holds, as parts of its trees: a choice by eye, not a count (1 for the families left out). */
const GARDEN_PARTS: Readonly<Record<string, number>> = { 'fruit-orchard': 6, olive: 4, 'date-palm': 3, 'narrow-cypress-poplar': 2, 'coconut-palm': 2, 'shrub-bush': 1.5 },
  /** The same for squares and parks: broad crowns first. */
  TREE_PARTS: Readonly<Record<string, number>> = { 'broadleaf-large': 4, 'broadleaf-medium': 3, 'umbrella-pine': 4, 'jungle-broadleaf': 4, willow: 0.5, 'flowering-garden': 0.5 };
/** How much more often a town plants a tree of its own culture, among those that suit the climate and the place. */
const OWN_TREES = 4;

type Share = readonly [family: Family, upTo: number];
const shares = new Map<string, readonly Share[]>();
/** The families of a place and their shares: first what lives in this climate and suits this place, then the culture's preference among them. */
export function townFamilies(biome: string, culture: string, site: TreeSite, zone = mapClimateZone()): readonly Share[] {
  const key = `${biome}|${zone ?? ''}|${culture}|${site}`;
  const held = shares.get(key);
  if (held) return held;
  const { placements, landUse } = SITES[site],
    garden = landUse === 'garden',
    grows = (f: Family) => f.biomes.has(biome) && (!CLIMATES[f.name] || (BROUGHT.has(f.name) && f.cultures.has(culture)) || CLIMATES[f.name].has(biome) || (!!zone && CLIMATES[f.name].has(zone))),
    planted = FAMILIES.filter(f => !UNPLANTED.has(f) && f.placements.length && grows(f)),
    suited = planted.filter(f => placements.some(p => f.placements.includes(p)) && (garden ? ['garden', 'orchard', 'commons'].some(use => f.landUses.has(use)) : f.tree)),
    list: Share[] = [];
  let sum = 0;
  for (const f of suited.length ? suited : planted) {
    // A garden keeps a few trees of the commons.
    const part = garden ? (GARDEN_PARTS[f.name] ?? 1) * (f.landUses.has('garden') ? 1 : 0.3) : (TREE_PARTS[f.name] ?? 1) * (landUse && !f.landUses.has(landUse) ? 0.3 : 1);
    list.push([f, (sum += part * (f.cultures.has(culture) ? OWN_TREES : 1))]);
  }
  for (const share of list) (share as [Family, number])[1] /= sum;
  shares.set(key, list);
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
  /** The number of its drawn crown (vegetation/drawnCrown.ts). */
  seed?: number;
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
  return { brush: bare ? pick.bare : pick.index, half: 0.5 / VEGETATION_BRUSH_SCALE, tint, snow: season.snow, turn: pick.turn, mirror: pick.mirror, seed: pick.draw };
}

/** The mark of a town tree on a drawn sheet: the specimen, its crown's number and the tone of its wash (0..1). */
export function paperTownSpecimen(tree: { seed: number }, zone: ClimateZone) {
  const hash = forestHash(tree.seed | 0, 17, 0, 0x5eed) >>> 0,
    family = VEGETATION_FAMILIES[vegetationMarks(zone)[0]];
  return { brush: family.first + (hash % family.count), seed: (hash >>> 8) & 255, tone: hash >>> 24 };
}
export function paperTownMark(tree: { seed: number }, biome: string | undefined, season: TreeSeason): TreeBrush {
  const { brush, seed, tone } = paperTownSpecimen(tree, climateZoneOf(biome) ?? TOWN_ZONES[biome ?? ''] ?? 'temperate');
  // paperMarks.glsl paperMark: how far the wash goes to the ink.
  return { brush, half: 0.5 / VEGETATION_BRUSH_SCALE, tint: [0.06 + (0.32 * tone) / 256, 0, 0], snow: season.snow, turn: 0, mirror: false, seed };
}

function seasonalTint(tint: Readonly<Rgb>, season: TreeSeason): Rgb {
  const k = 0.35 * season.autumn,
    j = 0.15 * season.spring;
  return tint.map((c, i) => (c + (AUTUMN_LEAF[i] - c) * k) * (1 - j) + SPRING_LEAF[i] * j) as Rgb;
}

/** The family of a town tree; `flowering`: with the garden trees that come out in spring. */
export const townTreeFamily = (tree: { seed: number; culture: string; site: TreeSite }, biome: string | undefined, flowering = false): Readonly<Family> => {
  const draw = mix(tree.seed, 1),
    found = townFamilies(biome ?? 'temperate', tree.culture, tree.site).find(([, upTo]) => draw < upTo)?.[0] ?? FAMILIES[0];
  // A flowering cherry is a green fruit tree out of its season.
  return found === FLOWERING && !flowering ? FRUIT : found;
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
