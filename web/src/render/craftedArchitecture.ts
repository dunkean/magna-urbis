import type { SiteUse } from './siteArchitecture';
import type { Point, Vertex3 } from '../../../rust/bridge/housesContract';
import type { BuildingTriangle, BuildingVector, OverviewVolume } from './urbanBuildingGeometry';
import { LIT_WINDOW, OPENING } from './city3d/materials';
import { craftedCrown } from './craftedCrown';
import { craftedRoofFitting } from './craftedRoofFitting';
import { craftedTidal } from './craftedTidal';
import { hash } from './city3d/massing';
import { frontPaint, frontTimber } from './houseFrontPaint';
import { wallFrame } from './houseFrontTimber';
import { plasteredTimber } from './houseWallArt';

type Quad = (a: BuildingVector, b: BuildingVector, c: BuildingVector, d: BuildingVector, material: string) => void;
const finish = (name: string, hex: string) => 'city3d:detail:' + name + '@' + hex;

/** Frames follow the four corners of the existing opening, including the lean on a battered wall. */
function joinery(points: Vertex3[], outward: number, culture: string, volume: OverviewVolume, quad: Quad, entry = false, hoodRoom = 0, porch?: Vertex3, use?: SiteUse, infill = false): void {
  const [a, b, c, d] = points,
    w = Math.hypot(b.x - a.x, b.y - a.y),
    h = d.z - a.z;
  if (w < 0.22 || h < 0.3 || Math.abs(a.z - b.z) > 0.02 || Math.abs(c.z - d.z) > 0.02) return;
  const nx = (outward * (b.y - a.y)) / w,
    ny = (-outward * (b.x - a.x)) / w;
  const at = (u: number, v: number, depth: number): BuildingVector => {
    const t = v / h,
      s = u / w;
    return [a.x + s * (b.x - a.x) + t * (d.x - a.x + s * (c.x - d.x - b.x + a.x)) + depth * nx, a.y + s * (b.y - a.y) + t * (d.y - a.y + s * (c.y - d.y - b.y + a.y)) + depth * ny, a.z + v];
  };
  const door = entry || Math.abs(a.z - volume.z_m) < 0.18,
    tibetan = culture.includes('tibetan'),
    lattice = /chinese|japan|korea|newar|bhutan/.test(culture),
    industrial = /cyber|future|solarpunk|orbital|industrial|arcolog|diesel|space-/.test(culture),
    paint = frontPaint(volume.id, culture),
    lagoon = culture === 'venetian-lagoon',
    jamb = finish('jamb', hoodRoom ? (lagoon ? 'ded4be' : 'bea889') : tibetan ? '57453c' : paint.jamb),
    head = finish('lintel', hoodRoom ? (lagoon ? 'e4dcca' : 'c8b69a') : tibetan ? '955641' : paint.head),
    pane = finish('sash', paint.sash);
  const trim = Math.min(w * 0.12, tibetan ? 0.15 : 0.095 * Math.max(1, Math.min(2.5, w))),
    sillZ = door ? 0 : -trim * 0.9;
  // Keep a narrow light through the thickness of a fortified wall. The projected stone
  // meets the actual aperture, including the inward lean of a tower face.
  if (use === 'gate' && !door && w > 0.3 && !industrial) {
    const slit = Math.min(0.19, w * 0.26),
      left = (w - slit) / 2,
      right = left + slit;
    const reveal = Math.min(0.12, w * 0.15),
      ashlar = volume.materials.coating;
    quad(at(-0.012, 0, 0.08), at(left - reveal, 0, 0.08), at(left - reveal, h, 0.08), at(-0.012, h, 0.08), ashlar);
    quad(at(left - reveal, 0, 0.08), at(left, 0, 0.008), at(left, h, 0.008), at(left - reveal, h, 0.08), ashlar);
    quad(at(right, 0, 0.008), at(right + reveal, 0, 0.08), at(right + reveal, h, 0.08), at(right, h, 0.008), ashlar);
    quad(at(right + reveal, 0, 0.08), at(w + 0.012, 0, 0.08), at(w + 0.012, h, 0.08), at(right + reveal, h, 0.08), ashlar);
    return;
  }
  // Splayed inner cheeks meet the glass; the lip catches light on its upper edge.
  quad(at(-trim, sillZ, 0.065), at(0, 0, 0.004), at(0, h, 0.004), at(-trim, h, 0.065), jamb);
  quad(at(w, 0, 0.004), at(w + trim, sillZ, 0.065), at(w + trim, h, 0.065), at(w, h, 0.004), jamb);
  const beam = (u0: number, u1: number, v0: number, v1: number, depth: number, mat: string): void => {
    quad(at(u0, v0, depth), at(u1, v0, depth), at(u1, v1, depth), at(u0, v1, depth), mat);
    quad(at(u0, v1, depth), at(u1, v1, depth), at(u1, v1, -0.018), at(u0, v1, -0.018), mat);
    if (infill) return;
    quad(at(u0, v0, -0.018), at(u0, v0, depth), at(u0, v1, depth), at(u0, v1, -0.018), mat);
    quad(at(u1, v0, depth), at(u1, v0, -0.018), at(u1, v1, -0.018), at(u1, v1, depth), mat);
  };
  beam(-trim * 1.55, w + trim * 1.55, h, h + trim * (tibetan ? 1.8 : 1.12), tibetan ? 0.16 : 0.105, head);
  if (!door && paint.shutter && !hoodRoom && (!use || use === 'home' || use === 'hall') && w > 0.5) {
    // Two open leaves on the wall, for the ends of the sill.
    const leaf = finish('shutter', paint.shutter),
      wide = Math.min(0.44 * w, 0.42);
    quad(at(-trim * 1.4, sillZ - 0.025, 0.13), at(w + trim * 1.4, sillZ - 0.025, 0.13), at(w + trim * 1.4, 0.005, 0.13), at(-trim * 1.4, 0.005, 0.13), jamb);
    quad(at(-trim * 1.4, 0.005, 0.13), at(w + trim * 1.4, 0.005, 0.13), at(w + trim * 1.4, 0.005, -0.018), at(-trim * 1.4, 0.005, -0.018), jamb);
    quad(at(-trim - wide, 0.01, 0.045), at(-trim, 0.01, 0.07), at(-trim, h - 0.01, 0.07), at(-trim - wide, h - 0.01, 0.045), leaf);
    quad(at(w + trim, 0.01, 0.07), at(w + trim + wide, 0.01, 0.045), at(w + trim + wide, h - 0.01, 0.045), at(w + trim, h - 0.01, 0.07), leaf);
  } else if (!door) beam(-trim * 1.4, w + trim * 1.4, sillZ - 0.025, 0.005, 0.13, jamb);
  if (!door && hoodRoom) {
    const spring = h + trim * 1.12,
      thick = Math.min(0.125, w * 0.12);
    const rise = Math.min(w * (lagoon ? 0.57 : 0.42), hoodRoom - trim * 1.12 - thick);
    if (rise > 0.05) {
      // Istrian ogee or a relieving arch of brick and limestone built on the actual window head.
      const course = lagoon
        ? [
            [0, 0],
            [0.09, 0.3],
            [0.24, 0.52],
            [0.39, 0.65],
            [0.5, 1],
            [0.61, 0.65],
            [0.76, 0.52],
            [0.91, 0.3],
            [1, 0],
          ]
        : [
            [0, 0],
            [0.038, 0.38],
            [0.146, 0.71],
            [0.31, 0.92],
            [0.5, 1],
            [0.69, 0.92],
            [0.854, 0.71],
            [0.962, 0.38],
            [1, 0],
          ];
      const hood = finish(lagoon ? 'istrian-hood' : 'brick-arch', lagoon ? 'e5d9c4' : 'ae674c');
      const rim = (i: number, outside: boolean, depth: number) => {
        const [u, v] = course[i];
        return at(u * w + (outside ? thick * (u * 2 - 1) : 0), spring + v * (rise + (outside ? thick : 0)), depth);
      };
      for (let i = 1; i < course.length; i++) {
        const m = lagoon || i % 2 ? hood : head,
          j = i - 1;
        quad(rim(j, true, 0.144), rim(i, true, 0.144), rim(i, false, 0.144), rim(j, false, 0.144), m);
        quad(rim(j, false, 0.024), rim(i, false, 0.024), rim(i, false, 0.144), rim(j, false, 0.144), m);
        quad(rim(j, true, 0.144), rim(i, true, 0.144), rim(i, true, 0.024), rim(j, true, 0.024), m);
      }
    }
  }
  const bar = (u0: number, u1: number, v0: number, v1: number, mat: string): void => quad(at(u0, v0, 0.023), at(u1, v0, 0.023), at(u1, v1, 0.023), at(u0, v1, 0.023), mat);
  if ((use === 'stores' || use === 'birds') && !door) {
    const material = industrial ? finish('metal-louvre', '697780') : finish('timber-louvre', '806b51');
    const n = Math.max(3, Math.min(7, Math.round(h / 0.23)));
    for (let k = 0; k < n; k++) {
      const z = (k * h) / n;
      quad(at(0.015, z + 0.01, 0.085), at(w - 0.015, z + 0.01, 0.085), at(w - 0.015, z + (h / n) * 0.89, 0.025), at(0.015, z + (h / n) * 0.89, 0.025), material);
    }
    return;
  }
  if (door) {
    // An inset wooden leaf below its transom; the old deep opening remains visible in the reveal.
    const leaf = finish('door', paint.door);
    bar(0.045, w - 0.045, 0.025, h * 0.83, leaf);
    bar(0.065, w - 0.065, h * 0.83 + 0.015, h * 0.83 + 0.06, pane);
    if (volume.premiumJoinery && h > 1.4 && w > 0.54) {
      // Work directly on the existing leaf. Its depth, swing side and
      // threshold are shared with the city entry, including raised doors.
      const iron = finish('iron', industrial ? '929b9b' : '312e28');
      const brass = finish('boss', industrial ? 'dbe2dd' : 'c39956');
      const leaves = w >= 1.65 ? 2 : 1;
      const span = (w - 0.1) / leaves;
      for (let i = 0; i < leaves; i++) {
        const hinge = i ? w - 0.05 : 0.05,
          sign = i ? -1 : 1;
        const x = (t: number) => hinge + sign * span * t;
        if (!industrial) {
          const boards = Math.min(12, Math.ceil(span / 0.16));
          for (let j = 1; j < boards; j++) beam(x(j / boards) - 0.005, x(j / boards) + 0.005, 0.04, h * 0.82, 0.026, iron);
          for (const z of [h * 0.19, h * 0.66]) {
            beam(Math.min(x(0), x(0.59)), Math.max(x(0), x(0.59)), z - 0.033, z + 0.033, 0.042, iron);
            for (const t of [0.09, 0.3, 0.53]) beam(x(t) - 0.014, x(t) + 0.014, z - 0.014, z + 0.014, 0.049, brass);
          }
        }
        const u = x(0.84),
          z = Math.min(h * 0.42, 1.05);
        beam(u - 0.038, u + 0.038, z - 0.102, z + 0.102, 0.043, iron);
        beam(u - 0.024, u + 0.024, z - 0.025, z + 0.025, 0.094, brass);
        beam(u - 0.079, u + 0.079, z - 0.014, z + 0.014, 0.105, brass);
      }
    }
    const underPorch = porch && Math.hypot((a.x + b.x) / 2 - porch.x, (a.y + b.y) / 2 - porch.y, a.z - porch.z) < 0.19;
    if (industrial && !underPorch) {
      // A folded sheet canopy on two diagonal brackets over the street door.
      const far = 0.56,
        high = h + trim * 2.6;
      quad(at(-0.22, high + 0.12, 0.025), at(w + 0.22, high + 0.12, 0.025), at(w + 0.22, high, far), at(-0.22, high, far), head);
      quad(at(-0.22, high - 0.07, far), at(w + 0.22, high - 0.07, far), at(w + 0.22, high, far), at(-0.22, high, far), jamb);
      for (const u of [-0.08, w + 0.08]) quad(at(u, h - 0.21, 0.04), at(u, high - 0.06, far - 0.08), at(u, high, far - 0.08), at(u, h - 0.15, 0.04), jamb);
    }
  } else if (w > 0.64 && (lattice || industrial || tibetan || /europe|tudor|elven|wizard|gothic|norse/.test(culture))) {
    bar(w * 0.5 - 0.022, w * 0.5 + 0.022, 0, h, pane);
    if (volume.premiumJoinery && !industrial) {
      // Fine glazing bars sit behind the structural mullion.
      for (const x of [0.25, 0.75]) bar(w * x - 0.008, w * x + 0.008, 0.012, h - 0.012, pane);
      for (const y of [0.23, 0.46]) bar(0.012, w - 0.012, h * y - 0.008, h * y + 0.008, pane);
    }
    const v = h * (lattice ? 0.65 : 0.72);
    bar(0.012, w - 0.012, v, v + 0.036, pane);
  }
}

