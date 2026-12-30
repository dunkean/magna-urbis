/** Offset and height of a hedge across the run. Both mesh levels sample the same shrubs
 * at the joints. Sampling in map metres also closes the last mitre of a ring. */
export function hedgeProfile(x: number, y: number, half: number, height: number, detail: boolean): [number, number][] {
  const sweep = Math.sin(1.81 * x + 1.17 * y), wave = Math.sin(2.19 * y - 1.39 * x);
  const bud = Math.sin(5.31 * x - 3.91 * y + wave), tip = Math.sin(4.77 * y + 3.27 * x + sweep);
  const w = half * (1.12 + .14 * sweep + .13 * bud);
  const h = height * (1 + .085 * wave + .066 * tip + .039 * bud);
  const lean = half * (.27 * sweep + .19 * tip);
  const section: [number, number][] = [
    [-w * .48, -.16],
    [lean * .38 - w, h * (.52 + .125 * tip)],
    [lean * .73 - w * (.72 + .13 * wave), h * (.83 + .063 * bud)],
    [lean, h],
    [lean * .73 + w * (.73 - .13 * bud), h * (.84 - .07 * tip)],
    [lean * .38 + w, h * (.52 - .12 * wave)],
    [w * .48, -.16],
  ];
  return detail ? section : [section[0], section[1], section[3], section[5], section[6]];
}
