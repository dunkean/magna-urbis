/** The fir of the standing trees (src/render/world/treeCrown.ts firCrown) seen from straight above, for the flat map. Each variant has a
 * seed of its own, and the standing fir of that variant draws the same whorls: the crown on the map is the crown that stands up. */
export const FIR_SEEDS = [5.3, 41.7];
const WHORLS = Array.from({ length: 9 }, (_, i) => {
    const base = -0.89 + (1.57 * i) / 8;
    return [base, 0.955 - (0.736 * i) / 8, i === 8 ? 1 : Math.min(0.88, base + 0.52 - (0.18 * i) / 8)];
  }),
  fract = v => v - Math.floor(v),
  smooth = (a, b, v) => ((t = Math.max(0, Math.min(1, (v - a) / (b - a)))) => t * t * (3 - 2 * t))();

/** The bough under a point of the crown (its radius 1, x to the east and y to the south before the turn): the way it faces and its tone,
 * or nothing beside the crown. */
export function firAbove(seed, x, y) {
  let top = -2,
    hit,
    tx = 0.085,
    ty = 0.062;
  const r = Math.hypot(x, y),
    [ex, ey] = r > 1e-4 ? [x / r, y / r] : [1, 0];
  WHORLS.forEach(([base, span, peak], i) => {
    const s = [0.39, 0.17, 0.12].map((k, n) => fract(seed * k + i * [0.619, 0.422, 0.713][n]) - 0.5),
      skirt = base + 0.07 * s[0],
      width = span * (1 + 0.15 * s[1]),
      apex = i === 8 ? 1 : Math.min(0.88, peak + 0.07 * s[0] + 0.12 * s[2]),
      slope = (apex - skirt) / width;
    [tx, ty] = [-0.74 * tx - 0.673 * ty, 0.673 * tx - 0.74 * ty];
    const z = apex - tx * x - ty * y - slope * r;
    if (r > width || z <= top) return;
    const angle = Math.atan2(ey, ex) + seed + 2.4 * i,
      spray = Math.sin(9 * angle + 1.7 * Math.sin(4 * angle) + 0.78 * Math.sin(3 * angle + seed)),
      tooth = Math.sin(23 * angle + spray);
    if (r > width * (0.844 + 0.09 * spray + 0.047 * tooth + 0.026 * Math.sin(41 * angle + 3 * tooth))) return;
    top = z;
    const n = [(ex + 0.35 * spray * ey) * slope + tx, (ey - 0.35 * spray * ex) * slope + ty, 1];
    hit = { n, z, tone: 0.79 + 0.37 * smooth(0.15, 0.83, r / width) + 0.123 * spray + 0.11 * s[2] + 0.065 * tooth };
  });
  return hit && { ...hit, tone: hit.tone * (0.9 + 0.23 * smooth(-0.78, 0.76, hit.z)) };
}

/** One cell of the plans: the tone in green and the way a bough faces in the shares of red and blue (README.md). */
export function firPlan(seed, side) {
  const data = new Uint8ClampedArray(4 * side * side),
    SUB = 4;
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const sum = [0, 0, 0, 0];
      for (let k = 0; k < SUB * SUB; k++) {
        const hit = firAbove(seed, (2 * (i + ((k % SUB) + 0.5) / SUB)) / side - 1, 1 - (2 * (j + (Math.floor(k / SUB) + 0.5) / SUB)) / side);
        if (!hit) continue;
        const l = Math.hypot(...hit.n),
          g = (hit.tone + 0.08) / 2.04;
        // Leaves keep their green above their red.
        sum[0] += Math.min(g - 0.05, g * (0.45 + (0.35 * hit.n[0]) / l));
        sum[1] += g;
        sum[2] += g * (0.5 + (0.45 * hit.n[1]) / l);
        sum[3]++;
      }
      if (!sum[3]) continue;
      for (let c = 0; c < 3; c++) data[4 * (j * side + i) + c] = (255 * sum[c]) / sum[3];
      data[4 * (j * side + i) + 3] = (255 * sum[3]) / (SUB * SUB);
    }
  return data;
}