/** Gable infill and its roof truss share a plane. The tie beam spans the wall heads and the post meets the ridge. */
function gableFrame(pts: Vertex3[], normal: BuildingVector, quad: Quad): void {
  if (pts.length !== 3) return;
  const [a, b, top] = [...pts].sort((p, q) => p.z - q.z);
  const width = Math.hypot(b.x - a.x, b.y - a.y),
    height = top.z - a.z;
  if (Math.abs(a.z - b.z) > 0.04 || width < 2.8 || height < 1.1) return;
  const ux = (b.x - a.x) / width,
    uy = (b.y - a.y) / width;
  const at = (s: number, z: number, d: number): BuildingVector => [a.x + ux * s + normal[0] * d, a.y + uy * s + normal[1] * d, a.z + z];
  const wood = finish('gable-timber', '604431'),
    apex = (top.x - a.x) * ux + (top.y - a.y) * uy,
    span = Math.min(apex, width - apex);
  if (span < 0.25) return;
  const beam = (s0: number, z0: number, s1: number, z1: number, r: number): void => {
    const len = Math.hypot(s1 - s0, z1 - z0),
      dx = (-(z1 - z0) / len) * r,
      dz = ((s1 - s0) / len) * r;
    quad(at(s0 + dx, z0 + dz, 0.055), at(s1 + dx, z1 + dz, 0.055), at(s1 - dx, z1 - dz, 0.055), at(s0 - dx, z0 - dz, 0.055), wood);
    quad(at(s0 + dx, z0 + dz, 0.004), at(s1 + dx, z1 + dz, 0.004), at(s1 + dx, z1 + dz, 0.055), at(s0 + dx, z0 + dz, 0.055), wood);
  };
  beam(0.04, 0.01, width - 0.04, 0.01, 0.09);
  beam(apex, 0.1, apex, height - 0.12, 0.085);
  if (span > 1.4) for (const side of [-1, 1]) beam(apex + side * span * 0.76, 0.08, apex + side * 0.075, height * 0.55, 0.065);
}

