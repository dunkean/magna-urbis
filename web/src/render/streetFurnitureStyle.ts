/** Street furniture vocabulary shared by the 2D plan (Canvas 2D and WebGL2) and the 3D city.
 *
 * The furniture of squares, greens, main streets and town entries (`layout.structure.furniture`, Rust
 * `urban::street_furniture`) is a list of polygons with a `kind` and a `material`, as the harbour furniture: wells and
 * fountains, troughs, market stalls (their stacked goods are harbour `cargo`), monuments on their plinths, benches, carts
 * and their shafts, and street lamps on their posts. harbourStyle.ts asks this module first, so both
 * renderers and every page draw it through the harbour paths:
 *   - `streetFurniturePaint`: fill and outline of an item on the plan;
 *   - `streetFurniturePrism`: its vertical extent and material in 3D, above its ground;
 *   - `streetFurnitureShown`: every item is a near and close view detail, lamps and cart shafts close only.
 * Monument, stall and lamp sizes and colours come from the same data file as the generator
 * (rust/crates/core/src/urban/street_furniture.json). */
import catalogue from '../../../rust/crates/core/src/urban/street_furniture.json';
import type { HarbourPaint, HarbourPrism } from './harbourStyle';

interface MonumentType {
  plinth: number;
  shaft: number;
  height: number;
  tint: string;
  planTint: string;
}
interface StallType {
  length: number;
  depth: number;
  height: number;
  ridge: number;
  awning: string;
  frame: string;
}
interface LampType {
  height: number;
  post: number;
  head: number;
  tint: string;
  glass: string;
  planTint: string;
}
const MONUMENTS = catalogue.monuments as unknown as Record<string, MonumentType>;
const STALLS = catalogue.stalls as unknown as Record<string, StallType>;
const LAMPS = catalogue.lamps as unknown as Record<string, LampType>;

const DARK = '#2b2015';
const KINDS = new Set(['well', 'well-shaft', 'fountain', 'fountain-water', 'fountain-core', 'trough', 'plinth', 'monument', 'stall', 'bench', 'cart', 'cart-shaft', 'lamp-post', 'lamp']);
/** Thin items drawn on close views only. */
const CLOSE = new Set(['lamp-post', 'lamp', 'cart-shaft']);
/** Kinds only the street furniture uses (its stacked goods are harbour `cargo`). */
export const streetFurnitureKind = (kind: string): boolean => KINDS.has(kind);
/** Street furniture is drawn on near and close views only, lamps and cart shafts on close views. */
export const streetFurnitureShown = (kind: string, lod: 'far' | 'mid' | 'near' | 'close'): boolean => lod === 'close' || (lod === 'near' && !CLOSE.has(kind));

/** Masonry of a well, a basin or a trough: [plan on parchment, plan elsewhere, 3D top, 3D side]. */
const MASONRY: Record<string, readonly [string, string, string, string]> = {
  stone: ['#c7bb98', '#989080', '8f8878', '6a6458'],
  timber: ['#a98a58', '#8a7048', '6b5640', '4f3e2c'],
  adobe: ['#c9ab80', '#a88a64', 'a88a64', '86694a'],
};
const masonry = (material: string): readonly [string, string, string, string] => MASONRY[material] ?? MASONRY.stone;
const WATER = { parchment: '#9fb7ba', plan: '#5f8792', tint: '4f6f78' };

