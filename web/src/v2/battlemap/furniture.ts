/**
 * What the rooms of the houses without a roof hold, for the prompt of a battlemap: where each room is, then the furniture
 * of each use once. One table, by the use of the room, the trade of the house and the family of its culture. Pure.
 */
import { polygonArea } from '../../gen/core/geom';
import type { RoomUse } from '../interiors/contract';
import { roomName } from '../interiors/rooms';
import { CULTURE_WORLDS, FAMILY_WORLDS, type FurnitureWorld } from './furnitureWorlds';
import { centre, inside, spot, type Place, type PlacedHouse } from './place';

/** The first things of a list matter most: a small room holds only those. */
const ROOMS: Record<RoomUse, string> = {
  ground: '',
  court: '',
  hall: 'a large table with benches near the hearth, a dresser with dishes, a chest, a cloak rack',
  parlour: 'a small table with two chairs, a cushioned bench, a cupboard, a rug',
  passage: '',
  kitchen: 'cooking pots and a spit at the hearth, a worktable with food, shelves of crockery, a water bucket, a wood pile',
  buttery: 'small casks on a rack, shelves of jugs and cheeses, a crock of salt',
  store: 'barrels, sacks, crates, shelves along the walls',
  shop: 'a counter towards the street, shelves of goods, baskets, a pair of scales',
  workshop: 'a heavy workbench, a rack of tools on the wall, unfinished work, a stool, offcuts on the floor',
  host: 'a curtained double bed, a chest, a writing table, a strongbox',
  stable: 'wooden stalls, hay, a manger, a water trough, straw on the floor',
  tack: 'saddles on racks, harness on pegs, a grooming bench',
  gateway: '',
  brewhouse: 'a copper vat over a fire, mash tubs, barrels, sacks of malt',
  privy: 'a wooden seat bench',
  landing: '',
  gallery: '',
  chamber: 'a bed with blankets, a chest at its foot, a stool with a candle, a small rug',
  dormitory: 'a row of narrow beds, a small chest by each',
  closet: 'shelves, a linen chest',
  servants: 'two or three plain beds, pegs for clothes, a small chest',
  lumber: 'old crates, sacks, spare furniture',
  loft: 'sacks, bundles of hay, crates',
  choir: 'an altar on a step with candles, carved stalls along the walls',
  porch: 'stone benches between the pillars',
  tower: 'steep wooden steps, ropes, a lantern',
  stage: 'painted scenery, a few props, curtains',
  cell: 'a narrow plank bed, a stool, a bucket',
};
/** Rooms of one trade, by a word of its role. */
const TRADES: [RegExp, Partial<Record<RoomUse, string>>][] = [
  [/parish|cathedral|church|chapel|synagogue|monastery|hermitage/, { hall: 'rows of wooden pews facing the altar with an aisle between them, a stone font near the door, tall candlesticks', closet: 'a vestment chest, a table with books and candles' }],
  [/mosque|masjid/, { hall: 'rows of prayer rugs facing the carved niche of the far wall, a wooden pulpit beside it, hanging lamps', porch: 'pillars, mats, water jars' }],
  [/worship\./, { hall: 'a large statue on a plinth at the far end, an offering table, a brazier, hanging lamps' }],
  [/theatre|odeon|arena|circus|stadium|hippodrome/, { hall: 'rising rows of seats', closet: 'costumes on racks, a mirror, a bench' }],
  [/library/, { hall: 'rows of tall bookshelves, reading desks with benches, a ladder' }],
  [/madrasa|school|university|academy/, { hall: 'rows of desks with benches facing the desk of the teacher, a board' }],
  [/barracks|castle|fort|kasbah|keep/, { hall: 'long tables with benches, racks of spears and shields', store: 'racks of weapons, barrels, crates' }],
  [/bath|hammam|thermae/, { hall: 'benches, clothes on pegs, a small fountain', kitchen: 'a steaming pool, stone benches', buttery: 'a cold pool, stone benches', parlour: 'couches, a low table, towels' }],
  [/market|souk|bazaar|macellum/, { shop: 'rows of market stalls with cloth awnings, baskets of goods, scales' }],
  [/smith|forge|bloomery|smelter/, { workshop: 'a brick forge with glowing coals and large bellows, an anvil on a block, a water trough, a rack of hammers and tongs, bars of iron, a coal heap', shop: 'a counter, horseshoes and tools hung on the wall, finished blades and pots' }],
  [/inn$|tavern|taberna|alehouse|hotel/, { hall: 'several long tables with benches and tankards, a bar with barrels behind it, stools near the hearth', store: 'large wine and beer barrels, crates, hanging hams' }],
  [/caravanserai|funduq|dharamshala/, { hall: 'low tables, rugs and cushions, bales of merchandise, water jars', store: 'bales, sacks of spices, tall jars' }],
  [/baker/, { workshop: 'a domed bread oven, a kneading trough, a floured table, racks of loaves, sacks of flour', shop: 'a counter with loaves, bread shelves, baskets' }],
  [/brewer/, { workshop: 'a copper vat, mash tubs, rows of barrels, sacks of malt' }],
  [/tanner/, { workshop: 'round tanning vats, hides on stretching frames, scraping beams, a heap of bark' }],
  [/weaver|fullonica/, { workshop: 'two large looms, a spinning wheel, baskets of yarn, bolts of cloth' }],
  [/dyer/, { workshop: 'dye vats of several colours, cloth drying on lines, baskets of pigment' }],
  [/potter|kiln/, { workshop: 'a potter’s wheel, a small kiln, shelves of drying pots, a heap of clay' }],
  [/alchemist/, { workshop: 'a stove with glass alembics, shelves of flasks and jars, a table with books, a mortar' }],
  [/mill/, { workshop: 'a pair of millstones with their hopper, sacks of grain and flour, a hoist' }],
  [/sawmill|shipyard|boatshed|ropewalk/, { workshop: 'saw trestles with a trunk, stacked planks, coils of rope, shavings on the floor' }],
  [/farm/, { store: 'sacks of grain, farm tools, baskets of vegetables, a barrel', stable: 'cattle stalls, hay, a manger, a milking stool', buttery: 'milk churns, a butter churn, shelves of cheeses' }],
  [/mansion|palace/, { hall: 'a long dining table with high-backed chairs, a sideboard with silver, a large carpet, tapestries on the walls', chamber: 'a four-poster bed, a carved wardrobe, a dressing table, a carpet', closet: 'a desk with papers, bookshelves, a globe' }],
  [/shanty|tenement|insula|row$/, { hall: 'a small table with stools, a cooking corner, a sleeping mat, clothes on a line', chamber: 'one plain bed, a chest' }],
];
const LOW = {
  hall: 'rugs and cushions around a low round table, a brazier, a chest, a water jar',
  parlour: 'cushioned divans along the walls, a carpet, a low brass table',
  chamber: 'a mattress on a rug with folded quilts, a chest, an oil lamp',
  host: 'a low bed with rich covers, a carpet, a chest',
  dormitory: 'a row of sleeping mats with folded blankets',
  servants: 'sleeping mats, a chest, a jar',
};
const MATS = {
  hall: 'a central fire pit with mats around it, baskets, clay pots, a low stool',
  parlour: 'mats, carved stools, a basket',
  chamber: 'sleeping mats with woven covers, baskets, a clay pot',
  host: 'a raised sleeping platform with woven covers, a carved stool, baskets',
  dormitory: 'a row of sleeping mats',
  servants: 'sleeping mats, a basket',
};
/** Where people do not sit on chairs nor sleep in framed beds. A trade keeps its tools everywhere. */
const FAMILIES: Record<string, Partial<Record<RoomUse, string>>> = {
  islamic: LOW,
  steppe: LOW,
  indian: { ...LOW, hall: 'a low wooden daybed with cushions, a floor mat, brass vessels, a small household shrine' },
  chinese: {
    hall: 'a square table with stools, an altar table against the back wall, a pair of armchairs, a folding screen',
    parlour: 'a tea table with stools, a scroll cabinet, a screen',
    chamber: 'a canopied bed, a lacquered chest, a washstand',
    host: 'a canopied bed, a lacquered cabinet, a writing desk',
  },
  japanese: {
    hall: 'tatami mats, a low table with cushions, a sunken hearth with a hanging kettle, a wooden chest',
    parlour: 'tatami mats, a low tea table, a folding screen',
    chamber: 'tatami mats, rolled futons, a paper lantern, a low chest',
    host: 'tatami mats, a futon, a lacquered chest, a sword stand',
    dormitory: 'tatami mats with rows of futons',
    servants: 'futons, a wicker chest',
  },
  insular: LOW,
  mesoamerican: MATS,
  andean: MATS,
  african: MATS,
  native: MATS,
  clan: MATS,
  norse: { hall: 'a long central hearth, raised benches with furs along the walls, a trestle table, shields on the wall', chamber: 'a box bed with furs, a chest', host: 'a carved box bed with furs, an iron-bound chest' },
  classical: { hall: 'three dining couches around a low table, an oil lamp on a stand, a mosaic floor', chamber: 'a narrow couch bed, a chest, an oil lamp', shop: 'a masonry counter with sunken jars, shelves of amphorae' },
  ancient: { hall: 'mud-brick benches with mats, a low table, tall clay jars, an oil lamp', chamber: 'a low wooden bed with a mat, a basket, a clay jar' },
};
const tradeOf = (trades: FurnitureWorld['trades'], role: string, kind: RoomUse): string | undefined => trades?.find(([word, rooms]) => word.test(role) && rooms[kind])?.[1][kind];
/** The furniture of a room, and whether it is that of the trade of its house. */
function furnitureOf(world: FurnitureWorld | undefined, family: string, role: string, kind: RoomUse): { text: string; trade: boolean } {
  const trade = tradeOf(world?.trades, role, kind) ?? (!world || (world.crafts && (kind === 'workshop' || kind === 'brewhouse')) ? tradeOf(TRADES, role, kind) : undefined);
  return trade ? { text: trade, trade: true } : { text: world?.rooms[kind] ?? FAMILIES[family]?.[kind] ?? ROOMS[kind], trade: false };
}
const area = (ring: Parameters<typeof polygonArea>[0]): number => Math.abs(polygonArea(ring));
/** Characters of a block of the prompt, and blocks of rooms. */
const BLOCK = 2900,
  BLOCKS = 2;