interface RoofEdge {
  a: Vertex3;
  b: Vertex3;
  nx: number;
  ny: number;
  count: number;
  slope: number;
  differentSlope: boolean;
}
const vertexKey = (p: Vertex3): string => [p.x, p.y, p.z].map(v => Math.round(v * 1000)).join(',');

/** Clearance above the glazing, with room on both sides of the projecting stonework. */
function windowHoodRoom(pts: Vertex3[], openings: Vertex3[][], volume: OverviewVolume): number {
  const [a, b, c] = pts,
    w = Math.hypot(b.x - a.x, b.y - a.y);
  if (w < 0.35 || a.z < volume.z_m + 0.25) return 0;
  const ux = (b.x - a.x) / w,
    uy = (b.y - a.y) / w;
  const along = (p: Point) => (p.x - a.x) * ux + (p.y - a.y) * uy;
  const across = (p: Point) => (p.x - a.x) * uy - (p.y - a.y) * ux;
  const ring = volume.footprint[0].outer;
  if (
    !ring.some((p, i) => {
      const q = ring[(i + 1) % ring.length];
      return Math.abs(across(p)) < 0.13 && Math.abs(across(q)) < 0.13 && Math.min(along(p), along(q)) <= -0.16 && Math.max(along(p), along(q)) >= w + 0.16;
    })
  )
    return 0;
  let room = volume.z_m + volume.wall_height_m - c.z - 0.025;
  for (const other of openings) {
    if (other === pts || other.some(p => Math.abs(across(p)) > 0.16) || other[2].z <= c.z) continue;
    const x0 = along(other[0]),
      x1 = along(other[1]);
    if (Math.max(x0, x1) > -0.18 && Math.min(x0, x1) < w + 0.18) room = Math.min(room, other[0].z - c.z - 0.16);
  }
  return room >= 0.3 ? room : 0;
}

