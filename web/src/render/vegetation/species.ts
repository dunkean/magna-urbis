/** The trees of the realistic look: the species, and which of them stands at a place. One choice for the crown the flat map shows and the
 * tree that stands on it: `standSpecies` here and in GLSL (STAND_GLSL) read the same table, stands.json, and the same noise.
 *
 * What the table rests on, for the species that lead and those that accompany them (its figures are ours):
 * beech woods with oak and ash, sac.jncc.gov.uk/habitat/H9130; spruce and fir among beech higher up, bfn.de (Asperulo-Fagetum); alder, willow
 * and ash by water, sac.jncc.gov.uk/habitat/H91E0; oak and ash in hedges, nora.nerc.ac.uk 4798; oak with hornbeam, European Red List G1.Aa;
 * oaks of the steppe, eunis.eea.europa.eu/habitats/10202; spruce, pine and birch in the north, ssb.no/en/lst; holm oak with Aleppo pine, European
 * Red List G2.1; willows of the southern rivers, eunis.eea.europa.eu/habitats/10214. Edges, the arctic, wetlands and the hot zones have no
 * source here. Stand-ins: beech for hornbeam, ash for elm, oak for downy oak, fir for spruce and larch. */
import { CLIMATE_ZONES, type ClimateZone } from '../../../../rust/bridge/terrainClimate';
import shapes from '../world/forest/species/species.json';
import { mapClimateZone } from '../seasonPalette';
import stands from './stands.json';

/** In the order of their numbers, which the instances and the ground carry. The fir is modelled; the others have a strip of pictures. */
export const TREE_SPECIES = [
  'fir',
  'oak',
  'beech',
  'ash',
  'alder',
  'birch',
  'willow',
  'holmOak',
  'aleppoPine',
  'stonePine',
  'cypress',
  'olive',
  'umbrellaAcacia',
  'forkedAcacia',
  'tallPalm',
  'shortPalm',
  'scotsPine',
  'lime',
  'poplar',
  'baobab',
  'cedar',
  'weepingWillow',
  'saguaro',
  'candelabra',
  'pricklyPear',
] as const;
export type TreeSpecies = (typeof TREE_SPECIES)[number];
export const speciesId = (name: TreeSpecies): number => TREE_SPECIES.indexOf(name);
/** Trees with a shape grown by scripts/forest_species.mjs. */
export type GrownSpecies = keyof typeof shapes;
export const SPECIES_SHAPES: Readonly<Partial<Record<TreeSpecies, (typeof shapes)[GrownSpecies]>>> = shapes;

const PLACES = ['low', 'high', 'needleLow', 'needleHigh', 'edge', 'bank', 'hedge'] as const;
type Place = (typeof PLACES)[number];
type Mix = Partial<Record<TreeSpecies, number>>;
/** What the peoples of a map say of its continent, where the same climate grows other plants: cacti in the dry Americas, tree euphorbias in
 * eastern and southern Africa and in Rajasthan. */
export type Flora = 'common' | 'cactus' | 'euphorbia';
const CONTINENTS = ['desertCactus', 'steppeCactus', 'desertEuphorbia', 'savannaEuphorbia'] as const,
  TABLES = [...CLIMATE_ZONES, ...CONTINENTS] as const;
type StandTable = (typeof TABLES)[number];
const STANDS = stands as unknown as Record<StandTable, Record<Place, Mix> & { conifers: [number, number]; open?: number }>;
export const standMix = (zone: StandTable, place: Place): Mix => STANDS[zone][place];
/** Share of the places of open ground where one of these trees stands (cacti between which the ground stays bare), before its clumps. */
export const openStand = (table: number): number => STANDS[TABLES[table]].open ?? 0;
/** Their cover where the climate gives no stand at all. */
export const OPEN_COVER = 0.03;
/** The size (m) of these clumps, the salt of their noise and the band of it they cover. */
export const OPEN_CLUMPS = { metres: 55, salt: 3049, from: -0.25, to: 0.35 } as const;
/** Tables that name the thorn trees of their climate. Elsewhere the climate itself turns a share of the broadleaves into thorns. */
const THORNS = TABLES.map(zone => PLACES.some(place => Object.keys(standMix(zone, place)).some(name => name.endsWith('Acacia'))));
export const ownThorns = (table: number): boolean => THORNS[table];
const MOST = 4;
/** Per zone and place: up to four species, and the share up to which each one reaches. */
const ROWS = TABLES.flatMap(zone =>
  PLACES.map(place => {
    const list = Object.entries(standMix(zone, place)) as [TreeSpecies, number][],
      sum = list.reduce((n, [, part]) => n + part, 0);
    let to = 0;
    const row = list.slice(0, MOST).map(([name, part]) => [speciesId(name), (to += part / sum)]);
    while (row.length < MOST) row.push([row[0][0], 1]);
    row[MOST - 1][1] = 1;
    return row;
  }),
);

