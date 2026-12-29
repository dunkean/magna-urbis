/** A storey as a picture, turned square to the table with its front door at the bottom, and as a scene of a virtual one. */
import { orientedBox } from '../../render/city3d/roofGeometry';
import { polygonArea } from '../../gen/core/geom';
import { getLanguage, translate } from '../i18n';
import { roomLabel } from '../atelier/roomLabels';
import type { InteriorCard, InteriorPlan, PlanRoom, PlanStorey, Point } from './contract';
import { heart, named, paintStorey, type StoreyLook } from './draw';
import { roomName } from './rooms';
import { alongWall, isArch, isPlanned, stretches, wallsOf } from './walls';

export type Segment = [Point, Point];
/** What stops a figure in a storey, on the middle line of the walls, and its fires. */
export function obstacles(storey: PlanStorey, ground: boolean): { walls: Segment[]; doors: Segment[]; fires: Point[] } {
  const walls: Segment[] = [],
    doors: Segment[] = [];
  for (const wall of wallsOf(storey)) {
    const depth = wall.outer ? wall.thick / 2 : 0,
      piece = (from: number, to: number): Segment => [alongWall(wall, from, depth), alongWall(wall, to, depth)];
    walls.push(...stretches(wall, opening => !!opening.door).map(([from, to]) => piece(from, to)));
    doors.push(...wall.openings.filter(({ door }) => door && !isArch(door)).map(({ from, to }) => piece(from, to)));
  }
  const middle = (ring: readonly Point[]): Point => ({ x: ring.reduce((s, p) => s + p.x, 0) / ring.length, y: ring.reduce((s, p) => s + p.y, 0) / ring.length });
  // What is as high as a wall stops the sight like one.
  for (const { kind, outline } of storey.furniture ?? []) if (['pillar', 'statue', 'pier', 'furnace', 'stone', 'rail', 'rubble'].includes(kind)) walls.push(...outline.map((a, i): Segment => [a, outline[(i + 1) % outline.length]]));
  const fires = [...(ground ? storey.hearths : []), ...(storey.furniture ?? []).filter(({ kind }) => kind === 'fire')];
  return { walls, doors, fires: fires.map(({ outline }) => middle(outline)) };
}

/** Where the points of the map fall on a sheet laid square to the house. */
export interface Lay {
  angle: number;
  /** In turned metres. */
  x: number;
  y: number;
  width: number;
  height: number;
  put(p: Point): Point;
}
export function layOf(card: InteriorCard, plan: InteriorPlan, margin = 1): Lay {
  const bodies = card.bodies.map(body => body.outline),
    main = [...bodies].sort((a, b) => Math.abs(polygonArea(b)) - Math.abs(polygonArea(a)))[0],
    axis = orientedBox(main)?.axis ?? { x: 1, y: 0 },
    front = plan.storeys[plan.ground ?? 0].doors.find(door => door.front)?.at ?? card.entrance,
    rooms = plan.storeys.flatMap(storey => storey.rooms.flatMap(room => room.outline)),
    // The wall round the yard of a keep stands outside every room.
    beside = card.bodies.filter(body => !isPlanned(body.outline, plan)).flatMap(body => body.outline),
    turned = (angle: number): Lay => {
      const [c, s] = [Math.cos(angle), Math.sin(angle)],
        put = ({ x, y }: Point): Point => ({ x: x * c - y * s, y: x * s + y * c }),
        box = (points: readonly Point[]): number[] => {
          const all = points.map(put);
          return [Math.min(...all.map(p => p.x)), Math.min(...all.map(p => p.y)), Math.max(...all.map(p => p.x)), Math.max(...all.map(p => p.y))];
        },
        size = ([a, b, c, d]: number[]): number => Math.max(c - a, d - b),
        near = box(rooms),
        whole = box([...rooms, ...beside]),
        // A long curtain would leave the rooms too small to read.
        [x0, y0, x1, y1] = size(whole) > 2.5 * size(near) ? near : whole;
      return { angle, x: x0 - margin, y: y0 - margin, width: x1 - x0 + 2 * margin, height: y1 - y0 + 2 * margin, put };
    },
    lays = [0, 1, 2, 3].map(k => turned(-Math.atan2(axis.y, axis.x) + (k * Math.PI) / 2)),
    /** How near the front door is to the bottom edge. */
    low = (lay: Lay): number => lay.y + lay.height - lay.put(front).y;
  return lays.sort((a, b) => low(a) - low(b))[0];
}