/** One pan may end in two pieces where the pan across the edge has a single one. The long edge takes the pieces that lie on it. */
function joinSplitEdges(edges: Map<string, RoofEdge>): void {
  const loose = [...edges].filter(([, e]) => e.count === 1),
    lies = (p: Vertex3, { a, b }: RoofEdge): boolean => {
      const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z],
        t = ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / (dx * dx + dy * dy + dz * dz);
      return t > -0.001 && t < 1.001 && Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y, a.z + dz * t - p.z) < 0.01;
    };
  for (const [, whole] of loose) {
    const long = Math.hypot(whole.b.x - whole.a.x, whole.b.y - whole.a.y, whole.b.z - whole.a.z),
      pieces = loose.filter(([, e]) => e !== whole && e.nx * whole.nx + e.ny * whole.ny < -0.95 && lies(e.a, whole) && lies(e.b, whole));
    if (!pieces.length || Math.abs(pieces.reduce((sum, [, e]) => sum + Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y, e.b.z - e.a.z), 0) - long) > 0.03) continue;
    for (const [key, piece] of pieces) {
      whole.differentSlope ||= Math.abs(whole.slope + piece.slope) > 0.12;
      edges.delete(key);
    }
    whole.count = 2;
  }
  // One slope cut beside a chimney: the two cuts face each other along most of their length, and no tile ends there.
  for (const [, e] of loose)
    for (const [, f] of loose) {
      if (e === f || e.nx * f.nx + e.ny * f.ny > -0.95 || Math.abs(e.slope + f.slope) > 0.12) continue;
      const on = [f.a, f.b].filter(p => lies(p, e)).concat([e.a, e.b].filter(p => lies(p, f))),
        shared = Math.max(0, ...on.map(p => Math.hypot(p.x - on[0].x, p.y - on[0].y, p.z - on[0].z)));
      if (shared > 0.5 * Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y, e.b.z - e.a.z)) e.count = Math.max(e.count, 2);
    }
}

