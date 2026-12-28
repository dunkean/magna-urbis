/** The rivers made by hand, on water computed again after a stroke of the sea, land or lake brush: the engine starts from the relief and knows none of them. */
import type { Vec2, World } from '../../gen/types';
import { polylineLength } from '../../gen/core/geom';
import type { V2Settings } from '../contracts';
import { addRiver, deleteRiver } from '../networkEdits';
import { creationWater, previewRiverCourse } from '../riverCoursePreview';
import { courseToShore, manualEditsOf } from '../riverManualEdits';
import { createRiverCourse, moveRiverReach } from '../riverWaypoints';
import type { V2TerrainLayer } from '../terrainProjection';

/** Moved, placed and drawn rivers are made again, and the deleted ones deleted again. A river placed by its source follows the new
 * ground; where it no longer can, it keeps the course it had. One whose source is now under water is gone. */
export async function keepRivers(before: World, after: World, settings: V2Settings): Promise<World> {
  const old = (before.terrain as V2TerrainLayer).v2NativeTerrain?.water,
    { deletedSources, drawn } = manualEditsOf(old),
    { water, height } = after.terrain,
    standing = ({ x, y }: Vec2): boolean => [1, 2].includes(water[Math.floor(y / height.cell) * height.w + Math.floor(x / height.cell)]);
  let world = after;
  for (const { reachCells, reachIndex, waypoints } of old?.editSource?.edits ?? []) {
    // The stretch is known by its two ends: a new lake shortens the river and leaves the stretches above it.
    const [from, to] = [reachCells[reachIndex], reachCells[reachIndex + 1]],
      reachOf = (cells: readonly number[] = []): number => cells.findIndex((cell, i) => cell === from && cells[i + 1] === to),
      index = world.terrain.rivers.findIndex(river => reachOf(river.reachCells) >= 0);
    if (index < 0) continue;
    try {
      world = await moveRiverReach(world, index, reachOf(world.terrain.rivers[index].reachCells), waypoints, settings);
    } catch (error) {
      console.warn('A moved river keeps its natural bed on the new ground:', error);
    }
  }
  for (const source of deletedSources) {
    const index = world.terrain.rivers.findIndex(river => river.reachCells?.[0] === source);
    if (index >= 0) world = deleteRiver(world, index).world;
  }
  const draw = (points: readonly Vec2[], width: number, id?: number): void => {
    const course = courseToShore(points, standing);
    if (course.length > 1 && polylineLength(course) >= 1) world = addRiver(world, course, width, { id });
  };
  for (const { sourceCell } of old?.editSource?.creations ?? []) {
    const river = before.terrain.rivers.find(({ reachCells }) => reachCells?.[0] === sourceCell),
      { n, width } = old!.hydro,
      source = { x: (((sourceCell % n) + 0.5) * width) / n, y: ((Math.floor(sourceCell / n) + 0.5) * width) / n };
    if (!river || standing(source)) continue;
    try {
      world = await createRiverCourse(world, previewRiverCourse(creationWater(world), source).intent, settings);
    } catch (error) {
      console.warn('A placed river keeps the course it had:', error);
      draw(river.path, typeof river.width === 'number' ? river.width : Math.max(...river.width));
    }
  }
  for (const river of drawn) draw(river.controls, river.width, river.id);
  return world;
}
