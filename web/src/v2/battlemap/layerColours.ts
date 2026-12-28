/** The colours of the key sent beside the picture of a battlemap, and what they are called in its prompt. */
import type { RoomUse } from '../interiors/contract';

export const COLOURS = {
  ground: '#b9cf8f',
  street: '#ffd23f',
  dry: '#6fd3ff',
  water: '#1565ff',
  bridge: '#8a5a2b',
  fence: '#ffffff',
  house: '#e4432d',
  wall: '#7b2cbf',
  gate: '#111111',
  tower: '#ff2bd6',
  tree: '#0b7a37',
  /** Inside the open houses. */
  inner: '#5a1010',
  door: '#39ff14',
  stairs: '#ff8a00',
  hearth: '#00a99d',
  living: '#f7dcc0',
  sleeping: '#cdbdf5',
  work: '#ffa8cf',
  keeping: '#b4b4b4',
} as const;
export type RoomFamily = 'living' | 'sleeping' | 'work' | 'keeping';
export const ROOM_FAMILY: Record<RoomUse, RoomFamily> = {
  ground: 'work',
  court: 'living',
  hall: 'living',
  parlour: 'living',
  passage: 'living',
  landing: 'living',
  gallery: 'living',
  kitchen: 'work',
  shop: 'work',
  workshop: 'work',
  brewhouse: 'work',
  host: 'sleeping',
  chamber: 'sleeping',
  dormitory: 'sleeping',
  servants: 'sleeping',
  closet: 'sleeping',
  buttery: 'keeping',
  store: 'keeping',
  stable: 'keeping',
  tack: 'keeping',
  gateway: 'keeping',
  privy: 'keeping',
  lumber: 'keeping',
  loft: 'keeping',
  choir: 'living',
  porch: 'living',
  tower: 'keeping',
  stage: 'living',
  cell: 'sleeping',
};

const WORDS: readonly [keyof typeof COLOURS, string, string][] = [
  ['wall', 'Purple', 'town wall'],
  ['tower', 'Magenta', 'wall tower'],
  ['gate', 'Black', 'gatehouse'],
  ['dry', 'Light blue', 'dry moat, a sunken ditch'],
  ['water', 'Blue', 'water'],
  ['bridge', 'Brown', 'bridge'],
  ['street', 'Yellow', 'street'],
  ['house', 'Red', 'buildings under their roof'],
  ['inner', 'Very dark red', 'walls of the open houses, outer and inner'],
  ['door', 'Bright green', 'doorways, to be left clear'],
  ['stairs', 'Orange', 'stairs'],
  ['hearth', 'Teal', 'hearths, or what gives heat in their place'],
  ['living', 'Cream', 'floors of halls and passages'],
  ['work', 'Pink', 'floors of shops, workshops and kitchens'],
  ['sleeping', 'Lavender', 'floors of bedrooms'],
  ['keeping', 'Grey', 'floors of stores and stables'],
  ['tree', 'Dark green', 'trees'],
  ['fence', 'White lines', 'low fences'],
  ['ground', 'Pale green', 'open ground and gardens'],
];
/** What the colours of a key mean, those it shows only: a colour named for nothing invites the model to add it. */
export const layerWords = (shown: (part: keyof typeof COLOURS) => boolean): string =>
  WORDS.filter(([part]) => shown(part))
    .map(([, colour, meaning]) => `${colour} = ${meaning}`)
    .join('. ');
