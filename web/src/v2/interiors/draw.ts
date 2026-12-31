/** A storey seen from above, in map metres: floors, walls, doors, windows, stairs and hearths. */
import { floorOf, type FloorLook } from './floors';
import { ROOM_LOOK } from './rooms';
import { OUTER_WALL, type InteriorPlan, type PlanDoor, type PlanRoom, type PlanStorey, type Point, type RoomUse } from './contract';
import { fittingLook, paintFurniture } from './furniture';
import { alongWall, insideRing, isArch, stretches, wallsOf, type Wall } from './walls';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const INK = '#342820';
const trace = (ctx: Ctx, ring: readonly Point[]): void => {
  ring.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
};
const middle = (ring: readonly Point[]): Point => ({ x: ring.reduce((s, p) => s + p.x, 0) / ring.length, y: ring.reduce((s, p) => s + p.y, 0) / ring.length });
/** The same number for the same place: a floor never changes from one picture to the next. */
const noise = (x: number, y: number): number => {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
/** The direction of the longest wall of a room. */
export function axisOf(ring: readonly Point[]): Point {
  let best = 0,
    axis = { x: 1, y: 0 };
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length],
      l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l > best) [best, axis] = [l, { x: (b.x - a.x) / l, y: (b.y - a.y) / l }];
  });
  return axis;
}

/** A floor drawn to be walked on (floors.ts). */
function paintFloor(ctx: Ctx, ring: readonly Point[], look: FloorLook): void {
  const u = axisOf(ring),
    s = ring.map(p => p.x * u.x + p.y * u.y),
    t = ring.map(p => p.y * u.x - p.x * u.y),
    [s0, s1, t0, t1] = [Math.min(...s), Math.max(...s), Math.min(...t), Math.max(...t)];
  ctx.save();
  ctx.beginPath();
  trace(ctx, ring);
  ctx.clip();
  ctx.transform(u.x, u.y, -u.y, u.x, 0, 0);
  const tile = (x: number, y: number, w: number, h: number, depth: number): void => {
    const n = noise(x + s0, y + t0);
    ctx.fillStyle = n > 0.5 ? `rgb(255 244 220 / ${(n - 0.5) * depth})` : `rgb(40 24 8 / ${(0.5 - n) * depth})`;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
  };
  ctx.lineWidth = 0.025;
  if (look === 'boards') {
    ctx.strokeStyle = 'rgb(60 36 14 / 0.42)';
    for (let y = t0, row = 0; y < t1; y += 0.24, row++) for (let x = s0 - 2.6 * noise(row, s0); x < s1; x += 2.6) tile(x, y, 2.6, 0.24, 0.34);
  } else if (look === 'stones') {
    ctx.strokeStyle = 'rgb(50 42 34 / 0.4)';
    for (let y = t0, row = 0; y < t1; y += 0.55, row++) for (let x = s0 - 0.75 * noise(row, t0); x < s1; x += 0.75) tile(x, y, 0.75, 0.55, 0.32);
  } else if (look === 'tiles') {
    ctx.strokeStyle = 'rgb(40 34 30 / 0.3)';
    for (let y = t0, row = 0; y < t1; y += 0.3, row++)
      for (let x = s0, col = 0; x < s1; x += 0.3, col++) {
        ctx.fillStyle = (row + col) % 2 ? 'rgb(255 248 232 / 0.2)' : 'rgb(24 18 14 / 0.16)';
        ctx.fillRect(x, y, 0.3, 0.3);
        ctx.strokeRect(x, y, 0.3, 0.3);
      }
  } else if (look === 'mats') {
    ctx.strokeStyle = 'rgb(44 50 34 / 0.75)';
    ctx.lineWidth = 0.05;
    // Two mats to a square, turned from one square to the next.
    for (let y = t0, row = 0; y < t1; y += 1.8, row++) for (let x = s0, col = 0; x < s1; x += 1.8, col++) for (const k of [0, 0.9]) (row + col) % 2 ? tile(x + k, y, 0.9, 1.8, 0.2) : tile(x, y + k, 1.8, 0.9, 0.2);
  } else if (look === 'plates') {
    ctx.strokeStyle = 'rgb(16 18 20 / 0.55)';
    for (let y = t0; y < t1; y += 1.2) for (let x = s0; x < s1; x += 1.2) tile(x, y, 1.2, 1.2, 0.24);
  } else if (look === 'woven') {
    ctx.strokeStyle = 'rgb(40 22 14 / 0.25)';
    for (let y = t0; y < t1; y += 0.35) tile(s0, y, s1 - s0, 0.35, 0.5);
  } else if (look === 'earth')
    for (let i = 0; i < (s1 - s0) * (t1 - t0) * 22; i++) {
      const [x, y] = [s0 + (s1 - s0) * noise(i, 1.7), t0 + (t1 - t0) * noise(i, 9.1)];
      ctx.fillStyle = noise(i, 4) > 0.45 ? 'rgb(90 62 24 / 0.3)' : 'rgb(236 210 140 / 0.45)';
      ctx.fillRect(x, y, 0.05 + 0.22 * noise(i, 2), 0.035);
    }
  ctx.restore();
}

