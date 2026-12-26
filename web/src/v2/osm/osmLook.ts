/** The look of an imported building when no style is asked for: a house, a block or a tower of today, from its size and its
 * OpenStreetMap tags (`building:material`, `building:colour`, `roof:shape`, `roof:material`). Old buildings keep the
 * look of an old European town. Pure: the same building always looks the same. */
import type { MassingRoof } from '../../render/cityMassing';

/** Choice of the import window: every building as it stands today. */
export const AS_TODAY = 'as-today';
export const OLD_TOWN = 'european-organic';
export interface BuildingLook {
  culture: string;
  roof: MassingRoof;
  cover: string;
  wall: string;
  pitch: number;
  /** Wall colour, "#rrggbb". */
  tint?: string;
}
export interface LookInput {
  tags: Readonly<Record<string, string>>;
  storeys: number;
  height: number;
  /** Footprint (m²). */
  area: number;
  /** A draw of the building, 0 to 1. */
  draw: number;
  /** Roof of its `roof:shape` tag. */
  roof?: string;
  americas: boolean;
}

const WALLS: Record<string, string> = {
  brick: 'brick',
  bricks: 'brick',
  glass: 'glass',
  mirror: 'glass',
  concrete: 'concrete',
  cement_block: 'concrete',
  reinforced_concrete: 'concrete',
  stone: 'stone',
  sandstone: 'stone',
  limestone: 'stone',
  marble: 'stone',
  granite: 'stone',
  wood: 'wood',
  timber_framing: 'timber',
  plaster: 'plaster',
  stucco: 'plaster',
  render: 'plaster',
  metal: 'steel',
  steel: 'steel',
  metal_plates: 'steel',
  vinyl: 'wood',
  siding: 'wood',
};
const COVERS: Record<string, string> = {
  roof_tiles: 'tile',
  tile: 'tile',
  tiles: 'tile',
  slate: 'slate',
  metal: 'metal',
  copper: 'metal',
  zinc: 'zinc',
  concrete: 'bitumen',
  tar_paper: 'bitumen',
  asphalt: 'bitumen',
  asphalt_shingle: 'shingle',
  gravel: 'stone',
  thatch: 'thatch',
  wood: 'shingle',
  stone: 'stone',
  glass: 'glass',
};
const COLOURS: Record<string, string> = {
  white: '#e6e3da',
  beige: '#cfc3a4',
  cream: '#e0d6b8',
  yellow: '#d6bd76',
  brown: '#87664c',
  tan: '#c0a27a',
  red: '#9a4f41',
  maroon: '#7a3f38',
  orange: '#bf7a4a',
  pink: '#cf9d92',
  grey: '#9a9a96',
  gray: '#9a9a96',
  silver: '#a9afb2',
  lightgrey: '#bdbdb8',
  lightgray: '#bdbdb8',
  darkgrey: '#6d6e6e',
  darkgray: '#6d6e6e',
  black: '#4a4a4a',
  blue: '#6f8aa5',
  green: '#74896c',
};
/** Colours of each wall today, dealt out building by building. */
const TINTS: Record<string, readonly string[]> = {
  brick: ['#96604c', '#a87257', '#83503f', '#b48a6b', '#8f6a58', '#c2a688'],
  plaster: ['#ddd5c3', '#cfc2a8', '#e4dfd3', '#c9b79a', '#d3c7bb'],
  concrete: ['#b4b0a6', '#c3bcae', '#a3a29d', '#cbc4b4'],
  glass: ['#7f97a6', '#6d8796', '#8fa3ab', '#5f7888', '#7c9a9a'],
  steel: ['#8d959a', '#a3a7a6', '#767f86'],
  stone: ['#c4b9a2', '#b5ab97', '#cfc6b2'],
  wood: ['#dcd8cc', '#b9c0bd', '#cdbf9f', '#a9afa3', '#c7cfd3'],
};
const pick = <T>(list: readonly T[], draw: number): T => list[Math.min(list.length - 1, Math.floor(draw * list.length))];
/** An independent draw from the same one. */
const again = (draw: number, salt: number): number => (draw * 9973.13 * salt + 0.37 * salt) % 1;
/** The first entry whose running share passes the draw. */
const share = (shares: readonly (readonly [string, number])[], draw: number): string => {
  let sum = 0;
  for (const [name, part] of shares) if ((sum += part) > draw) return name;
  return shares[shares.length - 1][0];
};
export function tagColour(value: string | undefined): string | undefined {
  const v = value?.trim().toLowerCase();
  if (!v) return undefined;
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return '#' + [...v.slice(1)].map(c => c + c).join('');
  return COLOURS[v.replace(/[\s_-]/g, '')];
}
/** Built before the modern city: a monument, or dated. A listed skyscraper stays a tower. */
export const isOld = (tags: Readonly<Record<string, string>>, height: number): boolean =>
  height < 36 && (!!tags.historic || /^(palace|manor|monastery|ruins|fort|triumphal_arch|monument)$/.test(tags.building ?? '') || (/^\d{3,4}/.test(tags.start_date ?? '') && Number.parseInt(tags.start_date, 10) < 1800));