/** What gardens, orchards, squares and the warm zones add to the trees of the woods. */
const SUCCULENT: readonly TreeSpecies[] = ['saguaro', 'candelabra', 'pricklyPear'],
  HOT: readonly TreeSpecies[] = ['umbrellaAcacia', 'tallPalm', 'shortPalm'],
  PLANTED: Readonly<Partial<Record<ClimateZone, readonly TreeSpecies[]>>> = {
    temperate: ['poplar', 'lime', 'weepingWillow'],
    continental: ['poplar', 'lime'],
    wetland: ['weepingWillow'],
    mediterranean: ['olive', 'shortPalm'],
    steppe: ['birch', 'poplar', 'pricklyPear'],
    desert: ['shortPalm', 'olive', 'cypress', ...SUCCULENT],
    savanna: [...HOT, 'candelabra'],
    tropical: HOT,
  };
const picturesOf = (zone: ClimateZone): readonly TreeSpecies[] => {
  const found = new Set<TreeSpecies>([
    ...TABLES.filter(name => name === zone || ((CONTINENTS as readonly string[]).includes(name) && name.startsWith(zone))).flatMap(name => PLACES.flatMap(place => Object.keys(standMix(name, place)) as TreeSpecies[])),
    ...(PLANTED[zone] ?? ['willow', 'birch']),
  ]);
  return TREE_SPECIES.filter(name => name !== 'fir' && found.has(name));
};
/** What stands for a species the zone has no picture of. */
const LIKE: Readonly<Partial<Record<TreeSpecies, readonly TreeSpecies[]>>> = {
  oak: ['holmOak'],
  ash: ['holmOak', 'umbrellaAcacia'],
  birch: ['holmOak', 'willow'],
  tallPalm: ['shortPalm'],
  shortPalm: ['tallPalm'],
  forkedAcacia: ['umbrellaAcacia'],
  stonePine: ['aleppoPine'],
  aleppoPine: ['stonePine'],
  olive: ['holmOak', 'willow'],
  holmOak: ['olive', 'oak'],
  cypress: ['poplar', 'birch'],
  poplar: ['cypress', 'birch'],
  lime: ['ash'],
  weepingWillow: ['willow'],
  baobab: ['holmOak'],
  cedar: ['aleppoPine'],
  saguaro: ['candelabra', 'pricklyPear', 'olive'],
  candelabra: ['saguaro', 'olive'],
  pricklyPear: ['candelabra', 'olive'],
  scotsPine: ['stonePine', 'birch'],
};
interface ZoneTrees {
  pictures: readonly TreeSpecies[];
  /** By number: the species drawn for each one, itself where the zone has its picture, and its row in the sheet. */
  drawn: readonly number[];
  rows: readonly number[];
}
const zones = new Map<ClimateZone, ZoneTrees>();
/** Made once per zone: a town asks for every tree it plants. */
const zoneTrees = (zone: ClimateZone): ZoneTrees => {
  let held = zones.get(zone);
  if (!held) {
    const pictures = picturesOf(zone),
      drawn = TREE_SPECIES.map(name => speciesId([name, ...(LIKE[name] ?? []), 'ash' as const, 'birch' as const].find(n => pictures.includes(n)) ?? name));
    zones.set(zone, (held = { pictures, drawn, rows: drawn.map(id => Math.max(0, pictures.indexOf(TREE_SPECIES[id]))) }));
  }
  return held;
};
/** The species whose pictures a zone loads, in the order of their rows. Nine at most (tests/world.forestAtlas.test.ts): 42 MiB at the largest size. */
export const zoneSpecies = (zone: ClimateZone): readonly TreeSpecies[] => zoneTrees(zone).pictures;
/** The species an orchard tree is drawn as, where the realistic trees stand: a small oak is the nearest thing to an old apple tree. */
export const orchardSpecies = (landClass: string | undefined, zone: ClimateZone = 'temperate'): number => zoneTrees(zone).drawn[speciesId(landClass === 'olive' ? 'olive' : 'oak')];
/** An orchard tree keeps to its place in the row: its half width over that of a wild tree of the same crown. */
export const ORCHARD_SPAN = 0.8;
/** Row of each species, by number, in the sheet of a zone. */
export const speciesRows = (zone: ClimateZone): readonly number[] => zoneTrees(zone).rows;
/** Peoples of the dry Americas: the only ones with cacti. Elsewhere the plant of that shape is a euphorbia. */
const CACTUS_PEOPLES = /^(native-|aztec|inca|maya)/,
  EUPHORBIA_PEOPLES = /^(kraal|great-zimbabwe|swahili|ethiopian|rajput)/;