/** Only the boundary of the roof covering receives a fascia. A ridge is shared by two inclined pans. */
function roofEdges(volume: OverviewVolume, framed: boolean, quad: Quad): void {
  if (!volume.overview_roof_faces) return;
  const mesh = volume.roof_mesh,
    edges = new Map<string, RoofEdge>();
  const [start, end] = volume.overview_roof_faces;
  const fronts = volume.bareFrame?.fronts ?? [];
  let highest = -Infinity;
  for (let i = start; i < end; i++) {
    const f = mesh.faces[i];
    if (framed && f.kind === 'gable' && f.material === volume.materials.coating && !fronts.some(n => n[0] * f.normal[0] + n[1] * f.normal[1] > 0.9))
      gableFrame(
        f.vertices.map(k => mesh.vertices[k]),
        f.normal,
        quad,
      );
    if (f.material !== volume.materials.cladding || f.normal[2] < 0.1) continue;
    const pts = f.vertices.map(k => mesh.vertices[k]);
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length,
      cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k],
        b = pts[(k + 1) % pts.length],
        dx = b.x - a.x,
        dy = b.y - a.y,
        len = Math.hypot(dx, dy);
      highest = Math.max(highest, a.z);
      if (len < 0.025) continue;
      const ka = vertexKey(a),
        kb = vertexKey(b),
        key = ka < kb ? ka + '|' + kb : kb + '|' + ka;
      const edge = edges.get(key);
      if (edge) {
        edge.count++;
        edge.differentSlope ||= Math.abs(edge.slope - (edge.nx * f.normal[0] + edge.ny * f.normal[1])) > 0.12;
      } else {
        const sign = dy * (a.x - cx) - dx * (a.y - cy) >= 0 ? 1 : -1,
          nx = (sign * dy) / len,
          ny = (-sign * dx) / len;
        edges.set(key, { a: sign > 0 ? a : b, b: sign > 0 ? b : a, nx, ny, count: 1, slope: nx * f.normal[0] + ny * f.normal[1], differentSlope: false });
      }
    }
  }
  joinSplitEdges(edges);
  const cover = volume.materials.cladding,
    metal = /metal|steel|zinc|lead|solar/.test(cover),
    thatch = /thatch|reed/.test(cover);
  const fascia = finish('fascia', metal ? '56646a' : thatch ? '917b55' : '796956');
  const cap = finish('ridge', cover.match(/@([0-9a-f]{6})$/i)?.[1] ?? (metal ? '879093' : /tile/.test(cover) ? 'ac7659' : '786f62'));
  for (const { a, b, nx, ny, count, differentSlope } of edges.values()) {
    const p = (v: Vertex3, width: number, lift: number): BuildingVector => [v.x + nx * width, v.y + ny * width, v.z + lift];
    if (count === 1) {
      const lip = thatch ? 0.078 : 0.045,
        depth = thatch ? 0.16 : 0.105;
      quad(p(a, lip, -depth), p(b, lip, -depth), p(b, lip, 0.004), p(a, lip, 0.004), fascia);
      quad(p(a, lip, 0.004), p(b, lip, 0.004), p(b, 0, 0), p(a, 0, 0), cap);
    } else if (count === 2 && differentSlope && Math.min(a.z, b.z) > highest - (volume.bareFrame ? 0.2 : 0.03) && Math.hypot(a.x - b.x, a.y - b.y) > 0.1) {
      const half = thatch ? 0.19 : 0.135;
      for (const [x0, z0, x1, z1] of [
        [-half, -0.01, -half * 0.48, 0.077],
        [-half * 0.48, 0.077, half * 0.48, 0.077],
        [half * 0.48, 0.077, half, -0.01],
      ])
        quad(p(b, x0, z0), p(a, x0, z0), p(a, x1, z1), p(b, x1, z1), cap);
    }
  }
}

