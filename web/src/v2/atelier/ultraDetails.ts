import { material, stone, zinc, oak, facade, type Facade, lantern, ivy, planter } from './facadeFittings';
import { facadeProgramme } from './facadeProgramme';
import { houseWallStyle } from '../../render/houseWallArt';
import { Rng } from '../../gen/core/rng';
import { RoofBuilder } from '../../render/city3d/roofGeometry';
import { familyOf } from '../interiors/families';
import { alongWall, stretches, wallsOf, type Wall } from '../interiors/walls';
import { habitat } from './habitat';
import { traditionOf } from './projection';
import type { Design, InteriorPlan, Point, Shape } from './types';

type Interval = [number, number];

function approach(wall: Wall): Point[][] {
  return wall.openings.flatMap(({ door, from, to }) => (door ? [[alongWall(wall, from - 0.28), alongWall(wall, to + 0.28), alongWall(wall, to + 0.28, -0.95), alongWall(wall, from - 0.28, -0.95)]] : []));
}

function moulding(mesh: RoofBuilder, f: Facade, [lo, hi]: Interval, z: number, profile: readonly Interval[], body: string, lip: string) {
  const back = profile[0][0];
  const middle = (lo + hi) / 2;
  for (let i = 1; i < profile.length; i++) {
    const [out0, h0] = profile[i - 1],
      [out1, h1] = profile[i];
    const lower = z + h0,
      upper = z + h1;
    const finish = i >= profile.length - 2 ? lip : body;
    mesh.gable([f.p(lo, lower, out0), f.p(hi, lower, out0), f.p(hi, upper, out1), f.p(lo, upper, out1)], finish, f.p(middle, z, back - 1));
    for (const [end, inset] of [
      [lo, 1],
      [hi, -1],
    ]) {
      const points = [f.p(end, lower, out0), f.p(end, upper, out1)];
      if (out1 !== back) points.push(f.p(end, upper, back));
      if (out0 !== back) points.push(f.p(end, lower, back));
      mesh.gable(points, finish, f.p(end + inset, z, 0));
    }
  }
}

type ReliefKind = 'stone' | 'brick' | 'wood' | 'render' | 'metal';
const reliefFinishes: Record<ReliefKind, [string, string, string]> = {
  stone: ['moulded-stone', 'b7a58d', 'c5b399'],
  brick: ['pressed-brick', '9c6148', 'ad7154'],
  wood: ['carved-timber', '684f39', '8a6746'],
  render: ['rendered-course', 'b4a388', 'c4b598'],
  metal: ['folded-drip-cap', '727876', '9a9f98'],
};

function wallRelief(mesh: RoofBuilder, f: Facade, span: Interval, height: number, kind: ReliefKind, elaborate: boolean) {
  const [name, main, edge] = reliefFinishes[kind];
  const face = material(name, main),
    lip = material(name, edge);
  const z = height - 0.39;
  const profile: Interval[] =
    kind === 'metal'
      ? [
          [-0.022, 0],
          [0.073, 0.036],
          [0.073, 0.084],
          [0.048, 0.12],
          [-0.022, 0.143],
        ]
      : kind === 'wood'
        ? [
            [-0.022, 0],
            [0.084, 0.037],
            [0.084, 0.133],
            [0.128, 0.168],
            [0.128, 0.207],
            [-0.022, 0.24],
          ]
        : [
            [-0.022, 0],
            [0.068, 0.036],
            [0.084, 0.09],
            [0.132, 0.125],
            [0.147, 0.184],
            [-0.022, 0.228],
          ];
  moulding(mesh, f, span, z, profile, face, lip);
  if (!elaborate || kind === 'metal' || kind === 'render') return;
  const [lo, hi] = span,
    width = hi - lo;
  const spacing = kind === 'wood' ? 0.62 : kind === 'brick' ? 0.29 : 0.4;
  const count = Math.min(12, Math.max(2, Math.floor(width / spacing)));
  for (let i = 0; i < count; i++) {
    const s = lo + ((i + 0.5) * width) / count;
    if (kind === 'wood') {
      // Square peg heads stand proud of the timber plate at its joint line.
      f.box(s, 0.038, 0.087, 0.026, z + 0.068, 0.04, material('oak-peg-head', 'aa875f'));
    } else {
      // Dentils meet the bottom bevel and leave a shadow between each block.
      const half = kind === 'brick' ? 0.049 : 0.069;
      moulding(
        mesh,
        f,
        [s - half, s + half],
        z - 0.079,
        [
          [-0.016, 0],
          [0.079, 0.044],
          [0.079, 0.1],
          [-0.016, 0.126],
        ],
        face,
        lip,
      );
    }
  }
}

