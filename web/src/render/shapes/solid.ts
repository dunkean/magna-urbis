/** Builds the solid of a home from its plan (planRecord.ts), in the materials of its town, at the detail asked for. */
import type { MaterialSlots, Vertex3 } from '../../../../rust/bridge/housesContract';
import { easternHall, type Bay, type EasternLook, type EasternPlan } from './eastern';
import { earthBank, type BankDetail, type BankLook, type BankPlan } from './earthBank';
import { hewnHouse, type HewnLook } from './hewn';
import { modernBlock } from './modernBlock';
import { MODERN_LOOKS } from './modernLooks';
import { POD_LOOKS, podHouse } from './podHouse';
import { roughHall, type RoughLook } from './roughHall';
import { dolmen, giantHouse, type CyclopeanLook } from './cyclopean';
import { roundHouse, type RoundLook } from './roundHouse';
import type { BankRecord, EasternRecord, GroveRecord, HewnRecord, PilesRecord, Place, RoundRecord, ShapePlan, Size } from './planRecord';
import type { ShapeSink } from './shapeSink';
import { cradleHouse, greatTrunk, openPavilion, ringHouse, rod, SHELL_DETAIL, turningStair, type ShellDetail, type ShellLook } from './shell';
import { earthHouse, type EarthLook, type EarthPeople } from './earthHouse';
import { hearthHouse } from './hearthHouse';
import type { HearthLook, HearthPeople } from './hutRound';
import { verandaHouse, type VerandaLook, type VerandaPeople } from './verandaHouse';
import { steepHouse, type SteepLook } from './steepHouse';
import { stiltHouse, type StiltLook, type StiltPlan } from './stiltHouse';

export type ShapeDetail = BankDetail;