/** Plan paint of one item of street furniture, or undefined for another kind. */
export function streetFurniturePaint(kind: string, material: string, parchment: boolean): HarbourPaint | undefined {
  if (!KINDS.has(kind)) return undefined;
  const solid = (fill: string, width = 0.6, lineAlpha = 0.8): HarbourPaint => ({ fill, fillAlpha: 1, line: DARK, lineAlpha, width });
  const flat = (fill: string): HarbourPaint => ({ fill, fillAlpha: 1, line: DARK, lineAlpha: 0, width: 0 });
  const stone = masonry(material)[parchment ? 0 : 1];
  switch (kind) {
    case 'well':
    case 'fountain':
      return solid(stone, 0.8, 1);
    // The dark mouth of the well.
    case 'well-shaft':
      return flat('#2a2824');
    case 'fountain-water':
      return flat(parchment ? WATER.parchment : WATER.plan);
    case 'fountain-core':
    case 'trough':
      return solid(stone, 0.5);
    case 'plinth':
      return solid(`#${MONUMENTS[material]?.planTint ?? 'b9b09c'}`, 0.6);
    // The shaft of a cross or a column: a dark point, as an engraver marks it.
    case 'monument':
      return flat('#3a2c1e');
    case 'stall':
      return solid(`#${STALLS[material]?.awning ?? 'c9bb98'}`, 0.5, 0.7);
    case 'bench':
      return solid(stone, 0.4);
    case 'cart':
      return solid('#8a6a44', 0.4);
    case 'cart-shaft':
      return flat('#5a4631');
    case 'lamp':
      return flat(`#${LAMPS[material]?.planTint ?? '3a3a36'}`);
    default:
      return flat(DARK);
  }
}

/** Vertical extent of one item of street furniture in the 3D city (metres, absolute), or undefined for another kind.
 * `ground` is the displayed ground under the item; masses start below it, so a slope never shows under them. */
export function streetFurniturePrism(kind: string, material: string, ground: number): HarbourPrism | undefined {
  if (!KINDS.has(kind)) return undefined;
  const [, , top, side] = masonry(material),
    timber = material === 'timber',
    low = ground - 0.4;
  switch (kind) {
    case 'well':
      return { bottom: low, top: ground + 0.9, timber, tint: top, side };
    case 'well-shaft':
      return { bottom: ground + 0.9, top: ground + 0.93, timber: false, tint: '23211e' };
    case 'fountain':
      return { bottom: low, top: ground + 0.6, timber: false, tint: top, side };
    case 'fountain-water':
      return { bottom: ground + 0.6, top: ground + 0.63, timber: false, tint: WATER.tint };
    case 'fountain-core':
      return { bottom: ground + 0.6, top: ground + 2.2, timber: false, tint: top, side };
    case 'trough':
      return { bottom: low, top: ground + 0.55, timber, tint: timber ? top : '6f7f84', side };
    case 'plinth': {
      const m = MONUMENTS[material];
      return { bottom: low, top: ground + 0.5, timber: material === 'pole', tint: m?.tint ?? '9c9484' };
    }
    case 'monument': {
      const m = MONUMENTS[material];
      return { bottom: ground + 0.5, top: ground + (m?.height ?? 4), timber: material === 'pole', tint: m?.tint ?? '9c9484' };
    }
    // An awning on four posts.
    case 'stall': {
      const s = STALLS[material],
        eaves = ground + (s?.height ?? 2);
      return { bottom: eaves - 0.12, top: eaves, timber: true, tint: s?.awning ?? 'c9bb98', side: s?.frame ?? '5a4631', piles: true, ridge: s?.ridge ?? 0 };
    }
    // Solid from the ground: the harbour piles would set two odd posts under a slab this small.
    case 'bench':
      return { bottom: low, top: ground + (timber ? 0.46 : 0.45), timber, tint: top, side };
    case 'cart':
      return { bottom: low, top: ground + 1.05, timber: true, tint: '8a6a44', side: '5a4631' };
    case 'cart-shaft':
      return { bottom: ground + 0.6, top: ground + 0.68, timber: true, tint: '5a4631' };
    case 'lamp-post': {
      const l = LAMPS[material];
      return { bottom: low, top: ground + (l ? l.height - l.head : 3), timber: false, tint: l?.tint ?? '2f3336' };
    }
    case 'lamp': {
      const l = LAMPS[material];
      return { bottom: ground + (l ? l.height - l.head : 3), top: ground + (l?.height ?? 3.5), timber: false, tint: l?.glass ?? 'd9c98a' };
    }
    default:
      return undefined;
  }
}
