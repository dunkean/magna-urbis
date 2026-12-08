import type { ArchitectureVolume } from '../../../rust/bridge/urbanArchitecture';
import { annexShell, fanPoint, fanShell, FAN_RIM, fungalForm, LOW_RING_POINTS, type FungalDetail, type FungalForm } from './fungalForm';
import { buildHouseFront, type HouseFront } from './houseFrontKit';
import type { BuildingVector } from './urbanBuildingGeometry';

type XY = { x: number; y: number };
const corkSkin = 'city3d:cover:cuticle@827d68',
  paleLip = 'city3d:cover:cuticle@b6a586';

/** Small glazed bays set on the actual wall facets. The glass lies behind a thick return,
 * with a narrow warm pane, a dark head and an eyebrow to shed drips from the cap. */
function fungalWindows(g: HouseFront, ring: XY[], cx: number, cy: number, h: number, seed: number) {
  const count = ring.length,
    n = count >= 10 ? 3 : 2;
  for (let k = 0; k < n; k++) {
    const j = ((seed % count) + Math.floor((k * count) / n)) % count,
      a = ring[j],
      b = ring[(j + 1) % count];
    const x = (a.x + b.x) * 0.5 - cx,
      y = (a.y + b.y) * 0.5 - cy;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 0.03) continue;
    const tx = (b.x - a.x) / len,
      ty = (b.y - a.y) / len,
      sign = ty * x - tx * y < 0 ? -1 : 1;
    const nx = ty * sign,
      ny = -tx * sign,
      width = Math.min(0.58, Math.max(0.31, len * 0.87), Math.hypot(x, y) * 0.48);
    const height = Math.min(0.35, h * 0.145),
      sill = h * (0.38 + 0.045 * ((seed >>> (k * 3)) % 3));
    const at = (s: number, z: number, out: number): BuildingVector => [x + tx * s * width + nx * out, y + ty * s * width + ny * out, sill + z * height];
    const shape = [
      [-1, 0.22],
      [-0.77, -0.46],
      [-0.24, -0.78],
      [0.45, -0.7],
      [0.91, -0.31],
      [1, 0.26],
      [0.52, 0.79],
      [-0.29, 0.88],
      [-0.82, 0.59],
    ];
    const lip = shape.map(([s, z]) => at(s, z, 0.19 + Math.max(z, 0) * 0.08));
    const core = shape.map(([s, z]) => at(s * 0.82, z * 0.75, 0.025));
    const outside = shape.map(([s, z]) => at(s * 1.18, z * 1.31, 0.012));
    const polygon = (vs: BuildingVector[], mat: string) => g.face(sign < 0 ? vs.slice().reverse() : vs, mat);
    polygon(core, 'city3d:detail:resin-glass@866946');
    polygon([at(-0.5, -0.18, 0.032), at(0.09, -0.38, 0.032), at(0.54, -0.2, 0.032), at(0.5, 0.22, 0.032), at(-0.1, 0.43, 0.032), at(-0.52, 0.26, 0.032)], 'city3d:detail:resin-glass@b19159');
    for (let i = 0; i < shape.length; i++) {
      const q = (i + 1) % shape.length;
      polygon([outside[i], outside[q], lip[q], lip[i]], i >= 5 ? paleLip : 'city3d:cover:cuticle@978974');
      polygon([lip[i], lip[q], core[q], core[i]], i >= 5 ? 'city3d:detail:reveal@5a5143' : 'city3d:detail:reveal@786952');
    }
    g.beam(at(-0.1, -0.51, 0.047), at(0.1, 0.6, 0.047), 0.038, 'city3d:detail:fungal-sash@655541');
  }
}

/** Storage cells and attached living chambers grow a low, overlapping cuticle over their original footprint.
 * Each shell closes down over a raised, weathered rim; no spherical dome is left between these smaller shelters. */