const wall = (kind: string, hex: string): string => `city3d:wall:${kind}@${hex}`;
/** A colour a little darker or lighter than another (`#rrggbb` or without its sign). */
const shade = (hex: string, k: number): string =>
  (hex.match(/[0-9a-f]{2}/gi) ?? [])
    .map(c =>
      Math.round(Math.min(255, parseInt(c, 16) * k))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
/** Colour a material id carries after its `@`. */
const tintOf = (id: string, fallback: string): string => id.split('@')[1] ?? fallback;
const STONES = ['8d8474', '9a907e', '857c6c'].map(c => wall('stone', c)),
  BRICKS = ['8f6552', '9a7360', '857060'].map(c => wall('brick', c));
const OAK = wall('wood', '6f5a44'),
  GLASS = 'city3d:wall:opening@393126';

const cover = (kind: string, hex: string): string => `city3d:cover:${kind}@${hex}`;
const COPPER = wall('steel', '6d8276');
const STEEP: Record<'gnome' | 'mage', SteepLook> = {
  gnome: {
    walls: ['7e5847', '88624f', '705041', '8f7362'].map(c => wall('brick', c)),
    trim: wall('stone', 'b5aa95'),
    base: wall('stone', '8b8375'),
    boards: ['6f5f4b', '5f6a5e', '7b6a52'].map(c => wall('wood', c)),
    roof: ['7d5444', '6d5a50', '5c5a58'].map(c => cover('tile', c)),
    ridge: wall('earth', '84594a'),
    frame: wall('wood', 'c0b7a2'),
    doors: ['45584b', '5d4634', '4a5560'].map(c => wall('wood', c)),
    shutters: ['4f6152', '6d5340', '55626a'].map(c => wall('wood', c)),
    glass: GLASS,
    lit: 'city3d:wall:lit@ab9468',
    dark: 'city3d:wall:opening@26241f',
    copper: COPPER,
    iron: wall('steel', '4b4a47'),
    timber: wall('wood', '5b4a38'),
    cloth: wall('plaster', 'b3a78f'),
  },
  mage: {
    walls: ['8b8474', '958b79', '7f796d', '9a8d76'].map(c => wall('stone', c)),
    trim: wall('stone', 'aba28f'),
    base: wall('stone', '77715f'),
    boards: ['6b5a46', '76654e'].map(c => wall('wood', c)),
    roof: ['565b61', '5f6062', '4f565c'].map(c => cover('slate', c)),
    ridge: wall('stone', '6f6b62'),
    frame: wall('wood', '6a5a47'),
    doors: ['4b4a5c', '5b4535', '3f5350'].map(c => wall('wood', c)),
    shutters: [wall('wood', '5b4a3a')],
    glass: 'city3d:wall:opening@363a40',
    lit: 'city3d:wall:lit@ab9468',
    dark: 'city3d:wall:opening@26241f',
    copper: COPPER,
    iron: wall('steel', '4a4b4d'),
    timber: wall('wood', '574636'),
    cloth: wall('plaster', 'a89d88'),
  },
};

const earth = (walls: string[], own: Partial<EarthLook>): EarthLook => ({
  walls: walls.map(c => wall('earth', c)),
  coat: wall('plaster', 'c2b8a2'),
  band: wall('earth', '5f4f3e'),
  roof: wall('earth', '8f7d64'),
  wood: wall('wood', '6f5740'),
  beam: wall('wood', '5d4a37'),
  doors: ['65503c', '5a4937', '6d5a3f'].map(c => wall('wood', c)),
  glass: GLASS,
  lit: 'city3d:wall:lit@ab9468',
  dark: 'city3d:wall:opening@26211b',
  cloth: ['8d5048', '54707c', 'a59a80', '6d7a54', 'a3864e'].map(c => wall('plaster', c)),
  straw: cover('thatch', 'a08c61'),
  ...own,
});
const EARTH: Record<EarthPeople, EarthLook> = {
  djenne: earth(['a48c6c', '9c8566', 'ab9372'], {}),
  kano: earth(['a3825e', '9b7b59', 'aa8b68'], { coat: wall('plaster', 'c4b596'), roof: wall('earth', '94795a') }),
  ksar: earth(['a07a5a', '977254', 'a98465'], { band: wall('earth', '6f5039'), roof: wall('earth', '8d6e52') }),
  pueblo: earth(['a8876a', 'a07f62', 'b09074'], { roof: wall('earth', '94785f') }),
  shibam: earth(['9f8563', 'a48b69'], { coat: wall('plaster', 'c9c1af'), roof: wall('earth', '9a8568') }),
  lhasa: earth([], { walls: ['bdb5a5', 'c3bcad', 'b5ad9c'].map(c => wall('stone', c)), coat: wall('plaster', 'c9c2b3'), band: wall('wood', '4f352e'), wood: wall('wood', '7d4f3c'), roof: wall('earth', '8a7c68') }),
  leh: earth([], { walls: ['9a9180', '918876', 'a19884'].map(c => wall('stone', c)), coat: wall('plaster', 'bfb6a4'), band: wall('wood', '4a3b31'), roof: wall('earth', '857661') }),
};

const walls = (kind: string, hex: string): string[] => hex.split(' ').map(c => wall(kind, c));
const covers = (kind: string, hex: string): string[] => hex.split(' ').map(c => cover(kind, c));
const hearth = (own: Partial<HearthLook> & Pick<HearthLook, 'walls' | 'skins'>): HearthLook => ({
  trim: cover('thatch', '84775b'),
  post: wall('wood', '6b5743'),
  paint: wall('plaster', '8a5040'),
  second: wall('plaster', 'a79c85'),
  door: wall('wood', '5f4b38'),
  dark: 'city3d:wall:opening@26211b',
  stone: wall('stone', '857f73'),
  lit: GLASS,
  earth: cover('turf', '7c7c55'),
  cloth: wall('plaster', 'b3a88f'),
  ...own,
});
const STRAW = covers('thatch', '978b70 8c8066 a0947a 847860');
const FELT = covers('felt', 'c3bcab bab2a0 c9c3b4');
const HEARTH: Record<HearthPeople, HearthLook> = {
  zulu: hearth({ walls: walls('wattle', '8f7c5b'), skins: covers('thatch', '938567 887a5e 9d9074') }),
  shona: hearth({ walls: walls('earth', 'a0705a a87a5f 94684f'), skins: STRAW, stone: wall('stone', '8d877b'), second: wall('stone', '7a756b'), paint: wall('earth', '7f5240') }),
  amhara: hearth({ walls: walls('stone', '8f7d68 978570 867561'), skins: STRAW, stone: wall('stone', '87765f'), second: wall('stone', '776855'), paint: wall('earth', '8d5b44') }),
  celtic: hearth({ walls: walls('wattle', '8f8168 998b70'), skins: covers('thatch', '8c8167 80755c 978c73'), stone: wall('stone', '7d7b74') }),
  inuit: hearth({ walls: walls('plaster', 'cfd6da c6ced3 d6dbde bfc8ce'), skins: covers('turf', '77775a 6b6c52 80805f'), lit: GLASS, door: cover('hide', '7c654c'), cloth: wall('plaster', 'cfc8b6'), trim: cover('hide', '83705a') }),
  gunditjmara: hearth({ walls: walls('stone', '56544f 625f58 4c4b47 6a675f'), skins: [...covers('bark', '7d6a53 8a775e 6f5e4a'), cover('turf', '76774f')], trim: cover('reed', '9c8d62'), stone: wall('stone', '57554f') }),
  nenets: hearth({ walls: walls('wood', '6b5743'), skins: covers('hide', '8b7a65 9a8a74 7c6c58 a5967f'), stone: wall('plaster', 'd5d8d8'), paint: wall('plaster', '7c4b3b') }),
  plains: hearth({ walls: walls('wood', '7d6a50'), skins: covers('hide', 'c0ad8b b7a380 c8b796'), second: cover('hide', '83705a'), paint: wall('plaster', '8f5340'), trim: cover('hide', '9a835f') }),
  nomad: hearth({ walls: walls('felt', 'c3bcab'), skins: FELT, second: cover('hide', '7a664e'), trim: cover('felt', 'a89e88'), door: wall('wood', '86573f'), post: wall('wood', '7b5b41') }),
  ordu: hearth({ walls: walls('felt', 'cbc6b8'), skins: covers('felt', 'd0cbbe c7c1b2 d6d2c6'), second: wall('plaster', '6f6a62'), trim: cover('felt', '77675a'), door: wall('wood', '7f4a38'), paint: wall('wood', '9a7a3f'), post: wall('wood', '7d4f39') }),
  maori: hearth({ walls: walls('wood', '7d6b52 88765b 73624b'), skins: covers('reed', '978560 8a7957 a29069'), paint: wall('wood', '764639'), second: wall('plaster', 'bfb59f'), trim: cover('reed', '75664a'), dark: 'city3d:wall:opening@221c18' }),
  haida: hearth({ walls: walls('wood', '8f8878 877f6f 989181 7f7869'), skins: covers('bark', '7d7263 877c6c 736959'), post: wall('wood', '85796a'), paint: wall('wood', '7d5346'), second: wall('wood', '5d6a64'), stone: wall('stone', '7c7b76') }),
  iroquois: hearth({ walls: walls('wood', '76634c'), skins: covers('bark', '7f6b54 8a765d 74614c 937f66'), post: wall('wood', '6d5b45') }),
  guarani: hearth({ walls: walls('wattle', '8f7c5b'), skins: covers('palm', '94876a 8c7f62 9a8d71 867a5f'), trim: cover('palm', '7f6d48') }),
  norse: hearth({ walls: walls('timber', '7b6a54 85735b 705f4b'), skins: covers('shingle', '77695a 6d6053 81735f 655a4e'), post: wall('wood', '6a5945'), trim: wall('wood', '5b4c3b') }),
};

const veranda = (own: Partial<VerandaLook> & Pick<VerandaLook, 'walls' | 'covers'>): VerandaLook => ({
  trim: cover('thatch', '80735a'),
  post: wall('wood', '66543f'),
  floor: wall('wood', '76644d'),
  carved: wall('wood', '6a4d38'),
  door: wall('wood', '60493a'),
  dark: 'city3d:wall:opening@26211b',
  stone: wall('stone', '8b8578'),
  fence: walls('stone', '8f897c 857f73'),
  jar: wall('earth', '86604a'),
  ...own,
});
const RED_TILE = covers('tile', '7d6252 755b4d 846a59 6e584c');
const VERANDA: Record<VerandaPeople, VerandaLook> = {
  khmer: veranda({ walls: walls('wood', '7f6a50 8a745a'), covers: covers('thatch', '8f8266 857959 988c70') }),
  bagan: veranda({ walls: walls('bamboo', 'a0906a 978761'), covers: covers('palm', '8e8060 857757 988a69'), carved: wall('wood', '745440'), fence: walls('bamboo', '94855f') }),
  java: veranda({ walls: walls('wood', '7b5f48 85684f'), covers: RED_TILE, trim: cover('tile', '695246'), fence: walls('brick', '86705f 7d6858'), stone: wall('stone', '8f8b82') }),
  inca: veranda({ walls: walls('stone', '8a847a 938d81 7f7a71 9a9488'), covers: covers('thatch', '8d8162 837756 978b6d'), stone: wall('stone', '9a9488'), fence: walls('stone', '847e74 8f897d 7b766d') }),
  yoruba: veranda({ walls: walls('earth', '957a64 735646'), covers: covers('thatch', '8a7d5f 807354 94876a'), floor: wall('earth', '8f6e54'), carved: wall('wood', '6d4c38') }),
};
/** What the leaves of these houses are made of, for the audit of the buildings (scripts/building_checks). */
export const doorLeaves = (): Set<string> => new Set([...Object.values(STEEP), ...Object.values(EARTH)].flatMap(look => look.doors).concat([...Object.values(HEARTH), ...Object.values(VERANDA)].map(look => look.door)));
/** Tiles for the houses of dignitaries at Angkor, straw for the others: the king said so (the share of veranda.rs). */
const verandaLook = (people: VerandaPeople, rank: number): VerandaLook =>
  people === 'khmer' && rank > 0.85 ? { ...VERANDA.khmer, covers: RED_TILE, trim: cover('tile', '695246') } : people === 'java' && rank <= 0.15 ? { ...VERANDA.java, covers: VERANDA.bagan.covers } : VERANDA[people];

/** The stones of a front are those of its wall; only a door is painted, and its pigment has faded. */
function bankLook(plan: BankRecord, materials: MaterialSlots): BankLook {
  const brick = /wall:brick/.test(materials.coating);
  return {
    turf: materials.cladding,
    sod: wall('earth', '5f5140'),
    wall: materials.coating,
    trim: brick ? BRICKS : STONES,
    wing: wall('stone', '857d6d'),
    door: wall('wood', shade(plan.paint, 1)),
    doorDark: wall('wood', shade(plan.paint, 0.9)),
    glass: GLASS,
    frame: OAK,
    reveal: wall('earth', '75674f'),
    brick: brick ? BRICKS[0] : STONES[0],
    pot: wall('earth', '93664a'),
    iron: wall('steel', '48494a'),
  };
}

const bankPlan = (plan: BankRecord): BankPlan => ({
  crest: plan.crest.map(([x, y]) => ({ x, y })),
  half: plan.half,
  height: plan.height,
  ends: plan.ends,
  fronts: plan.fronts.map(f => ({ from: f.from, to: f.to, side: f.side > 0 ? 1 : -1, distance: f.distance, openings: f.openings.map(([door, at, radius, centre]) => ({ kind: door ? 'door' : 'window', at, radius, centre })) })),
  chimneys: plan.chimneys.map(([at, across, height]) => ({ at, across, height })),
  seed: plan.seed,
});

/** Writes a solid drawn round its own origin where its ground lies. */
const placed = (sink: ShapeSink, [x, y, angle]: Place, [along, across, up]: Size = [1, 1, 1]): ShapeSink => {
  const c = Math.cos(angle),
    s = Math.sin(angle),
    lay = <P extends { x: number; y: number; z?: number }>(p: P): P => ({ ...p, x: x + p.x * along * c - p.y * across * s, y: y + p.x * along * s + p.y * across * c, ...(p.z !== undefined && { z: p.z * up }) });
  return {
    face: (points, material) =>
      sink.face(
        points.map(p => ({ x: x + p.x * along * c - p.y * across * s, y: y + p.x * along * s + p.y * across * c, z: p.z * up })),
        material,
      ),
    opening: sink.opening && ((kind, a, b, top) => sink.opening!(kind, lay(a), lay(b), top * up)),
    stack: sink.stack && (at => sink.stack!(lay(at))),
    room: sink.room && ((ring, floor, top, use) => sink.room!(ring.map(lay), floor * up, top * up, use && { ...use, court: use.court?.map(lay) })),
  };
};

function cyclopeanLook(materials: MaterialSlots): CyclopeanLook {
  const base = tintOf(materials.coating, '9b9689'),
    stone = (k: number): string => wall('stone', shade(base, k));
  return {
    stones: [stone(0.96), stone(1.05), stone(0.88), stone(1)],
    lintel: stone(1.08),
    slabs: [stone(0.8), stone(0.87), stone(0.74)],
    turf: 'city3d:cover:turf@7c8a62',
    trunk: wall('wood', '6d5740'),
    cut: wall('wood', '9c8160'),
    board: wall('wood', '66503a'),
    dark: GLASS,
    iron: wall('steel', '48494a'),
    plaster: wall('plaster', 'cbbd9f'),
    thatch: 'city3d:cover:thatch@a08d66',
  };
}

const DOORS = ['6f6a58', '5c6f70', '7d4f3f', '77634a', '8a7a5a'],
  CLOTHS = ['94604f', '5f7186', '8d8158', '7a6f63'];
function stiltLook(plan: PilesRecord, materials: MaterialSlots): StiltLook {
  const base = tintOf(materials.coating, '8f7757'),
    kind = /wattle/.test(materials.coating) ? 'wattle' : 'wood',
    // Boards bleached by sun and salt, those of the second body of another year.
    boards = [shade(base, 1), shade(base, 0.87)].map(c => wall(kind, c));
  return {
    post: wall('wood', '7c6a54'),
    wet: wall('wood', '4a4438'),
    deck: wall('wood', '978467'),
    wall: boards,
    covers: [materials.cladding, 'city3d:cover:thatch@857757'],
    edge: wall('wood', '6b5a43'),
    trim: plan.carved ? wall('wood', 'b3a283') : wall('wood', shade(base, 0.72)),
    dark: GLASS,
    door: wall('wood', DOORS[plan.seed % DOORS.length]),
    cloth: wall('hide', CLOTHS[plan.seed % CLOTHS.length]),
    catch: wall('hide', 'b0a590'),
  };
}
const stiltPlan = (plan: PilesRecord): StiltPlan => ({
  decks: plan.decks,
  floor: plan.floor,
  flood: 0.5,
  // Posts go through the ground drawn round the house, whatever its slope or its depth under water.
  ground: () => -1.4,
  bodies: plan.bodies.map((b, i) => ({ x: b.at[0], y: b.at[1], half: b.half, wall: b.wall, rise: b.rise, ridge: b.ridge, cover: i && plan.bodies.length > 1 && !plan.carved ? 1 : 0, openings: b.openings.map(([side, at, kind, width]) => ({ side, at, kind, width })) })),
  rails: plan.rails,
  ladders: [{ x: plan.ladder[0], y: plan.ladder[1], side: 0 }],
  racks: plan.racks,
  wear: plan.wear,
  carved: plan.carved,
  seed: plan.seed,
});

/** Silvered shingles, pale ash, lime; copper gone dull. The lights are only lit at night. */
const SHELL: ShellLook = {
  strakes: ['9b9482', 'a29b89', '948d7b'].map(c => 'city3d:cover:shingle@' + c),
  rib: wall('wood', '8a7a60'),
  floor: wall('wood', '9b8b6c'),
  under: wall('wood', '6d5f4a'),
  wall: wall('plaster', 'c8c0aa'),
  glass: GLASS,
  copper: wall('wood', '657064'),
  light: 'city3d:wall:lit@c9b98d',
  bark: 'city3d:tree:trunk@7c7464',
};
function grove(sink: ShapeSink, plan: GroveRecord, level: ShapeDetail): void {
  const detail = SHELL_DETAIL[level],
    way = plan.turn ? 1 : -1;
  for (const [x, y, radius, crown] of plan.trees) {
    greatTrunk(sink, { x, y, radius }, crown[2], SHELL, detail);
  }
  if (plan.form === 'cradle') {
    const [x, y, radius] = plan.trees[1],
      z = plan.parts.z;
    cradleHouse(sink, { x: 0, y: 0, ...plan.parts }, SHELL, detail);
    turningStair(sink, { x, y, radius }, 0.2, z + 0.1, Math.PI - 0.62 * (z - 0.1), SHELL, detail);
    return;
  }
  if (plan.form === 'pavilion') {
    openPavilion(sink, plan.parts, SHELL, detail);
    return;
  }
  const [x, y, radius] = plan.trees[0],
    trunk = { x, y, radius };
  let from = 0.2;
  plan.parts.forEach(({ z, leaf: [lx, ly, across, tip, view], room: [rx, ry, size, tall], rise }, i) => {
    // The stair comes up behind the room, and the next one leaves from there.
    const land = view + way * (i % 2 ? -2.3 : 2.3);
    ringHouse(sink, { trunk, floor: z, leaf: { x: lx, y: ly, radius: across, tip, view }, room: { x: rx, y: ry, radius: size, tall }, rise }, SHELL, detail, [land, 0.3]);
    turningStair(sink, trunk, from, z - 0.1, land - 0.62 * (z - 0.1 - from), SHELL, detail);
    from = z + 0.1;
  });
}

/** One stone for a house, its masses a shade apart; the duergar's is black with soot, the drow's cold. */
function hewnLook(plan: HewnRecord, materials: MaterialSlots): HewnLook {
  const base = plan.people === 'drow' ? '605f66' : plan.people === 'duergar' ? '6b6762' : shade(tintOf(materials.coating, '948d80'), 0.88),
    stone = (k: number): string => wall('stone', shade(base, k));
  return {
    stones: [stone(1), stone(1.04), stone(0.97)],
    dressed: wall('plaster', shade(base, plan.people === 'dwarf' ? 1.06 : 1.03)),
    paving: wall('stone', shade(base, 0.94)),
    slab: 'city3d:cover:stone@' + shade(base, 0.86),
    door: wall('wood', plan.people === 'drow' ? '44414a' : plan.people === 'duergar' ? '4c453d' : ['6a543d', '5d4a38', '6b4a3a', '55584c'][plan.seed % 4]),
    iron: wall('steel', '45464a'),
    dark: GLASS,
  };
}

const BAYS: Record<string, Bay> = { s: 'screen', w: 'window', l: 'slats', p: 'shop', d: 'gate', x: 'wall' };
const bays = (sides: readonly string[]): EasternPlan['sides'] => sides.map(side => [...side].map(letter => BAYS[letter])) as EasternPlan['sides'];
/** What each school builds with: its wall, its posts, its screens, its paper, its door. */
const SCHOOLS: Record<EasternRecord['school'], { wall: string; post: string; wood: string; gate: string; under: string; tile: string; ridge: string; cloth: string }> = {
  north: { wall: wall('brick', '86867f'), post: '7a4338', wood: '5d4838', gate: '74382f', under: '6b5340', tile: '64676a', ridge: '74756f', cloth: '9a8a68' },
  south: { wall: wall('plaster', 'cbc7ba'), post: '5d4636', wood: '654c39', gate: '4e3d32', under: '5d4838', tile: '575a5c', ridge: '5e605f', cloth: 'a1927a' },
  korea: { wall: wall('plaster', 'c9c0aa'), post: '7e634a', wood: '846a50', gate: '6c543f', under: '7c6349', tile: '5b5f61', ridge: 'a09d93', cloth: 'a79c84' },
  japan: { wall: wall('plaster', 'c6bda4'), post: '473a31', wood: '4c3e34', gate: '4a3c32', under: '55463a', tile: '5d6265', ridge: '6d7071', cloth: '4b5667' },
  vietnam: { wall: wall('plaster', 'c2b289'), post: '5c4434', wood: '674c38', gate: '5f4534', under: '644b38', tile: '85594a', ridge: '94705f', cloth: '8d7d5f' },
};
function easternLook({ school }: EasternRecord, hall: EasternRecord['halls'][number], materials: MaterialSlots): EasternLook {
  const s = SCHOOLS[school],
    // Posts and doors of a temple or a hall of state are red, the brackets under its eaves too.
    red = hall.rank > 1 && school !== 'japan',
    wood = wall('wood', red ? '7c4337' : s.wood),
    tile = hall.thatch ? materials.cladding : 'city3d:cover:tile@' + s.tile;
  return {
    tile,
    ridge: hall.thatch ? materials.cladding : wall('stone', s.ridge),
    under: wall('wood', s.under),
    edge: hall.thatch ? materials.cladding : wall('wood', s.under),
    gable: red ? wall('wood', '7c4337') : s.wall,
    wall: red ? wall('plaster', '8d5446') : hall.thatch ? wall('earth', 'a08a66') : s.wall,
    coping: wall('plaster', 'a9a79d'),
    post: wall('wood', red ? '7f4034' : s.post),
    wood,
    paper: wall('plaster', 'bdb295'),
    dark: GLASS,
    gate: wall('wood', s.gate),
    base: wall('stone', '8f8b80'),
    cloth: wall('hide', s.cloth),
  };
}
function eastern(sink: ShapeSink, plan: EasternRecord & { size?: Size }, materials: MaterialSlots, detail: ShapeDetail): void {
  for (const hall of plan.halls) {
    const { half, eave, rise, over, hang, lift, hips, ridge, finial } = hall;
    easternHall(
      placed(sink, hall.place, plan.size),
      {
        roof: { half, eave, rise, over, hang, lift, hips, ridge, finial },
        from: hall.from,
        base: hall.base,
        stepped: hall.stepped,
        gallery: hall.gallery,
        sides: bays(hall.sides),
        upper: hall.upper,
        upperSides: bays(hall.above),
        ledge: hall.ledge,
        brackets: hall.rank > 1,
        thatch: hall.thatch,
        masonry: plan.school === 'north' || plan.school === 'south',
        seed: plan.seed,
      },
      easternLook(plan, hall, materials),
      detail,
    );
  }
}

/** Orcish halls: shakes silvered by many winters, hides, black beams, field stones. */
const ROUGH: RoughLook = {
  shakes: ['6e6455', '655b4d', '776c5b', '5d5548'].map(c => 'city3d:cover:shingle@' + c),
  hides: ['7b6850', '6d5b47', '887459'].map(c => wall('hide', c)),
  logs: ['6b5945', '61503e', '75624c'].map(c => wall('wood', c)),
  beam: wall('wood', '4f4236'),
  cut: wall('wood', '94805f'),
  stones: ['7f7a6f', '746f65', '89837a'].map(c => wall('stone', c)),
  door: wall('wood', '574636'),
  iron: wall('steel', '434345'),
  bone: wall('plaster', 'a99f88'),
  dark: GLASS,
};

/** Matter of the round homes: tide-stained slate, grey straw, turf and planks, brown flesh. */
const ROUND: Record<RoundRecord['matter'], Omit<RoundLook, 'dark'>> = {
  corbel: {
    skins: ['8d8d85', '858680', '96958b', '7f827e'].map(c => wall('plaster', c)),
    wall: wall('stone', '8d8d85'),
    wet: wall('plaster', '6d716a'),
    frame: wall('stone', '9a998e'),
    door: wall('wood', '5f5a4c'),
    deck: wall('wood', '7a7263'),
    post: wall('wood', '57503f'),
    under: wall('stone', '6f706a'),
    stone: wall('plaster', '9b9a90'),
  },
  straw: {
    skins: ['8f8163', '897b5e', '97896b'].map(c => 'city3d:cover:thatch@' + c),
    wall: wall('wattle', '8a7556'),
    wet: wall('wattle', '5c5240'),
    frame: wall('wood', '6a5842'),
    door: wall('wood', '5d4c39'),
    deck: wall('wood', '86755a'),
    post: wall('wood', '594c3b'),
    under: 'city3d:cover:thatch@6e6350',
    stone: wall('stone', '827d71'),
  },
  scrap: {
    skins: ['city3d:cover:turf@716f54', 'city3d:cover:turf@767256', 'city3d:cover:thatch@80704f', wall('earth', '75644b')],
    wall: wall('earth', '6d5d47'),
    wet: wall('earth', '5a4d3c'),
    frame: wall('wood', '65523e'),
    door: wall('hide', '75604a'),
    deck: wall('wood', '7b6850'),
    post: wall('wood', '5a4837'),
    under: wall('earth', '54483a'),
    stone: wall('stone', '7d776b'),
  },
  cap: {
    skins: ['5f5548', '6c6153', '7a6e5e', '8b7f6c'].map(c => wall('hide', c)),
    wall: wall('wattle', 'a39a85'),
    wet: wall('plaster', '8f8570'),
    frame: wall('hide', '8f826c'),
    door: wall('plaster', '857862'),
    deck: wall('wood', '7a664e'),
    post: wall('wood', '5b4a3b'),
    under: wall('plaster', '968a73'),
    stone: wall('stone', '817b70'),
  },
};

/** Writes the solid of a plan where it lies on the map, its ground at 0. */
export function shapeSolid(sink: ShapeSink, plan: ShapePlan, materials: MaterialSlots, detail: ShapeDetail): void {
  switch (plan.kind) {
    case 'bank':
      earthBank(sink, bankPlan(plan), bankLook(plan, materials), detail);
      return;
    case 'dolmen':
      return dolmen(placed(sink, plan.place, plan.size), plan, cyclopeanLook(materials), detail);
    case 'cyclopean': {
      const [width, height] = plan.door;
      return giantHouse(placed(sink, plan.place, plan.size), { ...plan, door: { width, height }, windows: plan.windows.map(([at, z, w, h]) => ({ at, z, width: w, height: h })) }, cyclopeanLook(materials), detail);
    }
    case 'piles':
      return stiltHouse(placed(sink, plan.place, plan.size), stiltPlan(plan), stiltLook(plan, materials), detail);
    case 'hearth':
      return hearthHouse(placed(sink, plan.place, plan.size), plan, HEARTH[plan.people], detail);
    case 'veranda':
      return verandaHouse(placed(sink, plan.place, plan.size), plan, verandaLook(plan.people, plan.rank), detail);
    case 'earthen':
      return earthHouse(placed(sink, plan.place, plan.size), plan, EARTH[plan.people], detail);
    case 'steep':
      return steepHouse(placed(sink, plan.place, plan.size), plan, STEEP[plan.people], detail);
    case 'rough':
      return roughHall(placed(sink, plan.place, plan.size), plan, ROUGH, detail);
    case 'pods':
      return podHouse(placed(sink, plan.place, plan.size), plan, POD_LOOKS[plan.look], detail);
    case 'modern':
      return modernBlock(placed(sink, plan.place, plan.size), plan, MODERN_LOOKS[plan.look], detail);
    case 'round':
      return roundHouse(placed(sink, plan.place, plan.size), plan, { ...ROUND[plan.matter], dark: GLASS }, detail);
    case 'eastern':
      return eastern(sink, plan, materials, detail);
    case 'hewn':
      return hewnHouse(placed(sink, plan.place, plan.size), plan, hewnLook(plan, materials), detail);
    case 'grove':
      return grove(placed(sink, plan.place, plan.size), plan, detail);
  }
}
