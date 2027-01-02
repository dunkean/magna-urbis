/** What the streets of a people are laid with: setts, slabs, brick, pebbles, polygonal blocks, logs or plates, in which streets, and
 * where their water runs. Display only: paths, widths and ranks are never touched, and a street a people leaves in earth stays as it is.
 *
 * The same record serves the Canvas town (streetLook.ts strokes) and the GPU town (cityGlBuild.ts packs `pavingMeta` in the street's
 * flags, gl/streetPavingGlsl.ts draws it). `PAVING_BONDS` and the shader's cell table keep the same order. */
import { contributorCultureBase } from '../../gen/contributorCultures';

export const PAVING_BONDS = ['earth', 'setts', 'flags', 'brick', 'polygonal', 'pebbles', 'logs', 'spine', 'lime', 'slabs', 'grassy', 'plates'] as const;
export type PavingBond = (typeof PAVING_BONDS)[number];
/** Where the water runs: a gutter down the middle, a channel along each side, or beside raised footways. */
const DRAINS = ['none', 'middle', 'sides', 'footways'] as const;
type Drain = (typeof DRAINS)[number];
export interface StreetPaving {
  bond: PavingBond;
  /** Colour of the stone, brick or wood, before the dust of the place. */ tone: string;
  drain: Drain;
}
/** The paved streets of a culture: its main streets only, the through streets too, or every lane. */
type Reach = 'main' | 'streets' | 'all';
type Rule = readonly [bond: PavingBond, tone: string, reach: Reach, drain?: Drain];

const RULES: Readonly<Record<string, Rule>> = {
  // Europe: cobbles with their gutter in the middle, field stones in the north, trachyte and sandstone flags in Italy, logs in the east.
  'european-organic': ['setts', '#8f897e', 'main', 'middle'],
  bastide: ['pebbles', '#a3967e', 'main', 'middle'],
  hanseatic: ['pebbles', '#8b8883', 'streets', 'sides'],
  'flemish-cloth-town': ['brick', '#94705b', 'streets', 'sides'],
  'rynek-town': ['pebbles', '#8a8378', 'streets', 'sides'],
  'venetian-lagoon': ['flags', '#8d8a86', 'all'],
  'italian-comune': ['flags', '#9b9081', 'all', 'middle'],
  'roman-core': ['polygonal', '#787571', 'streets', 'footways'],
  'byzantine-greek': ['flags', '#b0a48c', 'streets', 'sides'],
  'russian-kremlin': ['logs', '#8a7152', 'streets', 'sides'],
  'slavic-gord': ['logs', '#84694a', 'main'],
  'norse-ringfort': ['logs', '#7d6649', 'main'],
  'barbarian-norse': ['logs', '#7d6649', 'main'],
  'caucasian-highland': ['pebbles', '#85817a', 'streets', 'middle'],
  // The Islamic world and the steppe roads.
  medina: ['pebbles', '#a8977b', 'streets', 'middle'],
  'al-andalus': ['pebbles', '#bbae93', 'streets', 'middle'],
  ottoman: ['polygonal', '#8f8a80', 'streets', 'middle'],
  persian: ['brick', '#b39a77', 'main', 'sides'],
  'hadhrami-tower': ['flags', '#b39a74', 'main'],
  'swahili-stone-town': ['pebbles', '#c4b9a0', 'main', 'middle'],
  // Ancient Near East and the Nile.
  'egyptian-planned': ['flags', '#c2ae85', 'main'],
  mesopotamian: ['brick', '#b0946c', 'main', 'middle'],
  'levantine-tell': ['pebbles', '#b3a68b', 'main', 'middle'],
  'indus-planned': ['brick', '#a57b5f', 'main', 'sides'],
  'ethiopian-highland': ['polygonal', '#80786d', 'main'],
  // Asia: a spine of slabs between brick or pebbles, raked ground between two channels, herringbone brick.
  chinese: ['spine', '#8d8b85', 'streets', 'sides'],
  korean: ['flags', '#a09a8e', 'main', 'sides'],
  'japanese-jokamachi': ['earth', '#a89c84', 'streets', 'sides'],
  'vietnamese-citadel': ['brick', '#9a6853', 'streets', 'sides'],
  'indian-temple': ['flags', '#a68f75', 'main', 'sides'],
  'rajput-fort': ['flags', '#b08d72', 'streets', 'middle'],
  'dravidian-temple': ['flags', '#96897a', 'main', 'sides'],
  khmer: ['flags', '#8c6650', 'main'],
  bagan: ['brick', '#a06f58', 'main'],
  'javanese-courts': ['brick', '#966453', 'main', 'sides'],
  newar: ['spine', '#96604c', 'all', 'sides'],
  'himalayan-terraces': ['flags', '#8a8781', 'streets', 'middle'],
  'tibetan-monastery': ['polygonal', '#968f82', 'main'],
  // The Americas and the Pacific.
  aztec: ['lime', '#c4bba8', 'main', 'sides'],
  maya: ['lime', '#d0c9b8', 'main'],
  inca: ['polygonal', '#8d897f', 'all', 'middle'],
  'pnw-plank-village': ['logs', '#83725c', 'main'],
  'stilt-town': ['logs', '#7b6549', 'all'],
  // Peoples of legend.
  halfling: ['grassy', '#a0967f', 'main'],
  elven: ['grassy', '#b4b5a5', 'streets'],
  dwarven: ['slabs', '#84807a', 'all', 'sides'],
  'duergar-hold': ['slabs', '#5b595d', 'all', 'sides'],
  'drow-enclave': ['polygonal', '#55505f', 'streets'],
  'giant-hold': ['polygonal', '#8c877d', 'main'],
  'wizard-city': ['flags', '#8f8b9c', 'all', 'sides'],
  gnomish: ['brick', '#92694f', 'streets', 'middle'],
  necropolis: ['flags', '#7c7a74', 'streets'],
  'merfolk-tidal': ['pebbles', '#b5bdb4', 'streets'],
  'lizardfolk-swamp': ['logs', '#6f6048', 'main'],
  'goblin-warren': ['logs', '#6d5b45', 'main'],
  // From the industrial town on: setts between kerbs, then concrete, pavers and plates; the others keep their asphalt.
  'industrial-victorian': ['setts', '#74716e', 'all', 'footways'],
  haussmannian: ['setts', '#7d7b7e', 'all', 'footways'],
  'belle-epoque': ['setts', '#83807c', 'all', 'footways'],
  dieselpunk: ['setts', '#5f5d5b', 'all', 'footways'],
  'latin-american-grid': ['setts', '#857b6c', 'streets', 'footways'],
  'eco-city': ['grassy', '#a5a294', 'all'],
  solarpunk: ['grassy', '#a9a48c', 'all'],
  'dystopian-brutalism': ['slabs', '#8b8986', 'all', 'footways'],
  'soviet-socialist': ['slabs', '#8f8d88', 'main', 'footways'],
  'atompunk-retrofuturist': ['slabs', '#aaa398', 'all', 'footways'],
  'corporate-arcology': ['plates', '#7b8085', 'all'],
  'futuristic-space-colony': ['plates', '#989da2', 'all'],
  cyberpunk: ['plates', '#4f5158', 'streets', 'sides'],
  'biopunk-organic-city': ['polygonal', '#8a876e', 'all'],
};
const made = new Map<string, readonly [StreetPaving, StreetPaving, StreetPaving] | null>();
/** Roles that keep their own ground whatever the town lays in its streets. */
const BARE = new Set(['track', 'path', 'stairs', 'port-stairs', 'mole', 'landing', 'square', 'plaza', 'bridge', 'ford', 'pier', 'boardwalk', 'walkway']);