/** The flora of a map: that of its first people from one of those lands. A map without any people has cacti for three seeds in ten. */
export function floraOf(cultures: readonly string[], seed: number): Flora {
  const own = cultures.find(name => CACTUS_PEOPLES.test(name) || EUPHORBIA_PEOPLES.test(name));
  if (own) return CACTUS_PEOPLES.test(own) ? 'cactus' : 'euphorbia';
  return !cultures.length && (Math.imul(seed, 0x9e3779b9) >>> 0) % 10 < 3 ? 'cactus' : 'common';
}
let flora: Flora = 'common';
/** The flora of the displayed map. The ground carries it in its configuration, the standing trees read it here. */
export const mapFlora = (): Flora => flora;
export const setMapFlora = (next: Flora): void => void (flora = next);
const tablesOf = (of: Flora): number[] =>
  CLIMATE_ZONES.map((zone, i) => {
    const own = TABLES.findIndex(name => name.toLowerCase() === (zone + of).toLowerCase());
    return own < 0 ? i : own;
  });
const FLORA_TABLES: Readonly<Record<Flora, readonly number[]>> = { common: tablesOf('common'), cactus: tablesOf('cactus'), euphorbia: tablesOf('euphorbia') };
/** The table of what stands in a climate (index of CLIMATE_ZONES) under a flora. */
export const standTable = (zone: number, of = flora): number => FLORA_TABLES[of][zone] ?? zone;
/** The species of a town tree, by its family among the town's brushes (paintedTrees.ts). */
const TOWN_SPECIES: Readonly<Record<string, TreeSpecies>> = {
  birch: 'birch',
  willow: 'weepingWillow',
  acacia: 'umbrellaAcacia',
  baobab: 'baobab',
  'doum-palm': 'shortPalm',
  olive: 'olive',
  'umbrella-pine': 'stonePine',
  'narrow-cypress-poplar': 'cypress',
  spruce: 'fir',
  'date-palm': 'shortPalm',
  'coconut-palm': 'tallPalm',
};
export const townSpecies = (family: string, conifer: boolean, palm: boolean, draw: number, culture: string, zone = mapClimateZone()): number => {
  const succulent = (): TreeSpecies => (CACTUS_PEOPLES.test(culture) ? (draw < 0.4 ? 'saguaro' : 'pricklyPear') : 'candelabra'),
    id = speciesId(family === 'cactus-succulent' ? succulent() : (TOWN_SPECIES[family] ?? (palm ? 'tallPalm' : conifer ? 'fir' : draw < 0.35 ? 'oak' : draw < 0.65 ? 'ash' : 'lime')));
  // The narrow trees of the brushes are cypresses in the south; elsewhere the zone's own slender tree takes their place, in its own shape.
  return id === 0 || !zone ? id : zoneTrees(zone).drawn[id];
};
/** Whether trees of the map's table stand on open ground, for the stage that finds the woods (forest.glsl forestStand). */
export const OPEN_STAND_GLSL = `const bool STANDS_IN_THE_OPEN[${TABLES.length}] = bool[${TABLES.length}](${TABLES.map((_, table) => openStand(table) > 0).join(',')});\n`;
/** The crown of a dry tree or a palm follows its draw. */
export const acaciaOf = (pick: number): number => speciesId(pick < 0.54 ? 'umbrellaAcacia' : 'forkedAcacia');
export const isAcacia = (id: number): boolean => TREE_SPECIES[id].endsWith('Acacia');
export const palmOf = (pick: number): number => speciesId(pick < 0.52 ? 'tallPalm' : 'shortPalm');

