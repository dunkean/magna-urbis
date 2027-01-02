/** The colour slots of the world view's buildings: what the paint of a face reads, by number. The meshes carry the numbers
 * (buildingsMesh.ts), each look fills a table with their colours (buildingsLookTable.ts). */
import { isRoofFittingMaterial } from '../roofEdges';
import { isBuildingProjection, type Building3dVisual, type BuildingTriangle } from '../urbanBuildingGeometry';

type Aperture = 'door' | 'window' | 'entry' | 'light';
export type FaceOf = Pick<BuildingTriangle, 'surface' | 'materials' | 'normal'>;
export type PaintTier = 'near' | 'far';
/** The slots given to a worker were not enough for its mesh. */
export class SlotsSpent extends Error {}

/** One colour slot of the world view: what the paint of a face reads, besides the look. */
export interface ColorSlot extends FaceOf {
  building: Building3dVisual;
  raw: string;
  aperture?: Aperture;
  /** Eighths of its building's ground snow the face holds (roofSnowShare), in every season. */
  share: number;
  /** A crafted face drawn from the house surface atlas: its colour takes the snow tint, no mantle. */
  project: boolean;
  /** Of a house drawn as another detail draws it (levelPaint). */
  tier?: PaintTier;
}
/** Material slot objects by identity (the massing looks are kept by identity too), for the slot keys. */
const slotIds = new WeakMap<object, number>();
let slotIdNext = 0;
const slotIdOf = (slots: object): number => {
  let id = slotIds.get(slots);
  if (id === undefined) slotIds.set(slots, (id = slotIdNext++));
  return id;
};
type Normal = BuildingTriangle['normal'];
const LEVEL: Normal = [0, 0, 1];
const kinds = new Map<string, 'pan' | 'fitting' | 'part'>();
/** Steps of a rounded normal, and those met. */
const STEPS = 6,
  rounded: Normal[] = [];
/** The normal a slot keeps. A cover is painted by the way its pan faces; the small parts of a roof only hold their snow by it, and the
 * nearest of a few directions does: a house has a thousand faces of them and a hundred colours. Nothing else reads it. */
function slotNormal(n: Normal, raw: string, share: number): Normal {
  let kind = kinds.get(raw);
  if (!kind) kinds.set(raw, (kind = raw.startsWith('city3d:cover:') ? 'pan' : isRoofFittingMaterial(raw) ? 'fitting' : 'part'));
  if (kind === 'pan') return n;
  if (!share && kind === 'part') return LEVEL;
  const x = Math.round(n[0] * STEPS),
    y = Math.round(n[1] * STEPS),
    z = Math.round(n[2] * STEPS),
    length = Math.hypot(x, y, z) || 1,
    side = 2 * STEPS + 1;
  return (rounded[((x + STEPS) * side + y + STEPS) * side + z + STEPS] ??= [x / length, y / length, z / length]);
}
/** Raw material strings by number, for the slot hashes: a town uses a few thousand of them. */
const rawIds = new Map<string, number>();
const rawIdOf = (raw: string): number => {
  let id = rawIds.get(raw);
  if (id === undefined) rawIds.set(raw, (id = rawIds.size));
  return id;
};
const normalWords = new Float64Array(3),
  normalBits = new Uint32Array(normalWords.buffer);
const sameNumber = (a: number, b: number): boolean => a === b || (a !== a && b !== b);
/** The slots of one building at one level, by hash, and how many meshes (built levels, jobs) hold them. */
interface SlotOwner {
  holds: number;
  slots: Map<number, number>;
}
/** The colour slots of a town's meshes, shared by every look of one geometry (buildingsLayer.ts): one per building,
 * level, surface, material, pan and snow share, never depending on the look. They live as long as the levels that draw
 * them (BuildingBlockCache holds and releases them): a crafted house has close to three hundred, and those of every
 * house once seen near filled the page's memory in a large town. Freed slots are given out again, so the look tables
 * keep the size of the most levels held at once. */