/** The paving of one street. A village lays its main street only when its people paves every lane. */
export function streetPaving(culture: string | undefined, s: { role: string; rank: number }, population = 0): StreetPaving | undefined {
  if (!culture || BARE.has(s.role)) return undefined;
  let rows = made.get(culture);
  if (rows === undefined) {
    const rule = RULES[culture] ?? RULES[contributorCultureBase(culture) ?? ''];
    rows = rule ? ((['main', 'streets', 'all'] as const).map(() => ({ bond: rule[0], tone: rule[1], drain: rule[3] ?? 'none' })) as unknown as readonly [StreetPaving, StreetPaving, StreetPaving]) : null;
    // A lane has room for the gutter in its middle, for nothing else.
    if (rows && rows[2].drain !== 'middle') rows[2].drain = 'none';
    made.set(culture, rows);
  }
  if (!rows) return undefined;
  const reach = (RULES[culture] ?? RULES[contributorCultureBase(culture) ?? ''])![2];
  const step = s.rank <= 1 ? 0 : s.rank === 2 ? 1 : 2,
    far = reach === 'main' ? 0 : reach === 'streets' ? 1 : 2;
  // The smaller the place, the fewer streets it paves.
  const most = population >= 6000 ? far : population >= 2000 ? Math.min(far, 1) : far - 2;
  return step <= most ? rows[step] : undefined;
}
/** First of the flag bits a street's paving takes in the GPU stroke records: four for the bond, two for the drain. */
export const PAVING_SHIFT = 24;
export const pavingMeta = (p: StreetPaving | undefined): number => (p ? (PAVING_BONDS.indexOf(p.bond) | (DRAINS.indexOf(p.drain) << 4)) << PAVING_SHIFT : 0);