/** Trees that keep their leaves, by number. */
const EVERGREEN = new Set((['fir', 'holmOak', 'aleppoPine', 'stonePine', 'cypress', 'olive', 'umbrellaAcacia', 'forkedAcacia', 'tallPalm', 'shortPalm', 'scotsPine', 'cedar', 'saguaro', 'candelabra', 'pricklyPear'] as const).map(speciesId));
export const isEvergreen = (id: number): boolean => EVERGREEN.has(id);
const CONIFERS = new Set((['fir', 'aleppoPine', 'stonePine', 'cypress', 'scotsPine', 'cedar'] as const).map(speciesId));
export const isConifer = (id: number): boolean => CONIFERS.has(id);
/** Cells of the crowns from above (world/forestPlans.ts): the species by number, then the second fir and the crowns that lose their leaves. */
const BARE = ['fir', 'oak', 'beech', 'ash', 'alder', 'birch', 'willow', 'lime', 'poplar', 'baobab', 'weepingWillow'] as const satisfies readonly TreeSpecies[];
export const PLAN_COLUMNS = 8;
export const PLAN_CELLS: readonly TreeSpecies[] = [...TREE_SPECIES, ...BARE];
/** The second cell of a species, 0 for none. */
export const barePlan = (id: number): number => (BARE as readonly TreeSpecies[]).indexOf(TREE_SPECIES[id]) + 1 && TREE_SPECIES.length + (BARE as readonly TreeSpecies[]).indexOf(TREE_SPECIES[id]);
/** Half width of the crown in planting radii: for most trees the woods decide, a cypress is narrow wherever it stands. */
const SPANS: Readonly<Partial<Record<TreeSpecies, number>>> = {
  fir: 1,
  cypress: 0.5,
  birch: 1.12,
  olive: 1.15,
  holmOak: 1.3,
  umbrellaAcacia: 1.5,
  forkedAcacia: 1.4,
  tallPalm: 1.25,
  shortPalm: 1.28,
  scotsPine: 1.2,
  poplar: 0.55,
  weepingWillow: 1.3,
  cedar: 1.45,
  baobab: 1.5,
  saguaro: 0.5,
  pricklyPear: 0.8,
};
export const spanOf = (id: number): number => SPANS[TREE_SPECIES[id]] ?? 1.35;
/** Height over half width of the grown tree. A tree of the woods is drawn no further from it than these factors. */
export const STRETCH = [0.8, 1.35] as const;
/** forestFrame.glsl. */
export const forestSpan = (phase: number, id: number): number => {
  const spread = Math.fround(phase * 2.19) % 1;
  return id === 0 ? 1 : spanOf(id) * (0.93 + 0.14 * spread);
};
export const ratioOf = (id: number): number | undefined => SPECIES_SHAPES[TREE_SPECIES[id]]?.ratio;
/** The green of each kind of leaf: the zone's pigment gives the colour, the species its difference. Calmer than the pigment, which was mixed for
 * crowns drawn as plain masses; leaves with light and shade between them need less green to read as such. */
const TINTS: Readonly<Partial<Record<TreeSpecies, readonly [number, number, number]>>> = {
  fir: [0.95, 0.88, 0.82],
  oak: [1.0, 0.88, 0.92],
  beech: [0.8, 0.86, 0.92],
  ash: [1.08, 1.0, 0.96],
  alder: [0.66, 0.73, 0.88],
  birch: [1.2, 1.04, 0.96],
  willow: [1.16, 1.06, 1.22],
  holmOak: [0.8, 0.8, 0.88],
  aleppoPine: [1.15, 1.0, 1.1],
  stonePine: [1.0, 0.95, 1.02],
  cypress: [0.78, 0.74, 0.92],
  olive: [1.02, 1.04, 1.6],
  scotsPine: [1.16, 0.92, 0.98],
  lime: [1.06, 0.98, 0.9],
  poplar: [1.08, 1.0, 0.94],
  weepingWillow: [1.08, 1.04, 1.0],
  cedar: [0.86, 0.88, 1.16],
  pricklyPear: [1.0, 0.95, 1.1],
};
/** The crowns of the flat map are painted on the ground, which is a little greener than the light of the scene. */
export const PLAN_TONE: readonly [number, number, number] = [1.05, 0.95, 1.05];
/** The ground's conifers of cold lands are greyer than the standing ones: this one needs its own tint there. */
const PLAN_TINTS: Readonly<Partial<Record<TreeSpecies, readonly [number, number, number]>>> = { scotsPine: [1.1, 0.92, 0.84], olive: [0.92, 1.05, 1.35] };
export const tintOf = (id: number): readonly [number, number, number] => TINTS[TREE_SPECIES[id]] ?? [1, 1, 1];