// A repeating swatch bounds the cost of large or zoomed-out floor plans.
// Reuse the normal MU material painter, including the direction of the room.
const swatches = new Map<FloorLook, HTMLCanvasElement>();
function repeatFloor(ctx: Ctx, ring: Point[], look: FloorLook) {
  let canvas = swatches.get(look);
  if (!canvas) {
    const side = look === 'stones' ? 8.25 : look === 'boards' ? 7.8 : 7.2;
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.round(side * 40);
    const tile = canvas.getContext('2d');
    if (!tile) return;
    tile.scale(40, 40);
    paintFloor(
      tile,
      [
        { x: 0, y: 0 },
        { x: side, y: 0 },
        { x: side, y: side },
        { x: 0, y: side },
      ],
      look,
    );
    swatches.set(look, canvas);
  }
  const pattern = ctx.createPattern(canvas, 'repeat');
  if (!pattern) return;
  const u = axisOf(ring);
  pattern.setTransform({ a: u.x / 40, b: u.y / 40, c: -u.y / 40, d: u.x / 40 });
  ctx.fillStyle = pattern;
  ctx.fill();
}

const SLEEPING_ROOMS = new Set<RoomUse>(['chamber', 'dormitory', 'host', 'servants', 'cell']);

function doorLeaf(ctx: Ctx, storey: PlanStorey, door: PlanDoor, bedroomDoorSwing: boolean): void {
  if (isArch(door)) return;
  const { at, along, width, rooms } = door,
    first = storey.rooms[rooms[0]],
    bedroom = bedroomDoorSwing && rooms[1] !== null ? [first, storey.rooms[rooms[1]]].find(room => SLEEPING_ROOMS.has(room.kind)) : undefined,
    // Check near the boundary so the probe stays inside shallow rooms.
    probe = bedroom ? 0.1 : 0.45,
    turned = insideRing((bedroom ?? first).outline, { x: at.x - along.y * probe, y: at.y + along.x * probe }) ? 1 : -1,
    to = (s: number, t: number): Point => ({ x: at.x + along.x * s - along.y * turned * t, y: at.y + along.y * s + along.x * turned * t }),
    from = rooms[1] === null ? (storey.wall ?? OUTER_WALL) : 0,
    hinge = to(-width / 2, from),
    open = to(-width / 2, from + width);
  ctx.beginPath();
  for (let k = 0; k <= 8; k++) {
    const p = to(-width / 2 + width * Math.sin((k * Math.PI) / 16), from + width * Math.cos((k * Math.PI) / 16));
    if (k) ctx.lineTo(p.x, p.y);
    else ctx.moveTo(p.x, p.y);
  }
  ctx.strokeStyle = 'rgb(110 80 50 / 0.55)';
  ctx.lineWidth = 0.03;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(hinge.x, hinge.y);
  ctx.lineTo(open.x, open.y);
  ctx.strokeStyle = door.front ? '#96401f' : '#6e482c';
  ctx.lineWidth = 0.09;
  ctx.stroke();
}

