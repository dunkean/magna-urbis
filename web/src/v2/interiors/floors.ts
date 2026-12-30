/** What one walks on inside a house, by the culture of its town and the use of the room. Pure. */
import type { RoomUse } from './contract';
import { ROOM_LOOK } from './rooms';

/** Boards, flagstones, beaten earth, square tiles, tatami, metal plates, a floor without joints, rugs and woven mats. */
export const FLOOR_LOOKS = ['boards', 'stones', 'earth', 'tiles', 'mats', 'plates', 'smooth', 'woven'] as const;
export type FloorLook = (typeof FLOOR_LOOKS)[number];
export type Floor = readonly [colour: string, look: FloorLook];

/** `ways`: passages and landings, as the hall when they are not told; `fine`: the best rooms; `rest`: where one sleeps. */
interface FloorSet {
  main: Floor;
  ways?: Floor;
  fine: Floor;
  wet: Floor;
  rest: Floor;
  work: Floor;
}
const PART: Record<RoomUse, keyof FloorSet> = {
  ground: 'work',
  court: 'ways',
  hall: 'main',
  shop: 'main',
  passage: 'ways',
  landing: 'ways',
  gallery: 'ways',
  gateway: 'work',
  parlour: 'fine',
  host: 'fine',
  kitchen: 'wet',
  buttery: 'wet',
  brewhouse: 'wet',
  privy: 'wet',
  chamber: 'rest',
  dormitory: 'rest',
  closet: 'rest',
  servants: 'rest',
  lumber: 'rest',
  loft: 'rest',
  store: 'work',
  workshop: 'work',
  stable: 'work',
  tack: 'work',
  choir: 'fine',
  porch: 'ways',
  tower: 'work',
  stage: 'rest',
  cell: 'work',
};
const EARTH: Floor = ['#927048', 'earth'];
const earthen = (main: string, mats: string): FloorSet => ({ main: [main, 'earth'], fine: [mats, 'woven'], wet: EARTH, rest: [mats, 'woven'], work: EARTH });
const joined = (main: Floor, fine: Floor, wet: Floor, rest: Floor, work: Floor, ways?: Floor): FloorSet => ({ main, fine, wet, rest, work, ways });
/** Houses of European tradition are not here: they keep the floors of ROOM_LOOK. */
const SETS: readonly (readonly [string, FloorSet])[] = [
  ['medina al-andalus oasis-caravan hadhrami-tower', joined(['#bd8558', 'tiles'], ['#97392f', 'woven'], ['#82a39c', 'tiles'], ['#b98f66', 'tiles'], ['#a58860', 'earth'])],
  ['persian ottoman', joined(['#5b8f9b', 'tiles'], ['#8b2e34', 'woven'], ['#b59b74', 'tiles'], ['#a5683f', 'woven'], ['#a08762', 'stones'])],
  ['sahel hausa-kano ksar-oasis nubian-fortified', earthen('#b28351', '#b5793e')],
  ['mesopotamian levantine-tell egyptian-planned egyptian-organic indus-planned', { ...earthen('#bb9a68', '#c0a062'), wet: ['#b08a5e', 'stones'] }],
  ['yoruba kraal great-zimbabwe ethiopian-highland', earthen('#a5613c', '#b98d4c')],
  ['barbarian barbarian-celtic celtic-oppidum native-iroquoian guarani-village mississippian budj-bim slavic-gord', earthen('#8f7148', '#a98a55')],
  ['barbarian-norse norse-ringfort', { ...earthen('#86694a', '#8b7860'), fine: ['#93693f', 'boards'] }],
  ['native-pueblo', earthen('#c08e5b', '#a8452f')],
  ['japanese-jokamachi', joined(['#b7b375', 'mats'], ['#c0bb80', 'mats'], ['#86705a', 'earth'], ['#b7b375', 'mats'], ['#86705a', 'earth'], ['#8a5a35', 'boards'])],
  ['korean', joined(['#c9a357', 'smooth'], ['#d0ad66', 'smooth'], ['#86705a', 'earth'], ['#c9a357', 'smooth'], ['#86705a', 'earth'], ['#865932', 'boards'])],
  ['chinese vietnamese-citadel', joined(['#8c8e89', 'tiles'], ['#7c4128', 'boards'], ['#85827a', 'stones'], ['#8a4f30', 'boards'], ['#8a7a62', 'stones'])],
  ['newar', joined(['#a4583b', 'tiles'], ['#9c3f2c', 'woven'], ['#96573f', 'tiles'], ['#87552f', 'boards'], EARTH)],
  ['himalayan-terraces tibetan-monastery', joined(['#7d5433', 'boards'], ['#8a3328', 'woven'], ['#8a8378', 'stones'], ['#8d3b2c', 'woven'], EARTH)],
  ['indian-temple dravidian-temple rajput-fort', joined(['#cfc0a2', 'stones'], ['#a9432d', 'woven'], ['#a9977c', 'stones'], ['#c0a06a', 'woven'], ['#a78c63', 'earth'])],
  ['khmer bagan javanese-courts stilt-town', joined(['#85562f', 'boards'], ['#b8964f', 'woven'], ['#7a5232', 'boards'], ['#b8964f', 'woven'], EARTH)],
  ['maori-pa pnw-plank-village', joined(['#92683f', 'boards'], ['#b79c5e', 'woven'], EARTH, ['#b79c5e', 'woven'], EARTH)],
  ['swahili-stone-town', joined(['#d9d0bd', 'smooth'], ['#a0402f', 'woven'], ['#bfb29a', 'stones'], ['#c2a86c', 'woven'], ['#a78c63', 'earth'])],
  ['roman-core byzantine-greek', joined(['#c9bda6', 'tiles'], ['#a4493a', 'tiles'], ['#a9714d', 'tiles'], ['#b88a62', 'tiles'], ['#928b7e', 'stones'])],
  ['aztec maya', joined(['#d9cdb4', 'smooth'], ['#b0483a', 'smooth'], ['#a59a86', 'stones'], ['#b79a5c', 'woven'], EARTH)],
  ['inca', joined(['#8e887c', 'stones'], ['#a5402d', 'woven'], ['#827c71', 'stones'], ['#b57f3c', 'woven'], EARTH)],
  ['nomad-camp mongol-ordu', joined(['#a2473a', 'woven'], ['#8f2f36', 'woven'], ['#8c7b55', 'earth'], ['#bfa97f', 'woven'], ['#8c7b55', 'earth'])],
  ['native-plains siberian-camp', earthen('#8f7f58', '#8a6a4a')],
  ['inuit-camp', joined(['#d5e2e8', 'smooth'], ['#8a7058', 'woven'], ['#c6d7df', 'smooth'], ['#8a7058', 'woven'], ['#c6d7df', 'smooth'])],
  ['venetian-lagoon', joined(['#bf9a83', 'smooth'], ['#8f5c35', 'boards'], ['#a8583c', 'tiles'], ['#98683d', 'boards'], ['#a35b40', 'stones'])],
  // The peoples of fantasy.
  ['dwarven giant-hold', joined(['#82858b', 'stones'], ['#8d5b39', 'tiles'], ['#73767b', 'stones'], ['#7b776f', 'stones'], ['#5f5b56', 'stones'])],
  ['duergar-hold', joined(['#4d494b', 'stones'], ['#5a4a42', 'plates'], ['#454345', 'stones'], ['#504b4a', 'stones'], ['#3d3a3a', 'plates'])],
  ['drow-enclave', joined(['#433b4c', 'tiles'], ['#56305e', 'woven'], ['#3a3842', 'stones'], ['#494052', 'smooth'], ['#35333a', 'stones'])],
  ['necropolis', joined(['#8a867b', 'stones'], ['#6b6472', 'tiles'], ['#7b786f', 'stones'], ['#7f796c', 'stones'], ['#75705f', 'earth'])],
  ['elven', joined(['#c8a670', 'boards'], ['#9caa74', 'woven'], ['#c9cabd', 'stones'], ['#d0b283', 'boards'], ['#b3925f', 'boards'])],
  ['wizard-city', joined(['#5d6189', 'tiles'], ['#41417c', 'woven'], ['#7d7f88', 'stones'], ['#6f4b36', 'boards'], ['#74727a', 'stones'])],
  ['gnomish', joined(['#b98f4b', 'tiles'], ['#4d7f7a', 'tiles'], ['#a9623d', 'tiles'], ['#b07a42', 'boards'], ['#8d7a5c', 'plates'])],
  ['halfling', joined(['#bb8447', 'boards'], ['#b0573a', 'woven'], ['#b0704a', 'tiles'], ['#bf8f53', 'boards'], EARTH)],
  ['orcish goblin-warren', earthen('#725e3e', '#7c6442')],
  ['myconid-colony', earthen('#5c5f4a', '#6b6f58')],
  ['lizardfolk-swamp', joined(['#6f5b3c', 'boards'], ['#94895a', 'woven'], ['#66573c', 'boards'], ['#94895a', 'woven'], ['#5f5840', 'earth'])],
  ['merfolk-tidal', joined(['#6da5a5', 'tiles'], ['#d5b9ac', 'smooth'], ['#5c8f98', 'tiles'], ['#b9cbbf', 'smooth'], ['#8fa79d', 'stones'])],
  // The machine age, today and the futures.
  ['industrial-victorian haussmannian belle-epoque art-deco-metropolis garden-city', joined(['#9a693c', 'boards'], ['#85532e', 'boards'], ['#c8c2b4', 'tiles'], ['#a17243', 'boards'], ['#8d8983', 'smooth'], ['#b3a58e', 'tiles'])],
  [
    'american-grid modernist-functionalist soviet-socialist american-suburbia european-contemporary global-high-rise eco-city chinese-megacity korean-high-rise australian-suburban post-socialist-european solarpunk',
    joined(['#b88c5b', 'boards'], ['#a87b4c', 'boards'], ['#cfd1cd', 'tiles'], ['#b8925f', 'boards'], ['#9b9b97', 'smooth'], ['#bdb8ae', 'tiles']),
  ],
  ['japanese-contemporary', joined(['#b88c5b', 'boards'], ['#b7b375', 'mats'], ['#cfd1cd', 'tiles'], ['#b7b375', 'mats'], ['#9b9b97', 'smooth'])],
  [
    'mediterranean-modern gulf-contemporary southeast-asian-tropical south-asian-metropolis latin-american-grid latin-american-hillside north-african-contemporary sub-saharan-african-metropolis middle-eastern-contemporary',
    joined(['#c9b79c', 'tiles'], ['#b98f6a', 'tiles'], ['#c3cfcd', 'tiles'], ['#c5b195', 'tiles'], ['#9f9a90', 'smooth']),
  ],
  ['informal-urban-expansion post-apocalyptic-ruins dystopian-brutalism', joined(['#98938a', 'smooth'], ['#87796a', 'woven'], ['#8a8a86', 'smooth'], ['#928b80', 'smooth'], ['#8a8274', 'earth'])],
  ['cyberpunk', joined(['#4c515a', 'plates'], ['#403d4d', 'smooth'], ['#56696e', 'tiles'], ['#55555f', 'smooth'], ['#3f444a', 'plates'])],
  ['dieselpunk', joined(['#6a645b', 'plates'], ['#7a4b2d', 'boards'], ['#a19d92', 'tiles'], ['#74583e', 'boards'], ['#55524d', 'plates'])],
  ['atompunk-retrofuturist', joined(['#69aaa6', 'tiles'], ['#cf7f68', 'smooth'], ['#d9d6cc', 'tiles'], ['#c9a878', 'boards'], ['#9da2a3', 'plates'])],
  ['corporate-arcology futuristic-space-colony', joined(['#c5cacd', 'smooth'], ['#d3d5d4', 'smooth'], ['#d6dcde', 'tiles'], ['#bcc3c8', 'smooth'], ['#878e93', 'plates'], ['#a3aaaf', 'plates'])],
  ['biopunk-organic-city', joined(['#7d5a57', 'smooth'], ['#8c5563', 'woven'], ['#5f7263', 'smooth'], ['#87685c', 'smooth'], ['#5e5048', 'smooth'])],
];
const BY_CULTURE = new Map(SETS.flatMap(([cultures, set]) => cultures.split(' ').map(culture => [culture, set] as const)));

/** The floor of a room; without a culture, that of an old European house. */
export function floorOf(culture: string | undefined, kind: RoomUse, override?: FloorLook): Floor {
  if (culture === 'necropolis' && kind !== 'ground' && kind !== 'court') return ['#89877f', 'stones'];
  if (override) {
    for (const set of BY_CULTURE.values()) for (const floor of Object.values(set)) if (floor?.[1] === override) return floor;
  }
  const set = BY_CULTURE.get(culture ?? '');
  if (kind !== 'ground' && kind !== 'court' && set) return set[PART[kind]] ?? set.main;
  const [, colour, look] = ROOM_LOOK[kind];
  return [colour, look];
}
