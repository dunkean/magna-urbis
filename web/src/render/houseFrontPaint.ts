/** The front of one house: the proportions and rhythm of its openings, and the paint of its doors, frames and shutters.
 * Drawn from the building alone, so that all its bodies share them and two neighbours differ. No more faces than before:
 * only their places and their colours change. */
import { hash } from './city3d/massing';

export interface FrontRhythm {
  /** Factors on the width, height and spacing of the windows, and on the height of those of the last storey. */
  wide: number;
  tall: number;
  gap: number;
  attic: number;
  /** Windows two by two. */
  paired: boolean;
}
export interface FrontPaint {
  jamb: string;
  head: string;
  sash: string;
  door: string;
  shutter?: string;
}

const PROPORTIONS: readonly (readonly [number, number])[] = [
  [1, 1],
  [0.8, 1.12],
  [1, 1.22],
  [1.28, 1],
  [0.74, 0.84],
  [1.14, 0.8],
];
const GAPS = [1, 0.9, 1.18, 1, 1.4];
/** The building of a volume id (`<building>:<piece>:<volume>`, or `<building>:city3d:<piece>:<volume>`). */
const ownerOf = (id: string): string => id.replace(/(:city3d)?:\d+:\d+$/, '');
let lastId = '',
  lastSeed = hash('');
/** The openings of a house come in a row: its name is read once for all of them. */
const seedOf = (id: string): number => (id === lastId ? lastSeed : ((lastSeed = hash(ownerOf(id))), (lastId = id), lastSeed));
/** An even draw: neighbouring ids differ only by their last character. */
const mixed = (id: string, salt: number): number => {
  let h = Math.imul(seedOf(id) ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};
const pick = <T>(list: readonly T[], id: string, salt: number): T => list[mixed(id, salt) % list.length];

export function frontRhythm(id: string): FrontRhythm {
  const [wide, tall] = pick(PROPORTIONS, id, 1);
  return { wide, tall, gap: pick(GAPS, id, 2), attic: mixed(id, 3) % 3 ? 1 : 0.72, paired: mixed(id, 4) % 5 === 0 };
}

/** Of each twenty timber houses, seven show the upper frame and one shows it down to the sill. */
export function frontTimber(id: string): 'upper' | 'full' | undefined {
  const draw = mixed(id, 14) % 20;
  return draw === 0 ? 'full' : draw < 8 ? 'upper' : undefined;
}

interface Colours {
  jamb: readonly string[];
  head: readonly string[];
  sash: readonly string[];
  door: readonly string[];
  shutter?: readonly string[];
}
const WOOD = ['776048', '5f4a38', '8d7353', '6a563f'],
  DRESSED = ['978570', 'b3a78f', 'c6baa0', '8b8374'];
const EUROPE: Colours = {
  jamb: [...WOOD, ...DRESSED],
  head: ['826b51', 'ad987d', '6b5440', 'c2b498'],
  sash: ['705b48', '4b3d32', 'd3c9b3', '8a765b'],
  door: ['70543f', '5a4333', '51614c', '71413a', '4a5b6b', '8b6b45', '3f4a46'],
  shutter: ['5d6e58', '677c85', '7a4c3e', '8b704d', '4d5a62', 'a18c62', '84908a'],
};
const EAST: Colours = { jamb: ['73513f', '5a4233', '8a6347', '49392f'], head: ['73513f', '5a4233', '94694a'], sash: ['705b48', '53402f', 'c9bfa5'], door: ['7b4c38', '59392b', '8a4236', '40362f', '6d5a43'] };
const WARM: Colours = { jamb: ['978570', 'd6cab0', 'b69a73', 'c4b18d'], head: ['ad987d', '826b51', 'd9ceb5', '9b7a55'], sash: ['705b48', '5a4433', '4f7078', '8a7150'], door: ['6b4a33', '43707c', '4f6d58', '7d5c3d', '8d6d49', '593c2b'] };
const PLAIN: Colours = { jamb: WOOD, head: ['826b51', '69543f', '927757'], sash: ['705b48', '55422f'], door: ['70543f', '5a4433', '86694b', '4d3b2e', '7d6b53'] };
const METAL: Colours = { jamb: ['536267', '3f4a4f', '6c767a', '7a6f63'], head: ['728286', '59666a', '8a9396'], sash: ['58686b', '3e484b', '7f8b8e'], door: ['546369', '3d474c', '6e5a4a', '7c8890', '45605f'] };

const GLASS = ['#647779', '#54656a', '#73827f', '#5c605a', '#6b7d88'];
/** Small greenish panes in lead. */
const LEADED = ['#4a5048', '#53544a', '#454b48', '#5a564a', '#4d534c'];
/** The panes of a house seen by day. */
export const frontGlass = (id: string, leaded: boolean): string => pick(leaded ? LEADED : GLASS, id, 11);

export function frontPaint(id: string, culture: string): FrontPaint {
  const colours = /cyber|future|solarpunk|orbital|industrial|arcolog|diesel|space-/.test(culture)
    ? METAL
    : /chinese|japan|korea|newar|bhutan/.test(culture)
      ? EAST
      : /europe|bastide|rynek|hanse|flemish|comune|venet|roman|byzantine|victorian|garden-city|halfling|gnom|wizard|kremlin|caucas/.test(culture)
        ? EUROPE
        : /medina|persian|ottoman|egypt|nubian|mesopotam|levant|oasis|hadhrami|rajput|andalus|swahili|sahel|hausa|gulf/.test(culture)
          ? WARM
          : PLAIN;
  return {
    jamb: pick(colours.jamb, id, 5),
    head: pick(colours.head, id, 6),
    sash: pick(colours.sash, id, 7),
    door: pick(colours.door, id, 8),
    // Windows two by two leave no wall for the leaves.
    shutter: colours.shutter && mixed(id, 4) % 5 && mixed(id, 9) % 2 ? pick(colours.shutter, id, 10) : undefined,
  };
}

/** Width of an open shutter, as a share of its window. */
export const LEAF_SHARE = 0.34;
/** How the shader of the 3D view draws an opening that is one flat rectangle (OPENING_GLSL): door or window, its glazing
 * bars, the tone of its frame, its shutters. */
export function openingStyle(id: string, door: boolean, shutters: boolean): number {
  return (door ? 1 : 0) + 2 * (mixed(id, 12) % 4) + 8 * (mixed(id, 13) % 4) + (shutters && !door ? 32 : 0);
}
