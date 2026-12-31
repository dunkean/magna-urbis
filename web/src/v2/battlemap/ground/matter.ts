/**
 * The ground of a battle at the scale of a figure. The map is painted to be read from afar; at a hundred pixels a square its
 * grass and earth are bare gradients. This lays blades, clods and pebbles over them in the picture's own colours and light:
 * a brightness, never a new colour, so that shadows, seasons and styles stay as they were. Only the exported file is touched.
 */
import { battleRandom } from './random';
import { trace } from './shapes';
import type { BattleScene } from './scene';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
function scratch(width: number, height: number): Ctx {
  if (typeof document === 'undefined') return new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  return canvas.getContext('2d', { willReadFrequently: true })!;
}
/** Pixels of a tile's side, for `TILE_METRES` of ground. */
const TILE = 1024,
  TILE_METRES = 11;

type Mark = readonly [number, number, number, () => void];
/** A tile of matter in greys around the middle one, seamless: every mark is drawn again across the edges. */
function* tile(seed: number, marks: (ctx: Ctx, random: () => number) => Generator<Mark>): Generator<void, Uint8ClampedArray> {
  const ctx = scratch(TILE, TILE),
    canvas = ctx.canvas;
  ctx.fillStyle = 'rgb(128 128 128)';
  ctx.fillRect(0, 0, TILE, TILE);
  let count = 0;
  for (const [x, y, reach, draw] of marks(ctx, battleRandom(seed))) {
    if (count++ % 64 === 0) yield;
    for (const dx of [-TILE, 0, TILE])
      for (const dy of [-TILE, 0, TILE]) {
        if (x + dx < -reach || y + dy < -reach || x + dx > TILE + reach || y + dy > TILE + reach) continue;
        ctx.setTransform(1, 0, 0, 1, x + dx, y + dy);
        draw();
      }
  }
  const { data } = ctx.getImageData(0, 0, TILE, TILE);
  canvas.width = canvas.height = 0;
  return data;
}
const grey = (value: number, alpha: number): string => `rgb(${value} ${value} ${value} / ${alpha})`;

const grass = () =>
  tile(11, function* (ctx, random): Generator<Mark> {
    for (let i = 0; i < 260; i++) {
      const r = 30 + random() * 90,
        light = random() < 0.5;
      yield [random() * TILE, random() * TILE, r, () => blot(ctx, r, light ? 165 : 88, 0.16)];
    }
    // Tufts: a fan of blades, dark at the foot and lit at the tip.
    for (let i = 0; i < 5200; i++) {
      const size = 5 + random() ** 2 * 15,
        lean = random() * Math.PI * 2,
        blades = Array.from({ length: 3 + Math.floor(random() * 4) }, () => [lean + (random() - 0.5) * 1.5, size * (0.6 + random() * 0.6), random()] as const);
      yield [
        random() * TILE,
        random() * TILE,
        30,
        () => {
          for (const [angle, length, tone] of blades) {
            const x = Math.cos(angle) * length,
              y = Math.sin(angle) * length;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.quadraticCurveTo(x * 0.5 - y * 0.18, y * 0.5 + x * 0.18, x, y);
            ctx.lineWidth = 1.1 + tone;
            ctx.strokeStyle = tone > 0.45 ? grey(205, 0.34) : grey(48, 0.32);
            ctx.stroke();
          }
        },
      ];
    }
  });

const earth = () =>
  tile(23, function* (ctx, random): Generator<Mark> {
    for (let i = 0; i < 300; i++) {
      const r = 14 + random() * 70,
        light = random() < 0.5;
      yield [random() * TILE, random() * TILE, r, () => blot(ctx, r, light ? 170 : 84, 0.13)];
    }
    for (let i = 0; i < 9000; i++) {
      const r = 0.6 + random() * 1.3,
        tone = random() < 0.5 ? 60 : 200;
      yield [
        random() * TILE,
        random() * TILE,
        3,
        () => {
          ctx.fillStyle = grey(tone, 0.3);
          ctx.fillRect(-r, -r, 2 * r, 2 * r);
        },
      ];
    }
    // Pebbles: a shade under, a body, a light on the side of the sun.
    for (let i = 0; i < 1900; i++) {
      const r = 1.2 + random() ** 4 * 5,
        turn = random() * Math.PI,
        flat = 0.6 + random() * 0.35,
        tone = 118 + random() * 60;
      yield [
        random() * TILE,
        random() * TILE,
        r * 2,
        () => {
          const oval = (x: number, y: number, k: number, fill: string): void => {
            ctx.beginPath();
            ctx.ellipse(x, y, r * k, r * flat * k, turn, 0, Math.PI * 2);
            ctx.fillStyle = fill;
            ctx.fill();
          };
          oval(r * 0.25, -r * 0.2, 1.05, grey(40, 0.3));
          oval(0, 0, 1, grey(tone, 0.7));
        },
      ];
    }
  });