/** `houses`: those without a roof in the picture. */
export function furnitureLines(place: Place, houses: readonly PlacedHouse[]): string[] {
  if (!houses.length) return [];
  const { frame, family } = place,
    world = CULTURE_WORLDS[place.culture ?? ''] ?? FAMILY_WORLDS[family],
    size = (house: PlacedHouse): number => house.plan!.storeys[0].rooms.reduce((sum, room) => sum + area(room.outline), 0),
    kinds = new Map<string, PlacedHouse[]>();
  for (const house of [...houses].sort((a, b) => size(b) - size(a))) kinds.set(house.name, [...(kinds.get(house.name) ?? []), house]);

  const blocks: string[] = [],
    wanted = new Map<string, string>(),
    left = new Map<string, number>();
  let block = 'OPEN HOUSES, shown without their roof on their ground floor. For each: where it stands, then its rooms with their place and floor area.';
  for (const [name, group] of kinds)
    for (const house of group) {
      const { rooms, doors } = house.plan!.storeys[0],
        seen = rooms.filter(room => inside(frame, centre(room.outline))).sort((a, b) => b.area - a.area),
        door = doors.find(({ front }) => front),
        line = `\n- ${name.toUpperCase()} at ${spot(frame, centre(seen.flatMap(room => room.outline)))}${door && inside(frame, door.at) ? `, front door at ${spot(frame, door.at)}` : ''}: ${seen.map(room => `${roomName(house.plan!, room.kind).toLowerCase()} ${spot(frame, centre(room.outline))} ${Math.max(1, Math.round(room.area))} m²`).join('; ')}.`;
      for (const { kind } of seen) {
        const { text, trade } = furnitureOf(world, family, house.role, kind),
          key = `${trade ? `${name}, ` : ''}${roomName(house.plan!, kind).toLowerCase()}`;
        if (text) wanted.set(key, text);
      }
      if (block.length + line.length > BLOCK) {
        if (blocks.length + 1 < BLOCKS) blocks.push(block);
        else {
          left.set(name, (left.get(name) ?? 0) + 1);
          continue;
        }
        block = 'OPEN HOUSES, continued.';
      }
      block += line;
    }
  if (left.size) block += `\n- And ${[...left].map(([name, n]) => `${n} more (${name.toLowerCase()})`).join(', ')}, smaller: read their rooms in the source image.`;
  blocks.push(block);

  const same = new Map<string, string[]>();
  for (const [room, text] of wanted) same.set(text, [...(same.get(text) ?? []), room]);
  const table = [...same].map(([text, rooms]) => `\n- ${rooms.join(', ')}: ${text}.`).join(''),
    head = `FURNITURE of those rooms, by their use.${world ? ` Everything is made of ${world.matter}. Where the plan marks a hearth stands ${world.fire}. Nothing of a European medieval house.` : ''} Every room of a use above holds what its use calls for, at human scale: a bed is 2 m long, a table 1 to 2 m, a chair or a barrel 0.5 m. In a small room keep only the first things of its list. Stand the furniture along the walls, leave a way through, and vary it from one house to the next.`,
    tail = `\nHallways and landings stay empty. Doorways, stairs and hearths stay exactly where they are drawn, clear of furniture, and an inner wall is never crossed by a piece of furniture. Paint the open houses as cut at the height of their walls, their wall tops visible.`;
  blocks.push(head + table.slice(0, 2990 - head.length - tail.length) + tail);
  return blocks;
}