export interface SheetLook extends StoreyLook {
  names?: boolean;
  /** Colour around the house. */
  paper?: string;
}
/** Paints a storey in a box of the canvas, `scale` pixels a metre, its top left corner at `left`, `top`. */
export function paintSheet(ctx: CanvasRenderingContext2D, card: InteriorCard, plan: InteriorPlan, index: number, lay: Lay, scale: number, left: number, top: number, look: SheetLook = {}): void {
  const place = (): void => {
    ctx.translate(left - lay.x * scale, top - lay.y * scale);
    ctx.scale(scale, scale);
  };
  ctx.save();
  if (look.paper) {
    ctx.fillStyle = look.paper;
    ctx.fillRect(left, top, lay.width * scale, lay.height * scale);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, lay.width * scale, lay.height * scale);
  ctx.clip();
  place();
  ctx.rotate(lay.angle);
  // What stands beside the rooms without any: curtain walls, a platform.
  ctx.beginPath();
  for (const { outline } of card.bodies.filter(body => !isPlanned(body.outline, plan))) {
    outline.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }
  ctx.fillStyle = 'rgb(120 96 60 / 0.5)';
  ctx.fill();
  // The rest of the house, under a storey smaller than it.
  if (index > (plan.ground ?? 0)) {
    ctx.beginPath();
    for (const { outline } of plan.storeys[plan.ground ?? 0].rooms) {
      outline.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
    }
    ctx.fillStyle = 'rgb(120 96 60 / 0.16)';
    ctx.fill();
  }
  paintStorey(ctx, plan, index, { ...look, squares: undefined });
  ctx.restore();
  if (look.squares) {
    // The squares of the table are those of the sheet.
    ctx.save();
    ctx.beginPath();
    for (const { outline } of plan.storeys[index].rooms) {
      outline.map(lay.put).forEach((p, i) => (i ? ctx.lineTo(left + (p.x - lay.x) * scale, top + (p.y - lay.y) * scale) : ctx.moveTo(left + (p.x - lay.x) * scale, top + (p.y - lay.y) * scale)));
      ctx.closePath();
    }
    ctx.clip();
    ctx.beginPath();
    const step = look.squares * scale;
    for (let x = step; x < lay.width * scale; x += step) (ctx.moveTo(left + x, top), ctx.lineTo(left + x, top + lay.height * scale));
    for (let y = step; y < lay.height * scale; y += step) (ctx.moveTo(left, top + y), ctx.lineTo(left + lay.width * scale, top + y));
    ctx.strokeStyle = 'rgb(50 34 16 / 0.24)';
    ctx.lineWidth = Math.max(1, scale / 60);
    ctx.stroke();
    ctx.restore();
  }
  if (look.names)
    for (const room of named(plan.storeys[index])) {
      const p = lay.put(heart(room.outline));
      nameRoom(ctx, plan, room, left + (p.x - lay.x) * scale, top + (p.y - lay.y) * scale, Math.max(9, Math.min(scale * 0.42, 15 * (scale > 60 ? scale / 34 : 1))), room.area * scale * scale, across(room.outline.map(lay.put), p) * scale);
    }
  ctx.restore();
}
/** How wide a room is on the sheet at the height of a point. */
function across(ring: readonly Point[], p: Point): number {
  let [low, high] = [-Infinity, Infinity];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    if (a.y > p.y === b.y > p.y) return;
    const x = a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y);
    if (x <= p.x) low = Math.max(low, x);
    else high = Math.min(high, x);
  });
  return Math.max(0, high - low);
}
/** The name of a room and its floor, when there is room for them. `extent`: of the room, in square pixels; `breadth`: of the room at that place, in pixels. */
export function nameRoom(ctx: CanvasRenderingContext2D, plan: InteriorPlan, room: PlanRoom, x: number, y: number, size: number, extent: number, breadth = Infinity): void {
  const name = room.purpose ? roomLabel(plan, room, getLanguage() === 'fr') : translate(roomName(plan, room.kind));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.font = `600 ${size}px Georgia, serif`;
  const wide = ctx.measureText(name).width;
  if (wide * size * 1.1 > extent * 0.75 || extent < 500) return;
  // A long name is cut in two lines where the room is narrow.
  const least = Math.max(...name.split(' ').map(word => ctx.measureText(word).width));
  if (least > breadth) {
    const smaller = (size * breadth) / least;
    if (size > 8.5 && smaller >= 7.5) nameRoom(ctx, plan, room, x, y, smaller * 0.98, extent, breadth);
    return;
  }
  const words = name.split(' '),
    lines = wide > Math.min(breadth, Math.sqrt(extent) * 0.95) && words.length > 1 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [name],
    tell = extent > size * size * 26,
    first = y - (size * (lines.length - 1 + (tell ? 0.9 : 0))) / 2,
    write = (text: string, at: number): void => {
      ctx.strokeStyle = 'rgb(255 248 230 / 0.82)';
      ctx.lineWidth = size / 3.4;
      ctx.strokeText(text, x, at);
      ctx.fillStyle = '#2a1f16';
      ctx.fillText(text, x, at);
    };
  lines.forEach((text, i) => write(text, first + i * size));
  if (!tell) return;
  ctx.font = `${size * 0.8}px Georgia, serif`;
  write(`${Math.round(room.area)} m²`, first + lines.length * size);
}