/** One tree in five is drawn alone; the others follow the patch they stand in, so that a kind of tree comes in groups. */
const ALONE = 0.2,
  /** Spreads the noise of a patch evenly over 0 to 1. */
  EVEN = 3.1,
  PATCH = 160,
  CLUMP = 30;
type Noise = (x: number, y: number, salt: number) => number;
const even = (n: number): number => 0.5 + (0.5 * EVEN * n) / Math.sqrt(1 + (EVEN * n) ** 2);
const grouped = (own: number, patch: number): number => (own < ALONE ? own / ALONE : even(patch));

/** Whether the conifers of a wood stand here: their share of the wood, gathered in stands. A few per cent of conifers in a lowland wood are none. */
export const conifersHere = (zone: number, share: number, x: number, y: number, own: number, noise: Noise): boolean => grouped(own, 0.8 * noise(x / PATCH, y / PATCH, 3037) + 0.3 * noise(x / CLUMP, y / CLUMP, 3041)) < smooth(...STANDS[TABLES[zone]].conifers, share);
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** `zone`: of standTable. `slope`: of the ground (rise over run). `own`: a draw of the tree, 0 to 1. */
export function standSpecies(zone: number, place: 'stand' | 'edge' | 'bank' | 'hedge', needle: boolean, x: number, y: number, slope: number, own: number, noise: Noise): number {
  let row = place === 'edge' ? 4 : place === 'bank' ? 5 : 6;
  if (needle || place === 'stand') {
    // Slopes carry the trees of dry ground, then chance decides. The smaller waves break the edge of a stand.
    const dry = noise(x / PATCH, y / PATCH, 3011) + 0.35 * noise(x / CLUMP, y / CLUMP, 3019) + 0.9 * (Math.min(slope, 0.6) - 0.22);
    row = (needle ? 2 : 0) + (dry > 0 ? 1 : 0);
  }
  const at = grouped(own, noise(x / CLUMP, y / CLUMP, 3023));
  return ROWS[zone * PLACES.length + row].find(([, to]) => at < to)?.[0] ?? ROWS[zone * PLACES.length + row][0][0];
}