function annex(g: HouseFront, ring: XY[], form: FungalForm, detail: FungalDetail) {
  const { rows, kept } = annexShell(form, ring, detail);
  const mats = ['city3d:cover:pores@99907b', paleLip, corkSkin, 'city3d:cover:cuticle@9e917b', 'city3d:cover:cuticle@807866', 'city3d:cover:cuticle@8e8772'];
  const clockwise =
    ring.reduce((tot, a, i) => {
      const b = ring[(i + 1) % ring.length];
      return tot + a.x * b.y - b.x * a.y;
    }, 0) < 0;
  const face = (pts: BuildingVector[], material: string) => g.face(clockwise ? pts.slice().reverse() : pts, material);
  for (let j = 1; j < rows.length; j++)
    for (let i = 0; i < ring.length; i++) {
      const k = (i + 1) % ring.length;
      face([rows[j - 1][i], rows[j - 1][k], rows[j][k], rows[j][i]], mats[kept[j - 1]]);
    }
  face(rows[rows.length - 1], corkSkin);
}

/** At most `count` points of a ring, evenly picked: the lowest detail's outline of a side cell. */
function sparseRing(ring: XY[], count: number): XY[] {
  if (ring.length <= count) return ring;
  return Array.from({ length: count }, (_, i) => ring[Math.floor((i * ring.length) / count)]);
}
/** A plain prism from the ground of the volume to its wall top, outward faces: the lowest detail's stalk or cell. */
function plainBody(g: HouseFront, ring: XY[], cx: number, cy: number, h: number, material: string) {
  const ccw = ring.reduce((tot, a, i) => tot + a.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * a.y, 0) > 0,
    points = (ccw ? ring : [...ring].reverse()).map(p => [p.x - cx, p.y - cy] as const);
  for (let i = 0; i < points.length; i++) {
    const [ax, ay] = points[i],
      [bx, by] = points[(i + 1) % points.length];
    g.face(
      [
        [ax, ay, 0],
        [bx, by, 0],
        [bx, by, h],
        [ax, ay, h],
      ],
      material,
    );
  }
}

/** Layered fruiting bodies: sessile brackets carry a pale pore surface; oyster-like fans
 * have decurrent lamellae. Each lobe grows from inside the generated stem footprint.
 * `detail`: Extra draws them whole; the standard detail takes fewer points round each fan and leaves out the lamellae and
 * the glazed bays (the volume's own openings stay); the overview keeps the shells alone, on fewer rings; the lowest
 * detail keeps a crown, a rim and an underside round each fan over a plain six-sided stalk, and stands for the whole
 * volume (its walls are the stalk's faces, made walls: see fungalLowBuilding) (fungalForm.ts). */