/** A picture of a storey with a whole number of squares, and the scene that goes with it (Universal VTT). */
export function storeySheet(card: InteriorCard, plan: InteriorPlan, index: number, square: number, look: SheetLook, pixels = 140): { canvas: HTMLCanvasElement; scene(image: string): object } {
  const lay = layOf(card, plan, square),
    across = Math.ceil(lay.width / square),
    down = Math.ceil(lay.height / square);
  lay.x -= (across * square - lay.width) / 2;
  lay.y -= (down * square - lay.height) / 2;
  Object.assign(lay, { width: across * square, height: down * square });
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: across * pixels, height: down * pixels });
  paintSheet(canvas.getContext('2d')!, card, plan, index, lay, pixels / square, 0, 0, look);
  return {
    canvas,
    scene(image) {
      const { walls, doors, fires } = obstacles(plan.storeys[index], index === (plan.ground ?? 0)),
        yard = index ? [] : card.bodies.filter(body => !isPlanned(body.outline, plan)).flatMap(({ outline }) => outline.map((a, i): Segment => [a, outline[(i + 1) % outline.length]])),
        put = (p: Point): Point => {
          const q = lay.put(p);
          return { x: (q.x - lay.x) / square, y: (q.y - lay.y) / square };
        };
      return {
        format: 0.3,
        resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: across, y: down }, pixels_per_grid: pixels },
        line_of_sight: [...walls, ...yard].map(wall => wall.map(put)),
        objects_line_of_sight: [],
        portals: doors.map(door => {
          const [a, b] = door.map(put);
          return { position: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, bounds: [a, b], rotation: Math.atan2(b.y - a.y, b.x - a.x), closed: true, freestanding: false };
        }),
        environment: { baked_lighting: true, ambient_light: 'ffffffff' },
        lights: fires.map(fire => ({ position: put(fire), range: 6 / square, intensity: 1, color: 'ffffb45e', shadows: true })),
        image,
      };
    },
  };
}

/** A small, labelled plan for the building card. */
export function paintPlanCanvas(canvas: HTMLCanvasElement, card: InteriorCard, plan: InteriorPlan, level: number): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1),
    width = Math.round(canvas.clientWidth * dpr),
    height = Math.round(canvas.clientHeight * dpr);
  if (!width || !height) return;
  Object.assign(canvas, { width, height });
  const lay = layOf(card, plan, 0.5),
    scale = Math.min(width / lay.width, height / lay.height);
  paintSheet(canvas.getContext('2d')!, card, plan, level, lay, scale, (width - lay.width * scale) / 2, (height - lay.height * scale) / 2, { names: true, paper: '#f3ead6' });
}