/** Four decimals at most, in as few characters as GLSL takes. */
const float = (v: number): string => {
  const text = String(+v.toFixed(4)).replace(/^(-?)0\./, '$1.');
  return text.includes('.') ? text : `${text}.`;
};
/** What the shaders know of each species, by its number. Each table goes only to the passes that read it. */
export const PLAN_TINT_GLSL = `
const vec3 PLAN_TINT[${TREE_SPECIES.length}] = vec3[${TREE_SPECIES.length}](${TREE_SPECIES.map((name, id) => `vec3(${(PLAN_TINTS[name] ?? tintOf(id)).map((v, k) => float(v * PLAN_TONE[k])).join(',')})`).join(',')});
`;
const SPAN_GLSL = `
const float SPECIES_SPAN[${TREE_SPECIES.length}] = float[${TREE_SPECIES.length}](${TREE_SPECIES.map((_, id) => float(spanOf(id))).join(',')});
`;
/** Where the species of a wood are chosen on the flat map (modules/forestPlans.glsl). */
export const STAND_THORNS_GLSL = `
const bool STAND_THORNS[${TABLES.length}] = bool[${TABLES.length}](${THORNS.join(',')});
// A larch without needles has the boughs of a bare birch.
const float BARE_LARCH = ${float(barePlan(speciesId('birch')))};
`;
/** The crowns of the flat map (modules/treePlans.glsl). */
export const PLANS_GLSL = `${SPAN_GLSL}
const int SPECIES_BARE[${TREE_SPECIES.length}] = int[${TREE_SPECIES.length}](${TREE_SPECIES.map((_, id) => barePlan(id)).join(',')});
const vec2 PLAN_GRID = vec2(${PLAN_COLUMNS}., ${Math.ceil(PLAN_CELLS.length / PLAN_COLUMNS)}.);
`;
/** The orchard trees of the flat map (modules/forest.glsl): fruit tree, olive, palm. */
export const ORCHARD_GLSL = `
const int ORCHARD_TREE[${TABLES.length}] = int[${TABLES.length}](${TABLES.map(name =>
  orchardSpecies(
    undefined,
    CLIMATE_ZONES.find(zone => name.startsWith(zone)),
  ),
).join(',')});
const int SPECIES_OLIVE = ${speciesId('olive')};
const float ORCHARD_SPAN = ${float(ORCHARD_SPAN)};
const vec3 ORCHARD_TINT[3] = vec3[3](${(['oak', 'olive', 'tallPalm'] as const).map(name => `vec3(${(PLAN_TINTS[name] ?? tintOf(speciesId(name))).map((v, k) => float(v * PLAN_TONE[k])).join(',')})`).join(',')});
`;
const SHAPES = TREE_SPECIES.map(name => SPECIES_SHAPES[name] ?? shapes.oak),
  each = (type: string, name: string, value: (shape: (typeof SHAPES)[number], id: number) => readonly number[]): string =>
    `const ${type} ${name}[${SHAPES.length}]=${type}[${SHAPES.length}](${SHAPES.map((shape, id) => (type === 'float' ? float(value(shape, id)[0]) : `${type}(${value(shape, id).map(float).join(',')})`)).join(',')});`;
/** Half height of a tree over its half width, in the frame of its pictures. */
export const TALL_GLSL = each('float', 'SPECIES_TALL', s => [s.tall]);
/** The shape of the grown species, for the standing trees: TALL_GLSL, height over half width, middle and half
 * height of the crown, length and breadth of the sprays, half the girth over the height, colour of the bark below and above, half width of
 * the thickest bough over the crown's, width of the stem at its head over its foot. */
export const SHAPE_GLSL = `${SPAN_GLSL}
const vec3 SPECIES_TINT[${TREE_SPECIES.length}] = vec3[${TREE_SPECIES.length}](${TREE_SPECIES.map((_, id) => `vec3(${tintOf(id).map(float).join(',')})`).join(',')});
${TALL_GLSL}
${each('float', 'SPECIES_RATIO', s => [s.ratio])}
${each('vec2', 'SPECIES_CROWN', s => s.crown)}
${each('float', 'SPECIES_HIDE', s => [s.hide])}
${each('float', 'SPECIES_LONG', s => [s.long])}
${each('float', 'SPECIES_WIDE', s => [s.wide])}
${each('float', 'SPECIES_GIRTH', s => [s.girth])}
${each('vec3', 'SPECIES_BARK', s => s.bark)}
${each('vec3', 'SPECIES_BARK_TOP', s => s.top)}
${each('float', 'SPECIES_THICK', s => [s.thick])}
${each('float', 'SPECIES_TAPER', s => [s.taper])}
`;
/** How the masses of a stylised crown sit in each species, from the oak's: spread at the foot and at the head of the crown, size of a mass,
 * height of a mass over its width, and how far the outer masses hang. Our own drawing, seen at Extra and Ultra; High keeps one broadleaf. */
