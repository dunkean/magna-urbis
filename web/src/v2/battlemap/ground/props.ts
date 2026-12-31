/**
 * What people leave outdoors: barrels at an inn, logs against a house, carts at a warehouse, stalls on a market. They stand
 * against the walls and never on a way, a door, a tree or the water. Placed by the map's own points, so two battles framed
 * side by side agree. Pure, except the drawing.
 */
import { textHash, type Domain } from '../scene';
import { battleRandom } from './random';
import { insideRing, ringDistance, trace, segmentDistance } from './shapes';
import type { BattleScene, House } from './scene';

export type PropKind = 'barrel' | 'crate' | 'logs' | 'cart' | 'bench' | 'trough' | 'hay' | 'sacks' | 'stall' | 'bush' | 'stone';
export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  /** Direction of its long side. */
  turn: number;
  /** Half length and half depth, m. */
  size: readonly [number, number];
  tone: number;
}
const SIZES: Record<PropKind, readonly [number, number]> = { barrel: [0.34, 0.34], crate: [0.42, 0.38], logs: [1.15, 0.42], cart: [1.35, 0.7], bench: [0.85, 0.2], trough: [0.9, 0.32], hay: [0.85, 0.7], sacks: [0.55, 0.42], stall: [1.5, 1], bush: [0.6, 0.5], stone: [0.32, 0.26] };
/** Goods by what the house is for: the first pattern found in its role and use. */
const GOODS: readonly (readonly [RegExp, readonly PropKind[]])[] = [
  [/inn|tavern|brew|pub/, ['barrel', 'barrel', 'bench', 'cart', 'barrel']],
  [/ware|store|port|merch|depot|granary/, ['crate', 'crate', 'barrel', 'cart', 'sacks']],
  [/mill|bak/, ['sacks', 'sacks', 'cart', 'crate']],
  [/smith|craft|work|industr|forge|tann/, ['logs', 'crate', 'barrel', 'trough']],
  [/farm|barn|byre|stable|rural/, ['hay', 'trough', 'cart', 'logs', 'hay']],
  [/church|temple|chapel|cult|relig|civic|palace|manor/, ['bench', 'bush', 'bush', 'stone']],
];
const HOME: readonly PropKind[] = ['logs', 'barrel', 'bench', 'crate', 'bush', 'bush', 'stone'];
const goodsOf = (house: House): readonly PropKind[] => GOODS.find(([pattern]) => pattern.test(`${house.role} ${house.use}`.toLowerCase()))?.[1] ?? HOME;

/** Whether a prop leaves the ways, the walls and the water alone. */
function fits(scene: BattleScene, prop: Prop, placed: readonly Prop[]): boolean {
  const { x, y, size } = prop,
    reach = Math.hypot(size[0], size[1]) * 0.8,
    [c, s] = [Math.cos(prop.turn), Math.sin(prop.turn)];
  const { rect } = scene;
  if (x < rect.x - 2 || y < rect.y - 2 || x > rect.x + rect.width + 2 || y > rect.y + rect.height + 2) return false;
  // Its corners and its middle stay clear of every wall.
  const corners = [
    [0, 0],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ].map(([a, b]) => [x + a * size[0] * c - b * size[1] * s, y + a * size[0] * s + b * size[1] * c]);
  if (scene.houses.some(house => corners.some(([px, py]) => ringDistance(house.rings[0], px, py) < 0.2))) return false;
  if (scene.doors.some(({ a, b, width }) => Math.hypot((a.x + b.x) / 2 - x, (a.y + b.y) / 2 - y) < width / 2 + 0.9 + reach) || scene.lights.some(lamp => Math.hypot(lamp.x - x, lamp.y - y) < 0.3 + reach)) return false;
  const along = ({ points, closed }: { points: readonly { x: number; y: number }[]; closed?: boolean }, room: number): boolean => points.some((p, i) => (i || closed) && segmentDistance(x, y, points.at(i - 1)!.x, points.at(i - 1)!.y, p.x, p.y) < room);
  if (prop.kind !== 'stall' && scene.ways.some(way => along({ points: way.path }, way.half + size[1] * 0.4))) return false;
  if (scene.fences.some(fence => along(fence, size[1] + 0.2))) return false;
  if (scene.waters.some(water => ringDistance(water[0], x, y) < reach) || scene.rivers.some(([ax, ay, bx, by, w]) => segmentDistance(x, y, ax, ay, bx, by) < w / 2 + reach)) return false;
  if (scene.fixtures.some(ring => ringDistance(ring, x, y) < reach + 0.3)) return false;
  const underTree = ([cx, cy, r]: readonly number[]) => Math.hypot(cx - x, cy - y) < r * 0.7 + reach;
  if (scene.crowns.some(underTree) || scene.orchard.some(underTree)) return false;
  return placed.every(other => Math.hypot(other.x - x, other.y - y) > reach + Math.hypot(...other.size) * 0.8);
}

