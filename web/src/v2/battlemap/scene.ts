/**
 * The semantic scene of a battlemap: what stands where in an orthographic frame, in map metres. Plain JSON, captured with
 * the view and stored beside the picture, so an old battlemap still animates after the map changed, and several pictures
 * merge into one scene without any conversion. Read from the world by captureScene.ts; this module holds the pure parts.
 */
import type { Ambience } from './ambience';

export interface Frame {
  x0: number;
  y0: number;
  width: number;
  height: number;
}
export type Ring = number[];
/** Closed domain, even-odd over its rings (flat x, y). */
export type Domain = Ring[];
export interface SceneBuilding {
  /** Outer ring then courtyards. */
  rings: Domain;
  height: number;
  /** Plausible smoke outlet (m), when the dwelling or trade is heated. The picture's own chimney wins (pictureMasks.ts). */
  chimney?: [number, number];
}
export interface BattlemapScene {
  version: 1;
  /** The frames this scene covers: one per captured view. */
  frames: Frame[];
  /** Drawn channels, downstream: x0, y0, x1, y1, full width at each end (m). */
  rivers: [number, number, number, number, number, number][];
  /** Still or slow water: sea, lakes, moats. */
  waters: Domain[];
  /** x, y, crown radius (m). */
  crowns: [number, number, number][];
  /** Standing crops and hay, a domain per strip or holding. Absent from the scenes captured before they moved. */
  crops?: Domain[];
  buildings: SceneBuilding[];
  /** x, y, reach (m), strength 0..1. */
  lights: [number, number, number, number][];
  /** Hearths and forges of the houses without a roof: x, y, reach of their glow (m). */
  fires?: [number, number, number][];
  /** Colours of the lights, and whether birds and clouds pass (ambience.ts). Flames under an open sky without it. */
  ambience?: Ambience;
  /** Hulls afloat. */
  boats: Ring[];
  /** Houses shown without their roof: the storey in sight, and the plan chosen for each by its id. */
  opened?: OpenedHouses;
}
export interface OpenedHouses {
  storey: number;
  draws: Record<string, number>;
}

const round = (value: number): number => Math.round(value * 100) / 100;
export const frameContains = (frame: Frame, x: number, y: number, pad = 0): boolean => x >= frame.x0 - pad && y >= frame.y0 - pad && x <= frame.x0 + frame.width + pad && y <= frame.y0 + frame.height + pad;
export const framesOverlap = (a: Frame, b: Frame, pad = 0): boolean => a.x0 < b.x0 + b.width + pad && b.x0 < a.x0 + a.width + pad && a.y0 < b.y0 + b.height + pad && b.y0 < a.y0 + a.height + pad;
export function unionFrame(frames: readonly Frame[]): Frame {
  const x0 = Math.min(...frames.map(f => f.x0)),
    y0 = Math.min(...frames.map(f => f.y0));
  return { x0, y0, width: Math.max(...frames.map(f => f.x0 + f.width)) - x0, height: Math.max(...frames.map(f => f.y0 + f.height)) - y0 };
}
export function sameFrame(a: Frame, b: Frame): boolean {
  const tolerance = 0.002 * Math.max(a.width, a.height);
  return (['x0', 'y0', 'width', 'height'] as const).every(key => Math.abs(a[key] - b[key]) <= tolerance);
}

