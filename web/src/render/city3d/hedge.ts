/** Offset and height of a hedge across the run. Both mesh levels sample the same shrubs
 * at the joints. Sampling in map metres also closes the last mitre of a ring. */
export function hedgeProfile(x: number, y: number, half: number, height: number, detail: boolean): [number, number][] {
  const sweep = Math.sin(1.81 * x + 1.17 * y),
    wave = Math.sin(2.19 * y - 1.39 * x);
  const bud = Math.sin(5.31 * x - 3.91 * y + wave),
    tip = Math.sin(4.77 * y + 3.27 * x + sweep);
  const w = half * (1.12 + 0.14 * sweep + 0.13 * bud);
  const h = height * (1 + 0.085 * wave + 0.066 * tip + 0.039 * bud);
  const lean = half * (0.27 * sweep + 0.19 * tip);
  const section: [number, number][] = [
    [-w * 0.48, -0.16],
    [lean * 0.38 - w, h * (0.52 + 0.125 * tip)],
    [lean * 0.73 - w * (0.72 + 0.13 * wave), h * (0.83 + 0.063 * bud)],
    [lean, h],
    [lean * 0.73 + w * (0.73 - 0.13 * bud), h * (0.84 - 0.07 * tip)],
    [lean * 0.38 + w, h * (0.52 - 0.12 * wave)],
    [w * 0.48, -0.16],
  ];
  return detail ? section : [section[0], section[1], section[3], section[5], section[6]];
}
