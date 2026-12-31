import { disposition } from './sitePlots';
import { Rng } from '../../gen/core/rng';
import { familyOf } from '../interiors/families';
import { level, part } from './document';
import { polygon } from './geometry';
import { habitat } from './habitat';
import type { Level, Part, Point, Roof } from './types';

type Cap = { roof: Roof; pitch: number; rise: number; cover?: string };
type Vertex = [number, number];

/** Catalogue estates. One unit is a hundredth of the envelope. Each occupied
 * storey has its own connected circulation. The high drums, lanterns and
 * turrets use exposed wall height instead of inventing inaccessible floors. */
export function ceremonial(role: string, culture: string, width: number, depth: number, wealth: number, seed: number): { levels: Level[]; entrance: Point } {
  const rng = new Rng('ceremonial/' + role + '/' + culture + '/' + seed);
  const tomb = familyOf(role) === 'tomb';
  const { dry, court } = habitat(culture, wealth);
  const canopy = culture === 'elven';
  const domed = dry || ['persian', 'byzantine-greek', 'indian-temple', 'ottoman'].includes(culture);
  const formal = rng.chance(court ? 0.8 : canopy ? 0.28 : 0.55);
  const layout = tomb ? disposition(role, culture, seed) : -1;
  const plan = tomb ? (layout === 3 ? 'avenue' : 'cloister') : rng.pick(['forecourt', 'terraces', 'wings', 'avenue', 'cloister', 'courts'] as const);
  const middle = plan === 'wings' || plan === 'terraces';
  const cy = middle ? 50 : rng.int(26, 33);
  const scale = 0.84 + 0.09 * wealth + rng.range(0, 0.06);
  const w = Math.min(width, depth * 1.24, 104) * scale;
  const d = Math.min(depth, width * 1.32, 110) * scale;
  const mirror = rng.pick([-1, 1]);
  const point = (x: number, y: number): Point => ({ x: (x * mirror * w) / 100, y: ((y - 50) * d) / 100 });
  const levels: Level[] = [];
  const storeys = tomb ? 1 : rng.chance(0.2 + 0.65 * wealth) ? 3 : 2;
  const galleryFloors = tomb || !rng.chance(0.2 + 0.7 * wealth) ? 1 : 2;
  const silhouette = rng.fork('silhouette');
  const stone = tomb && domed && silhouette.chance(0.65) ? 'snow' : 'plaster';
  const metal = silhouette.pick(['slate', 'lead', 'zinc']);
  const accent = canopy ? 'shingle' : domed ? stone : metal;
  const high = silhouette.int(8, 12) + Math.round(wealth * 5);
  const peak: Cap = { roof: tomb || domed ? 'dome' : canopy ? 'cone' : silhouette.pick(['cone', 'pyramid', 'dome'] as const), pitch: tomb || domed ? 54 : canopy ? 67 : 57, rise: high, cover: accent };
  const turret: Cap = { roof: domed ? 'dome' : canopy ? 'cone' : silhouette.pick(['cone', 'pyramid'] as const), pitch: domed ? 47 : canopy ? 64 : 56, rise: high * 0.6, cover: accent };
  const hall: Cap = { roof: dry ? 'flat' : canopy ? 'gable' : 'hip', pitch: dry ? 0 : canopy ? 47 : 38, rise: tomb ? 2 : 1 };
  const walk: Cap = { roof: dry ? 'flat' : tomb ? 'barrel' : 'hip', pitch: dry ? 0 : 30, rise: 0 };
  const portal: Cap = { roof: domed ? 'barrel' : 'pyramid', pitch: 45, rise: tomb ? 5 : 3, cover: accent };

  function mass(ring: Vertex[], count: number, cap: Cap, program?: Part['program']) {
    const shape = polygon(ring.map(([x, y]) => point(x, y)));
    for (let i = 0; i < count; i++) {
      const current = (levels[i] ??= level([], i === 0 ? (tomb ? 6.4 : 5) : 4));
      if (!canopy) {
        current.wallMaterial = domed ? 'plaster' : 'ashlar';
        current.coverMaterial = dry ? 'plaster' : metal;
      }
      const p = part(structuredClone(shape));
      if (program) p.program = program;
      if (i === count - 1) {
        p.roof = cap.roof;
        p.pitch = cap.pitch;
        if (cap.rise) p.extra = cap.rise;
        if (cap.cover) p.coverMaterial = cap.cover;
      }
      current.parts.push(p);
    }
  }
  function span(x0: number, y0: number, x1: number, y1: number, floors: number, cap: Cap, program?: Part['program']) {
    mass(
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ],
      floors,
      cap,
      program,
    );
  }
  const pavilion = (x: number, y: number, floors: number, cap: Cap) => {
    const a = canopy || domed ? 3 : 4;
    mass(
      [
        [x - a, y - 7],
        [x + a, y - 7],
        [x + 7, y - a],
        [x + 7, y + a],
        [x + a, y + 7],
        [x - a, y + 7],
        [x - 7, y + a],
        [x - 7, y - a],
      ],
      floors,
      cap,
      'tower',
    );
  };

  // Three smaller memorials with a shared entrance axis. Leave the two
  // extensive processional estates below for a court or a long avenue.
  if (tomb && layout < 3) {
    const vault = (x: number, y: number, r: number, a: number, cap: Cap) =>
      mass(
        [
          [x - a, y - r],
          [x + a, y - r],
          [x + r, y - a],
          [x + r, y + a],
          [x + a, y + r],
          [x - a, y + r],
          [x - r, y + a],
          [x - r, y - a],
        ],
        1,
        cap,
      );
    if (layout === 0) {
      vault(0, 43, 27, 13, { ...peak, rise: 8, pitch: 40 });
      span(-10, 70, 10, 87, 1, { ...hall, roof: dry ? 'flat' : 'gable' }, 'porch');
      span(-9, 5, 9, 16, 1, walk);
      return { levels, entrance: point(0, 87) };
    }
    if (layout === 1) {
      // A tapering sepulchre over a square chamber with clipped corners.
      vault(0, 40, 30, 25, { roof: 'pyramid', pitch: domed ? 43 : 53, rise: 8, cover: dry ? stone : accent });
      for (const sign of [-1, 1]) span(sign * 30, 22, sign * 46, 58, 1, { ...walk, roof: 'flat' });
      span(-13, 70, 13, 91, 1, { ...portal, rise: 1 }, 'porch');
      return { levels, entrance: point(0, 91) };
    }
    // Twin family vaults across a transverse gallery.
    for (const sign of [-1, 1]) vault(sign * 25, 28, 18, 9, { ...peak, pitch: 48, rise: 9 });
    span(-40, 46, 40, 60, 1, walk);
    span(-12, 60, 12, 84, 1, { ...hall, roof: domed ? 'barrel' : 'gable' });
    span(-16, 84, 16, 95, 1, { ...walk, roof: 'flat' }, 'porch');
    return { levels, entrance: point(0, 95) };
  }
  // Four great bays around the audience chamber or burial vault. Shorter
  // arms leave the corner pavilions projecting beyond the principal facade.
  const r = tomb ? 12 : 10;
  const flank = 21;
  const satellites = tomb || formal || rng.chance(0.55);
  const lantern = !tomb && silhouette.chance(0.35 + wealth * 0.6);
  const drum = (radius: number, flat: number): Vertex[] => [
    [-flat, cy - radius],
    [flat, cy - radius],
    [radius, cy - flat],
    [radius, cy + flat],
    [flat, cy + radius],
    [-flat, cy + radius],
    [-radius, cy + flat],
    [-radius, cy - flat],
  ];
  // The axial bays occupy the spandrels of the octagonal drum. These three
  // shapes share exact vertices even after clipping to the editor grid.
  const flat = tomb ? 5 : 6;
  // The crown is an elevated roof over the audience hall, not another
  // occupiable floor needing an impossible stair through the central vault.
  if (tomb) {
    mass(drum(r, flat), storeys, peak);
    for (const sign of [-1, 1]) {
      mass(
        [
          [-r, cy + sign * flank],
          [r, cy + sign * flank],
          [r, cy + sign * flat],
          [flat, cy + sign * r],
          [-flat, cy + sign * r],
          [-r, cy + sign * flat],
        ],
        storeys,
        hall,
      );
    }
  } else {
    // Straight transverse seams leave clearance for the stair landings
    // and partitions on the occupied upper floors of a palace.
    span(-r, cy - r, r, cy + r, storeys, lantern ? { ...peak, pitch: Math.min(70, peak.pitch + 6), rise: high + 2 } : peak);
    span(-r, cy - flank, r, cy - r, storeys, hall);
    span(-r, cy + r, r, cy + flank, storeys, hall);
  }
  for (const sign of [-1, 1]) {
    span(sign * r, cy - r, sign * flank, cy + r, storeys, hall);
    if (!satellites) continue;
    for (const direction of [-1, 1]) {
      // The inner corner is square and closes exactly against both arms.
      // Cutting all four corners would make four triangular shafts.
      const corners: Vertex[] = [
        [r, r],
        [20, r],
        [24, r + 4],
        [24, 20],
        [20, 24],
        [r + 4, 24],
        [r, 20],
      ];
      const cap = tomb ? { ...turret, roof: 'dome' as const, pitch: 43, rise: high * 0.38 } : turret;
      mass(
        corners.map(([x, y]) => [sign * x, cy + direction * y]),
        storeys,
        cap,
        tomb ? undefined : 'tower',
      );
    }
  }

  // Flanking pavilions are fed by the two lateral arms. The galleries can
  // return towards the garden, the street, or both. An avenue leaves the
  // sides open and carries the approach down the main axis instead.
  const closed = plan === 'cloister' || plan === 'courts' || (plan === 'forecourt' && formal);
  const retreat = plan === 'terraces';
  const approach = plan === 'avenue';
  const rear = middle && retreat;
  const spire = { ...turret, rise: tomb ? high + 4 : high * 0.75 };
  const sideFloors = w < 50 ? 1 : Math.min(storeys, galleryFloors);
  const frontage = plan === 'courts' ? 65 : 92;
  for (const sign of [-1, 1]) {
    const x = sign * 42;
    const back = retreat || (plan === 'wings' && sign < 0);
    const forward = closed || plan === 'forecourt' || (plan === 'wings' && sign > 0) || (retreat && formal);
    const elbow = canopy && !closed && !retreat ? rng.int(-8, 8) : 0;
    const edge = cy + elbow;
    mass(
      [
        [sign * flank, cy - 5],
        [sign * 35, edge - 5],
        [sign * 35, edge + 5],
        [sign * flank, cy + 5],
      ],
      sideFloors,
      walk,
    );
    pavilion(x, edge, sideFloors, forward || back ? turret : spire);
    const returnWing = (a: number, b: number) => span(x - 5, a, x + 5, b, sideFloors, walk);
    if (back) {
      returnWing(15, edge - 7);
      pavilion(x, 8, sideFloors, spire);
    }
    if (forward) {
      returnWing(edge + 7, frontage - 7);
      pavilion(x, frontage, sideFloors, plan === 'courts' ? turret : spire);
      if (plan === 'courts') {
        returnWing(frontage + 7, 85);
        pavilion(x, 92, sideFloors, spire);
      }
    }
  }
  function screen(y: number, portalWidth: number) {
    for (const sign of [-1, 1]) span(sign * portalWidth, y - 5, sign * 35, y + 5, sideFloors, walk);
    span(-portalWidth, y - 7, portalWidth, y + 7, sideFloors, portal, 'gate');
  }
  if (rear) {
    // On formal terraces the chapel closes a second, private garden.
    span(-6, 15, 6, cy - flank, 1, walk);
    pavilion(0, 8, 1, turret);
    if (retreat && formal) {
      for (const sign of [-1, 1]) span(sign * 7, 4, sign * 35, 12, 1, walk);
    }
  }
  let front: number;
  if (closed) {
    if (plan === 'courts') screen(frontage, 8);
    screen(92, 10);
    front = 99;
  } else if (approach) {
    span(-7, cy + flank, 7, 82, 1, walk);
    span(-10, 82, 10, 99, 1, portal, 'porch');
    if (plan === 'avenue') {
      const offset = rng.int(23, 32);
      for (const sign of [-1, 1]) {
        span(sign * 10, 85, sign * (offset - 7), 95, 1, walk);
        pavilion(sign * offset, 90, 1, spire);
      }
    }
    front = 99;
  } else {
    front = cy + (formal ? 31 : 34);
    span(-8, cy + flank, 8, front, 1, portal, 'porch');
  }
  return { levels, entrance: point(0, front) };
}