/** Clips a ring to a frame (Sutherland-Hodgman). The edges it adds run along the frame, which even-odd filling ignores. */
export function clipRing(ring: Ring, frame: Frame, pad = 0): Ring {
  const limits: [axis: 0 | 1, sign: 1 | -1, at: number][] = [
    [0, 1, frame.x0 - pad],
    [0, -1, frame.x0 + frame.width + pad],
    [1, 1, frame.y0 - pad],
    [1, -1, frame.y0 + frame.height + pad],
  ];
  let points = ring;
  for (const [axis, sign, at] of limits) {
    const out: Ring = [];
    for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2) {
      const a = (points[j + axis] - at) * sign,
        b = (points[i + axis] - at) * sign;
      if (a < 0 !== b < 0) {
        const t = a / (a - b);
        out.push(points[j] + (points[i] - points[j]) * t, points[j + 1] + (points[i + 1] - points[j + 1]) * t);
      }
      if (b >= 0) out.push(points[i], points[i + 1]);
    }
    points = out;
  }
  return points.length >= 6 ? points.map(round) : [];
}
export function clipDomain(domain: Domain, frame: Frame, pad = 0): Domain {
  return domain.map(ring => clipRing(ring, frame, pad)).filter(ring => ring.length);
}

/** The ridge of a roof without one of its own: the long axis of the footprint, through its middle. */
function longAxis(ring: Ring): [number, number, number, number] {
  let cx = 0,
    cy = 0,
    best = 0,
    ux = 1,
    uy = 0;
  const n = ring.length / 2;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length,
      dx = ring[j] - ring[i],
      dy = ring[j + 1] - ring[i + 1],
      length = Math.hypot(dx, dy);
    cx += ring[i] / n;
    cy += ring[i + 1] / n;
    if (length > best) [best, ux, uy] = [length, dx / length, dy / length];
  }
  let half = 0;
  for (let i = 0; i < ring.length; i += 2) half = Math.max(half, Math.abs((ring[i] - cx) * ux + (ring[i + 1] - cy) * uy));
  return [cx - ux * half, cy - uy * half, cx + ux * half, cy + uy * half];
}
export function ringArea(ring: Ring): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) sum += ring[j] * ring[i + 1] - ring[i] * ring[j + 1];
  return Math.abs(sum) / 2;
}
export function textHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** Where the smoke of a heated building leaves its roof: on the ridge, a third of the way from one gable. */
export function chimneyPoint(id: string, ring: Ring, ridge?: readonly [number, number, number, number]): [number, number] {
  const [ax, ay, bx, by] = ridge ?? longAxis(ring),
    h = textHash(id),
    t = (h & 1 ? 0.3 : 0.7) + (((h >>> 4) % 100) / 100 - 0.5) * 0.12;
  return [round(ax + (bx - ax) * t), round(ay + (by - ay) * t)];
}

/** One scene for several pictures. The parts two neighbours both captured are kept once. */
export function mergeScenes(scenes: readonly BattlemapScene[]): BattlemapScene {
  const once = <T>(lists: readonly (readonly T[])[]): T[] => {
    const seen = new Map<string, T>();
    for (const list of lists) for (const item of list) seen.set(JSON.stringify(item), item);
    return [...seen.values()];
  };
  // A building on a seam is whole in both captures; clipped water differs per capture and is painted twice, harmlessly.
  return {
    version: 1,
    frames: once(scenes.map(s => s.frames)),
    rivers: once(scenes.map(s => s.rivers)),
    waters: once(scenes.map(s => s.waters)),
    crowns: once(scenes.map(s => s.crowns)),
    crops: once(scenes.map(s => s.crops ?? [])),
    buildings: once(scenes.map(s => s.buildings)),
    lights: once(scenes.map(s => s.lights)),
    fires: once(scenes.map(s => s.fires ?? [])),
    boats: once(scenes.map(s => s.boats)),
    ...(scenes.some(s => s.ambience) && { ambience: scenes.find(s => s.ambience)!.ambience }),
    ...(scenes.some(s => s.opened) && { opened: { storey: scenes.find(s => s.opened)!.opened!.storey, draws: Object.assign({}, ...scenes.map(s => s.opened?.draws)) } }),
  };
}
export const emptyScene = (frame: Frame): BattlemapScene => ({ version: 1, frames: [frame], rivers: [], waters: [], crowns: [], crops: [], buildings: [], lights: [], boats: [] });
export const roundPoint = round;
