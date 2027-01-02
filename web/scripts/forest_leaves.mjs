/** The spray pictures of the forest's species: one twig with its leaves, drawn leaf by leaf on a 2D canvas. No asset.
 * The twig runs from the foot of the cell to its top. Green holds the tone of a leaf; red and blue say, by their share of it, how the leaf
 * leans to the right and along the twig (forestSheets.ts sprayLight). Wood is the only thing redder than it is green. */

/** sides: side twigs; way: their angle (radians); reach: their length, in lengths of the cell; step: between two leaves; size: of a leaf;
 * even: how alike the side twigs are (1: a fan with a smooth rim). open: angle of a leaf off its twig; hang: how far the leaves droop. All but the angles are shares of the cell's length. */
export const LEAVES = {
  // Oak: leaves crowded at the ends of short twigs, so the spray is a few round tufts with sky between them.
  lobed: { sides: 15, way: 1, reach: 0.38, step: 0.017, size: 0.07, open: 1.15, tuft: 0.2, shape: 'lobed' },
  // Beech: two flat rows of oval leaves along every twig, like a fan.
  oval: { sides: 50, way: 0.95, reach: 0.4, step: 0.0096, size: 0.034, open: 0.95, tuft: 0, even: 0.25, shape: 'oval' },
  // Ash: long compound leaves, each of four to six pairs of leaflets and one at the tip.
  pinnate: { sides: 9, way: 0.9, reach: 0.17, step: 0.05, size: 0.24, open: 0.95, tuft: 0.15, shape: 'pinnate' },
  // Birch: small leaves strung along thin twigs.
  small: { sides: 9, way: 0.75, reach: 0.44, step: 0.019, size: 0.036, open: 0.9, tuft: 0, even: 0, shape: 'triangle' },
  // White willow: narrow silvery leaves lying along the twig.
  lance: { sides: 10, way: 0.55, reach: 0.44, step: 0.02, size: 0.062, open: 0.42, tuft: 0, even: 0, shape: 'lance' },
  // Weeping willow: long strands side by side, hanging clear of one another.
  curtain: { sides: 13, way: 0.2, reach: 0.62, step: 0.02, size: 0.075, open: 0.3, tuft: 0, even: 0, shape: 'lance' },
  // Alder: round dark leaves, well apart.
  round: { sides: 11, way: 0.95, reach: 0.4, step: 0.03, size: 0.064, open: 1, tuft: 0.05, shape: 'round' },
  // Holm oak: small stiff leaves, dense.
  holm: { sides: 18, way: 0.95, reach: 0.42, step: 0.018, size: 0.052, open: 0.9, tuft: 0, shape: 'oval' },
  // Mediterranean pines: brushes of long needles at the ends of bare twigs.
  needles: { sides: 11, way: 0.8, reach: 0.34, step: 0.026, size: 0.17, open: 0.75, tuft: 0.62, shape: 'needle' },
  // Cypress: cords of scales, close to one another.
  scales: { sides: 26, way: 0.24, reach: 0.3, step: 0.014, size: 0.042, open: 0.4, tuft: 0, shape: 'cord' },
  // Olive: narrow leaves in pairs, dark above and silver below.
  olive: { sides: 15, way: 0.7, reach: 0.34, step: 0.022, size: 0.07, open: 0.8, tuft: 0, shape: 'lance' },
  // Thorn trees: leaves of many tiny leaflets, in flat plates.
  feather: { sides: 34, way: 1.05, reach: 0.42, step: 0.0105, size: 0.03, open: 1.1, tuft: 0.08, even: 0, shape: 'oval' },
  // One piece of a palm frond: a rib with its leaflets in two rows.
  frond: { shape: 'frond', size: 0.4 },
  // One pad of a prickly pear.
  pad: { shape: 'pad', size: 0.4 },
};

/** Outline of a leaf along +y from its stalk at the origin, of length 1. */
function outline(g, shape) {
  g.beginPath();
  g.moveTo(0, 0);
  if (shape === 'lobed') {
    // Round lobes, widest past the middle.
    for (const s of [1, -1]) {
      const rims = [
        [0.1, 0.1],
        [0.16, 0.22],
        [0.1, 0.33],
        [0.26, 0.45],
        [0.16, 0.56],
        [0.33, 0.69],
        [0.2, 0.79],
        [0.2, 0.93],
        [0, 1],
      ];
      const way =
        s > 0
          ? rims
          : [...rims]
              .reverse()
              .slice(1)
              .concat([[0, 0]]);
      for (const [x, y] of way) g.lineTo(s * x, y);
    }
  } else if (shape === 'triangle') {
    for (const [x, y] of [
      [0.36, 0.28],
      [0.3, 0.5],
      [0, 1],
      [-0.3, 0.5],
      [-0.36, 0.28],
    ])
      g.lineTo(x, y);
  } else {
    const wide = { oval: 0.36, round: 0.52, lance: 0.13, leaflet: 0.17 }[shape] ?? 0.3,
      high = shape === 'round' ? 0.62 : 0.5;
    g.bezierCurveTo(wide * 1.25, 0.1, wide * 1.25, high + 0.2, 0, 1);
    g.bezierCurveTo(-wide * 1.25, high + 0.2, -wide * 1.25, 0.1, 0, 0);
  }
  g.closePath();
  g.fill();
}

