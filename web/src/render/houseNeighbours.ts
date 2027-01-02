/** Which walls of a town's buildings stand against one another: a house has no window behind the wall of its neighbour. The engine lays
 * houses out in parallel and knows none of it; here the town is whole. */
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import { isBuildingProjection, type Building3dVisual, type OverviewVolume } from './urbanBuildingGeometry';

/** A wall of a neighbour against the house: from and to on the plan, and how high it stands over the foot of the house (m). */
export type Party = readonly [number, number, number, number, number];
/** How near a neighbour closes a window (m). */
export const TOUCH = 1;
const CELL = 16,
  /** A window just over the eaves next door would look into the tiles: this share of the roof hides it too. */
  ROOF = 0.35;
type Box = readonly [minX: number, minY: number, maxX: number, maxY: number];

/** What a house asks of its town. */
export type Town = Pick<Neighbourhood, 'beside' | 'party' | 'copy'>;
const around = new WeakMap<object, Neighbourhood>(),
  apart = new WeakMap<object, Town>();
/** The town a building was last shown in. */
export const neighbourhoodOf = (building: PlacedBuilding): Neighbourhood | undefined => around.get(building);
/** The same, or what a worker was told of it (`seatAmong`). */
export const townOf = (building: PlacedBuilding): Town | undefined => around.get(building) ?? apart.get(building);

/** A house drawn in a worker, out of its town: what stands against its walls, heights over sea level, and its key (`beside`). */
export function seatAmong(building: PlacedBuilding, walls: readonly Party[], key: string): void {
  const town: Town = { beside: () => key, party: (_: PlacedBuilding, foot: number): Party[] => walls.map(([x0, y0, x1, y1, high]) => [x0, y0, x1, y1, high - foot]), copy: (other: PlacedBuilding): void => void apart.set(other, town) };
  apart.set(building, town);
}

/** Buildings by number: an edit replaces the building it changes, so that the same numbers mean the same walls. */
const numbers = new WeakMap<object, number>();
let last = 0;
const numberOf = (building: object): number => {
  let number = numbers.get(building);
  if (number === undefined) numbers.set(building, (number = ++last));
  return number;
};

/** The buildings of a town by the squares they stand in. The walls are only read for a house one comes near. */
export class Neighbourhood {
  private readonly cells = new Map<number, [PlacedBuilding, Box][]>();
  private readonly boxes = new Map<PlacedBuilding, Box>();
  private readonly copies = new WeakMap<PlacedBuilding, PlacedBuilding>();

  add(building: Building3dVisual, box: Box): void {
    if (isBuildingProjection(building)) return;
    around.set(building, this);
    this.boxes.set(building, box);
    this.squares(box, key => {
      const cell = this.cells.get(key);
      if (cell) cell.push([building, box]);
      else this.cells.set(key, [[building, box]]);
    });
  }

  /** A copy of a building of this town, drawn apart for its floor plan, has the same neighbours. */
  copy(building: PlacedBuilding, of: PlacedBuilding): void {
    around.set(building, this);
    this.copies.set(building, of);
  }

  private squares([minX, minY, maxX, maxY]: Box, each: (key: number) => void): void {
    for (let y = Math.floor(minY / CELL); y <= Math.floor(maxY / CELL); y++) for (let x = Math.floor(minX / CELL); x <= Math.floor(maxX / CELL); x++) each(y * 65536 + x);
  }

  /** The buildings that stand in a box. */
  within(box: Box): Set<PlacedBuilding> {
    const out = new Set<PlacedBuilding>();
    this.squares(box, key => {
      for (const [other, its] of this.cells.get(key) ?? []) if (its[0] <= box[2] && its[2] >= box[0] && its[1] <= box[3] && its[3] >= box[1]) out.add(other);
    });
    return out;
  }
  /** What stands within reach of a building, itself left out. */
  private near(building: PlacedBuilding, [minX, minY, maxX, maxY]: Box): Set<PlacedBuilding> {
    const out = this.within([minX - TOUCH, minY - TOUCH, maxX + TOUCH, maxY + TOUCH]);
    out.delete(this.copies.get(building) ?? building);
    return out;
  }
  /** The buildings that may close a window of this one, as a key: whatever is kept of its mesh holds for as long as this stays the same. */
  beside(building: PlacedBuilding): string {
    const box = this.boxes.get(this.copies.get(building) ?? building);
    return box
      ? [...this.near(building, box)]
          .map(numberOf)
          .sort((a, b) => a - b)
          .join()
      : '';
  }

  /** The walls within reach of a building, over `foot`, the height its own storeys are counted from. */
  party(building: PlacedBuilding, foot: number): Party[] {
    const points = (building.volumes as OverviewVolume[]).filter(v => v.role !== 'minor').flatMap(v => v.footprint[0]?.outer ?? []),
      out: Party[] = [];
    if (!points.length) return out;
    const own: Box = [Math.min(...points.map(p => p.x)), Math.min(...points.map(p => p.y)), Math.max(...points.map(p => p.x)), Math.max(...points.map(p => p.y))],
      box: Box = [own[0] - TOUCH, own[1] - TOUCH, own[2] + TOUCH, own[3] + TOUCH];
    for (const other of this.near(building, own))
      for (const v of other.volumes as OverviewVolume[]) {
        if (v.role === 'minor' || v.envelope === 'open' || v.ruin) continue;
        const ring = v.footprint[0]?.outer ?? [],
          high = v.z_m + v.wall_height_m + ROOF * v.roof_height_m - foot;
        ring.forEach((a, i) => {
          const b = ring[(i + 1) % ring.length];
          if (Math.min(a.x, b.x) < box[2] && Math.max(a.x, b.x) > box[0] && Math.min(a.y, b.y) < box[3] && Math.max(a.y, b.y) > box[1]) out.push([a.x, a.y, b.x, b.y, high]);
        });
      }
    return out;
  }
  /** The box of a building of this town. */
  boxOf = (building: PlacedBuilding): Box | undefined => this.boxes.get(building);
}

/** The buildings of `town` that stand against one that an edit added, removed or replaced: their own walls are the same, their windows may not be. */
export function besideChanges(before: Iterable<Building3dVisual>, after: Iterable<Building3dVisual>, town: Neighbourhood): Set<Building3dVisual> {
  const old = new Set(before),
    now = new Set(after),
    out = new Set<Building3dVisual>();
  for (const building of [...old].filter(b => !now.has(b)).concat([...now].filter(b => !old.has(b)))) {
    const box = isBuildingProjection(building) ? undefined : around.get(building)?.boxOf(building);
    if (box) for (const other of town.within([box[0] - TOUCH, box[1] - TOUCH, box[2] + TOUCH, box[3] + TOUCH])) out.add(other);
  }
  return out;
}
