/**
 * The tracing paper: a picture of the user's own laid on the map. Placement and scale only, no DOM: where a point of
 * the picture falls on the map, and the placement that a ruler or two pins ask for.
 */
import type { Vec2 } from '../../../gen/types';

export interface TracingSheet {
  /** Names the picture in this browser's store (picture.ts). */
  id: string;
  /** Pixels of the picture. */
  width: number;
  height: number;
  /** Its middle on the map, metres. */
  x: number;
  y: number;
  metresPerPixel: number;
  /** Radians, clockwise. */
  turn: number;
  opacity: number;
  /** Set down: the pointer goes through to the map. */
  locked?: boolean;
  /** Its scale was measured: it no longer stretches. */
  scaled?: boolean;
  /** Data URL, in a saved project file only: an opened project gives it back to the store. */
  picture?: string;
}
export type Placement = Pick<TracingSheet, 'x' | 'y' | 'metresPerPixel' | 'turn'>;

/** Longest side of a kept picture, in pixels, and longest data URL in a project file. */
export const PICTURE_SIDE = 3072;
export const PICTURE_TEXT = 12_000_000;
export const USUAL_OPACITY = 0.6;
const OPACITY_MIN = 0.05;

const within = (value: unknown, low: number, high: number): boolean => typeof value === 'number' && value >= low && value <= high;
const flag = (value: unknown): boolean => value === undefined || typeof value === 'boolean';
const DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
/** A picture is a data URL or nothing: an opened project never makes the page fetch anything. */
export function validTracing(value: unknown): value is TracingSheet {
  if (!value || typeof value !== 'object') return false;
  const sheet = value as Record<string, unknown>;
  return (
    typeof sheet.id === 'string' &&
    /^[\w-]{1,80}$/.test(sheet.id) &&
    Number.isInteger(sheet.width) &&
    Number.isInteger(sheet.height) &&
    within(sheet.width, 1, PICTURE_SIDE) &&
    within(sheet.height, 1, PICTURE_SIDE) &&
    within(sheet.x, -1e7, 1e7) &&
    within(sheet.y, -1e7, 1e7) &&
    within(sheet.metresPerPixel, 1e-4, 1e5) &&
    within(sheet.turn, -Math.PI * 2, Math.PI * 2) &&
    within(sheet.opacity, 0, 1) &&
    flag(sheet.locked) &&
    flag(sheet.scaled) &&
    (sheet.picture === undefined || (typeof sheet.picture === 'string' && sheet.picture.length <= PICTURE_TEXT && DATA_URL.test(sheet.picture)))
  );
}
export const shownOpacity = (value: number): number => Math.max(OPACITY_MIN, Math.min(1, value));

type Sized = Placement & Pick<TracingSheet, 'width' | 'height'>;
/** The place on the map of a point of the picture (pixels from its top left corner). */
export function onMap(sheet: Sized, { x, y }: Vec2): Vec2 {
  const cos = Math.cos(sheet.turn) * sheet.metresPerPixel,
    sin = Math.sin(sheet.turn) * sheet.metresPerPixel,
    u = x - sheet.width / 2,
    v = y - sheet.height / 2;
  return { x: sheet.x + u * cos - v * sin, y: sheet.y + u * sin + v * cos };
}
/** The point of the picture over a place of the map. */
export function onPicture(sheet: Sized, { x, y }: Vec2): Vec2 {
  const cos = Math.cos(sheet.turn) / sheet.metresPerPixel,
    sin = Math.sin(sheet.turn) / sheet.metresPerPixel,
    dx = x - sheet.x,
    dy = y - sheet.y;
  return { x: sheet.width / 2 + dx * cos + dy * sin, y: sheet.height / 2 - dx * sin + dy * cos };
}
export const holds = (sheet: Sized, { x, y }: Vec2): boolean => x >= 0 && y >= 0 && x <= sheet.width && y <= sheet.height;
const straight = (turn: number): number => Math.atan2(Math.sin(turn), Math.cos(turn));

/** Pulled by a corner: the opposite one, `still`, keeps its place. */
export function stretched(from: Placement, still: Vec2, grabbed: Vec2, now: Vec2): Placement {
  const before = Math.hypot(grabbed.x - still.x, grabbed.y - still.y),
    ratio = before > 0 ? Math.max(0.02, Math.hypot(now.x - still.x, now.y - still.y) / before) : 1;
  return { ...from, metresPerPixel: from.metresPerPixel * ratio, x: still.x + (from.x - still.x) * ratio, y: still.y + (from.y - still.y) * ratio };
}
/** Within this of the upright, the sheet stands upright (radians). */
const UPRIGHT = 0.02;
export function turned(from: Placement, grabbed: Vec2, now: Vec2): Placement {
  const turn = straight(from.turn + Math.atan2(now.y - from.y, now.x - from.x) - Math.atan2(grabbed.y - from.y, grabbed.x - from.x));
  return { ...from, turn: Math.abs(turn) < UPRIGHT ? 0 : turn };
}
/** The ruler: `a` and `b` of the picture are `metres` apart. The middle of the sheet stays. */
export function measured(from: Placement, a: Vec2, b: Vec2, metres: number): Placement | undefined {
  const pixels = Math.hypot(b.x - a.x, b.y - a.y);
  return pixels > 0 && metres > 0 ? { ...from, metresPerPixel: metres / pixels } : undefined;
}
export interface Pin {
  picture: Vec2;
  map: Vec2;
}
/** Two pins: each point of the picture lies on its place of the map. */
export function pinned(sheet: Sized, [first, second]: readonly [Pin, Pin]): Placement | undefined {
  const px = second.picture.x - first.picture.x,
    py = second.picture.y - first.picture.y,
    mx = second.map.x - first.map.x,
    my = second.map.y - first.map.y,
    pixels = Math.hypot(px, py),
    metres = Math.hypot(mx, my);
  if (pixels < 1 || metres <= 0) return undefined;
  const placement: Sized = { width: sheet.width, height: sheet.height, x: 0, y: 0, metresPerPixel: metres / pixels, turn: straight(Math.atan2(my, mx) - Math.atan2(py, px)) },
    at = onMap(placement, first.picture);
  return { x: first.map.x - at.x, y: first.map.y - at.y, metresPerPixel: placement.metresPerPixel, turn: placement.turn };
}

/** The sheet over a rectangle of the map: whole, and as large as it fits. */
export function laidOver(size: { width: number; height: number }, area: { minX: number; minY: number; maxX: number; maxY: number }): Placement {
  const metresPerPixel = Math.min((area.maxX - area.minX) / size.width, (area.maxY - area.minY) / size.height);
  return { x: (area.minX + area.maxX) / 2, y: (area.minY + area.maxY) / 2, metresPerPixel, turn: 0 };
}
/** The size of the map that holds the whole picture, whole metres within what a map can be. */
export function mapSizeOf(sheet: Pick<TracingSheet, 'width' | 'height' | 'metresPerPixel'>, low: number, high: number): { width: number; height: number } {
  const fit = (pixels: number): number => Math.max(low, Math.min(high, Math.round(pixels * sheet.metresPerPixel)));
  return { width: fit(sheet.width), height: fit(sheet.height) };
}
