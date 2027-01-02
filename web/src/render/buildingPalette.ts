/** Shared display palette. Colours are final display sRGB, 0..1, never multipliers.
 * Lot swatches and intensity variation belong here; renderers may bucket tone for batching. */
export type PaletteRgb = [number, number, number];
export interface CultureIdentity {
  family: string;
  wall: PaletteRgb;
  roof: PaletteRgb;
  stone: PaletteRgb;
  accent: PaletteRgb;
}
export interface BuildingTint {
  wall: PaletteRgb;
  roof: PaletteRgb;
}

/** What the details of a building are drawn from: its id, and what the engine adds to its seed once its house is drawn again. */
export const houseKey = (building: { id: string; programme?: unknown }): string => building.id + ((building.programme as { drawn?: string } | null | undefined)?.drawn ?? '');

export function buildingPaintHash(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return hash >>> 0;
}

type Swatch = [string, string, string, string];
const FAMILIES: Record<string, Swatch> = {
  european: ['c8bba3', '956551', 'b8af9b', '75818a'],
  whitewash: ['e6dfcc', 'b77b60', 'd7c9ad', '65889c'],
  aegean: ['ece7d8', '9d7663', 'd7d1bc', '537c9d'],
  sand: ['ccae7f', 'bea27b', 'c9b28c', 'b38355'],
  ochre: ['b78a5b', 'ad835c', 'bea078', '9c6950'],
  brick: ['a56e58', '86574a', 'b5a18c', '6b7980'],
  eastasian: ['cfbfa5', '62666a', 'b6b2a0', '9c5244'],
  japanese: ['71604d', '626669', 'aba594', 'd2c6ae'],
  norse: ['65574a', '7d8060', '9d9a86', 'a88c63'],
  timber: ['92765a', '9c8c65', 'aaa08a', '745b46'],
  tropical: ['ae9270', 'b29c6e', 'b5ad91', '8c684f'],
  felt: ['aaa08a', '9b9280', 'aaa18e', '826b58'],
  mesoamerican: ['d6cbb2', 'c6b697', 'c8bca3', 'a75e4b'],
  highland: ['b5aa94', '9b8a6d', 'b0a895', '996951'],
  elven: ['d3d6bd', '7e9b8c', 'bec9b8', 'a7b4a4'],
  dwarven: ['a09684', '6d7779', 'a69b87', 'a17d4e'],
  // Underdark: drow obsidian and black-violet stone with a cold faerie-fire magenta accent; duergar dark iron
  // and basalt with an ember-rust accent. Both read dark and grim against the lit cavern floor.
  drow: ['5c5a65', '3c1a20', '635f6d', 'b04fd6'],
  duergar: ['4a4846', '353739', '57534e', 'b35a2a'],
  necropolis: ['b1b1a4', '747c78', 'b5b5a9', '89978f'],
  wizard: ['b9b0c7', '72758d', 'b7b0bd', 'a693b8'],
  gnomish: ['c8b78e', '93756a', 'bdb39a', '70968b'],
  orcish: ['8d8970', '716a55', 'a19c83', '9b7055'],
  halfling: ['cbbd9d', '85916b', 'b9b09a', '9c7854'],
  myconid: ['b5b3a0', '948594', 'b1b5a6', 'aa998b'],
  swamp: ['959b7b', '7b8665', 'a6ac91', '9f8d61'],
  tidal: ['c0d0c6', '819e9d', 'b6c9c1', '7daba7'],
  giant: ['a8a89e', '747b7c', 'a9aaa0', '9c8c72'],
  goblin: ['94886b', '79775b', 'a59b80', '937057'],
};
const GROUPS: Record<string, string> = {
  european: 'european-organic bastide rynek-town',
  whitewash: 'roman-core venetian-lagoon al-andalus italian-comune swahili-stone-town',
  aegean: 'byzantine-greek',
  sand: 'medina persian ottoman egyptian-planned nubian-fortified mesopotamian levantine-tell oasis-caravan hadhrami-tower rajput-fort',
  ochre: 'sahel ksar-oasis hausa-kano native-pueblo',
  brick: 'hanseatic flemish-cloth-town indus-planned newar',
  eastasian: 'chinese korean russian-kremlin vietnamese-citadel',
  japanese: 'japanese-jokamachi',
  norse: 'barbarian-norse norse-ringfort',
  timber: 'barbarian barbarian-celtic celtic-oppidum native-iroquoian slavic-gord maori-pa pnw-plank-village',
  tropical: 'indian-temple stilt-town khmer kraal yoruba ethiopian-highland great-zimbabwe javanese-courts dravidian-temple bagan mississippian guarani-village budj-bim',
  felt: 'mongol-ordu nomad-camp native-plains inuit-camp siberian-camp',
  mesoamerican: 'aztec maya inca',
  highland: 'himalayan-terraces caucasian-highland tibetan-monastery',
  elven: 'elven',
  dwarven: 'dwarven',
  drow: 'drow-enclave',
  duergar: 'duergar-hold',
  necropolis: 'necropolis',
  wizard: 'wizard-city',
  gnomish: 'gnomish',
  orcish: 'orcish',
  halfling: 'halfling',
  myconid: 'myconid-colony',
  swamp: 'lizardfolk-swamp',
  tidal: 'merfolk-tidal',
  giant: 'giant-hold',
  goblin: 'goblin-warren',
};
// Local variations retain the family's dominant character.
const LOCAL: Record<string, Partial<Record<'wall' | 'roof' | 'stone' | 'accent', string>>> = {
  'swahili-stone-town': { wall: 'ddd5bf', roof: 'c6bba1', stone: 'd1c7af' },
  'venetian-lagoon': { wall: 'd4b8a0', roof: 'ac7059' },
  'italian-comune': { wall: 'c5a486', roof: 'a56d52' },
  persian: { wall: 'd7c49c', roof: 'b7b19a', accent: '6d9d9c' },
  ottoman: { wall: 'd6c9b1', roof: 'a47660' },
  'hadhrami-tower': { wall: 'c4a17d', roof: 'b99d7e' },
  sahel: { wall: 'b88b5d', roof: 'ac8058' },
  'ksar-oasis': { wall: 'b58b67', roof: 'ac835f' },
  'hausa-kano': { wall: 'bd9670' },
  'flemish-cloth-town': { wall: 'ae7963', roof: '8b6054' },
  'indus-planned': { wall: 'b68e72', roof: 'b59b7c' },
  newar: { wall: 'ad7861', roof: 'a17057' },
  'vietnamese-citadel': { roof: '93604c' },
  'russian-kremlin': { wall: 'd1c9b3', roof: '87796a' },
  'native-plains': { wall: 'c5b69a', roof: 'b9a789' },
  'inuit-camp': { wall: 'd5d9d3', roof: 'c5cfc9' },
  'siberian-camp': { wall: 'a08b71', roof: '97846e' },
  inca: { wall: 'b8b19c', roof: 'a18e65', stone: 'b8b19c' },
  maya: { wall: 'd6d0b7', roof: 'b3a078' },
  'tibetan-monastery': { wall: 'd8d0b8', roof: '99876c', accent: '9d594c' },
  'dravidian-temple': { wall: 'c4baa1', roof: 'b6ad95' },
  'indian-temple': { wall: 'cbb391', roof: 'ac8766' },
  bagan: { wall: 'b39473', roof: 'a7775d' },
  'great-zimbabwe': { wall: 'aea58d', roof: 'aa956c' },
};
const WALL: Record<string, string> = {
  timber: '8c745a',
  wood: '8c745a',
  brick: 'ae7c65',
  stone: 'b9b3a2',
  earth: 'bba17b',
  plaster: 'dfd6c0',
  bamboo: 'aa986b',
  wattle: 'ad9670',
  hide: 'bbae94',
  coral: 'd5cbb3',
  // Modern walls: board-marked concrete, curtain-wall glass (the sky it reflects, darkened), dark steel cladding, cut limestone.
  concrete: 'a8a7a1',
  glass: '6e8c96',
  steel: '5b6267',
  ashlar: 'd9cdb1',
};
const ROOF: Record<string, string> = {
  tile: 'a77960',
  slate: '747c80',
  thatch: 'b3a077',
  reed: 'b3a077',
  palm: 'ac9870',
  bamboo: 'a0946d',
  shingle: '8e8069',
  bark: '81745f',
  turf: '85916b',
  hide: 'b6a78d',
  felt: 'a59c88',
  earth: 'b7a17f',
  plaster: 'd1c5a9',
  stone: 'a6a69a',
  snow: 'd9e0db',
  metal: '8d9996',
  lead: '828a8c',
  ruin: 'd8d0bd',
  // Modern covers: grey-blue zinc sheets, dark bitumen felt, glazed atria and domes.
  zinc: '8a96a2',
  bitumen: '4b4b4c',
  glass: '7d9aa3',
};
// What the walls of these families are built of, already in their colours. A house of the same street built otherwise
// (forms/dresses.json) shows its own material half-way.
const OWN_WALLS: Partial<Record<string, readonly string[]>> = {
  european: ['timber', 'plaster'],
  whitewash: ['plaster', 'coral', 'stone'],
  aegean: ['plaster', 'stone'],
  sand: ['earth', 'plaster', 'stone'],
  ochre: ['earth', 'wattle'],
  brick: ['brick'],
  eastasian: ['brick'],
  japanese: ['wood'],
  norse: ['wood', 'timber', 'earth'],
  timber: ['wood', 'timber', 'wattle'],
  tropical: ['wood', 'brick', 'earth'],
  mesoamerican: ['plaster', 'earth', 'stone'],
  highland: ['stone', 'earth'],
};
// Repeated entries are weights: Europe remains mostly aged terracotta, with
// occasional slate. These are related building colours, never random accents.
const SWATCHES: Partial<Record<string, { wall: string[]; roof?: string[] }>> = {
  european: { wall: ['d8c9a9', 'c2a271', 'b9b8ae', 'e4dfce', '897058', 'd8b98b', 'cfa58c', 'c6c8b2', 'dcd2bd', 'b99672'], roof: ['b87650', 'a36145', '985e47', '82543f', '704c3e', 'a36145', '985e47', '687176'] },
  sand: { wall: ['cfb68c', 'c29d69', 'bd9581', 'e0d6bc', 'dbc6a1', 'b58d63', 'd2b7a0'], roof: ['c3ab85', 'ac906b', 'd0b994', 'b69b7c'] },
  ochre: { wall: ['bf9464', 'a7794e', 'c39e7a', 'aa805c'], roof: ['b18c61', '96704b', 'b99b74', 'a17c55'] },
  brick: { wall: ['ae7458', '965a43', '7c5040', 'ba8969'], roof: ['a15d42', '8c503b', '704638', 'ae7051'] },
  eastasian: { wall: ['cfbfa5', 'dfd8c6', 'b7a98f', 'a59681', 'c8b08a', 'c3bdb0'] },
  japanese: { wall: ['695540', '483e33', '84694c', '5a4a3a', '94836b'], roof: ['51575a', '666b6c', '454b4f'] },
  whitewash: { wall: ['e6dfcc', 'd7c8aa', 'd2b69b', 'eae3d3', 'e0c493', 'd6ae97', 'cdd0bf'], roof: ['b77b60', 'a6664c', '905b46', 'bd8967'] },
  aegean: { wall: ['ece7d8', 'ded8c5', 'e5dfd1'], roof: ['a8785e', '936953', 'b78b70', '7c7770'] },
  // Drow: one harmonised two-colour scheme. Walls of cool grey stone with a violet undertone, a step lighter than the
  // roofs; roofs of dark, deep desaturated oxblood carved slabs (never a mid red: the cave lights them only by lanterns),
  // leaning cool so the warm lantern light keeps them oxblood, one wine-violet roof that ties them to the grey.
  // Tight swatches: the town reads as one style.
  drow: { wall: ['5c5a65', '545260', '635f6d', '585564', '5f596e', '5c5a65'], roof: ['3c1a20', '35171c', '432024', '311519', '3e1c24', '35192c'] },
  // Duergar: basalt and blackened iron, soot-stained and a little rust; roofs of iron plate with rare forge-rust sheets.
  duergar: { wall: ['4a4846', '3e3d3c', '55524e', '403a36', '4d4540', '4a4846'], roof: ['353739', '2c2e30', '3c3a38', '46403a', '2f3133', '5a3a2a'] },
};
const rgb = (hex: string): PaletteRgb => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as PaletteRgb;
const mix = (a: PaletteRgb, b: PaletteRgb, t: number): PaletteRgb => a.map((v, i) => v + (b[i] - v) * t) as PaletteRgb;
const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const CULTURES: Record<string, string> = Object.fromEntries(Object.entries(GROUPS).flatMap(([family, names]) => names.split(' ').map(name => [name, family])));
const familyOf = (culture: string): string | undefined => CULTURES[culture];
/** Integer avalanche with separate salts for wall and roof; independent of ids,
 * reload order, and float32 storage of the native tone. Only 16 swatch seeds. */
