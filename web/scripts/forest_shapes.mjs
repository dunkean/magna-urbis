/** The lobes of a crown: groups of its leaves, each lit as a rounded body of its own. `points`: [x, y, z] of the finished frame. */
export function crownLobes(points, tall, count) {
  const at = points.map(([x, y, z]) => [x, y * tall, z]),
    far = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  // Farthest-point start, then a few rounds of means: no draw of chance, so both bakes find the same lobes.
  const centres = [at.reduce((top, p) => (p[1] > top[1] ? p : top))];
  while (centres.length < count) centres.push(at.reduce((best, p) => (Math.min(...centres.map(c => far(p, c))) > Math.min(...centres.map(c => far(best, c))) ? p : best)));
  const nearest = p => centres.reduce((best, c, i) => (far(p, c) < far(p, centres[best]) ? i : best), 0);
  for (let round = 0; round < 12; round++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (const p of at) {
      const sum = sums[nearest(p)];
      for (let k = 0; k < 3; k++) sum[k] += p[k];
      sum[3]++;
    }
    sums.forEach((sum, i) => sum[3] && (centres[i] = [sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3]]));
  }
  return { centres, of: at.map(nearest) };
}

/** One spray as the nearest trees draw it (forestSprays.ts sprayVertex, in the frame of the atlas: east, south, up), for an eye at
 * `sight`. `item`: its 12 bytes. `shape`: of the species (packSpecies), with the common `looks`. Returns its corners, the way the crown faces there and its tone under the other foliage, and the axes of
 * its leaves: across, along, towards the eye. */
export function sprayQuad(shape, i, item, sight) {
  const V = {
      add: (a, b, k = 1) => a.map((v, n) => v + k * b[n]),
      dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
      unit: a => a.map(v => v / Math.max(1e-9, Math.hypot(...a))),
      cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    },
    fract = v => v - Math.floor(v),
    smooth = (a, b, v) => ((t = Math.max(0, Math.min(1, (v - a) / (b - a)))) => t * t * (3 - 2 * t))(),
    { tall, conifer, looks } = shape,
    [middle, half] = shape.crown,
    signed = k => (2 * item[k]) / 255 - 1,
    at = [signed(0), signed(1), signed(2)],
    own = item[7] / 255,
    long = (item[11] / 255) * shape.long,
    lobe = [signed(8), signed(9), tall * signed(10)],
    centre = [at[0], at[1], tall * at[2]],
    axis = V.unit([signed(4), signed(5), signed(6)]),
    draw = [fract(7.3 * own + 0.618 * i), fract(3.7 * own + 0.381 * i)],
    along = V.dot(axis, sight),
    level = V.unit(V.cross(axis, [0.001, 0, 1])),
    roll = looks.roll * (draw[0] - 0.5),
    face = V.add(
      V.cross(level, axis).map(v => v * Math.cos(roll)),
      level,
      Math.sin(roll),
    ),
    flat = V.add(axis, sight, -looks.open.along * along),
    reach = Math.max(0.55, Math.hypot(...flat)),
    tip = V.unit(flat),
    turned = V.add(
      face.map(v => v * (V.dot(face, sight) < 0 ? -1 : 1)),
      sight,
      looks.open.side,
    ),
    side = V.unit(V.cross(tip, turned)),
    normal = V.cross(side, tip),
    sky = 1 - looks.sky + (2 * looks.sky * item[3]) / 255,
    hand = draw[1] < 0.5 ? -1 : 1;
  return [0, 1, 2, 3].map(k => {
    const p = V.add(V.add(centre, side, long * shape.wide * ((k % 2) - 0.5) * hand), tip, long * reach * ((k >> 1) - 0.5)),
      body = [p[0], p[1], (p[2] / tall - middle) / half],
      out = conifer ? 0.8 : 1.7,
      n = V.unit([p[0] + out * (p[0] - lobe[0]), p[1] + out * (p[1] - lobe[1]), (conifer ? 0.35 : p[2] - middle * tall) + out * (p[2] - lobe[2])]),
      inside = looks.inside[conifer ? 'conifer' : 'broad'];
    return { p, n, u: k % 2, v: k >> 1, tone: (inside + (1 - inside) * smooth(0.25, 0.95, Math.hypot(...body))) * sky, axes: [side.map(v => v * hand), tip, normal] };
  });
}
