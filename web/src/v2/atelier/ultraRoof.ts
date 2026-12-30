import { RoofBuilder } from '../../render/city3d/roofGeometry';
import type { BuildingTriangle, BuildingVector } from '../../render/urbanBuildingGeometry';
import type { Design } from './types';

type Cover = 'tile' | 'slate' | 'shingle' | 'metal' | 'zinc' | 'lead' | 'steel' | 'thatch' | 'reed' | 'palm';
type Colour = readonly [number, number, number];
type Vertex = { x: number; y: number; z: number };
type Pan = { slope: number; cover: Cover; colour: Colour };
type Edge = { a: BuildingVector; b: BuildingVector; length: number; left?: Pan; right?: Pan; ambiguous?: true };

const keyOf = (p: BuildingVector) => p.map(n => Math.round(n * 1_000)).join(',');

function pigment(name: string, colour: Colour, value: number) {
  const hex = colour.map(n => Math.max(0, Math.min(255, Math.round(n * value * 255))).toString(16).padStart(2, '0')).join('');
  return `city3d:detail:${name}@${hex}`;
}

function ridgeCap(mesh: RoofBuilder, edge: Edge, left: Pan, right: Pan, seed: number, budget: number) {
  const { a, b, length } = edge;
  const dx = (b[0] - a[0]) / length, dy = (b[1] - a[1]) / length;
  const round = left.cover === 'tile';
  const metal = /metal|zinc|lead|steel/.test(left.cover);
  const thatch = /thatch|reed|palm/.test(left.cover);
  const name = thatch ? 'stitched-thatch-ridge' : round ? 'terracotta-ridge-tile' : metal ? 'folded-ridge-flashing'
    : left.cover === 'slate' ? 'dressed-slate-ridge' : 'split-timber-ridge';
  const half = thatch ? 0.312 : round ? 0.226 : metal ? 0.2 : 0.182;
  // Sample the original cap's corners on horizontal ridges so its flat
  // top and inclined edges fit entirely beneath the new exposed skin.
  const originalHalf = /thatch|reed/.test(left.cover) ? 0.19 : 0.135;
  const inner = originalHalf * 0.48;
  const profile = thatch ? [-half, -originalHalf, -inner, -0.046, 0, 0.046, inner, originalHalf, half]
    : [-half, -originalHalf, -inner, 0, inner, originalHalf, half];
  const capCount = Math.max(1, Math.ceil(length / (thatch ? 0.64 : round ? 0.46 : metal ? 1.27 : 0.69)));
  const facesPerCap = 3 * (profile.length - 1) + (metal ? 8 : 0);
  if (capCount * facesPerCap + 2 * (profile.length - 1) > budget) return;
  const horizontal = Math.abs(b[2] - a[2]) <= 0.03;
  const at = (s: number, u: number, lift: number): Vertex => ({
    x: a[0] + dx * s - dy * u,
    y: a[1] + dy * s + dx * u,
    z: a[2] + ((b[2] - a[2]) * s) / length + lift,
  });
  const onPan = (u: number) => u * (u < 0 ? right : left).slope;
  const original = (u: number) => !horizontal || Math.abs(u) > originalHalf ? -Infinity
    : 0.077 - 0.087 * Math.max(0, (Math.abs(u) - inner) / (originalHalf - inner));
  const section = (s: number, joint: boolean) => profile.map(u => {
    const across = Math.abs(u) / half;
    const rise = thatch ? 0.213 * (1 - across * across) : round ? 0.164 * Math.sqrt(1 - across * across)
      : (metal ? 0.133 : 0.149) * (1 - across);
    const seam = joint ? (thatch ? 0.01 : 0.017) * (1 - across) : 0;
    return at(s, u, Math.max(onPan(u) + 0.011 + rise - seam, original(u) + 0.013));
  });
  const colour: Colour = left.colour.map((c, i) => (c + right.colour[i]) / 2) as [number, number, number];
  const drawStrip = (s0: Vertex[], s1: Vertex[], finish: string) => {
    for (let j = 1; j < profile.length; j++) mesh.face([s0[j - 1], s1[j - 1], s1[j], s0[j]], finish);
  };
  const step = length / capCount;
  for (let i = 0; i < capCount; i++) {
    const start = step * i, end = step * (i + 1), shoulder = Math.min(step * 0.16, metal ? 0.023 : 0.047);
    const finish = pigment(name, colour, 1.04 + 0.07 * Math.sin(seed + i * 2.45 + a[0] * 1.6));
    const skin = section(start + shoulder, false), tail = section(end - shoulder, false);
    drawStrip(section(start, true), skin, pigment(name, colour, thatch ? 0.97 : 0.86));
    drawStrip(skin, tail, finish);
    drawStrip(tail, section(end, true), finish);
    if (metal) {
      const shaft = start + step / 2;
      for (const j of [1, profile.length - 2]) {
        const u = profile[j], point = section(shaft, false)[j];
        const head = { ...point, z: point.z + 0.014 };
        const foot = [[-0.014, 0], [0, -0.012], [0.014, 0], [0, 0.012]].map(([s, w]) =>
          at(shaft + s, u + w, point.z - a[2] - ((b[2] - a[2]) * shaft) / length - 0.007));
        for (let k = 0; k < foot.length; k++) mesh.face([foot[k], foot[(k + 1) % foot.length], head], pigment('flashing-fastener', colour, 1.23));
      }
    }
  }
  // The termination is closed down to the actual roof profile at each end.
  for (const s of [0, length]) {
    const skin = section(s, true);
    for (let j = 1; j < profile.length; j++) {
      const u = profile[j - 1], v = profile[j];
      mesh.gable([at(s, u, onPan(u)), at(s, v, onPan(v)), skin[j], skin[j - 1]], pigment(name, colour, 0.81), at(s === 0 ? 1 : length - 1, 0, 0));
    }
  }
}

