/**
 * Fortification curtains, towers, gatehouses, works and moats. Called by the City 3D scene adapter and sibling mesh builders.
 * Reads/writes: Reads enclosures and terrain/water inputs; owns a per-call sampled-height cache and local display meshes.
 */
import type { BoundaryLine } from '../craftedBoundaries';
import { moatDecks, moatRevetment, moatWater, moatWorks } from '../city3dMoat';
import { runFrame, runStrip } from '../moatLine';
import { moatForm, moatSpec, moatState, type MoatSpec } from '../moatModel';
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { MaterialPattern, MaterialSlots, Point } from '../../../../rust/bridge/housesContract';
import type { Enclosure } from '../../../../rust/bridge/urban';
import { buildingTint } from '../buildingPalette';
import { townWall, wallChart } from '../boundaryWalls';
import { landGate } from '../gatePassage';
import { enclosurePlan, hasDetail } from '../curtainPlan';
import { City3dHeight } from './types';
import { tinted, hex6, mat, roofMat } from './materials';
import { Curtain, WALL_CHUNK, WallMesh, wallPiece, WallShape, centroid } from './wallGeometry';
import type { CityPaletteLook } from '../style/cityPalette';

const WALL_PATTERN: Record<string, MaterialPattern> = { timber: 'wood', 'timber-earth': 'wood', thorn: 'thatch' };
/** The display pattern of each material of a town wall (boundaryWalls.ts). */
const MASONRY: Record<string, MaterialPattern> = { stone: 'stone', brick: 'tile', earth: 'earth' };
/** The sloping foot of masonry (est.): a fifth as deep as it is high, up to a quarter of the wall and 2.4 m. */
const footRise = (height: number): number => Math.min(0.25 * height, 2.4);

/** The pieces of a circuit and the ground each one read: on another ground, only those that stand on what changed are
 * built again. Valid for the same circuits and colours (seatedMeshes.ts). */
export type WallPieces = Map<string, { ground: number[]; built: PlacedBuilding[] }>;

/** Stone and earth walls take the tone of the town's monuments, brick that of its houses. */
const wallRole = (material: string): string => (material === 'stone' || material === 'earth' ? 'defence' : 'dwelling');

export const ROUND_ROOFED = new Set(['curtain', 'flanked', 'concentric']);

/** Curtains, towers, gatehouses, bastions, outworks and lean-tos of every
 * enclosure. Stone curtains carry a wall walk and merlons; palisades are a
 * timber line (on an earth bank for `gord`); thorn enclosures follow the same gate cuts. */
