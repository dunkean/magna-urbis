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
import type { OverviewVolume } from '../urbanBuildingGeometry';

const KINDS: RoofMeshFace['kind'][] = ['pan', 'gable', 'slab'];
export interface PackedRoof {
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

/** A recipe owns only the measured geometry of one display volume. Its source
 * placement and the shared terrain sampler must not survive through this cache. */
export interface HouseRoof {
  build(): RoofMesh;
  finish(mesh: RoofMesh): RoofMesh;
}
interface RoofState {
  recipe?: HouseRoof;
  range?: [number, number];
  packed?: PackedRoof;
  raw?: RoofMesh;
}
const HOUSE = Symbol('house roof');
type HouseVolume = OverviewVolume & { [HOUSE]: RoofState };

// The block cache already retains the middle-distance GPU buffers. Keeping every
// decoded pan as well as its recipe made an overview heavier than the near view.
const shells = new RecentCache<HouseRoof, RoofMesh>();
function materialize(state: RoofState, detail: boolean): RoofMesh {
  const recipe = state.recipe;
  if (!recipe) return state.packed ? readPacked(state.packed) : state.raw!;
  let shell = shells.get(recipe);
  if (!shell) {
    shell = recipe.build();
    if (shell.faces.length) state.range = [0, shell.faces.length];
    if (!detail) shells.set(recipe, shell);
  }
  if (!detail) return shell;
  const mesh = recipe.finish(shell);
  state.packed = compact(mesh);
  if (state.packed) recent.set(state.packed, mesh);
  else state.raw = mesh;
  state.recipe = undefined;
  return mesh;
}

/** Middle distance and compact chimneys read the pans without producing facade geometry. */
export function overviewRoof(volume: OverviewVolume): RoofMesh {
  const state = (volume as HouseVolume)[HOUSE];
  return state ? materialize(state, false) : volume.roof_mesh;
}

const HOUSE_MESH: PropertyDescriptor = {
  enumerable: true,
  configurable: true,
  get(this: HouseVolume): RoofMesh {
    return materialize(this[HOUSE], true);
  },
};
const HOUSE_RANGE: PropertyDescriptor = {
  enumerable: true,
  configurable: true,
  get(this: HouseVolume): [number, number] | undefined {
    const state = this[HOUSE];
    if (!state.range && !state.packed && !state.raw) materialize(state, false);
    return state.range;
  },
};

/** Define the getters once. A block keeps the same volume and object layout across all levels. */
export function deferHouseRoof(volume: Omit<ArchitectureVolume, 'roof_mesh'>, recipe: HouseRoof): OverviewVolume {
  return Object.defineProperties(volume, { [HOUSE]: { value: { recipe } }, roof_mesh: HOUSE_MESH, overview_roof_faces: HOUSE_RANGE }) as OverviewVolume;
}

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
function readPacked(packed: PackedRoof): RoofMesh {
  let mesh = recent.get(packed);
  if (!mesh) recent.set(packed, (mesh = unpack(packed)));
  return mesh;
}

/** One getter for every volume, so that they share their hidden class. */
const READ: PropertyDescriptor = {
  enumerable: true,
  configurable: true,
  get(this: PackedVolume): RoofMesh {
    return readPacked(this[PACKED]);
  },
};

/** The volume with its roof mesh packed. Left as it is when a face has points of its own order (RoofBuilder gives every
 * face its own, in a row), too many of them, or a kind of another builder. */
export function packRoof<T extends ArchitectureVolume>(volume: T): T {
  const packed = compact(volume.roof_mesh);
  if (!packed) return volume;
  return Object.defineProperties(volume, { [PACKED]: { value: packed, configurable: true }, roof_mesh: READ });
}

function compact(mesh: RoofMesh): PackedRoof | undefined {
  const faces: RoofMeshFace[] = mesh.faces,
    packed: PackedRoof = { numbers: [], shapes: [], materials: [] };
  let next = 0;
  for (const [f, face] of faces.entries()) {
    const kind = KINDS.indexOf(face.kind),
      hidden = face.hiddenEdge ?? -1;
    if (face.vertices.length > 255 || kind < 0 || !Number.isInteger(hidden) || hidden < -1) return undefined;
    for (const index of face.vertices) {
      if (index !== next++) return undefined;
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
  return packed;
}

/** The mesh of a volume as plain numbers, for another thread; the mesh itself where it cannot be packed. */
export function sentRoof(volume: OverviewVolume): PackedRoof | RoofMesh {
  const mesh = volume.roof_mesh,
    state = (volume as Partial<HouseVolume>)[HOUSE],
    packed = state ? state.packed : (volume as unknown as Partial<PackedVolume>)[PACKED];
  return (packed && !packed.make && packed) || compact(mesh) || mesh;
}
/** The volume with the mesh another thread sent. */
export function receivedRoof<T extends object>(volume: T, roof: PackedRoof | RoofMesh): T & { roof_mesh: RoofMesh } {
  return Object.defineProperties(volume, 'numbers' in roof ? { [PACKED]: { value: roof }, roof_mesh: READ } : { roof_mesh: { value: roof, enumerable: true } }) as T & { roof_mesh: RoofMesh };
}

/** The volume with a roof mesh built when it is read: a tree dwelling's, which the volume describes in full (`displayTree`)
 * and whose Extra and far models never read it. */
export function lazyRoof<T extends ArchitectureVolume>(volume: T, make: () => RoofMesh): T {
  const packed: PackedRoof = { numbers: [], shapes: [], materials: [], make };
  // Not enumerable: two volumes of the same tree stay equal.
  return Object.defineProperties(volume, { [PACKED]: { value: packed }, roof_mesh: READ });
}
