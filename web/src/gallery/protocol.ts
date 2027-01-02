/** Between the page and its worker: a job is a few words, a building comes back as arrays that change hands without a copy. */
import type { RoofMode } from '../render/roofMode';
import type { HouseWearChoice } from '../render/houseWear';
import type { House } from '../v2/interiors/card';
import type { HouseSurface } from '../render/houseSurfaceTexture';

export interface Job {
  id: number;
  culture: string;
  role: string;
  seed: string;
  detail: RoofMode;
  /** How worn it is: after its own life without one. */
  wear?: HouseWearChoice;
  /** Somebody looks inside: with what its plans need. */
  inside?: boolean;
}
export interface Inside {
  house: House;
  /** Colour of its walls. */
  facade: string;
}
export interface Facts {
  /** Lot, then building: metres along the street and behind it. */
  lot: [number, number];
  size: [number, number];
  /** What stands on the ground, without eaves nor steps. */
  plan: [x0: number, y0: number, x1: number, y1: number];
  height: number;
  floors: number;
  /** A documented house: its type and the trade of its household. */
  houseType?: string;
  trade?: string;
  /** Drawn after a documented house type, or as a home of its own people (render/shapes). */
  redrawn: boolean;
  /** How far it comes towards the street (m from the middle of the lot), without the crowns of its trees. */
  front: number;
  /** Stands between neighbours, wall against wall. */
  row: boolean;
}
export interface BuildingMesh {
  /** Ten floats a vertex, in the map's order (buildingsMesh.ts). */
  vertices: Float32Array;
  /** Its colours (slotLooks): whole rows of LOOK_TABLE_WIDTH slots. */
  look: Float32Array;
  /** Metres from the middle of the lot: x along the street, y towards it, z up. */
  bounds: [number, number, number, number, number, number];
  /** How many wall and roof drawings must be there before it is drawn. */
  surfaces: number;
}
export interface Made extends BuildingMesh {
  id: number;
  facts: Facts;
  /** The trees it is hung in (trees.ts); `bounds` holds them too. */
  trees?: Float32Array;
  inside?: Inside;
  /** The drawings this worker named since its last building, and how many it had before. */
  named: { first: number; list: HouseSurface[] };
  ms: number;
}
export type Answer = { ready: true; ms: number } | { made: Made } | { id: number; failed: string } | { broken: string };