/** Houses of worship, whatever their town looks like. */
export const isSacred = (tags: Readonly<Record<string, string>>): boolean => tags.amenity === 'place_of_worship' || /^(church|cathedral|chapel|basilica|abbey|mosque|temple|synagogue|shrine|pagoda)$/.test(tags.building ?? '');
/** The culture whose masonry a monument keeps in a modern town. */
export function monumentCulture(tags: Readonly<Record<string, string>>): string {
  const faith = tags.religion ?? '';
  if (faith === 'muslim' || tags.building === 'mosque') return 'ottoman';
  if (faith === 'hindu' || faith === 'jain' || faith === 'sikh') return 'indian-temple';
  if (faith === 'shinto' || tags.building === 'shrine') return 'japanese-jokamachi';
  if (faith === 'buddhist' || faith === 'taoist' || tags.building === 'pagoda') return 'chinese';
  return OLD_TOWN;
}
/** Town halls, museums, courts, stations: cut stone among the brick and the glass. */
const isCivic = (tags: Readonly<Record<string, string>>): boolean => /^(townhall|courthouse|library|theatre|university|college)$/.test(tags.amenity ?? '') || tags.tourism === 'museum' || /^(public|civic|government|train_station|museum|university)$/.test(tags.building ?? '');
/** Storeys of a building without height nor levels: houses low, large plots a few floors, sheds one. */
export const storeysToday = (area: number, draw: number, shed: boolean): number => (shed ? 1 : area < 260 ? 1 + Math.round(again(draw, 3)) : 2 + Math.floor(again(draw, 3) * 3));

export function lookToday({ tags, storeys, height, area, draw, roof, americas }: LookInput): BuildingLook {
  const tall = storeys >= 11 || height >= 36,
    house = !tall && storeys <= 3 && area <= 420,
    // Row houses of American streets are flat above two floors.
    pitched = house && (storeys <= 2 || !americas) && again(draw, 5) < 0.88,
    civic = !tall && isCivic(tags),
    shed = /warehouse|industrial|hangar|garage|retail|supermarket|service|roof|carport|shed/.test(tags.building ?? '');
  const wall =
    WALLS[(tags['building:material'] ?? tags['building:facade:material'] ?? '').toLowerCase()] ??
    (civic
      ? 'stone'
      : shed
        ? share(
            [
              ['steel', 0.45],
              ['brick', 0.3],
              ['concrete', 0.25],
            ],
            again(draw, 7),
          )
        : tall
          ? share(
              [
                ['glass', 0.36],
                ['concrete', 0.3],
                ['brick', 0.26],
                ['steel', 0.08],
              ],
              again(draw, 7),
            )
          : house
            ? share(
                americas
                  ? [
                      ['brick', 0.5],
                      ['wood', 0.3],
                      ['plaster', 0.2],
                    ]
                  : [
                      ['plaster', 0.6],
                      ['brick', 0.3],
                      ['stone', 0.1],
                    ],
                again(draw, 7),
              )
            : share(
                americas
                  ? [
                      ['brick', 0.62],
                      ['concrete', 0.18],
                      ['stone', 0.12],
                      ['glass', 0.08],
                    ]
                  : [
                      ['plaster', 0.5],
                      ['brick', 0.2],
                      ['concrete', 0.2],
                      ['glass', 0.1],
                    ],
                again(draw, 7),
              ));
  const tagged = COVERS[(tags['roof:material'] ?? '').toLowerCase()],
    shape = roof ?? (pitched ? (again(draw, 11) < 0.68 ? 'gable' : 'hip') : 'flat'),
    flat = shape === 'flat',
    cover =
      tagged ??
      (flat
        ? share(
            [
              ['bitumen', 0.5],
              ['stone', 0.28],
              ['zinc', 0.22],
            ],
            again(draw, 13),
          )
        : americas
          ? share(
              [
                ['shingle', 0.7],
                ['slate', 0.3],
              ],
              again(draw, 13),
            )
          : share(
              [
                ['tile', 0.72],
                ['slate', 0.28],
              ],
              again(draw, 13),
            ));
  return {
    culture: civic ? 'haussmannian' : tall ? 'global-high-rise' : house ? (americas ? 'american-suburbia' : 'european-contemporary') : americas ? 'american-grid' : 'european-contemporary',
    roof: shape as MassingRoof,
    cover: flat && ['tile', 'slate', 'shingle', 'thatch'].includes(cover) ? 'bitumen' : cover,
    wall,
    pitch: flat ? 0 : americas ? 28 : 36,
    tint: tagColour(tags['building:colour'] ?? tags['building:color']) ?? pick(TINTS[wall] ?? TINTS.plaster, again(draw, 17)),
  };
}
