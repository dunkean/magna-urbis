/** The volume of a building known by its outline, height and roof word: a town imported from OpenStreetMap, and a house
 * whose height or roof is changed by hand (nativeSceneEdits.ts). */
import type { UrbanBuilding, Vec2 } from '../gen/types';
import type { MassingPiece, MassingRoof } from '../render/cityMassing';
import { raisedRecord, type HouseRecord } from '../render/houseTypes';
import { raisedPlan, shapePlan } from '../render/shapes/planRecord';
import { ringCentroid } from './buildingPlacement';

const round2 = (value: number): number => Math.round(value * 100) / 100;
/** The roof words of the map layer that the volumes name otherwise. */
const ROOFS: Record<string, MassingRoof> = { gable: 'gable', hip: 'hip', 'tiled-hip': 'hip', dome: 'dome', barrel: 'barrel', pyramid: 'pyramid', pyramidal: 'pyramid', pagoda: 'pyramid', cone: 'cone', conical: 'cone', 'thatch-round': 'cone', tent: 'tent' };
export const massingRoof = (word: string | undefined): MassingRoof => ROOFS[word ?? ''] ?? 'flat';

/** Eave, rise and ridge of a roof of `height` metres in all over `ring`, its ridge along `orientation` (radians). */
export function plainRoof(ring: readonly Vec2[], orientation: number, height: number, roof: MassingRoof, pitch: number, holes: readonly (readonly Vec2[])[] = []): Pick<MassingPiece, 'eave_m' | 'rise_m' | 'roof' | 'ridges'> {
  // Match urban/massing/edits.rs: divide built area by both eaves, not the span across the void.
  if (holes.length && roof !== 'flat') {
    let area = 0,
      perimeter = 0;
    for (const boundary of [ring, ...holes]) {
      let twice = 0;
      for (let i = 0; i < boundary.length; i++) {
        const a = boundary[i],
          b = boundary[(i + 1) % boundary.length];
        twice += a.x * b.y - a.y * b.x;
        perimeter += Math.hypot(b.x - a.x, b.y - a.y);
      }
      area += (boundary === ring ? 0.5 : -0.5) * Math.abs(twice);
    }
    const half = Math.min(6, Math.max(0, area) / Math.max(1e-6, perimeter));
    const rise = round2(Math.min(5, Math.tan((pitch * Math.PI) / 180) * half));
    return { roof: 'ring', ridges: [], rise_m: rise, eave_m: round2(Math.max(2.5, height - rise)) };
  }
  const u = { x: Math.cos(orientation), y: Math.sin(orientation) },
    v = { x: -u.y, y: u.x },
    c = ringCentroid(ring as Vec2[]);
  let u0 = Infinity,
    u1 = -Infinity,
    v0 = Infinity,
    v1 = -Infinity;
  for (const p of ring) {
    const along = (p.x - c.x) * u.x + (p.y - c.y) * u.y,
      across = (p.x - c.x) * v.x + (p.y - c.y) * v.y;
    u0 = Math.min(u0, along);
    u1 = Math.max(u1, along);
    v0 = Math.min(v0, across);
    v1 = Math.max(v1, across);
  }
  const halfWidth = (v1 - v0) / 2,
    middle = (v0 + v1) / 2,
    rise = roof === 'flat' ? 0 : roof === 'cone' || roof === 'tent' ? Math.min(8, halfWidth * 1.6) : roof === 'dome' || roof === 'barrel' ? halfWidth : Math.min(6, Math.tan((pitch * Math.PI) / 180) * halfWidth),
    // Hip ridges stop half a width short of both ends; gables run the whole length.
    inset = roof === 'hip' ? Math.min(halfWidth, (u1 - u0) / 2) : 0,
    at = (t: number): Vec2 => ({ x: c.x + u.x * t + v.x * middle, y: c.y + u.y * t + v.y * middle }),
    a = at(u0 + inset),
    e = at(u1 - inset);
  return { eave_m: round2(Math.max(2.5, height - rise)), rise_m: round2(rise), roof, ridges: roof === 'gable' || roof === 'hip' || roof === 'barrel' ? [[round2(a.x), round2(a.y), round2(e.x), round2(e.y)]] : [] };
}

/** `piece` with the storeys, height and roof of `after`. A building made of several bodies keeps them, taller or lower,
 * as long as its roof is not changed. */
export function patchedPiece(piece: MassingPiece, ring: readonly Vec2[], before: UrbanBuilding, after: UrbanBuilding): MassingPiece {
  const floors = after.storeys ?? piece.floors,
    top = piece.eave_m + piece.rise_m,
    height = after.height ?? top,
    record = (piece as { front?: HouseRecord }).front;
  if (after.roof === before.roof) {
    const scale = height / (before.height || top);
    return {
      ...piece,
      floors,
      ...(record && { front: raisedRecord(record, scale, floors) }),
      eave_m: round2(piece.eave_m * scale),
      rise_m: round2(piece.rise_m * scale),
      ...(piece.volumes && {
        volumes: piece.volumes.map(({ pans, gables, pan_snow_sources, ...volume }) => {
          const tall = (faces: number[][]) => faces.map(face => face.map((value, i) => (i % 3 === 2 ? value * scale : value)));
          return {
            ...volume,
            eave_m: round2(volume.eave_m * scale),
            rise_m: round2(volume.rise_m * scale),
            ...(shapePlan(volume.plan) && { plan: raisedPlan(shapePlan(volume.plan)!, scale) }),
            ...(volume.base_m && { base_m: round2(volume.base_m * scale) }),
            ...(pans && { pans: tall(pans) }),
            ...(gables && { gables: tall(gables) }),
            ...(pan_snow_sources && { pan_snow_sources: pan_snow_sources.map(face => face && tall([face])[0]) }),
          };
        }),
      }),
    };
  }
  const { volumes: _volumes, ...plain } = piece;
  return { ...plain, floors, ...(record && { front: raisedRecord(record, height / top, floors, false) }), ...plainRoof(ring, after.orientation ?? 0, height, massingRoof(after.roof), piece.rise_m && piece.wall === 'stone' ? 38 : 35, after.courtyards ?? before.courtyards) };
}
