/**
 * Compact roof meshes of the city volumes. A house has some hundred roof, window and trim faces, each an object with its
 * points, normal and indices: a town of 40,000 houses held close to half a gigabyte of them, read only while a house is
 * meshed. A packed volume keeps the numbers in one array and gives its `roof_mesh` back, the same values, when it is read.
 * Called by silhouette.ts.
 */
import type { ArchitectureVolume } from '../../../../rust/bridge/urbanArchitecture';
import type { RoofOutline } from '../roofOutline';
import { RecentCache } from '../recentCache';
import type { RoofMesh, RoofMeshFace } from './types';

const KINDS: RoofMeshFace['kind'][] = ['pan', 'gable', 'slab'];
interface PackedRoof {
  /** Per face: the coordinates of its points, then its normal. */
  numbers: number[];
  /** Per face: its points + 256 x kind + 1024 x entrance + 2048 x (hidden edge + 1). */
  shapes: number[];
  materials: string[];
  lines?: Map<number, RoofOutline>;
  /** Builds the mesh instead: nothing is packed. */
  make?: () => RoofMesh;
}
const PACKED = Symbol('packed roof');
type PackedVolume = { [PACKED]: PackedRoof };
const recent = new RecentCache<PackedRoof, RoofMesh>();

function unpack(packed: PackedRoof): RoofMesh {
  if (packed.make) return packed.make();
  const { numbers, shapes, materials, lines } = packed,
    mesh: RoofMesh = { vertices: [], faces: [], edges: [], groups: [] };
  let at = 0;
  for (let f = 0; f < shapes.length; f++) {
    const shape = shapes[f],
      vertices = new Array<number>(shape & 255);
    for (let i = 0; i < vertices.length; i++, at += 3) {
      vertices[i] = mesh.vertices.length;
      mesh.vertices.push({ x: numbers[at], y: numbers[at + 1], z: numbers[at + 2] });
    }
    const face: RoofMeshFace = { vertices, normal: [numbers[at], numbers[at + 1], numbers[at + 2]], material: materials[f], kind: KINDS[(shape >> 8) & 3] },
      hidden = shape >> 11,
      outline = lines?.get(f);
    at += 3;
    if (hidden) face.hiddenEdge = hidden - 1;
    if (outline) face.lines = outline;
    if (shape & 1024) face.entrance = true;
    mesh.faces.push(face);
  }
  return mesh;
}
/** One getter for every volume, so that they share their hidden class. */
const READ: PropertyDescriptor = {
  enumerable: true,
  configurable: true,
  get(this: PackedVolume): RoofMesh {
    const packed = this[PACKED];
    let mesh = recent.get(packed);
    if (!mesh) recent.set(packed, (mesh = unpack(packed)));
    return mesh;
  },
};

/** The volume with its roof mesh packed. Left as it is when a face has points of its own order (RoofBuilder gives every
 * face its own, in a row), too many of them, or a kind of another builder. */
export function packRoof<T extends ArchitectureVolume>(volume: T): T {
  const mesh: RoofMesh = volume.roof_mesh,
    faces: RoofMeshFace[] = mesh.faces,
    packed: PackedRoof = { numbers: [], shapes: [], materials: [] };
  let next = 0;
  for (const [f, face] of faces.entries()) {
    const kind = KINDS.indexOf(face.kind),
      hidden = face.hiddenEdge ?? -1;
    if (face.vertices.length > 255 || kind < 0 || !Number.isInteger(hidden) || hidden < -1) return volume;
    for (const index of face.vertices) {
      if (index !== next++) return volume;
      const p = mesh.vertices[index];
      packed.numbers.push(p.x, p.y, p.z);
    }
    packed.numbers.push(...face.normal);
    packed.shapes.push(face.vertices.length + 256 * kind + (face.entrance ? 1024 : 0) + 2048 * (hidden + 1));
    packed.materials.push(face.material);
    if (face.lines) (packed.lines ??= new Map()).set(f, face.lines);
  }
  // Exact-size arrays: the grown ones keep half as much again for more numbers.
  packed.numbers = packed.numbers.slice();
  packed.shapes = packed.shapes.slice();
  packed.materials = packed.materials.slice();
  (volume as unknown as PackedVolume)[PACKED] = packed;
  return Object.defineProperty(volume, 'roof_mesh', READ);
}

/** The volume with a roof mesh built when it is read: a tree dwelling's, which the volume describes in full (`displayTree`)
 * and whose Extra and far models never read it. */
export function lazyRoof<T extends ArchitectureVolume>(volume: T, make: () => RoofMesh): T {
  const packed: PackedRoof = { numbers: [], shapes: [], materials: [], make };
  // Not enumerable: two volumes of the same tree stay equal.
  return Object.defineProperties(volume, { [PACKED]: { value: packed }, roof_mesh: READ });
}
