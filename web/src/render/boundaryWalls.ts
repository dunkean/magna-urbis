import table from './boundaryWalls.json';
import { drawnCourse } from './houseWallArt';

/** Profile of a wall top: roof tiles on a small gable, a sloped brick or board top, a stone slab, a top rounded by hand,
 * a plain cast edge, or the last course left as it is. */
export type Coping = 'tile' | 'saddle' | 'slab' | 'round' | 'flat' | 'none';
export interface WallMake {
  /** Massing wall material (WALL_CLASS, houseWallArt.ts). */
  material: string;
  /** Height of a course or lift with its joint (m); undefined: a smooth coat. */
  course?: number;
}
export interface YardWall extends WallMake {
  half: number;
  coping: Coping;
  slope: 'steps' | 'follows';
}
const YARDS = new Map<string, YardWall>();
for (const wall of Object.values(table.yards)) for (const culture of wall.cultures) YARDS.set(culture, wall as YardWall);

/** Cultures whose yard walls are described on their own. */
export const yardWallCultures = (): ReadonlySet<string> => new Set(YARDS.keys());
export const yardWall = (culture: string): YardWall => YARDS.get(culture) ?? (table.yards[table.yardDefault as keyof typeof table.yards] as YardWall);

/** A town wall of the plan (`material` of its enclosure) as its culture builds it. */
export function townWall(culture: string, material: string | undefined): WallMake | undefined {
  const made = (table.towns as Record<string, WallMake>)[material || 'stone'];
  return made?.material === 'stone' && table.townBrick.cultures.includes(culture) ? { material: 'brick', course: table.townBrick.course } : made;
}

/** Metres of the house drawings per metre of the wall, along it and down it: the drawn courses take their real height
 * (`course`). Blocks keep their proportions; the lifts of an earth wall have no length. */
export function wallChart(culture: string, wall: WallMake): readonly [number, number] {
  const drawn = wall.course ? drawnCourse(culture, wall.material) : undefined;
  if (!drawn) return [1, 1];
  const k = drawn / wall.course!;
  return wall.material === 'earth' ? [1, k] : [k, k];
}