export function fungalDwelling(volume: ArchitectureVolume, detail: FungalDetail = 'extra') {
  const source = volume.roof_mesh,
    ring = volume.footprint[0]?.outer;
  if (!ring?.length) return source;
  const raw = volume.materials.cladding;
  // The main fruiting body has gills and secondary cap tints. A plain domed side cell has ordinary roof pans.
  const fruiting = source.faces.some(f => f.material.startsWith(raw + '@'));
  if (!fruiting && (!source.faces.some(f => f.material === raw) || ring.length < 5 || volume.footprint[0].holes.length)) return source;
  const form = fungalForm(volume.id, ring, volume.wall_height_m, volume.roof_height_m),
    { cx, cy, r, h, rise, seed, oyster } = form;
  const palettes = oyster ? ['827666', '928272', '797a68', 'a39277'] : ['6a5946', '765f4b', '776f55', '715f52'];
  const base = palettes[(seed >>> 5) % palettes.length],
    cap = 'city3d:cover:cuticle@' + base;
  const rim = 'city3d:cover:cuticle@' + (oyster ? 'c6b99e' : 'bdaa87'),
    under = 'city3d:cover:' + (oyster ? 'cuticle@baa990' : 'pores@b8b099');
  const flesh = 'city3d:detail:lamella@a89982';
  const mesh = buildHouseFront({ x: cx, y: cy, z: volume.z_m, nx: 0, ny: 1 }, { width: r * 2, depth: r, height: h, floor: 0, wall: volume.materials.coating, cover: raw, seed }, g => {
    const stalk = volume.levels[0]?.footprint?.[0]?.outer;
    if (detail === 'extra' && stalk?.length) fungalWindows(g, stalk, cx, cy, h, seed);
    if (!fruiting) {
      const outline = detail === 'low' ? sparseRing(ring, LOW_RING_POINTS) : ring;
      if (detail === 'low') plainBody(g, outline, cx, cy, h, volume.materials.coating);
      annex(g, outline, form, detail);
      return;
    }
    if (detail === 'low') {
      const radius = stalk?.length ? stalk.reduce((sum, p) => sum + Math.hypot(p.x - cx, p.y - cy), 0) / stalk.length : r * 0.3;
      plainBody(
        g,
        Array.from({ length: 6 }, (_, i) => ({ x: cx + radius * Math.cos((i * Math.PI) / 3), y: cy + radius * Math.sin((i * Math.PI) / 3) })),
        cx,
        cy,
        h,
        volume.materials.coating,
      );
    }
    for (const fan of form.fans) {
      const { rings: shell, kept } = fanShell(form, fan, detail),
        n = shell[0].length,
        size = fan.size;
      g.face(shell[0], cap);
      for (let band = 0; band < shell.length - 1; band++) {
        // The pale lip is the band from the rim to the ring just under it; a coarser underside takes the under colour.
        const k = kept[band],
          mat = k === FAN_RIM && kept[band + 1] === FAN_RIM + 1 ? rim : k >= FAN_RIM ? under : k === 3 && !oyster ? 'city3d:cover:cuticle@a58c70' : cap;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          g.face([shell[band][i], shell[band + 1][i], shell[band + 1][j], shell[band][j]], mat);
        }
      }
      if (oyster && detail === 'extra') {
        const pos = (a: number, rad: number, z: number) => fanPoint(form, fan, a, rad, z);
        for (let i = 0; i < n; i++) {
          const a = (2 * Math.PI * (i + 0.38)) / n,
            b = a + 0.032;
          const edge = pos(a, 0.93, -0.09 * size),
            inner = pos(a + 0.12, 0.16, -0.22 * size),
            middle = pos(a + 0.04, 0.59, -0.19 * size);
          g.face([inner, middle, edge, pos(b, 0.59, -0.096 * size)], flesh);
        }
      }
    }
    if (detail === 'overview' || detail === 'low') return;
    // Four root-like pleats carry the off-centre shelves into the stalk. A gap stays clear at ground level.
    for (let k = 0; k < 4; k++) {
      const a = form.turn + (k * Math.PI) / 2,
        s = Math.sin(a),
        c = Math.cos(a),
        width = r * 0.075;
      const pt = (rr: number, v: number, z: number): BuildingVector => [rr * c - v * s, rr * s + v * c, z];
      g.face([pt(r * 0.3, -width, h * 0.37), pt(r * 0.36, 0, h * 0.42), pt(r * 0.56, 0, h + 0.1 * rise), pt(r * 0.31, -width, h + 0.14 * rise)], flesh);
      g.face([pt(r * 0.36, 0, h * 0.42), pt(r * 0.3, width, h * 0.37), pt(r * 0.31, width, h + 0.14 * rise), pt(r * 0.56, 0, h + 0.1 * rise)], under);
    }
  });
  // The overview draws the bodies alone over the stalk; the lowest detail its whole volume, its plain stalk or cell walls
  // made walls (an authored exterior draws a gable as a wall). The other details retain windows, doors and structural
  // fittings, and discard the previous spotted cap, gills and collar together.
  if (detail === 'overview') return mesh;
  if (detail === 'low') return { ...mesh, faces: mesh.faces.map(f => (f.material === volume.materials.coating ? { ...f, kind: 'gable' as const } : f)) };
  const keep = source.faces.filter(f => (fruiting ? !f.material.startsWith(raw + '@') : f.material !== raw));
  if (!keep.length) return mesh;
  const offset = mesh.vertices.length;
  return { ...source, vertices: [...mesh.vertices, ...source.vertices], faces: [...mesh.faces, ...keep.map(f => ({ ...f, vertices: f.vertices.map(i => i + offset) }))] };
}