function lotHash(seed: number, salt: number): number {
  let h = Math.imul(seed + 1, 0x9e3779b1) ^ salt;
  h = Math.imul(h ^ (h >>> 16), 0x21f0aaad);
  h = Math.imul(h ^ (h >>> 15), 0x735a2d97);
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
}

/** Dominant final sRGB wall, roof, local stone and accent. Unknown cultures use
 * the neutral European identity; buildingTint instead falls back by material.
 * Returns fresh arrays, safe for consumers to modify. */
export function cultureIdentity(culture: string): CultureIdentity {
  const family = familyOf(culture) ?? 'european',
    s = FAMILIES[family],
    local = LOCAL[culture];
  return { family, wall: rgb(local?.wall ?? s[0]), roof: rgb(local?.roof ?? s[1]), stone: rgb(local?.stone ?? s[2]), accent: rgb(local?.accent ?? s[3]) };
}

/** Final sRGB wall/roof (0..1), NOT material multipliers. tone is clamped to
 * 0..1 (nonfinite => .5). Independent, weighted wall/roof swatches are chosen
 * from 16 stable lot seeds, plus continuous +/-13% display intensity and a
 * small saturation/temperature drift. Swatch boundaries are intentional.
 * role defaults to dwelling; monument/tower/minaret/worship/civic/defence etc.
 * use local stone blended towards the dominant wall. Material names are Rust
 * massing wall/cover keys. Unknown culture uses those material colours. */
