/** What every shape of this folder writes to, and the few solids they share. Metres, z up, faces wound as seen from outside. */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';

/** What the floor plan of a room has to follow. */
export interface RoomUse {
  /** Nothing divides it: a tent, a hut. */
  single?: boolean;
  /** An open court in its middle. */
  court?: { x: number; y: number }[];
  /** A stair turret that stands against the others and is never one with them. */
  apart?: boolean;
}
export interface ShapeSink {
  face(points: Vertex3[], material: string): void;
  /** Told only to who reads the walls for a floor plan (v2/interiors/outside.ts): the two ends of an opening at its foot, and its head. */
  opening?(kind: 'door' | 'window' | 'open', a: Vertex3, b: Vertex3, top: number): void;
  /** The middle of a chimney. */
  stack?(at: { x: number; y: number }): void;
  /** The outer walls of a storey, its floor and its top. */
  room?(ring: readonly { x: number; y: number }[], floor: number, top: number, use?: RoomUse): void;
}
/** Skin between two rings of the same number of corners, the lower one first. */
export function loft(sink: ShapeSink, low: readonly Vertex3[], high: readonly Vertex3[], material: string | ((side: number) => string)): void {
  const n = low.length;
  for (let i = 0; i < n; i++) sink.face([low[i], low[(i + 1) % n], high[(i + 1) % n], high[i]], typeof material === 'string' ? material : material(i));
}
/** A box standing at a point, its first side along `angle`. */
export function block(sink: ShapeSink, x: number, y: number, z: number, along: number, deep: number, tall: number, angle: number, material: string): void {
  const c = Math.cos(angle),
    s = Math.sin(angle),
    ring = (h: number): Vertex3[] =>
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([a, b]) => ({ x: x + (a * along * c - b * deep * s) / 2, y: y + (a * along * s + b * deep * c) / 2, z: z + h })),
    low = ring(0),
    high = ring(tall);
  loft(sink, low, high, material);
  sink.face(high, material);
  sink.face(low.reverse(), material);
}
