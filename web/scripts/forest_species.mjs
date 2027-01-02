import { add, cross, growCactus, growPalm, growPrickly, long, mix, mix3, RAD, sub, unit } from './forest_stems.mjs';
import { SPECIES } from './forest_traits.mjs';
export { SPECIES };

/** Half width of the crown at a share of its height, in half widths of the tree. Nothing under or over it. */
export function outlineAt({ outline }, t) {
  if (t < 0 || t > 1) return 0;
  const next = outline.findIndex(([at]) => at >= t);
  if (next <= 0) return outline[0][1];
  const [a, b] = [outline[next - 1], outline[next]],
    k = (t - a[0]) / (b[0] - a[0]);
  // Round between two points, as foliage is.
  return Math.sqrt(mix(a[1] ** 2, b[1] ** 2, k));
}

/** One tree: `trunk` (9 points), `limbs` and `sprays` in metres. `pieces`: most strips the boughs may take, `most`: most sprays. */
export function growSpecies(kind, seed, pieces = 104, most = 200) {
  if (kind.fronds) return growPalm(kind, seed);
  if (kind.arms) return growCactus(kind, seed);
  if (kind.pads) return growPrickly(kind, seed);
  let state = seed >>> 0;
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296,
    about = spread => spread * (2 * rand() - 1);
  for (let i = 0; i < 8; i++) rand();
  const { height, width, trunk, limbs, twigs, spray } = kind,
    low = kind.foot * height,
    half = width / 2,
    turnOf = rand() * 2 * Math.PI,
    way = rand() * 2 * Math.PI;
  // Share of the crown's outline at a point: 1 on it.
  const axisAt = z => {
      const t = z / height,
        k = trunk.twist * 2 * Math.PI * t + turnOf,
        off = trunk.bend * Math.min(1, 3 * t);
      return [kind.lean * t ** 1.5 * Math.cos(way) + off * (Math.cos(k) - Math.cos(turnOf)), kind.lean * t ** 1.5 * Math.sin(way) + off * (Math.sin(1.3 * k) - Math.sin(1.3 * turnOf))];
    },
    filled = p => {
      const [x, y] = axisAt(Math.min(height, p[2])),
        reach = half * outlineAt(kind, Math.max(0, (p[2] - low) / (height - low)));
      return p[2] > height ? 9 : Math.hypot(p[0] - x, p[1] - y) / Math.max(0.01, reach);
    };
  /** Height of the crown's top over a point. */
  const vaultAt = p => {
    const [x, y] = axisAt(Math.min(height, p[2])),
      wide = Math.hypot(p[0] - x, p[1] - y) / half;
    let t = 1;
    while (t > 0.3 && outlineAt(kind, t) < wide) t -= 0.02;
    return mix(low, height, t);
  };
  const stemTop = trunk.to * height,
    stemRadius = z => (trunk.girth / 2) * (trunk.bottle ? 1 - 0.34 * (z / stemTop) ** 4 : Math.max(0.1, 1 - 0.78 * (z / stemTop) ** 0.9)),
    stem = z => [...axisAt(z), z];
  const wood = [],
    ends = [];
  const perpendicular = (d, azimuth, flat) => {
    // flat: beside the limb, in its own plane. Otherwise all round it.
    const side = unit(cross(d, Math.abs(d[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1])),
      over = unit(cross(side, d)),
      c = Math.cos(azimuth),
      s = Math.sin(azimuth) * (1 - flat);
    return unit(add(add([0, 0, 0], side, c), over, s));
  };
  /** A limb walks out from its fork until it meets the outline, or its own length. Returns its points with their radii. */
  const walk = (from, d, radius, length, curve, gnarl, most) => {
    const step = Math.max(0.12, Math.min(length / 9, half / 5)),
      points = [{ p: from, r: radius, d }];
    let p = from,
      gone = 0;
    while (gone < length) {
      d = unit(add(add(d, [0, 0, 1], (curve * step) / length), unit([about(1), about(1), about(0.8)]), gnarl * RAD * step * 0.8));
      const next = add(p, d, step);
      if (filled(next) > most || next[2] < Math.min(0.8 * low, from[2] - 0.1)) break;
      p = next;
      gone += step;
      points.push({ p, r: radius * Math.max(0.16, 1 - gone / length), d });
    }
    // The radius follows the length it really got.
    points.forEach((q, i) => (q.r = radius * Math.max(0.16, 1 - (0.85 * i) / Math.max(1, points.length - 1))));
    return points;
  };
  const lengthOf = points => points.slice(1).reduce((sum, q, i) => sum + long(sub(q.p, points[i].p)), 0),
    at = (points, t) => {
      const k = t * (points.length - 1),
        i = Math.min(points.length - 2, Math.floor(k));
      return { p: mix3(points[i].p, points[i + 1].p, k - i), d: points[Math.min(points.length - 1, i + 1)].d, r: mix(points[i].r, points[i + 1].r, k - i) };
    };
  /** A spray, on the bough `on` at the share `t` of its length; none where it sits on the stem. */
  const leafy = (p, d, scale, on, t = 1) => {
    const down = spray.hang >= 0 ? [0, 0, -1] : [0, 0, 1],
      // Each twig hangs its own way: some hardly, some almost straight down.
      share = Math.min(0.92, Math.abs(spray.hang) * (1 + (spray.loose ?? 0.2) * (2 * rand() - 1))),
      dir = unit(add(add([0, 0, 0], unit(d), 1 - share), down, share));
    // Shorter where the crown narrows, so that a pointed head stays pointed.
    const room = Math.min(1, 0.45 + 0.9 * outlineAt(kind, Math.min(1, Math.max(0.12, (p[2] - low) / (height - low)))));
    ends.push({ foot: p, tip: add(p, dir, spray.long * scale * room), on, t });
  };
  const branchOut = bough => {
    const { points } = bough,
      length = lengthOf(points);
    const count = Math.max(1, Math.round((length * (1 - twigs.from)) / twigs.each));
    for (let j = 0; j < count; j++) {
      const t = twigs.from + ((1 - twigs.from) * (j + 0.35 + 0.5 * rand())) / count,
        { p, d, r } = at(points, Math.min(0.98, t)),
        azimuth = (j % 2 ? Math.PI : 0) + about(1.1) + (twigs.flat > 0.8 ? 0 : 2.4 * j * (1 - twigs.flat)),
        angle = (twigs.angle + about(12)) * RAD,
        dir = unit(add(add(add([0, 0, 0], d, Math.cos(angle)), perpendicular(d, azimuth, twigs.flat), Math.sin(angle)), [0, 0, -1], twigs.hang)),
        reach = twigs.long * (1.1 - 0.5 * t) * (0.7 + 0.6 * rand()),
        twig = walk(p, dir, Math.max(0.012, 0.5 * r), reach, -0.3 * twigs.hang, limbs.gnarl, 1.02);
      const grown = twig.length > 1 ? { points: twig, cuts: 1, on: bough, t } : undefined,
        last = twig[twig.length - 1];
      if (grown) wood.push(grown);
      leafy(last.p, last.d, 0.8 + 0.35 * rand(), grown ?? bough, grown ? 1 : t);
      if (twig.length > 1 && reach > 1.1 * spray.long * 0.7) leafy(at(twig, 0.35).p, unit(add(last.d, perpendicular(last.d, 9 * rand(), 0), 0.9)), 0.75 + 0.3 * rand(), grown, 0.35);
    }
    const last = points[points.length - 1];
    leafy(last.p, last.d, 0.9 + 0.2 * rand(), bough);
  };
  const centre = 2.39996323;
  for (let i = 0; i < limbs.count; i++) {
    const t = Math.min(1, Math.max(0, (i + 0.5 + about(limbs.count > 40 ? 2.5 : 0.3)) / limbs.count)),
      z = height * mix(limbs.from, limbs.to, t),
      azimuth = turnOf + i * centre + about(0.35),
      angle = (mix(limbs.angle[0], limbs.angle[1], t) + about(7)) * RAD,
      dir = [Math.sin(angle) * Math.cos(azimuth), Math.sin(angle) * Math.sin(azimuth), Math.cos(angle)],
      reachTo = 0.9 * (1 - kind.lump * rand()),
      radius = Math.min(0.8 * stemRadius(z), (trunk.girth / 2) * limbs.heavy * (1.15 - 0.5 * t)),
      limb = walk(stem(z), dir, radius, 1.35 * Math.max(half, height - z), limbs.curve, limbs.gnarl, reachTo);
    if (limb.length < 2) {
      leafy(limb[0].p, dir, 0.7);
      continue;
    }
    const bough = { points: limb, cuts: 3 };
    wood.push(bough);
    branchOut(bough);
    // A long limb forks: the second arm leaves half way, on the other side.
    const length = lengthOf(limb);
    if (length > 0.55 * half && limbs.heavy > 0.3)
      for (const share of length > 0.9 * half ? [0.34, 0.6] : [0.45]) {
        const { p, d, r } = at(limb, share),
          arm = walk(p, unit(add(add(d, perpendicular(d, (share < 0.5 ? 0 : Math.PI) + about(0.8), 0.5), 0.75), [0, 0, 1], 0.15)), 0.75 * r, 0.75 * length, limbs.curve, limbs.gnarl, 0.9 * (1 - kind.lump * rand()));
        if (arm.length < 3) continue;
        const second = { points: arm, cuts: 2, on: bough, t: share };
        wood.push(second);
        branchOut(second);
      }
  }
  // The leader ends in leaves as its limbs do.
  const leader = Array.from({ length: 9 }, (_, i) => stem((stemTop * i) / 8));
  leafy(leader[8], unit(sub(leader[8], leader[7])), 1);

  // Sprays stay inside the outline; then those standing apart from the others are kept (farthest-point order).
  const kept = [];
  for (const end of ends) {
    // Under a vault, a spray sinks to the height the outline has at its own distance from the stem.
    if (kind.vault) {
      const over = end.tip[2] - vaultAt(end.tip);
      if (over > 0) [end.foot, end.tip] = [end.foot, end.tip].map(p => add(p, [0, 0, -1], over * 0.9));
    }
    const middle = mix3(end.foot, end.tip, 0.5);
    if (end.tip[2] > height) end.tip[2] = height - 0.02 * height * rand();
    if (end.tip[2] < 0.25) continue;
    // Dense crowns hide what grows by their stem: their sprays all go to the outside.
    if (filled(middle) < (kind.shell ?? 0)) continue;
    kept.push({ ...end, middle, far: Infinity });
  }
  // A tuft alone under the crown reads as a torn flake: a spray needs company, more of it at the foot of the crown.
  const company = end => kept.reduce((n, other) => n + (long(sub(other.middle, end.middle)) < 1.1 * spray.long ? 1 : 0), -1),
    crowd = kept.map(company),
    usual = [...crowd].sort((a, b) => a - b)[crowd.length >> 1];
  kept.splice(0, kept.length, ...kept.filter((end, i) => crowd[i] >= usual * mix(0.8, 0.15, Math.min(1, Math.max(0, (end.middle[2] - low) / (0.35 * (height - low)))))));
  const sprays = [];
  let next = kept.reduce((top, end) => (end.middle[2] > top.middle[2] ? end : top));
  while (sprays.length < Math.min(most, kept.length)) {
    sprays.push(next);
    next.far = -1;
    for (const end of kept) if (end.far >= 0) end.far = Math.min(end.far, long(sub(end.middle, next.middle)));
    next = kept.reduce((best, end) => (end.far > best.far ? end : best));
  }
  // The heaviest wood first, each limb in as many straight pieces as it bends. A piece starts on the piece it grows from, and takes that one along:
  // no bough floats. Those that carry no leaves are left out.
  const strips = [];
  const pieceOf = (bough, t) => bough.pieces[Math.min(bough.cuts - 1, Math.floor(t * bough.cuts))];
  for (const bough of wood) {
    const { points, cuts, on, t } = bough,
      from = on && pieceOf(on, t);
    bough.pieces = [];
    for (let i = 0; i < cuts; i++) {
      const foot = at(points, i / cuts),
        b = at(points, (i + 1) / cuts),
        a = i || !from ? foot.p : mix3(from.a, from.b, t * on.cuts - Math.min(on.cuts - 1, Math.floor(t * on.cuts)));
      bough.pieces.push({ a, b: b.p, ra: foot.r, rb: b.r, from: i ? bough.pieces[i - 1] : from, rank: long(sub(a, b.p)) * (foot.r + b.r) ** 1.5 });
    }
  }
  const leafyWood = new Set();
  for (const { on, t } of sprays) for (let piece = on && pieceOf(on, t); piece && !leafyWood.has(piece); piece = piece.from) leafyWood.add(piece);
  for (const piece of [...leafyWood].sort((a, b) => b.rank - a.rank)) {
    const line = [];
    for (let p = piece; p && !p.kept; p = p.from) line.push(p);
    if (strips.length + line.length > pieces) continue;
    for (const p of line) p.kept = true;
    strips.push(...line);
  }
  const radius = Math.max(...sprays.flatMap(s => [s.foot, s.tip]).map(p => Math.hypot(p[0], p[1])), half);
  return { height, radius, weeps: kind.weeps, trunk: leader.map((p, i) => ({ p, r: stemRadius((stemTop * i) / 8) })), strips, sprays, ends: ends.length, wood: leafyWood.size };
}

/** Packs a grown tree as the near trees read it (forestSprays.ts): 12 bytes per item, the trunk, the boughs, then the sprays. The finished
 * frame runs from -0.97 at the foot to 0.97 at the top, and its half widths from the axis. `LIMB_GIRTH`: half width of the thickest strip. */
const LIMB_GIRTH = 0.047;
/** The head of a crown: the sprays near the axis whose way up is open spread outwards, so that the leaves close over the stem. Left upright,
 * they showed their edges from above, and the crown a hole with the trunk in it. Where the axis itself is bare, more sprays take the place
 * of those deepest inside. */
function closeHead(tree) {
  const wide = tree.radius,
    // A column keeps its sprays steep: laid flat they would stand out of it.
    column = tree.height > 6 * wide,
    steep = column ? 2.5 : 0.12,
    top = Math.max(...tree.sprays.map(s => s.middle[2])),
    low = Math.min(...tree.sprays.map(s => s.middle[2])),
    out = s => Math.hypot(s.middle[0], s.middle[1]) / wide,
    above = s => tree.sprays.filter(o => o !== s && o.middle[2] > s.middle[2] + 0.1 && Math.hypot(o.middle[0] - s.middle[0], o.middle[1] - s.middle[1]) < 0.16 * wide).length,
    size = tree.sprays.reduce((n, s) => n + long(sub(s.tip, s.foot)), 0) / tree.sprays.length,
    lay = (s, turn, rise) => {
      const l = Math.max(size, long(sub(s.tip, s.foot))) / 2,
        d = unit([Math.cos(turn), Math.sin(turn), rise]);
      s.foot = s.middle.map((v, n) => v - l * d[n]);
      s.tip = s.middle.map((v, n) => v + l * d[n]);
    };
  if (tree.weeps) {
    // A fountain: what stands near the axis rises from the middle, arches outwards and falls, lower the farther out.
    for (const [i, s] of tree.sprays
      .filter(s => out(s) < 0.62)
      .sort((a, b) => b.middle[2] - a.middle[2])
      .slice(0, 46)
      .entries()) {
      const r = 0.6 * Math.sqrt((i + 0.3) / 46),
        turn = 2.39996 * i,
        // No two arches alike: four or five heavier boughs carry the curtains.
        bulge = 0.055 * Math.sin(4 * turn + 1) + 0.035 * Math.sin(7 * turn + 9 * r);
      s.middle = [r * wide * Math.cos(turn), r * wide * Math.sin(turn), tree.height * (0.93 - 0.62 * r * r + bulge * Math.min(1, 3 * r)) - 0.5 * size * (0.25 + r)];
      lay(s, turn, -0.35 - 2.2 * r);
    }
    return;
  }
  for (const s of tree.sprays) if (out(s) < 0.6 && above(s) < 2) lay(s, out(s) > 0.06 ? Math.atan2(s.middle[1], s.middle[0]) : 2.4 * tree.sprays.indexOf(s), steep);
  // Cells of a dome over the axis, each with a spray of its own.
  const deep = tree.sprays.filter(s => above(s) > 0).sort((a, b) => above(b) - above(a));
  // A column ends in a point, which these would blunt.
  for (let i = 0; i < (column ? 0 : 24); i++) {
    const r = 0.5 * Math.sqrt((i + 0.3) / 24) * wide,
      turn = 2.39996 * i,
      at = [r * Math.cos(turn), r * Math.sin(turn)],
      near = tree.sprays.filter(s => Math.hypot(s.middle[0] - at[0], s.middle[1] - at[1]) < 0.17 * wide),
      roof = near.length ? Math.max(...near.map(s => s.middle[2])) : top - 0.35 * (top - low) * (r / wide),
      spare = deep.shift();
    if (!spare || near.filter(s => s.middle[2] > roof - 0.12 * (top - low)).length > 2) continue;
    spare.middle = [...at, roof + 0.05 * (top - low)];
    lay(spare, turn, steep);
  }
}

export function packSpecies(tree, lobesOf, thick = LIMB_GIRTH, slots = 112, most = 200) {
  if (tree.sprays.length && !tree.stems) closeHead(tree);
  const wide = tree.radius / 0.965,
    // The topmost leaves stay inside the picture.
    height = Math.max(tree.height, ...tree.sprays.map(s => Math.max(s.foot[2], s.tip[2]))),
    up = height / 1.94,
    tall = up / wide,
    byte = v => Math.max(0, Math.min(255, Math.round(v * 255))),
    signed = v => byte(0.5 + 0.5 * v),
    frame = p => [p[0] / wide, p[1] / wide, p[2] / up - 0.97],
    bytes = new Uint8Array(12 * (slots + most));
  let at = 0;
  const put = (...values) => {
    bytes.set(values, at);
    at += 12;
  };
  const strip = (a, b, ra, rb) => put(...frame(a).map(signed), byte(ra / (thick * wide)), ...frame(b).map(signed), byte(rb / (thick * wide)), 0, 0, 0, 0);
  for (let i = 0; i < 8; i++) strip(tree.trunk[i].p, tree.trunk[i + 1].p, tree.trunk[i].r, tree.trunk[i + 1].r);
  for (const { a, b, ra, rb } of tree.strips.slice(0, slots - 8)) strip(a, b, ra, rb);
  at = 12 * slots;
  if (!tree.sprays.length) return { bytes, wide, height, tall, long: 0.1, crown: [0, 0.97] };
  const lengths = tree.sprays.map(s => long(sub(s.tip, s.foot))),
    longest = Math.max(...lengths),
    middles = tree.sprays.map(s => frame(s.middle)),
    { centres, of } = lobesOf(
      middles.map(([x, y, z]) => [x, z, y]),
      tall,
      12,
    ),
    lows = tree.sprays.map(s => frame(s.middle)[2]),
    bottom = Math.min(...lows),
    top = Math.max(...lows);
  // Light from the sky that gets through the sprays above, over a fan of directions.
  const fan = Array.from({ length: 48 }, (_, i) => {
      const rise = Math.sqrt((i + 0.5) / 48),
        turn = i * 2.39996323,
        out = Math.sqrt(1 - rise * rise);
      return [out * Math.cos(turn), out * Math.sin(turn), rise];
    }),
    tube = 0.16 * wide,
    open = tree.sprays.map(({ middle }) => {
      let sum = 0;
      for (const ray of fan) {
        let shade = 0;
        tree.sprays.forEach((other, i) => {
          const d = sub(other.middle, middle),
            along = d[0] * ray[0] + d[1] * ray[1] + d[2] * ray[2];
          if (along > 0.4 * tube && long(d) ** 2 - along * along < tube * tube) shade += 0.35 * lengths[i] ** 2;
        });
        sum += Math.exp((-0.3 * shade) / (Math.PI * tube * tube));
      }
      return sum / fan.length;
    }),
    clearest = Math.max(...open);
  tree.sprays.forEach((s, i) => {
    const d = sub(s.tip, s.foot),
      lobe = centres[of[i]];
    put(...middles[i].map(signed), byte(open[i] / clearest), ...unit(d).map(signed), byte(((i * 0.618034) % 1) * 0.999), signed(lobe[0]), signed(lobe[2]), signed(lobe[1] / tall), byte(lengths[i] / longest));
  });
  return { bytes, wide, height, tall, long: longest / wide, crown: [(bottom + top) / 2, (top - bottom) / 2 + 0.08] };
}