export function city3dWalls(enclosures: readonly Enclosure[], heightAt?: City3dHeight, key = 'w', culture = '', waterColor?: string | import('../city3dMoat').MoatWaterPaint, engraved = false, stoneLook?: CityPaletteLook['stoneWall'], pieces?: WallPieces): PlacedBuilding[] {
  const out: PlacedBuilding[] = [];
  // The ground under a point is read once per call: the water sheet of a moat and the prisms of a curtain ask for the
  // same corners again and again (each triangle its three, each piece its neighbour's).
  const seated = new Map<number, Map<number, number>>();
  let read: number[] | undefined;
  const g = (p: Point): number => {
    if (!heightAt) return 0;
    let row = seated.get(p.y);
    if (!row) seated.set(p.y, (row = new Map()));
    let h = row.get(p.x);
    if (h === undefined) row.set(p.x, (h = heightAt(p.x, p.y) || 0));
    read?.push(p.x, p.y, h);
    return h;
  };
  /** Builds one piece, or takes it back when the ground it read has not moved. */
  const piece = (id: string, build: () => void): void => {
    const known = pieces?.get(id);
    if (known?.ground.every((h, i, at) => i % 3 !== 2 || g({ x: at[i - 2], y: at[i - 1] }) === h)) {
      out.push(...known.built);
      return;
    }
    const from = out.length;
    read = pieces && [];
    build();
    pieces?.set(id, { ground: read ?? [], built: out.slice(from) });
    read = undefined;
  };
  const push = (b: PlacedBuilding | undefined, lines?: BoundaryLine[]): void => {
    if (!b) return;
    const paint = (id: string): string => {
      const m = /^city3d:(wall|cover):(.+)$/.exec(id);
      if (!m || !culture || m[2].includes('@')) return id;
      const p = buildingTint(culture, m[2], m[2], 0.5, wallRole(m[2]));
      return tinted(id, hex6(m[1] === 'cover' ? p.roof : p.wall));
    };
    out.push({
      ...b,
      ...(lines?.length ? { boundary: { replace: lines.every(l => l.kind === 'thorn'), lines: lines.map(l => ({ ...l, side: paint(l.side), cap: paint(l.cap) })) } } : {}),
      culture: { ...b.culture, culture },
      volumes: b.volumes.map(v => ({ ...v, materials: Object.fromEntries(Object.entries(v.materials).map(([k, id]) => [k, paint(id)])) as unknown as MaterialSlots, roof_mesh: { ...v.roof_mesh, faces: v.roof_mesh.faces.map(f => ({ ...f, material: paint(f.material) })) } })),
    });
  };
  enclosures.forEach((e, ei) => {
    if (e.path.length < 3) return;
    const hedge = e.kind === 'hedge';
    const id = `city3d-wall:${key}:${ei}`,
      curtain = new Curtain(e.path),
      L = curtain.length;
    if (L < (hedge ? 3 : 20)) return;
    const wall = e.kind === 'wall',
      style = e.style || (wall ? 'flanked' : 'palisade');
    const plan = wall && !WALL_PATTERN[e.material ?? ''] ? townWall('', e.material) : undefined,
      stone = wall && plan?.material === 'stone' ? stoneLook : undefined,
      make = plan && !stone ? townWall(culture, e.material) : plan;
    const pattern = make ? MASONRY[make.material] : (WALL_PATTERN[e.material ?? ''] ?? (wall ? 'stone' : 'wood'));
    const width = e.curtain_width_m || (wall ? 3 : 1.5);
    const c = Math.max(width, stone?.curtainWidth ?? 0),
      h = hedge ? (e.curtain_width_m || 1.8) / 2 : wall ? 1.5 + (c - width) / 2 : 0.75,
      H = e.height_m || (hedge ? 1.8 : wall ? 9 : 3.5);
    const side = mat(pattern);
    // Every face of masonry, its walk, merlons and towers keep their courses at true size.
    const charts = (id: string): readonly [number, number] | undefined => {
      const material = /^city3d:wall:(\w+)/.exec(id)?.[1];
      if (!make || !material) return undefined;
      return material === make.material ? wallChart(culture, make) : material === 'earth' ? wallChart(culture, townWall(culture, 'rammed-earth')!) : undefined;
    };
    const top = mat(e.material === 'earth-stone' ? 'earth' : pattern),
      wood = mat('wood'),
      earth = mat('earth');
    // Seen from above a masonry wall must not read as a road: its walk is darker than its faces, its merlons lighter.
    const plainStone = /^city3d:wall:(\w+)$/.exec(top)?.[1],
      masonry = wall && !stone && !engraved && culture && plainStone ? buildingTint(culture, plainStone, plainStone, 0.5, wallRole(plainStone)).wall : undefined,
      shade = (by: number): string => (masonry ? tinted(top, hex6(masonry.map(v => Math.min(1, v * by)))) : top),
      walk = shade(0.72),
      breast = shade(0.94),
      merlon = shade(1.06);
    /** The parapet of a platform: a light band along its edge, with merlons when `toothed`. */
    const parapet = (mesh: WallMesh, ring: readonly Point[], z: number, toothed: boolean): void => {
      if (!masonry || style === 'bastioned' || ring.length < 3) return;
      const c = centroid(ring),
        inner = ring.map(p => {
          const d = Math.hypot(p.x - c.x, p.y - c.y);
          return { x: p.x + ((c.x - p.x) * Math.min(0.7, d * 0.4)) / (d || 1), y: p.y + ((c.y - p.y) * Math.min(0.7, d * 0.4)) / (d || 1) };
        });
      ring.forEach((a, i) => {
        const j = (i + 1) % ring.length,
          b = ring[j],
          length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length < 0.05) return;
        const between = (from: number, to: number): WallShape => {
          const at = (p: Point, q: Point, t: number): Point => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
          return { outer: [at(a, b, from), at(a, b, to), at(inner[i], inner[j], to), at(inner[i], inner[j], from)], holes: [] };
        };
        const block = (shape: WallShape, rise: number, cap: string): void =>
          mesh.prism(
            shape,
            () => z - 0.05,
            () => z + rise,
            side,
            cap,
          );
        block(between(0, 1), 0.3, breast);
        const teeth = toothed ? Math.floor(length / 2.4) : 0;
        for (let k = 0; k < teeth; k++) block(between((k + 0.25) / teeth, (k + 0.75) / teeth), 1, merlon);
      });
    };
    const crest = (rings: WallShape[], height: number, ground: (p: Point) => number, material = side, kind: BoundaryLine['kind'] = 'parapet'): BoundaryLine[] =>
      rings
        .flatMap(shape => [shape.outer, ...shape.holes])
        .filter(r => r.length >= 3)
        .map(r => ({ points: [...r, r[0]].map(p => ({ ...p, g: ground(p) })), closed: true, kind, height, half: 0.15, side: material, cap: top }));
    // Openings: land gates over their passage width, water gates over the river arc.
    const gatehouses = e.gatehouses ?? [],
      cuts: [number, number][] = [];
    for (const gh of gatehouses)
      if (gh.kind === 'water' || gh.kind === 'shore') {
        let a = curtain.project(gh.passage[0]),
          b = curtain.project(gh.passage[1]);
        if (gh.kind !== 'shore' && (((b - a) % L) + L) % L > L / 2) [a, b] = [b, a];
        cuts.push([a, a + ((((b - a) % L) + L) % L)]);
      }
    let plain = false;
    e.gates.forEach((q, gi) => {
      if (gatehouses.some(gh => ['water', 'shore'].includes(gh.kind) && gh.passage.some(p => Math.hypot(p.x - q.x, p.y - q.y) < 2))) return;
      const s = curtain.project(q);
      // The passage where it crosses the inner and outer faces of the curtain (oblique or bent streets).
      const gate = landGate(e, gi, curtain.tangentAt(s), -h, c - h, !hasDetail(e));
      cuts.push([s + gate.lo, s + gate.hi]);
      plain ||= gate.plain;
    });
    const norm = cuts
      .flatMap(([a, b]): [number, number][] => {
        const k = Math.floor(a / L) * L;
        a -= k;
        b -= k;
        return b > L
          ? [
              [a, L],
              [0, b - L],
            ]
          : [[a, b]];
      })
      .sort((x, y) => x[0] - y[0]);
    const merged: [number, number][] = [];
    for (const cut of norm) {
      const last = merged[merged.length - 1];
      if (last && cut[0] <= last[1]) last[1] = Math.max(last[1], cut[1]);
      else merged.push([cut[0], cut[1]]);
    }
    const runs: [number, number][] = [];
    if (!merged.length) runs.push([0, L]);
    else
      for (let i = 0; i < merged.length; i++) {
        const s0 = merged[i][1],
          s1 = i + 1 < merged.length ? merged[i + 1][0] : merged[0][0] + L;
        if (s1 - s0 > 0.5) runs.push([s0, s1]);
      }
    // Curtain: wall walk at ground + height, merlons on the outer edge.
    const crenel = wall && style !== 'bastioned' && !stone?.plainCap,
      battered = make?.material === 'stone' || make?.material === 'brick';
    let chunk = 0;
    for (const [r0, r1] of runs) {
      const k = Math.max(1, Math.ceil((r1 - r0) / WALL_CHUNK));
      for (let j = 0; j < k; j++) {
        const curtainId = `${id}:curtain:${chunk++}`;
        piece(curtainId, () => {
          const s0 = r0 + ((r1 - r0) * j) / k,
            s1 = r0 + ((r1 - r0) * (j + 1)) / k,
            mesh = new WallMesh(charts);
          const at = style === 'gord' ? c - h - 0.7 : -0.2;
          const stations = curtain.stations(s0, s1, 6);
          const offset = hedge || wall ? c / 2 - h : at + 0.2;
          const points = stations.map(({ p, o }) => {
            const q = { x: p.x + o.x * offset, y: p.y + o.y * offset };
            return { ...q, g: g(q), mx: o.x, my: o.y };
          });
          const line: BoundaryLine = {
            points,
            kind: hedge ? (culture === 'kraal' || e.material === 'thorn' ? 'thorn' : 'hedge') : wall ? (/earth|bastion/.test((e.material ?? '') + ' ' + style) ? 'bank' : 'curtain') : 'palisade',
            height: H,
            half: hedge || wall ? c / 2 : 0.2,
            side: wall ? side : wood,
            cap: top,
          };
          if (hedge) {
            const brush = culture === 'kraal' || e.material === 'thorn';
            line.side = brush ? 'city3d:detail:thorn-base@776c50' : 'city3d:yard:hedge@547447';
            line.cap = brush ? 'city3d:detail:dry-brush@92835d' : 'city3d:yard:hedge@758750';
            mesh.prism(
              curtain.strip(s0, s1, -h, c - h),
              p => g(p) - 0.22,
              p => g(p) + H * 0.52,
              line.side,
              line.side,
            );
            // A laid hedge tapers towards an uneven crown. Sample absolute coordinates
            // for repeatable joins between chunks, and close the exposed ends at gates.
            const cross = curtain.stations(s0, s1, 2.4).map(({ p, o }) => {
              const twist = Math.sin(p.x * 0.67 + p.y * 0.41),
                lift = Math.cos(p.y * 0.69 - p.x * 0.37);
              const at = (fraction: number, z: number) => {
                const q = { x: p.x + o.x * (offset + c * fraction), y: p.y + o.y * (offset + c * fraction) };
                return { ...q, z: g(q) + H * z };
              };
              return [at(-0.5, 0.5), at(-0.28 + 0.025 * twist, 0.76), at(0.08 * twist, 0.94 + 0.07 * lift), at(0.27 + 0.025 * twist, 0.77), at(0.5, 0.5)];
            });
            for (let i = 1; i < cross.length; i++) for (let r = 0; r < 4; r++) mesh.add([cross[i - 1][r], cross[i][r], cross[i][r + 1], cross[i - 1][r + 1]], r === 1 || r === 2 ? line.cap : line.side);
            mesh.add([...cross[0]].reverse(), line.side);
            mesh.add(cross[cross.length - 1], line.side);
          } else if (wall) {
            mesh.prism(
              curtain.strip(s0, s1, -h, c - h),
              p => g(p) - 1,
              p => g(p) + H,
              side,
              crenel ? walk : top,
            );
            if (masonry && battered) {
              const face = curtain.stations(s0, s1, 8),
                rise = footRise(H);
              mesh.foot(
                face.map(({ p, o }) => ({ x: p.x + o.x * (c - h), y: p.y + o.y * (c - h) })),
                face.map(({ o }) => o),
                face.map(({ s }) => s),
                rise / 5,
                rise,
                H,
                g,
                side,
                j === 0 || j === k - 1,
              );
            }
            if (stone?.fineCrenels) {
              const rim = `city3d:detail:stone-wall-rim@${stone.edge.slice(1)}`;
              const fine = 'city3d:detail:stone-wall-merlon@a59b83';
              for (const [low, high] of [
                [-h, -h + 0.39],
                [c - h - 0.39, c - h],
              ]) {
                mesh.prism(
                  curtain.strip(s0, s1, low, high),
                  p => g(p) + H,
                  p => g(p) + H + 0.14,
                  rim,
                  rim,
                );
              }
              for (let s = Math.ceil((s0 + 0.3) / 2.45) * 2.45; s + 1.25 < s1; s += 2.45) {
                mesh.prism(
                  curtain.strip(s, s + 1.25, c - h - 1.32, c - h - 0.39, 2),
                  p => g(p) + H - 0.04,
                  p => g(p) + H + 0.73,
                  fine,
                  fine,
                );
              }
            }
            if (masonry && crenel)
              mesh.prism(
                curtain.strip(s0, s1, c - h - 0.6, c - h),
                p => g(p) + H - 0.05,
                p => g(p) + H + 0.3,
                side,
                breast,
              );
            if (crenel)
              for (let s = s0 + 0.6; s + 1.2 < s1; s += 2.4)
                mesh.prism(
                  curtain.strip(s, s + 1.2, c - h - 0.6, c - h, 2),
                  p => g(p) + H - 0.05,
                  p => g(p) + H + 1,
                  side,
                  masonry ? merlon : side,
                );
          } else {
            let base = -0.5;
            if (style === 'gord') {
              mesh.prism(
                curtain.strip(s0, s1, -h, c - h),
                p => g(p) - 0.5,
                p => g(p) + 1.5,
                earth,
                earth,
              );
              base = 1.3;
            }
            mesh.prism(
              curtain.strip(s0, s1, at, at + 0.4),
              p => g(p) + base,
              p => g(p) + H,
              wood,
              wood,
            );
          }
          push(wallPiece(curtainId, `${style}:curtain`, mesh, hedge ? 'thatch' : wall ? pattern : 'wood'), [line]);
        });
      }
    }
    if (wall && plain) {
      const plan = enclosurePlan(e);
      const jambs = plan?.jambs ?? [];
      for (const [j, jamb] of jambs.entries()) {
        const mesh = new WallMesh(charts);
        mesh.prism(
          jamb,
          p => g(p) + H - 0.2,
          p => g(p) + H + 1,
          side,
          wood,
        );
        push(wallPiece(`${id}:jamb:${j}`, `${style}:jamb`, mesh, pattern));
      }
      // Only a matched pair of plain jambs can support a timber lintel.
      // Keep the entire walk solid overhead, including at a sloping approach.
      const supported = (p: Point) => jambs.some(({ outer: [a, , , b] }) => Math.hypot((a.x + b.x) / 2 - p.x, (a.y + b.y) / 2 - p.y) < 0.01);
      for (const [j, [a, b]] of (plan?.gates ?? []).entries()) {
        const span = Math.hypot(b.x - a.x, b.y - a.y);
        if (span < 2 || span > 8 || !supported(a) || !supported(b)) continue;
        const dx = (b.x - a.x) / span,
          dy = (b.y - a.y) / span;
        const half = Math.min(1.3, c * 0.35);
        const point = (x: number, y: number) => ({ x: a.x + dx * x - dy * y, y: a.y + dy * x + dx * y });
        const outer = [point(-0.3, -half), point(span + 0.3, -half), point(span + 0.3, half), point(-0.3, half)];
        const base = Math.max(...outer.map(g), g(point(span / 2, 0))) + Math.max(4, H - 0.8);
        if (base > Math.min(g(a), g(b)) + H + 0.9) continue;
        const mesh = new WallMesh();
        mesh.prism(
          { outer, holes: [] },
          () => base,
          () => base + 1.5,
          wood,
          wood,
          true,
        );
        push(wallPiece(`${id}:lintel:${j}`, `${style}:lintel`, mesh, 'wood'));
      }
    }
    // Towers: a flat platform; a cone on the corner and gate towers of the European round styles.
    (e.towers_detail ?? []).forEach((t, ti) => {
      const ring = t.footprint?.outer;
      if (!ring || ring.length < 3) return;
      const towerId = `${id}:tower:${ti}`;
      piece(towerId, () => {
        const mesh = new WallMesh(charts),
          z = g(t.center) + (t.height_m || H + 3),
          low = Math.min(...ring.map(g)) - 1;
        mesh.prism(
          { outer: ring, holes: [] },
          () => low,
          () => z,
          wall ? side : wood,
          wall ? (style === 'bastioned' ? top : walk) : wood,
        );
        if (masonry && battered) {
          const around = new Curtain(ring),
            closed = [...around.pts, around.pts[0]],
            base = Math.min(...ring.map(g)),
            rise = footRise(z - base);
          mesh.foot(closed, [...around.miters, around.miters[0]], around.cum, rise / 5, rise, z - base, () => base, side);
        }
        if (!stone?.plainCap && t.shape === 'round' && wall && ROUND_ROOFED.has(style) && t.kind !== 'flank') mesh.cone(ring, z, 1.4 * t.radius_m, roofMat('tile'));
        else if (wall) parapet(mesh, ring, z, false);
        else if (!wall) mesh.pitched({ outer: ring, holes: [] }, z, 1.6, wood);
        push(
          wallPiece(towerId, `${style}:tower:${t.shape}`, mesh, wall ? pattern : 'wood'),
          crest([t.footprint], t.height_m || H + 3, () => z - (t.height_m || H + 3), wall ? side : wood, wall && !(t.shape === 'round' && ROUND_ROOFED.has(style) && t.kind !== 'flank') && style !== 'bastioned' ? 'battlement' : 'parapet'),
        );
      });
    });
    // Gatehouses: masses either side, a lintel block over the passage; water gates span the river on piers.
    gatehouses.forEach((gh, gi) => {
      if (gh.kind === 'shore') return;
      const mesh = new WallMesh(charts),
        material = gh.kind === 'timber' ? wood : side;
      if (gh.kind === 'water') {
        const [a, b] = gh.passage,
          ground = Math.max(g(a), g(b)),
          zTop = ground + (gh.height_m || H);
        for (const m of gh.masses ?? [])
          mesh.prism(
            m,
            p => g(p) - 1,
            () => zTop,
            material,
            top,
          );
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len >= 0.5) {
          const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len },
            o = curtain.at(curtain.project({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })).o;
          const n = o.x * -u.y + o.y * u.x >= 0 ? { x: -u.y, y: u.x } : { x: u.y, y: -u.x }; // outward side of the span
          const rect = (t0: number, t1: number, d0: number, d1: number): WallShape => ({
            outer: [
              [t0, d0],
              [t1, d0],
              [t1, d1],
              [t0, d1],
            ].map(([t, d]) => ({ x: a.x + u.x * t + n.x * d, y: a.y + u.y * t + n.y * d })),
            holes: [],
          });
          const deck = ground + Math.min(4, Math.max(2.5, (gh.height_m || H) - 3));
          mesh.prism(
            rect(0, len, -h, c - h),
            () => deck,
            () => zTop,
            side,
            top,
            true,
          );
          for (let t = 8; t < len - 3; t += 8) {
            const bed = g({ x: a.x + u.x * t, y: a.y + u.y * t });
            if (deck - bed > 1)
              mesh.prism(
                rect(t - 0.9, t + 0.9, -h + 0.2, c - h - 0.2),
                () => bed - 1,
                () => deck,
                side,
                undefined,
              );
          }
        }
        push(
          wallPiece(`${id}:gate:${gi}`, `${style}:gate:water`, mesh, pattern),
          crest(gh.masses ?? [], zTop - ground, () => ground, material, 'gatehead'),
        );
        return;
      }
      const q = e.gates[gh.gate] ?? gh.passage[0],
        ground = g(q),
        zTop = ground + (gh.height_m || H + 2);
      // Only the masses stand on the ground: the passage between them stays open.
      if (!gh.masses?.length) return;
      const [a, b] = gh.passage;
      const dx = b.x - a.x,
        dy = b.y - a.y,
        span = Math.hypot(dx, dy);
      for (const mass of gh.masses) {
        let shape = mass;
        if (stone?.fineCrenels && span > 0.01) {
          const center = centroid(mass.outer),
            u = { x: dx / span, y: dy / span };
          const transverse = Math.abs((center.x - a.x) * u.y - (center.y - a.y) * u.x);
          const half = Math.min(4.5, Math.max(2.4, transverse - gh.passage_width_m * 0.5 + 0.35));
          shape = {
            outer: [
              [-half, -half],
              [half, -half],
              [half, half],
              [-half, half],
            ].map(([x, y]) => ({ x: center.x + x * u.x - y * u.y, y: center.y + x * u.y + y * u.x })),
            holes: [],
          };
        }
        mesh.prism(
          shape,
          p => g(p) - 1,
          () => zTop + (stone?.fineCrenels ? 1.15 : 0),
          material,
          gh.kind === 'timber' ? top : walk,
        );
        if (gh.kind !== 'timber' && !(gh.shape?.outer?.length >= 3)) parapet(mesh, shape.outer, zTop, true);
      }
      const clear = Math.min(5.5, Math.max(3, zTop - ground - 2));
      if (gh.shape?.outer?.length >= 3) {
        const lintel = stone?.fineCrenels ? 'city3d:detail:stone-wall-gate-lintel@b9a489' : masonry && gh.kind !== 'timber' ? walk : wood;
        mesh.prism(
          gh.shape,
          () => ground + clear,
          () => zTop,
          material,
          lintel,
          true,
        );
        if (gh.kind === 'timber') mesh.pitched(gh.shape, zTop, 2, wood);
        else if (style === 'wengcheng') mesh.pitched(gh.shape, zTop, 3.5, roofMat('tile'));
        else parapet(mesh, gh.shape.outer, zTop, true);
      }
      push(
        wallPiece(`${id}:gate:${gi}`, `${style}:gate:${gh.kind}`, mesh, gh.kind === 'timber' ? 'wood' : pattern),
        crest(masonry && gh.kind !== 'timber' && gh.shape?.outer?.length >= 3 ? [gh.shape] : (gh.masses ?? []), zTop - ground, () => ground, material, 'gatehead'),
      );
    });
    // Bastions and outworks (the glacis stays on the plan), draped like the curtain.
    const works = [...(e.bastions ?? []).map(w => ({ ...w, kind: 'bastion' })), ...(e.outworks ?? []).filter(w => w.kind !== 'glacis')];
    works.forEach((w, wi) => {
      if (!w.shape?.outer || w.shape.outer.length < 3) return;
      const mesh = new WallMesh(charts),
        height = w.height_m || 0.8 * H;
      mesh.prism(
        w.shape,
        p => g(p) - 1,
        p => g(p) + height,
        side,
        top,
      );
      push(wallPiece(`${id}:${w.kind}:${wi}`, `${style}:${w.kind}`, mesh, pattern), crest([w.shape], height, g));
    });
    // Moat: the terrain digs the ground from the stations of its runs (ui/urbanGroundCuts.ts); the water of each reach, the
    // facing of a revetted ditch, its dams, sluices and bridges are here (city3dMoat.ts). A circuit without runs has no moat.
    const moatRuns = e.moat?.runs ?? [];
    if (moatRuns.length) {
      const form = moatForm(e),
        moat = moatSpec(e as Enclosure & { moat?: MoatSpec }),
        town = moatState({ moat }),
        depth = e.moat?.depth_m || form.depthM,
        timber = form.revetment === 'timber',
        // The ditch is faced like its wall; in stone where the wall is of earth.
        built = make && make.material !== 'earth' ? make : townWall(culture, 'stone')!,
        faced = mat(MASONRY[built.material]),
        courses = wallChart(culture, built);
      moatRuns.forEach((run, ri) =>
        piece(`${id}:ditch:${ri}`, () => {
          const frame = runFrame(run, g, depth);
          if (!frame) return;
          const water = new WallMesh();
          for (const strip of moatWater(run, frame, form, depth, (pts, material) => water.add(pts, material), waterColor, town, engraved)) water.footprint.push(strip);
          push(wallPiece(`${id}:ditch:${ri}`, `${style}:ditch:water`, water, 'earth'));
          if (form.revetment === 'earth') return;
          const facing = new WallMesh(timber ? undefined : () => courses);
          moatRevetment(
            run,
            frame,
            form,
            (e.moat?.crossings ?? []).filter(c => c.run === ri),
            (pts, material, place) => facing.add(pts, material, place),
            timber ? wood : faced,
            timber ? wood : faced,
          );
          facing.footprint.push(runStrip(run));
          push(wallPiece(`${id}:revetment:${ri}`, `${style}:revetment:${form.revetment}`, facing, timber ? 'wood' : MASONRY[built.material]));
        }),
      );
      const hydraulics = new WallMesh(() => courses);
      if (moatWorks(moat, depth, g, (shape, zb, zt, s, cap, under) => hydraulics.prism(shape, zb, zt, s, cap, under), faced, faced)) push(wallPiece(`${id}:moat-works`, `${style}:moat-works`, hydraulics, MASONRY[built.material]));
      // Bridges over the dug moat at its bridge crossings, standing on the undug ground.
      const decks = new WallMesh(charts);
      if (moatDecks(e.moat, g, (shape, zb, zt, s, cap, under) => decks.prism(shape, zb, zt, s, cap, under), wall ? side : wood, wall ? top : wood)) push(wallPiece(`${id}:moat-bridge`, `${style}:moat-bridge`, decks, wall ? pattern : 'wood'));
    }
    // Lean-tos against the outer face: low walls under a pitched roof.
    (e.attached ?? []).forEach((a, ai) => {
      if (!a.shape?.outer || a.shape.outer.length < 3) return;
      const mesh = new WallMesh(),
        eave = g(centroid(a.shape.outer)) + Math.max(2.4, (a.height_m || 5) - 1.6);
      mesh.prism(
        a.shape,
        p => g(p) - 0.5,
        () => eave,
        mat('plain'),
        undefined,
      );
      mesh.pitched(a.shape, eave, 1.6, roofMat('tile'));
      push(wallPiece(`${id}:lean-to:${ai}`, `${style}:lean-to`, mesh, 'plain'));
    });
  });
  return out;
}
