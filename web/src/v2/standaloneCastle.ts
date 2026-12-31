import { Rng } from '../gen/core/rng';
import type { FarmBuilding, Vec2 } from '../gen/types';
import type { MassingPiece } from '../render/cityMassing';

export const CASTLE = 'defence.castle.european';
export const CASTLE_MIN = 36;

/** A courtyard with a flanking keep, a hall and a gate between two towers.
 * Keep the same piece order and footprints when changing the state of preservation. */
export function castlePlan([width, depth]: [number, number], seed: string) {
  const rng = new Rng(seed),
    rings: Vec2[][] = [];
  const radius = Math.min(5.5, width * 0.09, depth * 0.09);
  const x = width / 2 - radius,
    y = depth / 2 - radius;
  const wall = radius * 0.44,
    gate = radius * 0.55;
  function rect(x0: number, y0: number, x1: number, y1: number) {
    rings.push([
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ]);
  }
  function tower(cx: number, cy: number, r: number) {
    rings.push(
      Array.from({ length: 16 }, (_, i) => {
        const a = (i * Math.PI) / 8;
        return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
      }),
    );
  }
  const side = rng.pick([-1, 1]),
    cx = side * x * 0.49,
    cy = -y * rng.range(0.4, 0.52);
  const half = Math.min(x, y) * rng.range(0.28, 0.34);
  rect(cx - half, cy - half, cx + half, cy + half);
  const hall = -side * x * 0.62;
  rect(hall - 0.21 * x, -0.66 * y, hall + 0.21 * x, 0.39 * y);
  for (const sign of [-1, 1]) {
    tower(sign * x, -y, radius);
    tower(sign * x, y, radius);
    tower(sign * (gate + radius * 0.65), y, radius * 0.65);
  }
  // Separate spans allow breaches at different heights on the ruined silhouette.
  function curtain(ax: number, ay: number, bx: number, by: number, n: number) {
    const dx = (bx - ax) / n,
      dy = (by - ay) / n;
    const w = dy ? wall / 2 : 0,
      h = dx ? wall / 2 : 0;
    for (let i = 0; i < n; i++) rect(ax + i * dx - w, ay + i * dy - h, ax + (i + 1) * dx + w, ay + (i + 1) * dy + h);
  }
  const end = radius * 0.93,
    inner = gate + radius * 1.24;
  curtain(-x + end, -y, x - end, -y, 6);
  for (const sx of [-x, x]) curtain(sx, -y + end, sx, y - end, 6);
  curtain(-x + end, y, -inner, y, 2);
  curtain(inner, y, x - end, y, 2);
  return { rings, entrance: { x: 0, y } };
}

/** Both the turntable and the map use the same stonework and slate roofs. */
export function castlePart(poly: Vec2[], i: number, ruin: boolean, seed: string): FarmBuilding {
  const rng = new Rng(seed + '/masonry/' + i);
  const tower = i >= 2 && i < 8,
    wall = i >= 8;
  const height = i === 0 ? 20 : i === 1 ? 8 : tower ? 12 : 6;
  const eave = ruin ? height * rng.range(0.07, i === 0 ? 0.9 : 0.65) : height;
  const roof = ruin || wall ? 'flat' : tower ? 'cone' : i === 0 ? 'pyramid' : 'hip';
  const piece: MassingPiece = { floors: Math.max(1, Math.round(eave / 3.2)), eave_m: eave, rise_m: roof === 'flat' ? 0 : tower ? 6 : 5, roof, ridges: [], wall: 'stone', cover: roof === 'flat' ? 'stone' : 'slate', tone: rng.float(), ...(wall || ruin ? { openings: 'none' } : {}) };
  return {
    poly,
    use: CASTLE,
    arch: ruin ? CASTLE + '.ruin' : CASTLE,
    material: 'stone',
    storeys: piece.floors,
    roof: ruin ? 'none' : tower ? 'conical' : wall ? 'flat' : i === 0 ? 'pyramidal' : 'hip',
    massing: [piece],
    ...(ruin && { ruin: { seed: seed + '/wall/' + i, eave, wall: 'stone', tone: piece.tone } }),
  };
}
