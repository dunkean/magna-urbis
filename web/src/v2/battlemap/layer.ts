/**
 * The coloured key of a battlemap: what each part of the picture is, in flat colours, drawn from the map data over the
 * same pixels as the picture. `standing` (degrees): the picture leans what stands, as seen from above its middle.
 */
import type { Point } from '../../../../rust/bridge/urban';
import { canvasPng } from '../../ui/canvasExport';
import { obstacles } from '../interiors/sheet';
import { COLOURS, layerWords, ROOM_FAMILY } from './layerColours';
import type { Place, PlacedWay } from './place';

interface Solid {
  colour: string;
  ring: readonly Point[];
  holes?: readonly (readonly Point[])[];
  height: number;
  /** What covers what: houses, walls, gates, towers, trees. */
  rank: number;
}
const DISC = Array.from({ length: 24 }, (_, i): Point => ({ x: Math.cos((i * Math.PI) / 12), y: Math.sin((i * Math.PI) / 12) }));
const disc = (x: number, y: number, r: number): Point[] => DISC.map(p => ({ x: x + r * p.x, y: y + r * p.y }));
const dark = (hex: string, by: number): string => `rgb(${[1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * by)).join(' ')})`;
/** A line of some width, one box per stretch; the boxes of a bend share its edge. */
function boxes(path: readonly Point[], half: number): Point[][] {
  const line = path.filter((p, i) => !i || Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y) > 0.01),
    sides = line.slice(1).map((b, i) => {
      const l = Math.hypot(b.x - line[i].x, b.y - line[i].y);
      return { x: -(b.y - line[i].y) / l, y: (b.x - line[i].x) / l };
    }),
    edge = line.map((p, i): [Point, Point] => {
      const a = sides[Math.max(0, i - 1)],
        b = sides[Math.min(i, sides.length - 1)],
        reach = half / Math.max(0.35, (1 + a.x * b.x + a.y * b.y) / 2) / 2,
        [x, y] = [(a.x + b.x) * reach, (a.y + b.y) * reach];
      return [
        { x: p.x + x, y: p.y + y },
        { x: p.x - x, y: p.y - y },
      ];
    });
  return edge.slice(1).map(([left, right], i) => [edge[i][0], left, right, edge[i][1]]);
}