/** Free space between the actual apertures, including their joinery and approach. */
function clearIntervals(wall: Wall): Interval[] {
  return stretches(wall, () => true).map(([lo, hi]) => [lo + (lo === 0 ? 0.26 : 0.53), hi - (hi === wall.length ? 0.26 : 0.53)]);
}

function plaque(f: Facade, x: number, z: number, inn: boolean, ceramic: boolean, modern: boolean) {
  const finish = modern ? zinc : ceramic ? material('glazed-border', '287372') : oak;
  const sign = modern ? material('enamel-sign', '254f57') : ceramic ? material('glazed-tile', 'c5b88b') : material('painted-sign', inn ? '536154' : '824b3b');
  f.box(x, 0.59, 0.038, 0.105, z - 0.21, 0.42, finish);
  f.box(x, 0.52, 0.085, 0.028, z - 0.18, 0.36, sign);
  const mark = material('sign-paint', modern ? 'e1e4dc' : 'e1c98d');
  if (inn) {
    f.front(
      x,
      0.102,
      [
        [-0.09, z + 0.105],
        [0.07, z + 0.105],
        [0.038, z + 0.004],
        [-0.057, z + 0.004],
      ],
      mark,
    );
    f.box(x - 0.01, 0.025, 0.107, 0.012, z - 0.077, 0.1, mark);
    f.box(x - 0.01, 0.115, 0.107, 0.012, z - 0.089, 0.024, mark);
  } else {
    f.front(
      x,
      0.103,
      [
        [-0.12, z],
        [0, z - 0.12],
        [0.12, z],
        [0, z + 0.12],
      ],
      mark,
    );
    f.front(
      x,
      0.107,
      [
        [-0.055, z],
        [0, z - 0.056],
        [0.055, z],
        [0, z + 0.056],
      ],
      sign,
    );
  }
}

function logEnds(mesh: RoofBuilder, f: ReturnType<typeof facade>, wall: Wall, height: number, parts: readonly Shape[]) {
  for (const end of [0, wall.length]) {
    const corner = f.p(end, 0, 0);
    if (
      !parts.some(part =>
        part.outer.some((p, i, ring) => {
          if (Math.hypot(p.x - corner.x, p.y - corner.y) > 0.025) return false;
          const prev = ring[(i + ring.length - 1) % ring.length],
            next = ring[(i + 1) % ring.length];
          const u = prev.x - p.x,
            v = prev.y - p.y,
            x = next.x - p.x,
            y = next.y - p.y;
          return Math.hypot(u, v) > 1 && Math.hypot(x, y) > 1 && Math.abs(u * x + v * y) < 0.04 * Math.hypot(u, v) * Math.hypot(x, y);
        }),
      )
    )
      continue;
    const s = end ? end - 0.25 : 0.25;
    if (!f.supported(s - 0.124, s + 0.124, 0.23) || wall.openings.some(o => o.from < s + 0.17 && o.to > s - 0.17)) continue;
    const parity = Math.abs(wall.along.x) > 0.707 ? 0 : 1;
    for (let i = parity; i < 10 && mesh.faces.length < 880; i += 2) {
      const z = height - ((i + 0.5) * 3) / 11;
      if (z < 0.13) break;
      const depth = 0.154 + 0.029 * Math.sin(13 * i + corner.x + corner.y);
      const ring = (out: number, r: number) =>
        Array.from({ length: 10 }, (_, k) => {
          const angle = (k * Math.PI) / 5;
          return f.p(s + Math.cos(angle) * r, z + Math.sin(angle) * r, out);
        });
      const root = ring(-0.035, 0.126),
        tip = ring(depth, 0.119),
        heart = ring(depth + 0.008, 0.096);
      const back = f.p(s, z, -1);
      for (let j = 0; j < 10; j++) {
        const k = (j + 1) % 10;
        mesh.gable([root[j], root[k], tip[k], tip[j]], oak, f.p(s, z, 0));
        mesh.gable([tip[j], tip[k], heart[k], heart[j]], material('log-rind', '65432c'), back);
      }
      mesh.gable(heart, material('log-end', 'bb895c'), back);
    }
  }
}

