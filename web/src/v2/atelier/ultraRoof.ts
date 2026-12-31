import { RoofBuilder } from '../../render/city3d/roofGeometry';
import type { BuildingTriangle, BuildingVector } from '../../render/urbanBuildingGeometry';
import type { Design } from './types';

type Cover = 'tile' | 'slate' | 'shingle' | 'metal' | 'zinc' | 'lead' | 'steel' | 'thatch' | 'reed' | 'palm' | 'turf';
type Colour = readonly [number, number, number];
type Vertex = { x: number; y: number; z: number };
type Pan = { slope: number; cover: Cover; colour: Colour };
type Edge = { a: BuildingVector; b: BuildingVector; length: number; left?: Pan; right?: Pan; ambiguous?: true; split?: true };

const keyOf = (p: BuildingVector) => p.map(n => Math.round(n * 1_000)).join(',');

function pigment(name: string, colour: Colour, value: number) {
  const hex = colour
    .map(n =>
      Math.max(0, Math.min(255, Math.round(n * value * 255)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
  return `city3d:detail:${name}@${hex}`;
}

function ridgeCap(mesh: RoofBuilder, edge: Edge, left: Pan, right: Pan, seed: number, budget: number) {
  const { a, b, length } = edge;
  const dx = (b[0] - a[0]) / length,
    dy = (b[1] - a[1]) / length;
  const round = left.cover === 'tile';
  const metal = /metal|zinc|lead|steel/.test(left.cover);
  const thatch = /thatch|reed|palm/.test(left.cover);
  const name = thatch ? 'stitched-thatch-ridge' : round ? 'terracotta-ridge-tile' : metal ? 'folded-ridge-flashing' : left.cover === 'slate' ? 'dressed-slate-ridge' : 'split-timber-ridge';
  const half = thatch ? 0.312 : round ? 0.226 : metal ? 0.2 : 0.182;
  // Sample the original cap's corners on horizontal ridges so its flat
  // top and inclined edges fit entirely beneath the new exposed skin.
  const originalHalf = /thatch|reed/.test(left.cover) ? 0.19 : 0.135;
  const inner = originalHalf * 0.48;
  const profile = edge.split ? [-half, -inner, 0, inner, half] : thatch ? [-half, -originalHalf, -inner, -0.046, 0, 0.046, inner, originalHalf, half] : [-half, -originalHalf, -inner, 0, inner, originalHalf, half];
  const capCount = Math.max(1, Math.ceil(length / (thatch ? 0.64 : round ? 0.46 : metal ? 1.27 : 0.69)));
  const facesPerCap = (edge.split ? 2 : 3) * (profile.length - 1) + (metal ? 8 : 0);
  if (capCount * facesPerCap + 2 * (profile.length - 1) > budget) return;
  const horizontal = Math.abs(b[2] - a[2]) <= 0.03;
  const at = (s: number, u: number, lift: number): Vertex => ({ x: a[0] + dx * s - dy * u, y: a[1] + dy * s + dx * u, z: a[2] + ((b[2] - a[2]) * s) / length + lift });
  const onPan = (u: number) => u * (u < 0 ? right : left).slope;
  const original = (u: number) => (!horizontal || Math.abs(u) > originalHalf ? -Infinity : 0.077 - 0.087 * Math.max(0, (Math.abs(u) - inner) / (originalHalf - inner)));
  const section = (s: number, joint: boolean) =>
    profile.map(u => {
      const across = Math.abs(u) / half;
      const rise = thatch ? 0.213 * (1 - across * across) : round ? 0.164 * Math.sqrt(1 - across * across) : (metal ? 0.133 : 0.149) * (1 - across);
      const seam = joint ? (thatch ? 0.01 : 0.017) * (1 - across) : 0;
      const settling = metal ? 0 : (thatch ? 0.048 : 0.027) * (1 - across) * Math.sin((Math.PI * s) / length) * Math.sin(seed + a[1] + s * 2.19);
      return at(s, u, Math.max(onPan(u) + 0.011 + rise + settling - seam, original(u) + 0.013));
    });
  const colour: Colour = left.colour.map((c, i) => (c + right.colour[i]) / 2) as [number, number, number];
  const drawStrip = (s0: Vertex[], s1: Vertex[], finish: string) => {
    for (let j = 1; j < profile.length; j++) mesh.face([s0[j - 1], s1[j - 1], s1[j], s0[j]], finish);
  };
  const step = length / capCount;
  for (let i = 0; i < capCount; i++) {
    const start = step * i,
      end = step * (i + 1),
      shoulder = Math.min(step * 0.16, metal ? 0.023 : 0.047);
    const finish = pigment(name, colour, 1.04 + 0.07 * Math.sin(seed + i * 2.45 + a[0] * 1.6));
    const skin = section(start + shoulder, false),
      tail = edge.split ? section(end, true) : section(end - shoulder, false);
    drawStrip(section(start, true), skin, pigment(name, colour, thatch ? 0.97 : 0.86));
    drawStrip(skin, tail, finish);
    if (!edge.split) drawStrip(tail, section(end, true), finish);
    if (metal) {
      const shaft = start + step / 2;
      for (const j of [1, profile.length - 2]) {
        const u = profile[j],
          point = section(shaft, false)[j];
        const head = { ...point, z: point.z + 0.014 };
        const foot = [
          [-0.014, 0],
          [0, -0.012],
          [0.014, 0],
          [0, 0.012],
        ].map(([s, w]) => at(shaft + s, u + w, point.z - a[2] - ((b[2] - a[2]) * shaft) / length - 0.007));
        for (let k = 0; k < foot.length; k++) mesh.face([foot[k], foot[(k + 1) % foot.length], head], pigment('flashing-fastener', colour, 1.23));
      }
    }
  }
  // The termination is closed down to the actual roof profile at each end.
  for (const s of [0, length]) {
    const skin = section(s, true);
    for (let j = 1; j < profile.length; j++) {
      const u = profile[j - 1],
        v = profile[j];
      mesh.gable([at(s, u, onPan(u)), at(s, v, onPan(v)), skin[j], skin[j - 1]], pigment(name, colour, 0.81), at(s === 0 ? 1 : length - 1, 0, 0));
    }
  }
}

// A dormer can split only one side of a ridge. Follow shorter edges
// end-to-end in plan, tolerating the centimetre rounding of roof heights.
// Never bridge a gap or turn a partial overlap into a full cap.
function joinSplitRidges(edges: Map<string, Edge>) {
  const planar = (p: BuildingVector) => keyOf([p[0], p[1], 0]);
  const starts = new Map<string, Edge[]>();
  for (const e of edges.values()) {
    if (e.ambiguous || (e.left && e.right) || Math.abs(e.a[2] - e.b[2]) > 0.01) continue;
    const pan = e.left ?? e.right;
    if (!pan || !/^(tile|shingle|slate)$/.test(pan.cover)) continue;
    for (const p of [e.a, e.b]) {
      const key = planar(p);
      const group = starts.get(key);
      if (!group) starts.set(key, [e]);
      else if (group.length < 16) group.push(e);
    }
  }
  const used = new Set<Edge>();
  for (const e of edges.values()) {
    if (used.has(e) || e.ambiguous || (e.left && e.right) || Math.abs(e.a[2] - e.b[2]) > 0.01) continue;
    const pan = e.left ?? e.right;
    if (!pan || !/^(tile|shingle|slate)$/.test(pan.cover)) continue;
    const dx = (e.b[0] - e.a[0]) / e.length,
      dy = (e.b[1] - e.a[1]) / e.length;
    const chain: Edge[] = [];
    let at = planar(e.a),
      opposite: Pan | undefined;
    while (at !== planar(e.b) && chain.length < 16) {
      let next: Edge | undefined;
      for (const part of starts.get(at) ?? []) {
        if (part.length >= e.length || used.has(part) || (part.left && part.right)) continue;
        const forward = planar(part.a) === at;
        const end = forward ? part.b : part.a,
          start = forward ? part.a : part.b;
        if ((end[0] - start[0]) * dx + (end[1] - start[1]) * dy <= 0) continue;
        const along = (end[0] - e.a[0]) * dx + (end[1] - e.a[1]) * dy;
        const across = (end[1] - e.a[1]) * dx - (end[0] - e.a[0]) * dy;
        if (along < part.length - 0.001 || along > e.length + 0.001 || Math.abs(across) > 0.002) continue;
        if (Math.max(Math.abs(part.a[2] - e.a[2]), Math.abs(part.b[2] - e.a[2])) > 0.015) continue;
        const other = forward === !!e.left ? part.right : part.left;
        if (!other || other.cover !== pan.cover) continue;
        const slope = forward ? other.slope : -other.slope;
        if (opposite && Math.abs(opposite.slope - slope) > 0.04) continue;
        if (next) {
          next = undefined;
          break;
        }
        next = part;
        opposite = { ...other, slope };
      }
      if (!next) break;
      chain.push(next);
      at = planar(next.a) === at ? planar(next.b) : planar(next.a);
    }
    if (opposite && chain.length > 1 && at === planar(e.b)) {
      if (e.left) e.right = opposite;
      else e.left = opposite;
      e.split = true;
      for (const part of chain) used.add(part);
    }
  }
}

type Rim = Pick<Edge, 'a' | 'b' | 'length'> & { outward: number; colour: Colour; cover: Cover };

// Only the projecting ends need a silhouette. Adjacent spans share the same
// section and meet the original fascia at both ends, including raking gables.
function roofRim(mesh: RoofBuilder, rim: Rim, seed: number, spans: number) {
  const { a, b, outward, length, cover, colour } = rim;
  const nx = (outward * (b[1] - a[1])) / length,
    ny = (-outward * (b[0] - a[0])) / length;
  const soft = /thatch|reed|palm|turf/.test(cover);
  const lip = /thatch|reed/.test(cover) ? 0.078 : 0.045;
  const phase = seed + a[0] * 1.53 + a[1] * 3.17;
  const inside = { x: a[0] - nx, y: a[1] - ny };
  const section = (i: number) => {
    const t = i / spans,
      s = t * length;
    const at = (out: number, up: number) => ({ x: a[0] + (b[0] - a[0]) * t + nx * out, y: a[1] + (b[1] - a[1]) * t + ny * out, z: a[2] + (b[2] - a[2]) * t + up });
    const scale = i === 0 || i === spans ? 0 : soft ? 1.5 : 1;
    const wave = 0.014 * Math.sin(phase + 2.85 * s);
    const tip = 0.026 + 0.019 * Math.sin(phase + i * 2.71) + wave;
    const reach = 0.043 + 0.022 * Math.sin(phase + i * 2.2) + wave;
    return { start: at(0, 0.002), top: at(lip + reach * scale, 0.006 + Math.max(0.002, tip) * scale), end: at(lip, -0.009 - (0.027 - wave) * scale) };
  };
  let prev = section(0);
  for (let i = 1; i <= spans; i++) {
    const next = section(i);
    const value = 0.99 + 0.075 * Math.sin(phase + i * 1.81);
    mesh.face([prev.start, prev.top, next.top, next.start], pigment('course-edge', colour, value));
    mesh.gable([prev.top, prev.end, next.end, next.top], pigment('course-cut', colour, value * 0.75), inside);
    prev = next;
  }
}

/** Use the painted triangles themselves so intersections, pitch and roof variants agree with the preview. */
export function createUltraRoof(d: Pick<Design, 'condition' | 'massingSeed' | 'seed'>) {
  const edges = new Map<string, Edge>();
  const rims = new Map<string, Rim | null>();
  const trims = new Set<string>();
  function face(face: BuildingTriangle, colour: Colour, _class?: number): void {
    if (d.condition === 'ruin' || face.surface !== 'roof') return;
    // craftedArchitecture emits these strips only along the exposed rim
    // and over ridge caps. Match the actual edge instead of the bounding box.
    if (face.material?.startsWith('city3d:detail:ridge@')) {
      const corners = face.points.map(keyOf);
      for (let i = 0; i < 3 && trims.size < 16384; i++) {
        const a = corners[i],
          b = corners[(i + 1) % 3];
        trims.add(a < b ? a + '|' + b : b + '|' + a);
      }
      return;
    }
    if (face.normal[2] < 0.24 || face.normal[2] > 0.994) return;
    const material = face.material ?? face.materials.cladding;
    if (material !== face.materials.cladding) return;
    const cover = /^city3d:cover:(tile|slate|shingle|metal|zinc|lead|steel|thatch|reed|palm|turf)(?:@|$)/.exec(material)?.[1] as Cover | undefined;
    if (!cover) return;
    for (let i = 0; i < 3; i++) {
      let a = face.points[i],
        b = face.points[(i + 1) % 3];
      const c = face.points[(i + 2) % 3];
      let ka = keyOf(a),
        kb = keyOf(b);
      if (ka > kb) [a, b, ka, kb] = [b, a, kb, ka];
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        length = Math.hypot(dx, dy);
      if (length < 0.55) continue;
      const across = (dx * (c[1] - a[1]) - dy * (c[0] - a[0])) / length;
      const slope = (face.normal[0] * dy - face.normal[1] * dx) / (face.normal[2] * length);
      if (Math.abs(across) < 0.025) continue;
      const key = `${ka}|${kb}`,
        side = across > 0 ? 'left' : 'right';
      const outward = Math.sign(across),
        dz = Math.abs(b[2] - a[2]);
      const eave = dz < 0.025 && slope * outward > 0.12;
      const rake = Math.abs(slope) < 0.06 && dz > 0.15 * length;
      if (rims.has(key)) rims.set(key, null);
      else if ((eave || rake) && !/metal|steel|lead|zinc/.test(cover) && rims.size < 4096) rims.set(key, { a, b, length, outward, colour, cover });
      if (cover === 'turf' || slope * outward >= -0.12) continue;
      let edge = edges.get(key);
      if (!edge) {
        if (edges.size >= 8_192) continue;
        edges.set(key, (edge = { a, b, length }));
      }
      const previous = edge[side];
      if (!previous) edge[side] = { slope, cover, colour };
      else if (previous.cover !== cover || Math.abs(previous.slope - slope) > 0.03) edge.ambiguous = true;
    }
  }
  function finish(): RoofBuilder {
    const mesh = new RoofBuilder();
    joinSplitRidges(edges);
    for (const edge of [...edges.values()].sort((a, b) => b.length - a.length)) {
      const { left, right } = edge;
      if (!edge.ambiguous && left && right && left.cover === right.cover) ridgeCap(mesh, edge, left, right, d.massingSeed ?? d.seed, 1_920 - mesh.faces.length);
    }
    // Two quads per span, at most 576 additional triangles per building.
    let remaining = 144;
    const exposed: Rim[] = [];
    for (const [key, rim] of rims) if (rim && trims.has(key)) exposed.push(rim);
    const spacing = Math.max(0.19, exposed.reduce((sum, rim) => sum + rim.length, 0) / 132);
    for (const rim of exposed.sort((x, y) => y.length - x.length)) {
      if (remaining < 3) break;
      const spans = Math.min(remaining, 64, Math.max(3, Math.round(rim.length / Math.min(0.38, spacing))));
      if (rim.length / spans > 0.55) continue;
      roofRim(mesh, rim, d.massingSeed ?? d.seed, spans);
      remaining -= spans;
    }
    return mesh;
  }
  return { face, finish };
}