export class BuildingColorSlots {
  readonly list: (ColorSlot | undefined)[] = [];
  /** By level: the slots of each scene building. */
  private readonly owners: Map<Building3dVisual, SlotOwner>[] = [];
  private readonly free: number[] = [];
  /** `given`: a worker writes in the slots the page chose for it, in this order, and in no other. */
  constructor(private readonly given?: Uint32Array) {}
  private reused?: number[];
  /** Of `given`, those written. */
  readonly taken: number[] = [];
  private level = 0;
  private tier?: PaintTier;
  private last = -1;
  private lastBuilding?: Building3dVisual;
  private lastOwner?: SlotOwner;
  get length(): number {
    return this.list.length;
  }
  /** The level the next slots belong to (blockPart), and whose paint it takes. */
  at(level: number, tier?: PaintTier): void {
    this.tier = tier;
    if (level === this.level) return;
    this.level = level;
    this.last = -1;
    this.lastBuilding = this.lastOwner = undefined;
  }
  private ownerOf(building: Building3dVisual, level: number): SlotOwner {
    const owners = (this.owners[level] ??= new Map());
    let owner = owners.get(building);
    if (!owner) owners.set(building, (owner = { holds: 0, slots: new Map() }));
    return owner;
  }
  /** A mesh of these buildings at this level is made: it keeps their slots until `release`. */
  hold(buildings: readonly Building3dVisual[], level: number): void {
    for (const building of buildings) this.ownerOf(building, level).holds++;
  }
  /** That mesh is gone: the slots no other one holds are free. */
  release(buildings: readonly Building3dVisual[], level: number): void {
    const owners = this.owners[level];
    if (!owners) return;
    this.last = -1;
    this.lastBuilding = this.lastOwner = undefined;
    for (const building of buildings) {
      const owner = owners.get(building);
      if (!owner || --owner.holds > 0) continue;
      for (const index of owner.slots.values()) {
        this.list[index] = undefined;
        this.free.push(index);
      }
      owners.delete(building);
    }
  }
  private allocate(): number {
    if (this.given) {
      if (this.taken.length === this.given.length) throw new SlotsSpent();
      const index = this.given[this.taken.length];
      this.taken.push(index);
      return index;
    }
    const index = this.free.pop();
    if (index === undefined) return this.list.length;
    (this.reused ??= []).push(index);
    return index;
  }
  /** Slots set apart for a mesh made in a worker, empty until `adopt` or `give`. */
  reserve(count: number): Uint32Array {
    const out = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
      const index = this.free.pop();
      out[i] = index ?? this.list.push(undefined) - 1;
    }
    return out;
  }
  /** What a worker wrote in `index` for the mesh of this building at this level, which `hold` keeps. */
  adopt(source: Building3dVisual, level: number, index: number, slot: ColorSlot): void {
    const owner = this.ownerOf(source, level);
    owner.slots.set(-1 - index, index);
    this.list[index] = slot;
    (this.reused ??= []).push(index);
  }
  /** Reserved slots nothing was written in. */
  give(indexes: Uint32Array): void {
    for (const index of indexes) this.free.push(index);
  }
  takeReused(): number[] | undefined {
    const reused = this.reused;
    this.reused = undefined;
    return reused;
  }
  slot(building: Building3dVisual, face: FaceOf, raw: string, aperture: Aperture | undefined, share: number, project: boolean, source = building): number {
    const n = slotNormal(face.normal, raw, share),
      last = this.list[this.last];
    if (last && this.lastBuilding === source && last.normal === n && last.materials === face.materials && last.raw === raw && last.surface === face.surface && last.share === share && last.aperture === aperture && last.project === project && last.building === building)
      return this.last;
    const owner = this.lastBuilding === source && this.lastOwner ? this.lastOwner : this.ownerOf(source, this.level),
      projection = isBuildingProjection(building);
    // Adding zero turns -0 into 0.
    for (let i = 0; i < 3; i++) normalWords[i] = n[i] + 0;
    let hash = Math.imul(slotIdOf(face.materials), 0x9e3779b1) ^ Math.imul(rawIdOf(raw), 0x85ebca6b) ^ (share * 64 + (aperture ? aperture.length * 8 : 0) + (project ? 4 : 0) + (projection ? 2 : 0) + face.surface.length);
    for (let i = 0; i < 6; i++) hash = Math.imul(hash ^ normalBits[i] ^ (hash >>> 15), 0x2c1b3c6d);
    let index: number | undefined;
    for (let key = (hash ^ (hash >>> 13)) & 0x3fffffff; ; key = (key + 1) & 0x3fffffff) {
      index = owner.slots.get(key);
      if (index === undefined) {
        index = this.allocate();
        owner.slots.set(key, index);
        this.list[index] = { building, surface: face.surface, materials: face.materials, normal: n, raw, aperture, share, project, ...(this.tier ? { tier: this.tier } : {}) };
        break;
      }
      const held = this.list[index]!,
        m = held.normal;
      if (
        held.materials === face.materials &&
        held.raw === raw &&
        held.surface === face.surface &&
        held.share === share &&
        held.aperture === aperture &&
        held.project === project &&
        sameNumber(m[0], n[0]) &&
        sameNumber(m[1], n[1]) &&
        sameNumber(m[2], n[2]) &&
        isBuildingProjection(held.building) === projection
      )
        break;
    }
    this.lastBuilding = source;
    this.lastOwner = owner;
    this.last = index;
    return index;
  }
}
