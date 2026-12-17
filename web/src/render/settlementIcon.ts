/** The same silhouette in the glyph atlas, the canvas painter and SVG exports.
 * Each outline is in a 20 × 20 view box, centred on the label marker. A ring wound the other way is a hole
 * (non-zero fill). */
type Kind = 'hamlet' | 'village' | 'city';
export const SETTLEMENT_ICON_SETS = ['houses', 'dots', 'squares', 'diamonds', 'towers'] as const;
export type SettlementIconSet = (typeof SETTLEMENT_ICON_SETS)[number];

/** A regular polygon of `n` corners and radius `rad`, rotated by `turn`; `hole` reverses its winding. */
const polygon = (rad: number, n: number, turn = 0, hole = false): number[] => {
  const ring: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = turn + ((hole ? -i : i) * 2 * Math.PI) / n;
    ring.push(+(rad * Math.cos(a)).toFixed(2), +(rad * Math.sin(a)).toFixed(2));
  }
  return ring;
};
/** Three nested shapes: a plain mark, a larger one, and a framed one with a centre for towns. */
const nested = (n: number, turn: number, scale: number): Record<Kind, number[][]> => ({ hamlet: [polygon(4.5 * scale, n, turn)], village: [polygon(7 * scale, n, turn)], city: [polygon(10 * scale, n, turn), polygon(6 * scale, n, turn, true), polygon(3 * scale, n, turn)] });

const icons: Record<SettlementIconSet, Record<Kind, number[][]>> = {
  houses: {
    hamlet: [[-10, -1, 0, -9, 10, -1, 8, -1, 8, 8, 2, 8, 2, 2, -2, 2, -2, 8, -8, 8, -8, -1]],
    village: [
      [-10, 2, -6, -2, -2, 2, -3, 2, -3, 8, -9, 8, -9, 2],
      [-2, -3, 4, -9, 10, -3, 9, -3, 9, 8, 6, 8, 6, 3, 3, 3, 3, 8, -1, 8, -1, -3],
    ],
    city: [[-10, -3, -7, -8, -4, -3, -5, -3, -5, 0, -3, 0, -3, -6, 0, -10, 3, -6, 3, 0, 5, 0, 5, -3, 4, -3, 7, -8, 10, -3, 9, -3, 9, 8, 2, 8, 2, 4, 0, 2, -2, 4, -2, 8, -9, 8, -9, -3]],
  },
  dots: nested(28, 0, 1),
  squares: nested(4, Math.PI / 4, 1.25),
  diamonds: nested(4, 0, 1.1),
  towers: {
    hamlet: [[-6, 8, -6, -3, -4, -3, -4, -5, -1, -5, -1, -3, 1, -3, 1, -5, 4, -5, 4, -3, 6, -3, 6, 8]],
    village: [[-5, 8, -5, -6, -6, -6, -6, -10, -4, -10, -4, -8, -1, -8, -1, -10, 1, -10, 1, -8, 4, -8, 4, -10, 6, -10, 6, -6, 5, -6, 5, 8, 2, 8, 2, 4, 0, 2, -2, 4, -2, 8]],
    city: [[-10, 8, -10, -8, -8, -8, -8, -6, -6, -6, -6, -8, -4, -8, -4, -2, 4, -2, 4, -8, 6, -8, 6, -6, 8, -6, 8, -8, 10, -8, 10, 8, 2, 8, 2, 3, 0, 1, -2, 3, -2, 8]],
  },
};

export const isSettlementIconSet = (value: unknown): value is SettlementIconSet => SETTLEMENT_ICON_SETS.includes(value as SettlementIconSet);

export function settlementIcon(kind: Kind, x: number, y: number, r: number, set: SettlementIconSet = 'houses') {
  return (icons[set] ?? icons.houses)[kind].map(outline => outline.map((v, i) => (i % 2 ? y : x) + (v * r) / 10));
}

export function paintSettlementIcon(ctx: Pick<CanvasRenderingContext2D, 'moveTo' | 'lineTo' | 'closePath' | 'fill'>, kind: Kind, x: number, y: number, r: number, set?: SettlementIconSet) {
  for (const ring of settlementIcon(kind, x, y, r, set)) {
    ctx.moveTo(ring[0], ring[1]);
    for (let i = 2; i < ring.length; i += 2) ctx.lineTo(ring[i], ring[i + 1]);
    ctx.closePath();
  }
  ctx.fill();
}