export async function paintLayer(place: Place, width: number, height: number, standing = 0): Promise<{ image: Blob; words: string }> {
  const { frame } = place,
    canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  try {
    const ctx = canvas.getContext('2d')!,
      scale = width / frame.width,
      [cx, cy] = [frame.x0 + frame.width / 2, frame.y0 + frame.height / 2],
      eye = standing ? frame.height / (2 * Math.tan((standing * Math.PI) / 360)) : Infinity,
      put = (p: Point, z: number): [number, number] => {
        const k = standing ? eye / Math.max(1, eye - z) : 1;
        return [width / 2 + (p.x - cx) * k * scale, height / 2 + (p.y - cy) * k * scale];
      },
      trace = (ring: readonly Point[], z = 0): void => {
        ring.forEach((p, i) => (i ? ctx.lineTo(...put(p, z)) : ctx.moveTo(...put(p, z))));
        ctx.closePath();
      },
      fill = (colour: string, rings: readonly (readonly Point[])[], z = 0): void => {
        ctx.beginPath();
        for (const ring of rings) trace(ring, z);
        ctx.fillStyle = colour;
        ctx.fill('evenodd');
      },
      stroke = (colour: string, path: readonly Point[], metres: number, closed = false): void => {
        ctx.beginPath();
        path.forEach((p, i) => (i ? ctx.lineTo(...put(p, 0)) : ctx.moveTo(...put(p, 0))));
        if (closed) ctx.closePath();
        ctx.strokeStyle = colour;
        ctx.lineWidth = Math.max(1.5, metres * scale);
        ctx.stroke();
      },
      ways = (colour: string, list: readonly PlacedWay[]): void => list.forEach(({ path, width }) => stroke(colour, path, width));
    ctx.lineJoin = 'round';
    ctx.fillStyle = COLOURS.ground;
    ctx.fillRect(0, 0, width, height);
    for (const { outer, holes } of place.waters) fill(COLOURS.water, [outer, ...holes]);
    for (const { shapes, wet } of place.ditches) for (const { outer, holes } of shapes) fill(wet ? COLOURS.water : COLOURS.dry, [outer, ...holes]);
    ctx.lineCap = 'round';
    ways(COLOURS.water, place.rivers);
    ways(COLOURS.street, place.streets);
    ctx.lineCap = 'butt';
    ways(COLOURS.bridge, place.bridges);
    for (const { points, closed } of place.fences) stroke(COLOURS.fence, points, 0.35, closed);

    for (const { plan } of place.houses) {
      if (!plan) continue;
      const [storey] = plan.storeys,
        { walls, doors } = obstacles(storey, true);
      for (const { kind, outline } of storey.rooms) fill(COLOURS[ROOM_FAMILY[kind]], [outline]);
      for (const { outline } of storey.stairs) fill(COLOURS.stairs, [outline]);
      for (const { outline } of storey.hearths) fill(COLOURS.hearth, [outline]);
      for (const [a, b] of walls) stroke(COLOURS.inner, [a, b], 0.3);
      for (const [a, b] of doors) stroke(COLOURS.door, [a, b], 0.35);
    }

    const solids: Solid[] = [
      ...place.houses.flatMap(house => house.shapes.map(({ outer, holes }) => ({ colour: COLOURS.house, ring: outer, holes, height: house.eave, rank: 0 }))),
      ...place.walls.flatMap(wall => boxes(wall.path, wall.width / 2).map(ring => ({ colour: COLOURS.wall, ring, height: wall.height, rank: 1 }))),
      ...place.gates.map(gate => ({ colour: COLOURS.gate, ring: gate.shape.outer, height: gate.height, rank: 2 })),
      ...place.towers.map(tower => ({ colour: COLOURS.tower, ring: tower.shape.outer, height: tower.height, rank: 3 })),
      ...place.crowns.map(([x, y, r]) => ({ colour: COLOURS.tree, ring: disc(x, y, r), height: Math.max(3, r * 1.6), rank: 4 })),
    ];
    const away = ({ ring }: Solid): number => Math.min(...ring.map(p => Math.hypot(p.x - cx, p.y - cy)));
    // Leaning outwards, what is nearer to the middle covers what is behind it; from above, the higher covers the lower.
    solids.sort((a, b) => a.rank - b.rank || (standing ? away(b) - away(a) : a.height - b.height));
    for (const { colour, ring, holes = [], height: z } of solids) {
      if (standing)
        ring.forEach((a, i) => {
          const b = ring[(i + 1) % ring.length];
          ctx.beginPath();
          for (const [k, at] of [put(a, 0), put(b, 0), put(b, z), put(a, z)].entries()) ctx[k ? 'lineTo' : 'moveTo'](...at);
          ctx.closePath();
          ctx.fillStyle = dark(colour, 0.62);
          ctx.fill();
        });
      fill(colour, [ring, ...holes], z);
      ctx.strokeStyle = dark(colour, 0.4);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    const seen = new Map<number, number>();
    for (const colour of new Uint32Array(ctx.getImageData(0, 0, width, height).data.buffer)) seen.set(colour, (seen.get(colour) ?? 0) + 1);
    // Little-endian pixels: alpha, blue, green, red. A few pixels at the edge are not worth a word.
    const shown = (hex: string): boolean => (seen.get(parseInt(`ff${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`, 16)) ?? 0) > 60;
    return { image: await canvasPng(canvas), words: layerWords(part => shown(COLOURS[part])) };
  } finally {
    canvas.width = canvas.height = 0;
  }
}