function blot(ctx: Ctx, r: number, tone: number, alpha: number): void {
  const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  fill.addColorStop(0, grey(tone, alpha));
  fill.addColorStop(1, grey(tone, 0));
  ctx.fillStyle = fill;
  ctx.fillRect(-r, -r, 2 * r, 2 * r);
}

let tiles: { grass: Uint8ClampedArray; earth: Uint8ClampedArray } | undefined;
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** A tile read between its pixels: the picture may be finer or coarser than it. */
function sample(data: Uint8ClampedArray, x: number, y: number): number {
  const fx = Math.floor(x),
    fy = Math.floor(y),
    tx = x - fx,
    ty = y - fy,
    x0 = fx & (TILE - 1),
    x1 = (fx + 1) & (TILE - 1),
    y0 = (fy & (TILE - 1)) * TILE,
    y1 = ((fy + 1) & (TILE - 1)) * TILE;
  return (data[4 * (y0 + x0)] * (1 - tx) + data[4 * (y0 + x1)] * tx) * (1 - ty) + (data[4 * (y1 + x0)] * (1 - tx) + data[4 * (y1 + x1)] * tx) * ty;
}

/** Roofs, water and crowns keep the map's own drawing: opaque where the ground must not be touched. */
function* keptMask(scene: BattleScene, width: number, height: number): Generator<void, Uint8ClampedArray> {
  const ctx = scratch(width, height),
    canvas = ctx.canvas,
    scale = width / scene.rect.width;
  ctx.setTransform(scale, 0, 0, scale, -scene.rect.x * scale, -scene.rect.y * scale);
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const { rings } of scene.houses) {
    yield;
    trace(ctx, rings);
    ctx.fill('evenodd');
    // The eaves overhang the walls.
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
  for (const water of scene.waters) {
    yield;
    trace(ctx, water);
    ctx.fill('evenodd');
  }
  for (const [x0, y0, x1, y1, w0, w1] of scene.rivers) {
    yield;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineWidth = (w0 + w1) / 2;
    ctx.stroke();
  }
  for (const [x, y, r] of [...scene.crowns, ...scene.orchard]) {
    yield;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const { data } = ctx.getImageData(0, 0, width, height);
  canvas.width = canvas.height = 0;
  return data;
}

export function* paintGround(ctx: Ctx, scene: BattleScene): Generator<void> {
  tiles ??= { grass: yield* grass(), earth: yield* earth() };
  const { width, height } = ctx.canvas,
    kept = yield* keptMask(scene, width, height);
  yield;
  const image = ctx.getImageData(0, 0, width, height),
    { data } = image,
    step = (scene.rect.width / width) * (TILE / TILE_METRES),
    x0 = scene.rect.x * (TILE / TILE_METRES),
    y0 = scene.rect.y * (TILE / TILE_METRES);
  for (let y = 0, i = 0; y < height; y++) {
    yield;
    const v = y0 + y * step;
    for (let x = 0; x < width; x++, i += 4) {
      const free = 1 - kept[i + 3] / 255;
      if (!free) continue;
      const u = x0 + x * step,
        r = data[i],
        g = data[i + 1],
        b = data[i + 2];
      // Water the plan does not know of.
      if (b > r * 1.15 && b > g * 0.98) continue;
      const sum = r + g + b + 24,
        green = smooth(-0.004, 0.05, (g - r) / sum),
        // The same tile turned and enlarged hides the repeat.
        blades = green > 0 ? sample(tiles.grass, u, v) + 0.6 * sample(tiles.grass, 0.61 * v + 337, -0.61 * u + 91) - 204.8 : 0,
        clods = green < 1 ? sample(tiles.earth, u, v) + 0.35 * sample(tiles.earth, -0.83 * v + 71, 0.83 * u + 503) - 172.8 : 0,
        light = 1 + free * (blades * green * 0.0052 + clods * (1 - green) * 0.0046);
      data[i] = r * light;
      data[i + 1] = g * light;
      data[i + 2] = b * light;
    }
  }
  yield;
  ctx.putImageData(image, 0, 0);
}