/** Draws the spray of `leaf` in a square canvas context of `side` pixels. `room`: width of the spray over its length. */
export function paintSpray(g, side, leaf, room, seed = 1) {
  const kind = LEAVES[leaf];
  let state = seed >>> 0;
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296,
    about = spread => spread * (2 * rand() - 1),
    byte = v => Math.round(255 * Math.max(0, Math.min(1, v)));
  g.clearRect(0, 0, side, side);
  g.save();
  // Unit: the cell's length. The foot of the twig at the bottom, x stretched so that the spray fills its cell.
  g.translate(side / 2, side);
  g.scale(side / room, -side);
  const green = (tone, x, y) => `rgb(${byte(tone * (0.45 + 0.35 * x))},${byte(tone)},${byte(tone * (0.5 + 0.45 * y))})`,
    bark = tone => `rgb(${byte(0.42 * tone)},${byte(0.33 * tone)},${byte(0.25 * tone)})`,
    bend = y => 0.035 * Math.sin(5 * y + (seed % 7));
  const draws = [],
    wood = [];
  const leafAt = (x, y, turn, over) => {
    const size = kind.size * (0.78 + 0.44 * rand()),
      lean = [about(0.75), about(0.75)],
      tone = 0.4 + 0.16 * over + 0.16 * rand();
    draws.push({ x, y, turn, size, lean, tone, over: over + 0.7 * rand() });
  };
  const edge = 0.5 * room - 0.02;
  if (kind.shape === 'pad') {
    const wide = edge + 0.01;
    for (let k = 14; k > 0; k--) {
      // Rounded towards its rim, which catches the light.
      const s = k / 14;
      g.fillStyle = green(0.5 + 0.16 * s ** 4, 0, 0.2 - 0.5 * s ** 3);
      g.beginPath();
      g.ellipse(0, 0.5, wide * s, 0.49 * s, 0, 0, 2 * Math.PI);
      g.fill();
    }
    for (let k = 0; k < 34; k++) {
      const a = 2.39996 * k,
        r = 0.9 * Math.sqrt((k + 0.5) / 34);
      g.fillStyle = green(k % 2 ? 0.92 : 0.3, 0, 0);
      g.beginPath();
      g.ellipse(wide * r * Math.cos(a), 0.5 + 0.48 * r * Math.sin(a), 0.011, 0.011, 0, 0, 2 * Math.PI);
      g.fill();
    }
    g.restore();
    return;
  }
  if (kind.shape === 'frond') {
    for (let k = 0; k < 64; k++) {
      const y = 0.02 + (0.84 * k) / 64,
        hand = k % 2 ? 1 : -1,
        way = hand * (0.86 + about(0.12)),
        // Leaflets split apart in bunches, and shorten towards the tip.
        bunch = 0.72 + 0.28 * Math.abs(Math.sin(0.55 * (k >> 1) + hand)),
        reach = (edge / Math.sin(Math.abs(way))) * bunch * (0.9 + 0.1 * rand()) * (1 - 0.34 * y);
      g.strokeStyle = green(0.42 + 0.2 * rand(), hand * 0.5 + about(0.3), about(0.5));
      g.lineWidth = 0.011;
      g.beginPath();
      g.moveTo(0, y);
      g.quadraticCurveTo(0.6 * Math.sin(way) * reach, y + 0.3 * reach * Math.cos(way), Math.sin(way) * reach, Math.min(0.99, y + reach * Math.cos(way)));
      g.stroke();
    }
    g.strokeStyle = green(0.62, 0, 0.3);
    g.lineWidth = 0.018;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, 0.92);
    g.stroke();
    g.restore();
    return;
  }
  const strand = (x, y, way, reach, main) => {
    const count = Math.max(2, Math.round(reach / kind.step));
    wood.push([x, y, x + Math.sin(way) * reach, y + Math.cos(way) * reach, main ? 0.007 : 0.0038]);
    for (let k = 1; k <= count; k++) {
      const t = k / count;
      if (t < kind.tuft * (0.7 + 0.5 * rand())) continue;
      const px = x + Math.sin(way) * reach * t,
        py = y + Math.cos(way) * reach * t,
        hand = k % 2 ? 1 : -1;
      if (kind.shape === 'needle') {
        for (let n = 0; n < 9; n++) leafAt(px, py, way + about(1) * (0.6 + 0.75 * t), t);
      } else leafAt(px, py, way + (k === count ? about(0.2) : hand * (kind.open + about(0.3))), t);
    }
  };
  // The twig stops where its last leaves reach the top of the cell.
  const stop = Math.min(0.84, 0.97 - kind.size),
    part = stop / 10;
  for (let i = 0; i < 10; i++) wood.push([bend(i * part), i * part, bend((i + 1) * part), (i + 1) * part, 0.013 * (1 - i / 13)]);
  for (let j = 0; j <= kind.sides; j++) {
    if (j < kind.sides && rand() < 0.1) continue;
    const along = j / kind.sides,
      foot = 0.05 + (stop - 0.05) * along,
      hand = j % 2 ? 1 : -1,
      last = j === kind.sides,
      way = last ? about(0.25) : hand * kind.way * (1.1 - 0.35 * along + about(0.3)),
      want = (last ? 0.62 : Math.sin(Math.PI * (0.2 + 0.58 * along))) * kind.reach * (0.9 + (1 - (kind.even ?? 0)) * 0.8 * (rand() - 0.5)),
      reach = Math.min(want, Math.max(0.04, (edge - 0.7 * kind.size * Math.min(1, kind.open)) / Math.max(0.15, Math.abs(Math.sin(way)))));
    strand(bend(foot), foot, way, reach, false);
    // Most side twigs fork: the spray ends in tufts of its own, not in a comb.
    if (reach > 0.14 && rand() < 0.75 - (kind.even ?? 0)) {
      const t = 0.35 + 0.25 * rand(),
        fork = way + (rand() < 0.5 ? -1 : 1) * (0.5 + 0.3 * rand()),
        x = bend(foot) + Math.sin(way) * reach * t,
        room2 = (edge - 0.6 * kind.size - Math.abs(x)) / Math.max(0.15, Math.abs(Math.sin(fork)));
      if (room2 > 0.06) strand(x, foot + Math.cos(way) * reach * t, fork, Math.min(room2, 0.55 * reach), false);
    }
  }
  g.lineCap = 'round';
  const wooden = (list, tone) => {
    for (const [ax, ay, bx, by, thick] of list) {
      g.strokeStyle = bark(tone);
      g.lineWidth = thick;
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(bx, by);
      g.stroke();
    }
  };
  wooden(wood, 0.8);
  for (const { x, y, turn, size, lean, tone } of draws.sort((a, b) => a.over - b.over)) {
    // The whole leaf stays in the cell.
    const tipX = x + Math.sin(turn) * size,
      tipY = y + Math.cos(turn) * size,
      dx = Math.max(-edge, Math.min(edge, tipX)) - tipX,
      dy = Math.max(0.012, Math.min(0.988, tipY)) - tipY;
    g.save();
    g.translate(x + dx, y + dy);
    g.rotate(-turn);
    if (kind.shape === 'needle' || kind.shape === 'cord') {
      g.strokeStyle = green(tone, lean[0], lean[1]);
      g.lineWidth = kind.shape === 'cord' ? 0.014 : 0.0046;
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(0.08 * size * lean[0], 0.5 * size, 0, size);
      g.stroke();
    } else if (kind.shape === 'pinnate') {
      g.strokeStyle = green(0.75 * tone, 0, 0);
      g.lineWidth = 0.004;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, 0.8 * size);
      g.stroke();
      for (let k = 0; k < 9; k++) {
        const s = k === 8 ? 0 : k % 2 ? 1 : -1,
          t = k === 8 ? 0.72 : 0.2 + 0.155 * (k >> 1);
        g.save();
        g.translate(0, t * size);
        g.rotate(-s * 0.95);
        g.scale(0.34 * size, 0.34 * size);
        g.fillStyle = green(tone * (0.88 + 0.24 * rand()), lean[0] + 0.25 * s, lean[1]);
        outline(g, 'leaflet');
        g.restore();
      }
    } else {
      g.scale(size, size);
      // Some leaves of the olive and of the willow show their pale side.
      const pale = (kind.shape === 'lance' && rand() < 0.3 ? 1.35 : 1) * tone;
      g.fillStyle = green(pale, lean[0], lean[1]);
      outline(g, kind.shape);
      if (kind.shape !== 'lance') {
        // The midrib: one side of the leaf catches the light.
        g.globalAlpha = 0.5;
        g.fillStyle = green(pale * 0.82, Math.max(-1, lean[0] - 0.4), lean[1]);
        g.beginPath();
        g.moveTo(0, 0.04);
        g.lineTo(0, 0.96);
        g.quadraticCurveTo(-0.3, 0.6, 0, 0.04);
        g.fill();
        g.globalAlpha = 1;
      }
    }
    g.restore();
  }
  g.restore();
}
