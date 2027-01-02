/**
 * How a lot is closed: the makes of fences.json and the one each side of a lot takes.
 * Called by cityLotEnclosures.ts (the choice), yardStyle.ts (its colours on the plan) and the mesh builders of this folder.
 */
import table from './fences.json';

export type Base = 'wall' | 'fence' | 'hedge';
export type FenceForm = 'pales' | 'slats' | 'capped' | 'logs' | 'skigard' | 'rails' | 'worm' | 'stakes' | 'hurdles' | 'wattle' | 'lattice' | 'canes' | 'mat' | 'railing' | 'wires' | 'sheets' | 'panels';
export type HedgeForm = 'loose' | 'laid' | 'clipped' | 'culms' | 'thorn' | 'columns' | 'pads' | 'agave' | 'withies';
export type WallForm = 'wall' | 'slabs';
export type WallTop = 'cope' | 'merlons' | 'horns' | 'thatch' | 'pots' | 'railing' | 'slats' | 'breeze';
export type GateForm = 'ledged' | 'round' | 'slats' | 'field' | 'hurdle' | 'sheet' | 'iron' | 'poles' | 'posts' | 'door' | 'arch' | 'roofed' | 'moon' | 'split' | 'torana' | 'trilithon' | 'bower';
export interface FenceMake {
  base: Base;
  form: FenceForm | HedgeForm | WallForm;
  /** Metres; null: the wall height of the culture. */
  height: number | null;
  gate: GateForm;
  tone?: string;
  /** Pales, slats: gap between two, as a share of one. */
  gap?: number;
  head?: string;
  /** Pales: how far the tops dip between two posts (m). */
  sweep?: number;
  rails?: number;
  rough?: number;
  lean?: number;
  ties?: number;
  bands?: number;
  ragged?: number;
  cap?: number;
  slim?: number;
  plinth?: number;
  stone?: string;
  bloom?: string[];
  ribs?: number;
  top?: WallTop;
  piers?: number;
  pierced?: string;
  broad?: number;
}
type Choice = readonly [make: string, weight: number, least?: number, most?: number];
interface Row {
  cultures: string[];
  front: Choice[];
  rest: Choice[];
}

export const MAKES = table.makes as unknown as Record<string, FenceMake>;
const ROWS = new Map<string, Row>();
for (const row of table.choices as unknown as Row[]) for (const culture of row.cultures) ROWS.set(culture, row);
export const fenceCultures = (): ReadonlySet<string> => new Set(ROWS.keys());
export const makeOf = (id: string | undefined): FenceMake | undefined => (id ? MAKES[id] : undefined);

const suits = (choice: Choice, wealth: number, base: Base | undefined): boolean => wealth >= (choice[2] ?? 0) && wealth <= (choice[3] ?? 1) && (!base || MAKES[choice[0]].base === base);

/** The make of one side of a lot. `base`: the material its house already asked for. `roll`: a draw in [0, 1). */
export function chooseFence(culture: string, side: 'front' | 'rest', wealth: number, roll: number, base?: Base): string | undefined {
  const row = ROWS.get(culture) ?? ROWS.get(table.default)!;
  for (const list of side === 'front' ? [row.front, row.rest] : [row.rest, row.front]) {
    const held = list.filter(c => suits(c, wealth, base)),
      total = held.reduce((n, c) => n + c[1], 0);
    let at = roll * total;
    for (const c of held) if ((at -= c[1]) < 0) return c[0];
  }
  return undefined;
}