export interface StoreyLook {
  /** Floors to walk on, for a battlemap; flat colours otherwise. */
  floors?: boolean;
  repeatFloors?: boolean;
  /** Side (m) of the squares of the table. */
  squares?: number;
  /** Doors ajar; a virtual table draws its own. */
  leaves?: boolean;
  /** Swing doors between rooms into sleeping quarters. */
  bedroomDoorSwing?: boolean;
  /** The way up drawn on the stairs; an image model would paint it on the steps. */
  arrows?: boolean;
}
/** `ctx` counts in map metres. */
export function paintStorey(ctx: Ctx, plan: InteriorPlan, index: number, { floors = false, repeatFloors = false, squares, leaves = true, arrows = true, bedroomDoorSwing = false }: StoreyLook = {}): void {
  const storey = plan.storeys[index],
    walls = wallsOf(storey),
    house = (): void => {
      ctx.beginPath();
      for (const room of storey.rooms) trace(ctx, room.outline);
    };
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  const look = fittingLook(plan);
  paintFurniture(ctx, look, storey.grounds);
  for (const { kind, outline, floor: override } of storey.rooms) {
    const [flat] = ROOM_LOOK[kind],
      [real, floor] = floorOf(plan.culture, kind, override);
    ctx.beginPath();
    trace(ctx, outline);
    ctx.fillStyle = floors ? real : flat;
    ctx.fill();
    // The floors of two rooms meet under the wall.
    ctx.strokeStyle = storey.wall === 0 ? '#6c634a' : ctx.fillStyle;
    ctx.lineWidth = 0.04;
    ctx.stroke();
    if (floors && repeatFloors) repeatFloor(ctx, outline, floor);
    else if (floors) paintFloor(ctx, outline, floor);
  }
  if (squares) {
    ctx.save();
    house();
    ctx.clip();
    const all = storey.rooms.flatMap(room => room.outline),
      [x0, y0, x1, y1] = [Math.min(...all.map(p => p.x)), Math.min(...all.map(p => p.y)), Math.max(...all.map(p => p.x)), Math.max(...all.map(p => p.y))];
    ctx.beginPath();
    for (let x = x0 + squares; x < x1; x += squares) (ctx.moveTo(x, y0), ctx.lineTo(x, y1));
    for (let y = y0 + squares; y < y1; y += squares) (ctx.moveTo(x0, y), ctx.lineTo(x1, y));
    ctx.strokeStyle = 'rgb(70 50 26 / 0.22)';
    ctx.lineWidth = 0.03;
    ctx.stroke();
    ctx.restore();
  }
  paintFurniture(ctx, look, storey.furniture);
  const ground = index === (plan.ground ?? 0);
  for (const { outline } of storey.hearths) {
    const c = middle(outline);
    ctx.beginPath();
    trace(ctx, outline);
    ctx.fillStyle = '#785c4c';
    ctx.fill();
    ctx.beginPath();
    trace(
      ctx,
      outline.map(p => ({ x: c.x + (p.x - c.x) * 0.6, y: c.y + (p.y - c.y) * 0.6 })),
    );
    ctx.fillStyle = ground ? '#e07a30' : '#4e3c32';
    ctx.fill();
  }
  const shell = walls.filter(wall => wall.outer),
    /** Two partitions fill their corner; one that ends on an outer wall stops there. */
    reach = (wall: Wall, s: number): number => {
      if (wall.outer || (s > 0.01 && s < wall.length - 0.01)) return 0;
      const p = alongWall(wall, s);
      return shell.some(({ a, along, inward, length }) => {
        const at = (p.x - a.x) * along.x + (p.y - a.y) * along.y;
        return at > -0.05 && at < length + 0.05 && Math.abs((p.x - a.x) * inward.x + (p.y - a.y) * inward.y) < 0.05;
      })
        ? 0
        : wall.thick / 2;
    };
  ctx.strokeStyle = INK;
  for (const wall of walls) {
    const half = wall.thick / 2,
      side = wall.outer ? half : 0;
    ctx.lineWidth = half * 2;
    ctx.beginPath();
    for (const [from, to] of stretches(wall, opening => !!opening.door || !!opening.window)) {
      const a = alongWall(wall, from - reach(wall, from), side),
        b = alongWall(wall, to + reach(wall, to), side);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    for (const { from, to, window } of wall.openings) {
      const strip = (width: number, colour: string): void => {
        const a = alongWall(wall, from, side),
          b = alongWall(wall, to, side);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = colour;
        ctx.lineWidth = width;
        ctx.stroke();
      };
      if (!window) continue;
      strip(half * 2, '#c4dce2');
      strip(0.04, INK);
      ctx.strokeStyle = INK;
    }
  }
  for (const { outline, foot, head } of storey.stairs) {
    const [w, l] = [Math.hypot(outline[1].x - outline[0].x, outline[1].y - outline[0].y), Math.hypot(outline[2].x - outline[1].x, outline[2].y - outline[1].y)],
      length = Math.hypot(head.x - foot.x, head.y - foot.y),
      u = { x: (head.x - foot.x) / length, y: (head.y - foot.y) / length },
      half = Math.min(w, l) / 2,
      steps = Math.round(length / 0.28);
    ctx.beginPath();
    trace(ctx, outline);
    ctx.fillStyle = floors ? '#b48a5a' : '#f3ead6';
    ctx.fill();
    ctx.beginPath();
    for (let k = 1; k < steps; k++) {
      const p = { x: foot.x + (u.x * length * k) / steps, y: foot.y + (u.y * length * k) / steps };
      if (!insideRing(outline, p)) continue;
      ctx.moveTo(p.x - u.y * half, p.y + u.x * half);
      ctx.lineTo(p.x + u.y * half, p.y - u.x * half);
    }
    trace(ctx, outline);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.035;
    ctx.stroke();
    if (!arrows) continue;
    // The arrow climbs.
    const tip = { x: foot.x + u.x * length * 0.86, y: foot.y + u.y * length * 0.86 };
    ctx.beginPath();
    ctx.moveTo(foot.x + u.x * length * 0.16, foot.y + u.y * length * 0.16);
    ctx.lineTo(tip.x, tip.y);
    for (const k of [-1, 1]) (ctx.moveTo(tip.x - u.x * 0.25 - u.y * 0.16 * k, tip.y - u.y * 0.25 + u.x * 0.16 * k), ctx.lineTo(tip.x, tip.y));
    ctx.strokeStyle = '#a8321e';
    ctx.lineWidth = 0.06;
    ctx.stroke();
  }
  if (storey.wall === 0) {
    // Mark the approach without drawing a swinging door in the open.
    for (const { at, along, width } of storey.doors) {
      ctx.beginPath();
      ctx.moveTo(at.x - (along.x * width) / 2, at.y - (along.y * width) / 2);
      ctx.lineTo(at.x + (along.x * width) / 2, at.y + (along.y * width) / 2);
      ctx.strokeStyle = '#a43e1d';
      ctx.lineWidth = 0.18;
      ctx.stroke();
    }
  } else if (leaves) for (const door of storey.doors) doorLeaf(ctx, storey, door, bedroomDoorSwing);
  ctx.restore();
}

/** The rooms to name: an open space of several parts is named once for each use, on its largest part, with all its floor. */
export function named({ rooms }: PlanStorey): PlanRoom[] {
  const alike = (room: PlanRoom): PlanRoom[] => (room.zone === undefined ? [room] : rooms.filter(({ zone, kind, purpose }) => zone === room.zone && kind === room.kind && purpose === room.purpose));
  return rooms.flatMap(room => {
    const parts = alike(room),
      largest = parts.reduce((a, b) => (b.area > a.area ? b : a));
    return room === largest ? [{ ...room, area: parts.reduce((sum, { area }) => sum + area, 0) }] : [];
  });
}

/** A point of a room far from its walls, for its name. */
export function heart(ring: readonly Point[]): Point {
  const box = [Math.min(...ring.map(p => p.x)), Math.min(...ring.map(p => p.y)), Math.max(...ring.map(p => p.x)), Math.max(...ring.map(p => p.y))];
  let best = middle(ring),
    room = -1;
  for (let i = 1; i < 14; i++)
    for (let j = 1; j < 14; j++) {
      const p = { x: box[0] + ((box[2] - box[0]) * i) / 14, y: box[1] + ((box[3] - box[1]) * j) / 14 };
      if (!insideRing(ring, p)) continue;
      const d = Math.min(
        ...ring.map((a, k) => {
          const b = ring[(k + 1) % ring.length],
            l = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1,
            t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l));
          return Math.hypot(a.x + (b.x - a.x) * t - p.x, a.y + (b.y - a.y) * t - p.y);
        }),
      );
      // A name is wide: of two places as good, the middle one.
      const score = d - 0.08 * Math.hypot(p.x - (box[0] + box[2]) / 2, p.y - (box[1] + box[3]) / 2);
      if (score > room) [best, room] = [p, score];
    }
  return best;
}
