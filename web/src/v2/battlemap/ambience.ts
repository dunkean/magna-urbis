/** The lamps of an animated battlemap. Their colours are those of the culture of the town; the hour and the sky are those of
 * the map, never of a culture. Pure. */
/** Red, green and blue, 0..1. */
export type Light = readonly [number, number, number];
export interface Ambience {
  /** Colours of the lamps, dealt out one by one. */
  lamps: Light[];
  fire: Light;
  /** False under the ground: no bird, no cloud, and the lamps never go out. */
  sky: boolean;
  /** The map, and so its picture, is already at night. */
  night?: boolean;
}
export const FLAME: Light = [1, 0.64, 0.3];
const MAGENTA: Light = [1, 0.2, 0.75],
  CYAN: Light = [0.2, 0.85, 1],
  AMBER: Light = [1, 0.62, 0.22],
  VIOLET: Light = [0.62, 0.32, 1],
  PALE_BLUE: Light = [0.5, 0.75, 1],
  GREEN: Light = [0.35, 1, 0.6],
  PINK: Light = [1, 0.45, 0.8],
  WHITE: Light = [0.85, 0.93, 1],
  TEAL: Light = [0.25, 0.9, 0.8],
  EMBER: Light = [1, 0.33, 0.14],
  ELECTRIC: Light = [1, 0.82, 0.58];
type Lamps = Pick<Ambience, 'lamps' | 'fire'>;
const plain = (lamps: Light[], fire = FLAME): Lamps => ({ lamps, fire });
const TOWNS: Record<string, Lamps> = {
  cyberpunk: plain([MAGENTA, CYAN, AMBER, MAGENTA, CYAN], CYAN),
  solarpunk: plain([ELECTRIC, GREEN]),
  'corporate-arcology': plain([WHITE, PALE_BLUE], WHITE),
  'futuristic-space-colony': plain([WHITE, AMBER], AMBER),
  'atompunk-retrofuturist': plain([TEAL, PINK, ELECTRIC], ELECTRIC),
  dieselpunk: plain([AMBER], EMBER),
  'dystopian-brutalism': plain([WHITE], ELECTRIC),
  'biopunk-organic-city': plain([GREEN, EMBER], GREEN),
  'drow-enclave': plain([VIOLET, CYAN, PALE_BLUE], VIOLET),
  'duergar-hold': plain([EMBER], EMBER),
  'myconid-colony': plain([GREEN, PALE_BLUE, PINK], GREEN),
  'wizard-city': plain([VIOLET, TEAL, FLAME], TEAL),
  'goblin-warren': plain([[0.6, 1, 0.35], FLAME]),
  'merfolk-tidal': plain([TEAL, PALE_BLUE], TEAL),
  necropolis: plain([PALE_BLUE], FLAME),
};
const ELECTRIC_FAMILIES = /^(modernist|contemporary|informal|futuristic)$/;

/** `underdark` and `night`: what the map shows, whoever lives there. */
export function ambienceOf(culture: string | undefined, family: string | undefined, { underdark, night }: { underdark: boolean; night: boolean }): Ambience {
  const town = TOWNS[culture ?? ''] ?? plain(ELECTRIC_FAMILIES.test(family ?? '') ? [ELECTRIC, WHITE] : [FLAME]);
  return { ...town, sky: !underdark, ...(night && !underdark && { night }) };
}