/** These fittings belong to the close mesh and share its draw call and material lighting. */
export function craftedArchitecture(volume: OverviewVolume, culture: string, emit: (face: BuildingTriangle) => void, hasRoofRoom = false, porch?: Vertex3, use?: SiteUse): void {
  const mesh = volume.roof_mesh,
    ring = volume.footprint[0]?.outer;
  if (!mesh || !ring?.length) return;
  const quad: Quad = (a, b, c, d, material) => {
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2],
      vx = d[0] - a[0],
      vy = d[1] - a[1],
      vz = d[2] - a[2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx,
      len = Math.hypot(nx, ny, nz);
    if (len < 1e-8) return;
    const normal: BuildingVector = [nx / len, ny / len, nz / len];
    emit({ points: [a, b, c], material, materials: volume.materials, normal, surface: 'roof' });
    emit({ points: [a, c, d], material, materials: volume.materials, normal, surface: 'roof' });
  };
  const winding =
    ring.reduce((s, a, i) => {
      const b = ring[(i + 1) % ring.length];
      return s + a.x * b.y - b.x * a.y;
    }, 0) >= 0
      ? 1
      : -1;
  const infill = volume.envelope === 'walled' && volume.role !== 'minor' && volume.materials.coating.startsWith('city3d:wall:timber') && plasteredTimber.has(culture),
    frame = volume.bareFrame ? 'full' : infill ? frontTimber(volume.id) : undefined;
  if (frame) wallFrame(volume, frame, winding, quad, volume.bareFrame);
  const regional = culture === 'venetian-lagoon' || culture === 'byzantine-greek';
  const openings = regional ? mesh.faces.filter(f => (f.material === OPENING || f.material === LIT_WINDOW) && f.vertices.length === 4).map(f => ({ f, points: f.vertices.map(i => mesh.vertices[i]) })) : [];
  const selected = new Map<OverviewVolume['roof_mesh']['faces'][number], number>();
  if (openings.length) {
    const all = openings.map(o => o.points),
      start = hash(volume.id) % all.length;
    for (let i = 0; i < all.length && selected.size < 4; i++) {
      const { f, points } = openings[(start + i) % all.length];
      if ((f as { entrance?: boolean }).entrance) continue;
      const room = windowHoodRoom(points, all, volume);
      if (room) selected.set(f, room);
    }
  }
  for (const face of mesh.faces) {
    if ((face.material === OPENING || face.material === LIT_WINDOW) && face.vertices.length === 4 && !(face as { framed?: true }).framed)
      joinery(
        face.vertices.map(i => mesh.vertices[i]),
        winding,
        culture,
        volume,
        winding < 0 ? (a, b, c, d, m) => quad(b, a, d, c, m) : quad,
        !!(face as { entrance?: true }).entrance,
        selected.get(face),
        porch,
        use,
        infill,
      );
  }
  roofEdges(volume, !!frame, quad);
  craftedCrown(volume, culture, quad);
  if (culture === 'merfolk-tidal') craftedTidal(volume, emit);
  if (!hasRoofRoom && !volume.planned) craftedRoofFitting(volume, culture, quad);
}