/** Use the painted triangles themselves so intersections, pitch and roof variants agree with the preview. */
export function createUltraRoof(d: Pick<Design, 'condition' | 'massingSeed' | 'seed'>) {
  const edges = new Map<string, Edge>();
  function face(face: BuildingTriangle, colour: Colour, _class?: number): void {
    if (d.condition === 'ruin' || face.surface !== 'roof' || face.normal[2] < 0.24 || face.normal[2] > 0.994) return;
    const material = face.material ?? face.materials.cladding;
    if (material !== face.materials.cladding) return;
    const cover = /^city3d:cover:(tile|slate|shingle|metal|zinc|lead|steel|thatch|reed|palm)(?:@|$)/.exec(material)?.[1] as Cover | undefined;
    if (!cover) return;
    for (let i = 0; i < 3; i++) {
      let a = face.points[i], b = face.points[(i + 1) % 3];
      const c = face.points[(i + 2) % 3];
      let ka = keyOf(a), kb = keyOf(b);
      if (ka > kb) [a, b, ka, kb] = [b, a, kb, ka];
      const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
      if (length < 0.55) continue;
      const across = (dx * (c[1] - a[1]) - dy * (c[0] - a[0])) / length;
      const slope = (face.normal[0] * dy - face.normal[1] * dx) / (face.normal[2] * length);
      if (Math.abs(across) < 0.025 || slope * Math.sign(across) >= -0.12) continue;
      const key = `${ka}|${kb}`, side = across > 0 ? 'left' : 'right';
      let edge = edges.get(key);
      if (!edge) {
        if (edges.size >= 8_192) continue;
        edges.set(key, edge = { a, b, length });
      }
      const previous = edge[side];
      if (!previous) edge[side] = { slope, cover, colour };
      else if (previous.cover !== cover || Math.abs(previous.slope - slope) > 0.03) edge.ambiguous = true;
    }
  }
  function finish(): RoofBuilder {
    const mesh = new RoofBuilder();
    for (const edge of [...edges.values()].sort((a, b) => b.length - a.length)) {
      const { left, right } = edge;
      if (!edge.ambiguous && left && right && left.cover === right.cover)
        ridgeCap(mesh, edge, left, right, d.massingSeed ?? d.seed, 1_920 - mesh.faces.length);
    }
    return mesh;
  }
  return { face, finish };
}