/** Close-up props on the measured workshop facade, in ground-relative metres. */
export function ultraDetails(d: Design, plan: InteriorPlan, lift?: (wall: Wall) => number): RoofBuilder {
  const mesh = new RoofBuilder();
  if (d.culture === 'necropolis') return mesh;
  const ground = d.basements ?? plan.ground ?? 0;
  const culture = d.culture === 'maghreb' ? 'medina' : d.culture;
  const style = habitat(culture, d.lot?.wealth ?? 0.5);
  const modern = style.indoorSanitation;
  const fittings = facadeProgramme(d);
  const family = familyOf(d.role);
  const inn = family === 'inn' || family === 'tavern';
  const fort = family === 'fort' || family === 'gate';
  const neglected = d.condition === 'neglected' || d.condition === 'ruin';
  const weathered = d.condition === 'weathered' || neglected;
  const reliefs: (() => void)[] = [];
  const reliefWall = traditionOf(culture === 'medieval-england' ? 'european-organic' : culture).wall;
  let lit = 0,
    signed = false,
    planted = 0,
    vines = 0,
    courses = 0;
  let base = 0;

  for (let i = ground; i < d.levels.length && mesh.faces.length < 1_100; i++) {
    const level = d.levels[i],
      storey = plan.storeys[i];
    if (!storey) break;
    const masonry = fort || family === 'temple' || family === 'church' || family === 'monastery' || ['ashlar', 'stone', 'brick', 'plaster', 'concrete'].includes(level.wallMaterial ?? '') || style.court;
    const frontage = (wall: Wall) => (wall.openings.some(o => o.door?.front) ? 2 : wall.openings.some(o => o.door) ? 1 : 0);
    const outside = wallsOf(storey).filter(wall => wall.outer && !wall.loose);
    const approaches = outside.flatMap(approach);
    const walls = outside.filter(wall => wall.length > 1.15);
    walls.sort((a, b) => frontage(b) - frontage(a) || b.length - a.length);
    for (const wall of walls) {
      if (mesh.faces.length >= 1_100) break;
      const f = facade(mesh, wall, base + (lift?.(wall) ?? 0), level.parts, approaches);
      // Preserve the original seed namespace for existing buildings.
      const rng = new Rng(`${d.massingSeed ?? d.seed}/aaa/${i - ground}/${wall.a.x.toFixed(2)}/${wall.a.y.toFixed(2)}/${wall.length.toFixed(2)}`);
      if (houseWallStyle(culture, level.wallMaterial ?? reliefWall) === 'logs' && wall.length > 1.8) logEnds(mesh, f, wall, level.height, level.parts);
      const clear = clearIntervals(wall);
      const available = (s: number, w: number, depth: number) => clear.some(([lo, hi]) => s - w / 2 >= lo && s + w / 2 <= hi) && f.supported(s - w / 2, s + w / 2, depth);
      const reserved: Interval[] = [];
      const spare = (s: number, w: number) => !reserved.some(([lo, hi]) => s + w / 2 > lo - 0.12 && s - w / 2 < hi + 0.12);
      const occupy = (s: number, w: number) => reserved.push([s - w / 2, s + w / 2]);

      if (i === ground && !neglected && level.height > 2.05) {
        for (const { from, to, door } of wall.openings) {
          if (!door || (!door.front && !fort)) continue;
          const sides = [to + 0.85, from - 0.85];
          for (const s of sides) {
            if (lit >= fittings.count || !available(s, 0.36, 0.56) || !spare(s, 0.36)) continue;
            lantern(mesh, f, s, Math.min(2.15, level.height - 0.42), fittings.light);
            occupy(s, 0.36);
            lit++;
            if (fittings.count < 2) break;
          }
          if (door.front && fittings.signs && !signed) {
            const s = [from - 0.88, to + 0.88, from - 1.54, to + 1.54].find(x => spare(x, 0.61) && available(x, 0.61, 0.14));
            if (s !== undefined) {
              plaque(f, s, Math.min(1.86, level.height - 0.43), inn && !fittings.ceramic, fittings.ceramic, modern);
              occupy(s, 0.61);
              signed = true;
            }
          }
        }
      }

      if (i === ground && fittings.trim && masonry && courses < 24 && level.height > 1.8) {
        for (const [lo, hi] of clear) {
          const width = hi - lo;
          if (width < 0.8 || !f.supported(lo, hi, 0.12)) continue;
          const s = (lo + hi) / 2;
          f.box(s, width, 0.013, 0.08, 0.04, modern ? 0.18 : 0.25, modern ? material('precast-plinth', '92948a') : stone);
          if (!modern) f.box(s, width, 0.035, 0.13, 0.28, 0.065, material('drip-course', 'bca98e'));
          if (++courses >= 24) break;
        }
      }

      if (fittings.plants && planted < 7 && wall.openings.some(o => o.window) && level.height > 2.15) {
        // Keep the entire planting beside the bay. Even low or full-height
        // glazing remains free, and the window can still open outwards.
        const w = modern ? 0.95 : 0.82;
        const s = wall.openings.flatMap(o => (o.window ? [o.to + 0.56 + w / 2, o.from - 0.56 - w / 2] : [])).find(x => spare(x, w) && available(x, w + 0.04, 0.41));
        if (s !== undefined) {
          planter(f, s, w, 0.53, rng, modern, style.dry);
          occupy(s, w);
          planted++;
        }
      }

      if (i === ground && weathered && fittings.ivy && !style.dry && !modern && vines < (neglected ? 3 : 1)) {
        const s = clear.map(([lo, hi]) => lo + Math.min((hi - lo) / 2, 0.76)).find(x => spare(x, 1.24) && available(x, 1.24, 0.2));
        if (s !== undefined && level.height >= 1.8) {
          ivy(f, s, Math.min(level.height - 0.25, rng.range(1.15, neglected ? 3.2 : 2.15)), rng);
          occupy(s, 1.24);
          vines++;
        }
      }

      if (fittings.joists && !masonry && !style.dry && i > ground && courses < 24 && level.height > 1.8 && wall.length > 2.5) {
        // Exposed joist ends are grouped along the floor line on timber work.
        for (const [lo, hi] of clear) {
          const width = hi - lo;
          if (width < 1.12 || !f.supported(lo, hi, 0.18)) continue;
          const count = Math.min(7, Math.floor(width / 0.6));
          for (let k = 0; k < count; k++) {
            const s = lo + ((k + 0.5) * width) / count;
            f.box(s, 0.18, 0.055, 0.161, 0.08, 0.19, oak);
            f.box(s, 0.034, 0.139, 0.02, 0.15, 0.036, material('oak-peg', '52432e'));
          }
          if (++courses >= 24) break;
        }
      }

      if (fittings.trim && d.condition !== 'ruin' && wall.length >= 2 && level.height >= 2.15 && reliefs.length < 12) {
        const wallFinish = level.wallMaterial ?? reliefWall;
        const kind: ReliefKind = /glass|steel/.test(wallFinish) ? 'metal' : /wood|timber|bamboo/.test(wallFinish) ? 'wood' : wallFinish === 'brick' ? 'brick' : /stone|ashlar|coral/.test(wallFinish) ? 'stone' : modern ? 'metal' : 'render';
        // Once the lowest dentil clears the lanterns and lintels the
        // course runs over the whole bay, including above the entrance.
        const span: Interval | undefined =
          level.height >= 2.95 && f.supported(0.14, wall.length - 0.14, 0.16, true)
            ? [0.14, wall.length - 0.14]
            : clear.filter(([lo, hi]) => hi - lo >= Math.max(1.32, wall.length * 0.6) && spare((lo + hi) / 2, hi - lo) && f.supported(lo, hi, 0.16)).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
        if (span) reliefs.push(() => wallRelief(mesh, f, span, level.height, kind, !neglected && (kind === 'wood' || style.wealth >= 0.58)));
      }
    }
    base += level.height;
  }
  for (const draw of reliefs) {
    if (mesh.faces.length >= 1_500) break;
    draw();
  }
  return mesh;
}