/** A wall colour pulled three quarters of the way to the tint its building asks for ("#rrggbb"), shared by the 2D
 * plan and the 3D meshes. The tint first becomes a tone the wall's material can have, never a paint: its saturation
 * is capped (.30 for masonry and render, .40 for glass and steel) and its lightness kept within .18 of the wall's
 * own. A magenta accent ends as a dusky mauve-grey glass, a cyan one as a blue-grey; beiges and greys pass unchanged. */
export function tintedWallColor(base: PaletteRgb, tint: string, wall: string): PaletteRgb {
  const asked = rgb(tint.replace('#', ''));
  if (asked.some(v => !Number.isFinite(v))) return base;
  const lightness = (c: PaletteRgb): number => (Math.max(...c) + Math.min(...c)) / 2;
  const max = Math.max(...asked),
    min = Math.min(...asked),
    l = lightness(asked),
    d = max - min;
  const s = d < 1e-6 ? 0 : d / (1 - Math.abs(2 * l - 1) || 1e-6);
  const h = d < 1e-6 ? 0 : max === asked[0] ? ((asked[1] - asked[2]) / d + 6) % 6 : max === asked[1] ? (asked[2] - asked[0]) / d + 2 : (asked[0] - asked[1]) / d + 4;
  // Pinks, magentas and reds read as toy colours on a whole building: they keep only a hint of their hue; blues,
  // greens, bronzes and warm stone keep a little more.
  const garish = h > 4.3 || h < 0.35;
  const s2 = Math.min(s, garish ? 0.12 : wall === 'glass' || wall === 'steel' ? 0.28 : 0.24),
    own = lightness(base),
    l2 = Math.max(own - 0.18, Math.min(own + 0.18, l));
  const c = (1 - Math.abs(2 * l2 - 1)) * s2,
    x = c * (1 - Math.abs((h % 2) - 1)),
    m = l2 - c / 2;
  const hue: PaletteRgb = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  return base.map((v, i) => clamp(v + (hue[i] + m - v) * 0.75)) as PaletteRgb;
}

