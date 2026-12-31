import { Rng } from '../../gen/core/rng';
import { level, part } from './document';
import { polygon } from './geometry';
import type { Level, Point, Roof } from './types';

const spires = new Set(['arcane_alchemy_tower', 'civic.wizard-tower', 'civic.observatory', 'civic.organic-spire', 'civic.web-spire', 'lore.magic', 'arcane_energy_house', 'arcane_reagent_store']);
export const isSpire = (role: string) => spires.has(role);

/** Build the shaft around a continuous stair. Each projecting chamber
 * has a real chord in common with the core and its own roof surface. */
export function arcaneTower(role: string, culture: string, w: number, d: number, wealth: number, seed: number) {
  if (!isSpire(role) || Math.min(w, d) < 6) return;
  const rng = new Rng('oriel/' + culture + '/' + role + '/' + seed);
  const low = role === 'arcane_reagent_store' || role === 'arcane_energy_house';
  const observatory = role === 'civic.observatory';
  const dry = /medina|persian|ottoman|indian|byzantine|arab/.test(culture);
  const scheme = rng.int(0, 5);
  const total = (low ? 2 : 4) + rng.int(0, 1) + Number(wealth > 0.66 || scheme === 3);
  const radius = Math.max(2.8, Math.min(4.7, Math.min(w, d) * 0.216 + wealth * 0.6));
  const size = (n: number) => Math.round(n * 100) / 100;
  const radiusAt = (i: number) => size(Math.min(Math.min(w, d) * 0.46, Math.max(2.75, radius * (i === 0 ? 1.12 : i === total - 1 ? (scheme === 3 ? 0.8 : 1.18) : scheme === 2 && i === 1 ? 1.13 : 1))));
  const levels: Level[] = [];
  const cover = culture === 'elven' ? 'shingle' : dry ? 'plaster' : rng.pick(['slate', 'lead', 'tile', 'zinc']);
  const start = rng.int(0, 3);
  const hand = rng.chance(0.5) ? 1 : -1;
  for (let i = 0; i < total; i++) {
    const top = i === total - 1;
    const r = radiusAt(i);
    const neck = size(Math.max(1.05, r * 0.355));
    const turn = (q: number, x: number, y: number): Point =>
      [
        { x, y },
        { x: -y, y: x },
        { x: -x, y: -y },
        { x: y, y: -x },
      ][(q + 32) % 4];
    const drum = polygon([0, 1, 2, 3].flatMap(q => [turn(q, r, -neck), turn(q, r, neck), ...[30, 40, 50, 60].map(angle => turn(q, size(Math.cos((angle * Math.PI) / 180) * Math.hypot(r, neck)), size(Math.sin((angle * Math.PI) / 180) * Math.hypot(r, neck))))]));
    const crown: Roof = observatory || dry || (low && scheme % 2 === 0) ? 'dome' : 'cone';
    const core = part(drum);
    core.roof = top ? crown : 'flat';
    core.pitch = top ? (crown === 'cone' ? rng.int(57, 72) : 48) : 0;
    if (top) core.extra = observatory ? 1.3 : rng.int(1, 3);
    const l = level([core], i === 0 ? 4.1 : 3.15);
    l.wallMaterial = culture === 'elven' ? 'timber' : dry ? 'plaster' : 'ashlar';
    l.coverMaterial = cover;
    levels.push(l);
    if (!i) continue;
    const side = start + i * hand;
    const positions =
      scheme === 0
        ? [side]
        : scheme === 1
          ? top
            ? [0, 2, 3]
            : i === 1
              ? [1]
              : []
          : scheme === 2
            ? i % 2
              ? [side, side + 2]
              : []
            : scheme === 3
              ? i === total - 2
                ? [0, 1, 2, 3]
                : []
              : scheme === 4
                ? [start, ...(i === 1 || top ? [start + 1] : [])]
                : top
                  ? []
                  : [side, side + 1];
    for (const q of positions) {
      const roomDepth = Math.min((q % 2 === 0 ? w : d) * 0.5 - r - 0.18, r * rng.range(1.05, 1.58));
      if (roomDepth < 2.1) continue;
      const half = size(Math.min(r * 0.85, roomDepth * 0.68));
      const bay = (x: number, y: number) => turn(q, r + roomDepth * x, y);
      const pod = part(polygon([bay(0, -neck), bay(0.22, -half * 0.91), bay(0.48, -half), bay(0.72, -half * 0.91), bay(0.92, -half * 0.58), bay(1, 0), bay(0.92, half * 0.58), bay(0.72, half * 0.91), bay(0.48, half), bay(0.22, half * 0.91), bay(0, neck)]));
      pod.roof = observatory || rng.chance(dry ? 0.72 : 0.17) ? 'dome' : 'cone';
      pod.pitch = pod.roof === 'dome' ? 42 : rng.int(45, 63);
      if (top) pod.extra = rng.range(0.5, 2);
      l.parts.push(pod);
    }
  }
  return { levels, entrance: { x: 0, y: radiusAt(0) } };
}
