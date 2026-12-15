/** The same silhouette in the glyph atlas, the canvas painter and SVG exports.
 * Each outline is in a 20 × 20 view box, centred on the label marker. */
const icons = {
  hamlet: [[-10,-1, 0,-9, 10,-1, 8,-1, 8,8, 2,8, 2,2, -2,2, -2,8, -8,8, -8,-1]],
  village: [
    [-10,2, -6,-2, -2,2, -3,2, -3,8, -9,8, -9,2],
    [-2,-3, 4,-9, 10,-3, 9,-3, 9,8, 6,8, 6,3, 3,3, 3,8, -1,8, -1,-3],
  ],
  city: [[-10,-3, -7,-8, -4,-3, -5,-3, -5,0, -3,0, -3,-6, 0,-10, 3,-6, 3,0, 5,0, 5,-3, 4,-3, 7,-8, 10,-3, 9,-3, 9,8, 2,8, 2,4, 0,2, -2,4, -2,8, -9,8, -9,-3]],
};

export function settlementIcon(kind: keyof typeof icons, x: number, y: number, r: number) {
  return icons[kind].map(outline => outline.map((v, i) => (i % 2 ? y : x) + v * r / 10));
}

export function paintSettlementIcon(ctx: Pick<CanvasRenderingContext2D, 'moveTo' | 'lineTo' | 'closePath' | 'fill'>, kind: keyof typeof icons, x: number, y: number, r: number) {
  for (const ring of settlementIcon(kind, x, y, r)) {
    ctx.moveTo(ring[0], ring[1]);
    for (let i = 2; i < ring.length; i += 2) ctx.lineTo(ring[i], ring[i + 1]);
    ctx.closePath();
  }
  ctx.fill();
}