export function placeProps(scene: BattleScene): Prop[] {
  const steps = placePropsSteps(scene);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

export function* placePropsSteps(scene: BattleScene): Generator<void, Prop[]> {
  const placed: Prop[] = [];
  const put = (kind: PropKind, x: number, y: number, turn: number, random: () => number): boolean => {
    const k = 0.9 + random() * 0.25,
      prop: Prop = { kind, x, y, turn, size: [SIZES[kind][0] * k, SIZES[kind][1] * k], tone: random() };
    if (!fits(scene, prop, placed)) return false;
    placed.push(prop);
    return true;
  };
  // The markets first: rows of stalls, goods between them.
  for (const [ring] of scene.markets) {
    const random = battleRandom(textHash(`${ring[0].toFixed(1)},${ring[1].toFixed(1)}`));
    let [x0, y0, x1, y1, turn, longest] = [Infinity, Infinity, -Infinity, -Infinity, 0, 0];
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length,
        length = Math.hypot(ring[j] - ring[i], ring[j + 1] - ring[i + 1]);
      if (length > longest) [longest, turn] = [length, Math.atan2(ring[j + 1] - ring[i + 1], ring[j] - ring[i])];
      [x0, y0, x1, y1] = [Math.min(x0, ring[i]), Math.min(y0, ring[i + 1]), Math.max(x1, ring[i]), Math.max(y1, ring[i + 1])];
    }
    const [cx, cy, c, s] = [(x0 + x1) / 2, (y0 + y1) / 2, Math.cos(turn), Math.sin(turn)],
      reach = Math.hypot(x1 - x0, y1 - y0) / 2;
    for (let v = -reach; v <= reach; v += 6.5)
      for (let u = -reach; u <= reach; u += 5) {
        yield;
        const [lost, du, dv] = [random(), random() - 0.5, random() - 0.5],
          x = cx + (u + du) * c - (v + dv) * s,
          y = cy + (u + du) * s + (v + dv) * c;
        if (lost < 0.4 || -ringDistance(ring, x, y) < 2) continue;
        if (put('stall', x, y, turn + du * 0.16, random) && random() < 0.6) put(random() < 0.5 ? 'crate' : 'sacks', x + 2.1 * c, y + 2.1 * s, turn + random(), random);
      }
  }
  for (const house of scene.houses) {
    const ring = house.rings[0],
      random = battleRandom(textHash(house.id)),
      goods = goodsOf(house);
    for (let i = 0; i < ring.length; i += 2) {
      yield;
      const j = (i + 2) % ring.length,
        [ax, ay] = [ring[i], ring[i + 1]],
        [dx, dy] = [ring[j] - ax, ring[j + 1] - ay],
        length = Math.hypot(dx, dy);
      if (length < 2.4) continue;
      const tries = Math.min(3, Math.ceil(length / 5));
      for (let n = 0; n < tries; n++) {
        const [chance, at, pick, slack] = [random(), 0.12 + random() * 0.76, random(), random()];
        if (chance > 0.55) continue;
        const kind = goods[Math.floor(pick * goods.length)],
          turn = Math.atan2(dy, dx) + (kind === 'cart' ? 0.25 : 0.07) * (slack - 0.5) * 2;
        // Outside: the side of the wall that is not the house.
        for (const side of [1, -1]) {
          const out = SIZES[kind][1] * 1.15 + 0.38 + slack * 0.15,
            [nx, ny] = [(-dy / length) * side, (dx / length) * side],
            x = ax + dx * at + nx * out,
            y = ay + dy * at + ny * out;
          if (insideRing(ring, x, y) || !put(kind, x, y, turn, random)) continue;
          // Small goods come by two or three.
          if (kind === 'barrel' || kind === 'crate') for (const step of [0.85, 1.65]) if (random() < 0.6) put(random() < 0.75 ? kind : 'sacks', x + (dx / length) * step, y + (dy / length) * step, turn + random(), random);
          break;
        }
      }
    }
  }
  return placed;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const shade = ([r, g, b]: readonly number[], k: number): string => `rgb(${Math.round(r * k)} ${Math.round(g * k)} ${Math.round(b * k)})`;
const WOOD = [134, 98, 62],
  DARK = [92, 66, 44],
  CLOTHS = [
    [166, 62, 48],
    [62, 96, 128],
    [188, 152, 78],
    [94, 118, 74],
    [206, 194, 168],
  ];

/** Draws the props in map metres, each with a shadow on the side the houses throw theirs. */
export function* paintProps(ctx: Ctx, props: readonly Prop[], shadow: readonly [number, number]): Generator<void> {
  for (const prop of props) {
    yield;
    const [w, d] = prop.size,
      [c, s] = [Math.cos(prop.turn), Math.sin(prop.turn)],
      high = { stall: 1.1, cart: 0.5, hay: 0.55, stone: 0.18, bench: 0.25, bush: 0.45 }[prop.kind as string] ?? 0.4,
      round = prop.kind === 'barrel' || prop.kind === 'hay' || prop.kind === 'bush' || prop.kind === 'stone';
    ctx.save();
    ctx.translate(prop.x, prop.y);
    // The shadow is thrown in the map's direction, whatever the prop's own turn.
    ctx.save();
    ctx.translate(shadow[0] * high, shadow[1] * high);
    ctx.rotate(prop.turn);
    ctx.fillStyle = 'rgb(20 24 14 / 0.36)';
    ctx.filter = 'blur(2px)';
    ctx.beginPath();
    if (round) ctx.ellipse(0, 0, w * 1.05, d * 1.05, 0, 0, Math.PI * 2);
    else ctx.rect(-w * 1.02, -d * 1.02, 2.04 * w, 2.04 * d);
    ctx.fill();
    ctx.restore();
    ctx.rotate(prop.turn);
    // Where the light comes from, in the prop's own axes.
    const light: [number, number] = [-(shadow[0] * c + shadow[1] * s), -(-shadow[0] * s + shadow[1] * c)];
    DRAW[prop.kind](ctx, w, d, prop.tone, light);
    ctx.restore();
  }
}
const box = (ctx: Ctx, x: number, y: number, w: number, h: number, fill: string, edge = 'rgb(38 26 16 / 0.65)'): void => {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = edge;
  ctx.lineWidth = 0.025;
  ctx.strokeRect(x, y, w, h);
};
const disc = (ctx: Ctx, x: number, y: number, r: number, fill: string | CanvasGradient, edge = 'rgb(38 26 16 / 0.65)', flat = r): void => {
  ctx.beginPath();
  ctx.ellipse(x, y, r, flat, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 0.025;
  ctx.stroke();
};
/** Boards side by side, each of its own tone. */
function boards(ctx: Ctx, w: number, d: number, colour: readonly number[], tone: number, count: number): void {
  for (let i = 0; i < count; i++) box(ctx, -w, -d + (2 * d * i) / count, 2 * w, (2 * d) / count, shade(colour, 0.86 + 0.28 * ((tone * 7.3 + i * 0.37) % 1)), 'rgb(38 26 16 / 0.4)');
  ctx.strokeStyle = 'rgb(38 26 16 / 0.7)';
  ctx.lineWidth = 0.03;
  ctx.strokeRect(-w, -d, 2 * w, 2 * d);
}
/** A lump lit on one side. */
function lump(ctx: Ctx, x: number, y: number, r: number, colour: readonly number[], light: readonly [number, number]): void {
  const k = 0.4 / (Math.hypot(...light) || 1),
    fill = ctx.createRadialGradient(x + light[0] * k * r, y + light[1] * k * r, r * 0.1, x, y, r);
  fill.addColorStop(0, shade(colour, 1.25));
  fill.addColorStop(0.6, shade(colour, 0.95));
  fill.addColorStop(1, shade(colour, 0.6));
  disc(ctx, x, y, r, fill, 'rgb(20 18 10 / 0.35)');
}
const DRAW: Record<PropKind, (ctx: Ctx, w: number, d: number, tone: number, light: [number, number]) => void> = {
  barrel(ctx, w, _d, tone, light) {
    lump(ctx, 0, 0, w, WOOD, light);
    disc(ctx, 0, 0, w * 0.78, shade(WOOD, 0.95 + tone * 0.2), 'rgb(48 44 42 / 0.9)');
    ctx.beginPath();
    for (const y of [-0.4, -0.05, 0.3]) (ctx.moveTo(-w * 0.62, y * w), ctx.lineTo(w * 0.62, y * w));
    ctx.strokeStyle = 'rgb(50 34 20 / 0.55)';
    ctx.stroke();
  },
  crate(ctx, w, d, tone) {
    boards(ctx, w, d, WOOD, tone, 4);
    box(ctx, -w, -d, w * 0.26, 2 * d, shade(DARK, 1.15));
    box(ctx, w * 0.74, -d, w * 0.26, 2 * d, shade(DARK, 1.15));
  },
  logs(ctx, w, d, tone, light) {
    const count = 5;
    for (let i = 0; i < count; i++) {
      const y = -d + (2 * d * (i + 0.5)) / count,
        r = d / count,
        shift = ((tone * 11 + i * 0.61) % 1) * 0.16 - 0.08,
        fill = ctx.createLinearGradient(0, y - r, 0, y + r),
        bright = light[1] < 0;
      fill.addColorStop(0, shade(DARK, bright ? 1.5 : 0.7));
      fill.addColorStop(1, shade(DARK, bright ? 0.7 : 1.5));
      ctx.fillStyle = fill;
      ctx.fillRect(-w + shift, y - r, 2 * w - 0.16, 2 * r);
      disc(ctx, w + shift - 0.16, y, r * 0.55, shade([196, 158, 108], 1), 'rgb(60 40 24 / 0.6)', r * 0.9);
    }
  },
  cart(ctx, w, d, tone) {
    for (const y of [-d - 0.06, d - 0.1]) box(ctx, -w * 0.2, y, 0.95, 0.16, shade(DARK, 0.75));
    box(ctx, w * 0.62, -d * 0.62, w * 0.75, 0.08, shade(DARK, 1.1));
    box(ctx, w * 0.62, d * 0.5, w * 0.75, 0.08, shade(DARK, 1.1));
    ctx.save();
    ctx.translate(-w * 0.12, 0);
    boards(ctx, w * 0.78, d * 0.86, WOOD, tone, 6);
    if (tone > 0.5) for (let i = 0; i < 26; i++) box(ctx, -w * 0.6 + ((tone * 91 + i * 0.618) % 1) * w * 1.1, -d * 0.7 + ((tone * 37 + i * 0.414) % 1) * d * 1.3, 0.3, 0.05, shade([206, 172, 92], 0.8 + (i % 5) * 0.09), 'rgb(90 66 24 / 0.3)');
    ctx.restore();
  },
  bench(ctx, w, d, tone) {
    boards(ctx, w, d, WOOD, tone, 2);
  },
  trough(ctx, w, d) {
    box(ctx, -w, -d, 2 * w, 2 * d, shade([140, 134, 122], 1));
    box(ctx, -w + 0.1, -d + 0.1, 2 * w - 0.2, 2 * d - 0.2, shade([74, 102, 108], 1));
    box(ctx, -w + 0.2, -d + 0.16, w * 0.7, 0.05, 'rgb(210 226 226 / 0.45)', 'transparent');
  },
  hay(ctx, w, d, tone, light) {
    lump(ctx, 0, 0, Math.min(w, d) * 1.1, [190, 156, 82], light);
    for (let i = 0; i < 60; i++) {
      const angle = i * 2.399 + tone * 6,
        r = d * Math.sqrt(i / 60);
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * r, Math.sin(angle) * r);
      ctx.lineTo(Math.cos(angle + 0.3) * (r + 0.2), Math.sin(angle + 0.3) * (r + 0.2));
      ctx.strokeStyle = i % 2 ? 'rgb(232 204 128 / 0.7)' : 'rgb(110 82 34 / 0.55)';
      ctx.lineWidth = 0.03;
      ctx.stroke();
    }
  },
  sacks(ctx, w, d, tone, light) {
    const colour = [176, 154, 116];
    lump(ctx, -w * 0.45, -d * 0.2, d * 0.72, colour, light);
    lump(
      ctx,
      w * 0.4,
      d * 0.1,
      d * 0.76,
      colour.map(v => v * (0.86 + tone * 0.2)),
      light,
    );
    if (tone > 0.35) lump(ctx, -w * 0.05, d * 0.35, d * 0.62, colour, light);
  },
  stall(ctx, w, d, tone, light) {
    const cloth = CLOTHS[Math.floor(tone * CLOTHS.length)],
      pale = [220, 210, 188],
      stripes = 8;
    // An awning in two slopes, the lit one brighter.
    for (const half of [-1, 1])
      for (let i = 0; i < stripes; i++) {
        ctx.fillStyle = shade(i % 2 ? pale : cloth, light[1] * half > 0 ? 1.06 : 0.78);
        ctx.fillRect(-w + (2 * w * i) / stripes, half < 0 ? -d : 0, (2 * w) / stripes + 0.005, d);
      }
    ctx.strokeStyle = 'rgb(40 26 18 / 0.55)';
    ctx.lineWidth = 0.03;
    ctx.strokeRect(-w, -d, 2 * w, 2 * d);
    ctx.beginPath();
    ctx.moveTo(-w, 0);
    ctx.lineTo(w, 0);
    ctx.stroke();
  },
  bush(ctx, w, _d, tone, light) {
    const colour = [74 + tone * 22, 98 + tone * 12, 44];
    for (let i = 0; i < 9; i++) {
      const angle = i * 2.399 + tone * 6,
        r = i ? w * 0.55 : 0;
      lump(ctx, Math.cos(angle) * r, Math.sin(angle) * r, w * (0.34 + ((tone * 13 + i * 0.37) % 1) * 0.2), colour, light);
    }
  },
  stone(ctx, w, d, tone, light) {
    lump(ctx, 0, 0, w, [142, 138, 128], light);
    lump(ctx, w * 0.9, d * 0.5, w * (0.35 + tone * 0.25), [128, 126, 118], light);
  },
};

/** The courses of tiles of a farm's roofs, which the map leaves in plain colours: rows along the ridge, whatever the slope. */
export function* paintCourses(ctx: Ctx, sheds: readonly Domain[]): Generator<void> {
  for (const rings of sheds) {
    const [ring] = rings,
      random = battleRandom(textHash(ring.map(v => v.toFixed(1)).join()));
    let [turn, longest] = [0, 0];
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length,
        length = Math.hypot(ring[j] - ring[i], ring[j + 1] - ring[i + 1]);
      if (length > longest) [longest, turn] = [length, Math.atan2(ring[j + 1] - ring[i + 1], ring[j] - ring[i])];
    }
    const [c, s] = [Math.cos(turn), Math.sin(turn)],
      us = ring.flatMap((v, i) => (i % 2 ? [] : [v * c + ring[i + 1] * s])),
      vs = ring.flatMap((v, i) => (i % 2 ? [] : [-v * s + ring[i + 1] * c])),
      [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
    ctx.save();
    trace(ctx, rings);
    ctx.clip('evenodd');
    ctx.rotate(turn);
    for (let v = v0; v < v1; v += 0.36) {
      yield;
      for (let u = u0 - random() * 0.4; u < u1;) {
        const width = 0.28 + random() * 0.3,
          tone = random();
        ctx.fillStyle = tone > 0.5 ? `rgb(255 226 200 / ${(tone - 0.5) * 0.24})` : `rgb(30 14 6 / ${(0.5 - tone) * 0.4})`;
        ctx.fillRect(u, v, width, 0.36);
        u += width;
      }
      ctx.fillStyle = 'rgb(28 12 6 / 0.26)';
      ctx.fillRect(u0, v, u1 - u0, 0.045);
    }
    ctx.restore();
  }
}

/** Leafy crowns over the map's own, which are facets or blurs at this scale: clumps from the outside in, lit on the side of
 * the sun, in the colour the map gives each tree, so that a season stays what it is. */
export function* paintCrowns(ctx: Ctx, scene: BattleScene, shadow: readonly [number, number]): Generator<void> {
  const at = 1 / (Math.hypot(...shadow) || 1),
    { a: scale, e: left, f: top } = ctx.getTransform(),
    crowns = [...scene.crowns.map(([x, y, r]) => [x, y, r, Math.abs(x * 7.3 + y * 3.1) % 1] as const), ...scene.orchard].sort((a, b) => a[2] - b[2]);
  if (!crowns.length) return;
  // The picture is read once: a read per crown froze the page for a wood.
  const { width, height } = ctx.canvas,
    { data } = ctx.getImageData(0, 0, width, height);
  function* colourOf(x: number, y: number, r: number): Generator<void, number[]> {
    const side = Math.max(1, Math.round(r * 0.8 * scale)),
      x0 = Math.round(x * scale + left - side / 2),
      y0 = Math.round(y * scale + top - side / 2),
      sum = [0, 0, 0];
    let seen = 0;
    // At very close zoom a crown can span many pictures. Intersect each row first,
    // preserving the original stride of seven over the uncropped square.
    const first = Math.max(0, -x0),
      end = Math.min(side, width - x0);
    for (let row = Math.max(0, -y0); row < Math.min(side, height - y0); row++) {
      if (row % 32 === 0) yield;
      const start = row * side + first;
      for (let column = first + ((7 - (start % 7)) % 7); column < end; column += 7) {
        const i = 4 * ((y0 + row) * width + x0 + column);
        if (!data[i + 3]) continue;
        for (let c = 0; c < 3; c++) sum[c] += data[i + c];
        seen++;
      }
    }
    if (!seen) return [84, 106, 46];
    // A crown drawn dark is lifted to the light of day.
    const lift = Math.max(1, 88 / (Math.max(...sum) / seen || 1));
    return sum.map(value => (value / seen) * lift);
  }
  for (const [x, y, radius, shape] of crowns) {
    yield;
    // Includes the furthest blade (1.47 radii), shadow and two pixels of antialiasing.
    const pad = radius * 1.6 * scale + 2;
    if (x * scale + left < -pad || y * scale + top < -pad || x * scale + left > width + pad || y * scale + top > height + pad) continue;
    const random = battleRandom(textHash(`${x.toFixed(1)},${y.toFixed(1)}`)),
      r = radius * 1.1,
      colour = yield* colourOf(x, y, radius),
      leaf = Math.min(0.5, radius * 0.15),
      count = Math.round(Math.min(4000, 7 * (radius / leaf) ** 2));
    ctx.beginPath();
    ctx.arc(x + shadow[0] * radius * 0.6, y + shadow[1] * radius * 0.6, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgb(18 28 12 / 0.28)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.9, 0, Math.PI * 2);
    ctx.fillStyle = shade(colour, 0.5);
    ctx.fill();
    for (let i = 0; i < count; i++) {
      if (i % 128 === 0) yield;
      const t = Math.max(0, Math.min(1, 1 - i / count + (random() - 0.5) * 0.3)),
        angle = i * 2.399 + shape * 6,
        // Three to five boughs give the crown its outline.
        lobe = 1 + 0.09 * Math.cos(angle * (3 + Math.floor(shape * 3)) + shape * 9),
        reach = r * Math.sqrt(t) * lobe * (0.9 + random() * 0.14),
        [dx, dy] = [Math.cos(angle) * reach, Math.sin(angle) * reach],
        lit = 0.5 - (0.5 * (dx * shadow[0] + dy * shadow[1]) * at) / r,
        size = leaf * (0.55 + random() * 0.6);
      ctx.beginPath();
      ctx.ellipse(x + dx, y + dy, size * 1.25, size * 0.8, random() * 3.14, 0, Math.PI * 2);
      ctx.fillStyle = shade(colour, 0.62 + 0.72 * lit + (random() - 0.5) * 0.3);
      ctx.fill();
    }
  }
}

/** A worn slab before each door, and the lamps of the scene. */
export function* paintDoorsteps(ctx: Ctx, { doors, lights, houses }: BattleScene, shadow: readonly [number, number]): Generator<void> {
  for (const { a, b, width } of doors) {
    yield;
    const [x, y] = [(a.x + b.x) / 2, (a.y + b.y) / 2],
      turn = Math.atan2(b.y - a.y, b.x - a.x),
      [nx, ny] = [-Math.sin(turn), Math.cos(turn)],
      // Outside is the side where no wing of the house stands.
      out = houses.some(house => insideRing(house.rings[0], x + nx * 0.5, y + ny * 0.5)) ? -1 : 1;
    ctx.save();
    ctx.translate(x + nx * out * 0.62, y + ny * out * 0.62);
    ctx.rotate(turn);
    ctx.fillStyle = 'rgb(20 18 12 / 0.3)';
    ctx.fillRect(-width / 2 - 0.12, -0.44, width + 0.3, 0.94);
    for (let i = 0, count = Math.max(2, Math.round(width / 0.6)); i < count; i++) box(ctx, -width / 2 - 0.1 + ((width + 0.2) * i) / count, -0.42, (width + 0.2) / count, 0.84, shade([156, 148, 132], 0.9 + 0.16 * ((i * 0.618 + Math.abs(x)) % 1)));
    ctx.restore();
  }
  for (const { x, y, kind } of lights) {
    yield;
    const r = kind === 'fire' ? 0.4 : 0.17,
      glow = ctx.createRadialGradient(x, y, 0, x, y, r * 5);
    glow.addColorStop(0, 'rgb(255 214 130 / 0.5)');
    glow.addColorStop(1, 'rgb(255 190 90 / 0)');
    disc(ctx, x + shadow[0] * 0.4, y + shadow[1] * 0.4, r, 'rgb(20 18 12 / 0.35)', 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(x - r * 5, y - r * 5, r * 10, r * 10);
    disc(ctx, x, y, r, 'rgb(44 38 32)');
    disc(ctx, x, y, r * 0.62, 'rgb(255 222 140)');
  }
}