export function buildingTint(culture: string, wall: string, cover: string, tone: number, role = 'dwelling'): BuildingTint {
  const known = !!familyOf(culture),
    p = cultureIdentity(culture),
    t = Number.isFinite(tone) ? clamp(tone) : 0.5;
  const seed = Math.round(t * 15),
    wh = lotHash(seed, 0x68bc21eb),
    rh = lotHash(seed, 0x02e5be93);
  const masonry = /monument|tower|minaret|temple|mosque|church|cathedral|worship|religious|civic|defen|palace|castle|keep|citadel/.test(role);
  let w = known ? p.wall : rgb(WALL[wall] ?? WALL.plaster),
    r = known ? p.roof : rgb(ROOF[cover] ?? ROOF.tile);
  if (known) {
    const swatches = SWATCHES[p.family],
      family = FAMILIES[p.family];
    const choose = (kind: 'wall' | 'roof', h: number): PaletteRgb => {
      const dominant = p[kind],
        options = swatches?.[kind];
      if (!options) {
        // Other cultures use three restrained local shades of their own
        // dominant colour; no foreign palette is introduced by the fallback.
        const shade = Math.floor(h * 3) - 1;
        return dominant.map((v, i) => clamp(v + shade * [0.045, 0.035, 0.02][i])) as PaletteRgb;
      }
      const selected = rgb(options[Math.floor(h * options.length)]),
        base = rgb(family[kind === 'wall' ? 0 : 1]);
      return selected.map((v, i) => clamp(v + dominant[i] - base[i])) as PaletteRgb;
    };
    w = choose('wall', wh);
    r = choose('roof', rh);
    w = mix(w, rgb(WALL[wall] ?? WALL.plaster), OWN_WALLS[p.family]?.includes(wall) === false ? 0.5 : 0.1);
    // Thatch, turf and metal retain their material character within local hues.
    const organic = /^(thatch|reed|palm|turf|bark|bamboo|snow|metal|lead|zinc|bitumen|glass)$/.test(cover);
    r = mix(r, rgb(ROOF[cover] ?? ROOF.tile), organic ? 0.85 : 0.08);
    if (masonry) {
      w = mix(p.stone, p.wall, 0.45);
      if (/^(earth|plaster|stone)$/.test(cover)) r = mix(r, w, 0.45);
    }
    // Ruin stubs (massing.rs `ruin_piece`): broken wall tops in pale weathered stone.
    if (cover === 'ruin') r = mix(w, rgb(ROOF.ruin), 0.45);
  }
  const vary = (c: PaletteRgb, shift: number, drift: number): PaletteRgb => {
    const grey = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    return c.map((v, i) => clamp((v + (v - grey) * drift * 0.08) * (1 + shift * (masonry ? 0.06 : 0.13)) + drift * 0.008 * (1 - i))) as PaletteRgb;
  };
  return { wall: vary(w, t * 2 - 1, Math.sin(t * Math.PI * 2)), roof: vary(r, Math.sin(t * Math.PI * 2 + 1.4), Math.cos(t * Math.PI * 2 + 0.7)) };
}
