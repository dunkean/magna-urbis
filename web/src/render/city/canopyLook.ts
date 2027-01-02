/**
 * Look of the town canopy (the grove, the crowns of tree dwellings) as discs: which discs a crown and its lobes are,
 * and the ordered passes that paint them for a palette and a scale.
 *
 * The disc inks share the crown geometry and palette with the recorded plan marks.
 */
import { INKS, SHADE, type CanopyTree, type CityCanopy } from '../cityGrove';
import { cityPaletteLook } from '../style/cityPalette';

export type CanopyDiscSet = 'shade' | 'crowns' | 'rim' | 'dark' | 'mid' | 'light';
/** Metres per pixel beyond which a crown is one disc instead of its lobes. */
const CANOPY_WHOLE_CROWNS_MPP = 2.5;
export const canopyTrees = (c: CityCanopy, homes: boolean): CanopyTree[] => [...c.dwellings, ...c.trees].filter(t => homes || !t.crownOnly);
/** The discs (x, y, r triplets) of the canopies: cast shade (south-east by height), whole crowns, and per lobe the
 * stroked rim, the dark body, the mid tone and the lit top. Without `homes`, the crowns drawn as town trees are left out. */
export function canopyDiscs(canopies: readonly CityCanopy[], homes = true): Record<CanopyDiscSet, number[]> {
  const out: Record<CanopyDiscSet, number[]> = { shade: [], crowns: [], rim: [], dark: [], mid: [], light: [] };
  for (const c of canopies)
    for (const t of canopyTrees(c, homes)) {
      const k = (t.h + t.r * 0.6) * 0.35;
      out.shade.push(t.x + SHADE.x * k, t.y + SHADE.y * k, t.r * 0.95);
      out.crowns.push(t.x, t.y, t.r);
      for (const l of t.lobes) {
        out.rim.push(l.x + l.r * 0.08, l.y + l.r * 0.1, l.r * 1.04);
        out.dark.push(l.x + l.r * 0.1, l.y + l.r * 0.13, l.r);
        if (l.tone > 0.3) out.mid.push(l.x - l.r * 0.04, l.y - l.r * 0.05, l.r * (0.72 + 0.16 * l.tone));
        if (l.tone > 0.55) out.light.push(l.x - l.r * 0.2, l.y - l.r * 0.24, l.r * 0.5 * l.tone);
      }
    }
  return out;
}
/** One pass over a disc set: its ink, opacity, and how far the discs grow (CSS px: half the width of a stroked rim). */
interface CanopyPass {
  discs: CanopyDiscSet;
  color: string;
  alpha: number;
  growPx: number;
}
const passes = new Map<string, readonly CanopyPass[]>();
/** The passes of the canopy, bottom to top: shade, then whole crowns (far, and the flat inks) or the rim, dark, mid and
 * lit lobes. Each translucent pass covers a sample once. A palette whose crown ink has no stroke but whose roofs carry
 * an ink line (the painted map) borders the crowns with that roof ink, so the elven houses read as its other houses. */
export function canopyPasses(palette: string, mpp: number): readonly CanopyPass[] {
  const ink = INKS[palette] ?? INKS.terrain,
    whole = !!ink.flat || mpp > CANOPY_WHOLE_CROWNS_MPP,
    key = `${palette}|${whole}`;
  let list = passes.get(key);
  if (!list) {
    const made: CanopyPass[] = [],
      roofInk = ink.stroke ? undefined : cityPaletteLook(palette).roofInk,
      stroke = ink.stroke ?? roofInk?.color,
      strokeAlpha = roofInk?.alpha ?? 1;
    if (!ink.flat) made.push({ discs: 'shade', color: ink.shade, alpha: 1, growPx: 0 });
    if (whole) {
      if (stroke) made.push({ discs: 'crowns', color: stroke, alpha: strokeAlpha, growPx: (roofInk?.widthPx ?? (ink.flat ? 0.6 : 0.45)) / 2 });
      made.push({ discs: 'crowns', color: ink.mid, alpha: 1, growPx: 0 });
    } else {
      if (stroke) made.push({ discs: 'rim', color: stroke, alpha: strokeAlpha, growPx: roofInk ? (roofInk.outerWidthPx ?? roofInk.widthPx) / 2 : 0.45 });
      made.push({ discs: 'dark', color: ink.dark, alpha: 1, growPx: 0 }, { discs: 'mid', color: ink.mid, alpha: 1, growPx: 0 }, { discs: 'light', color: ink.light, alpha: 0.85, growPx: 0 });
    }
    passes.set(key, (list = made));
  }
  return list;
}
