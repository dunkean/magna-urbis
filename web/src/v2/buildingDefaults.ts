/** The lot and the means a building takes from its seed when nobody chose them. */
import { Rng } from '../gen/core/rng';
import { CASTLE } from './standaloneCastle';
import { buildingTypeOf } from './urbanEditOptions';

/** A lot that holds the type's declared useful area on two storeys, never under 10 x 16 m. */
function lotOf(culture: string, role: string): [number, number] {
  if (role === CASTLE) return [52, 64];
  if (role === 'dwelling.farm') return [32, 40];
  if (role.startsWith('dwelling')) return [12, 18];
  const side = Math.sqrt(((buildingTypeOf(culture, role).area ?? 600) / 2) * 1.6);
  return [Math.max(10, Math.round(side)), Math.max(16, Math.round(side * 1.3))];
}

export function buildingDefaults(culture: string, role: string, seed: string) {
  const rng = new Rng(seed).fork('lot');
  const [width, depth] = lotOf(culture, role);
  return { width: Math.min(200, Math.round(width * rng.range(0.85, 1.35))), depth: Math.min(200, Math.round(depth * rng.range(0.9, 1.3))), wealth: rng.range(0.2, 0.9) };
}