const MASSES: Readonly<Partial<Record<TreeSpecies, readonly [foot: number, head: number, size: number, tall: number, hang: number]>>> = {
  beech: [0.96, 1.05, 1.06, 0.9, 0],
  ash: [0.8, 1.1, 0.9, 1, -0.12],
  alder: [1.12, 0.6, 0.86, 0.9, 0.05],
  birch: [0.92, 0.62, 0.72, 1.35, 0.16],
  willow: [1.1, 1, 0.84, 1.5, 0.34],
  holmOak: [1.06, 1.06, 1.1, 0.85, 0],
  aleppoPine: [0.7, 1.12, 0.8, 0.6, -0.2],
  stonePine: [0.5, 1.2, 0.86, 0.5, -0.1],
  olive: [1.08, 1, 0.74, 0.8, 0.05],
};
export const MASSES_GLSL = `
const vec4 MASS_FORM[${TREE_SPECIES.length}]=vec4[${TREE_SPECIES.length}](${TREE_SPECIES.map(name => `vec4(${(MASSES[name] ?? [1, 1, 1, 1, 0]).slice(0, 4).map(float).join(',')})`).join(',')});
const float MASS_HANG[${TREE_SPECIES.length}]=float[${TREE_SPECIES.length}](${TREE_SPECIES.map(name => float((MASSES[name] ?? [1, 1, 1, 1, 0])[4])).join(',')});`;
/** Trees on open ground. Needs `forestNoise` and `sm`. */
export const STAND_GLSL = `
const float STAND_OPEN[${TABLES.length}] = float[${TABLES.length}](${TABLES.map((_, table) => float(openStand(table))).join(',')});
const float OPEN_COVER = ${float(OPEN_COVER)};
// Share of the trees on open ground.
float openStand(vec2 centre, uint seed) {
  float most = STAND_OPEN[int(uClimateGiant.z)];
  return most > 0.0 ? most * sm(${float(OPEN_CLUMPS.from)}, ${float(OPEN_CLUMPS.to)}, forestNoise(centre / ${float(OPEN_CLUMPS.metres)}, ivec2(0), seed + ${OPEN_CLUMPS.salt}u).x) : 0.0;
}
// Firs, pines and cypresses.
bool coniferSpecies(int kind) { return ${[...CONIFERS].map(id => `kind == ${id}`).join(' || ')}; }
`;
/** standSpecies in GLSL, for the one stage that names the trees. place: 0 in a stand, 4 at an edge, 5 by water, 6 in a hedge. */
export const STAND_CHOICE_GLSL = `
const ivec4 STAND_SPECIES[${ROWS.length}] = ivec4[${ROWS.length}](${ROWS.map(row => `ivec4(${row.map(([id]) => id).join(',')})`).join(',')});
const vec3 STAND_UP_TO[${ROWS.length}] = vec3[${ROWS.length}](${ROWS.map(
  row =>
    `vec3(${row
      .slice(0, 3)
      .map(([, to]) => float(to))
      .join(',')})`,
).join(',')});
const vec2 CONIFER_BAND[${TABLES.length}] = vec2[${TABLES.length}](${TABLES.map(zone => `vec2(${STANDS[zone].conifers.map(float).join(',')})`).join(',')});
float groupedDraw(float own, float patchNoise) {
  float n = ${float(EVEN)} * patchNoise;
  return own < ${float(ALONE)} ? own / ${float(ALONE)} : 0.5 + 0.5 * n / sqrt(1.0 + n * n);
}
// Everything the choice of a tree reads from the noise, in one short loop: conifers or not, the stand, the clump.
int standSpecies(vec2 centre, int place, float needleShare, float slope, float ownNeedle, float own, uint seed) {
  int at0 = int(uClimateGiant.z);
  const uint SALT[5] = uint[5](3037u, 3041u, 3011u, 3019u, 3023u);
  float n[5];
  for (int i = 0; i < 5 + uLoopZero; i++) n[i] = forestNoise(centre / (i == 0 || i == 2 ? ${float(PATCH)} : ${float(CLUMP)}), ivec2(0), seed + SALT[i]).x;
  bool needle = groupedDraw(ownNeedle, 0.8 * n[0] + 0.3 * n[1]) < sm(CONIFER_BAND[at0].x, CONIFER_BAND[at0].y, needleShare);
  int row = place;
  if (needle || place == 0) row = (needle ? 2 : 0) + (n[2] + 0.35 * n[3] + 0.9 * (min(slope, 0.6) - 0.22) > 0.0 ? 1 : 0);
  float at = groupedDraw(own, n[4]);
  int i = at0 * ${PLACES.length} + row;
  vec3 to = STAND_UP_TO[i];
  ivec4 kinds = STAND_SPECIES[i];
  return at < to.x ? kinds.x : at < to.y ? kinds.y : at < to.z ? kinds.z : kinds.w;
}
`;
