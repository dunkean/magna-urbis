/** Physical road widths with bounded on-screen visibility, shared by SVG and Canvas. */
import type { PolyH, UrbanLayer } from '../gen/types';
import { orientPos } from '../gen/geo/poly';

/** Road-network class retained by a street crossing the town boundary. */
export const regionalStreetKind = (role: string, rank: number): 'major' | 'minor' | 'track' | undefined => (role === 'approach' || role === 'regional' ? (rank <= 1 ? 'major' : rank === 2 ? 'minor' : 'track') : undefined);

export const regionalRoadFill = (major: boolean, scale: number, width: number): number => Math.max(width, (major ? 1.6 : 0.8) / scale);
export const regionalRoadEdge = (major: boolean, scale: number): number => Math.max(0.5, 0.9 / scale) * (major ? 1 : 0.6);

export function regionalRoadSurface(kind: 'major' | 'minor', scale: number, width = kind === 'major' ? 8 : 3.6): { fill: number; casing: number } {
  const fill = regionalRoadFill(kind === 'major', scale, width);
  const edge = regionalRoadEdge(kind === 'major', scale);
  return { fill, casing: fill + 2 * edge };
}

/** Clear deck between the two rails. A single CSS pixel gets blended into both rails on a diagonal or a drape tile. */
export const BRIDGE_CLEAR_PX = 2;
export const regionalBridgeRail = (scale: number): number => Math.max(1.1, 1 / scale);
/** Distance between rail centrelines: together the two inside half-rails take up one rail width. */
export const regionalBridgeDeck = (width: number, scale: number): number => Math.max(width + 1, BRIDGE_CLEAR_PX / scale + regionalBridgeRail(scale));

export function regionalBridgeSurface(width: number, scale: number): { deck: number; pad: number; rail: number } {
  return { deck: regionalBridgeDeck(width, scale), pad: 1.5, rail: regionalBridgeRail(scale) };
}

/** Visibility strokes may enlarge existing streets, but must not pave the countryside. */
export function urbanStrokeSpace(urban: UrbanLayer): PolyH[] {
  // Macro quarters retain their full graph faces (not their stand-in block insets), including
  // arterial edges. Detail layers merge into this base. A standalone legacy layer may instead
  // provide only its footprint: keep its streets visible within that known urban land.
  const space = urban.quarters.length ? urban.quarters.map(({ poly }) => poly) : urban.footprintH.length ? urban.footprintH : urban.footprint.map(outer => ({ outer, holes: [] }));
  return space.map(poly => ({ outer: orientPos(poly.outer), holes: poly.holes.map(h => orientPos(h).slice().reverse()) }));
}
