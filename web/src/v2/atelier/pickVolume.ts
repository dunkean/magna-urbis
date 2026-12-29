import { distToRing } from '../../gen/geo/poly';
import { STRIDE, type HouseModel } from '../interiors/model';
import type { Design } from './types';
import { has } from './geometry';
import { basementDepth } from './basement';

export type Hit = { level: number; id: string };
export type RoofRange = Hit & { end: number };

// Pick the nearest triangle in the exact mesh displayed by HouseView. Solve for
// barycentric coordinates on the two camera planes through the pointer. This
// also handles a perspective view of projecting roofs and recessed storeys.
export function pickVolume(d: Design, m: HouseModel, roofs: RoofRange[], camera: Float32Array, x: number, y: number, roofOnly: boolean): Hit | undefined {
  const v = m.data;
  const dot = (i: number, r: number) => camera[r] * v[i] + camera[r + 4] * v[i + 1] + camera[r + 8] * v[i + 2] + camera[r + 12];
  let near = Infinity,
    hit = -1,
    a = 0,
    b = 0;
  const roofStart = roofs[0]?.end ?? v.length;
  const step = 3 * STRIDE;
  for (let i = roofOnly ? roofStart : 0; i < v.length; i += step) {
    const j = i + STRIDE,
      k = j + STRIDE;
    const aw = dot(i, 3),
      bw = dot(j, 3),
      cw = dot(k, 3);
    const ax = dot(i, 0) - x * aw,
      bx = dot(j, 0) - x * bw,
      cx = dot(k, 0) - x * cw;
    if (Math.min(ax, bx, cx) > 0 || Math.max(ax, bx, cx) < 0) continue;
    const ay = dot(i, 1) - y * aw,
      by = dot(j, 1) - y * bw,
      cy = dot(k, 1) - y * cw;
    const u = bx * cy - cx * by,
      w = cx * ay - ax * cy,
      t = ax * by - bx * ay,
      det = u + w + t;
    if (Math.abs(det) < 1e-10 || u / det < 0 || w / det < 0 || t / det < 0) continue;
    const depth = (u * aw + w * bw + t * cw) / det;
    if (depth > 0 && depth < near) {
      near = depth;
      hit = i;
      a = u / det;
      b = w / det;
    }
  }
  if (hit < 0) return;
  if (hit >= roofStart) return roofs.find(r => r.end > hit);
  if (roofOnly) return;
  const at = (r: number) => a * v[hit + r] + b * v[hit + STRIDE + r] + (1 - a - b) * v[hit + 2 * STRIDE + r];
  const p = { x: m.centre.x + at(0), y: m.centre.y + at(2) };
  const closed = m.bounds?.[0] === -0.4;
  let eave = 0.15 - basementDepth(d);
  for (const [level, l] of d.levels.entries()) {
    eave += l.height;
    if (closed && level < (d.basements ?? 0)) continue;
    if (at(1) > eave + 0.001) continue;
    const body = l.parts.find(part => has(part, p)) ?? l.parts.find(part => [part.outer, ...part.holes].some(r => distToRing(r, p) < 0.15));
    if (body) return { level, id: body.id };
  }
}
