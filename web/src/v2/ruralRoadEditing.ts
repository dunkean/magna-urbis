import type { World, Polyline } from '../gen/types';
import { addRoads, roadSource } from './networkEdits';
import { withRoadSources } from './roadOverrides';

const cached = new WeakMap<World, World>();
/** Rural lanes and farm accesses are real editable tracks, with the same junction graph as regional roads.
 * This immutable view is committed together with the first edit, never while merely opening the tool. */
export function editableRuralRoads(source: World): World {
  source = withRoadSources(source);
  const found = cached.get(source);
  if (found) return found;
  const landuse = source.landuse;
  const drives = (landuse?.farmsteads ?? []).flatMap((farm, index) => (farm.drive?.length >= 2 && farm.drive.some(p => Math.hypot(p.x - farm.drive[0].x, p.y - farm.drive[0].y) > 0.1) ? [{ path: farm.drive, index }] : []));
  // Nothing to edit on a lane without length: it stays in the land use.
  const long = (path: Polyline): boolean => path.some(p => Math.hypot(p.x - path[0].x, p.y - path[0].y) > 0.01),
    ways = (landuse?.ways ?? []).filter(long);
  if (!drives.length && !ways.length) {
    cached.set(source, source);
    return source;
  }
  const snap = Math.max(1, Math.min(6, source.terrain.height.cell * 0.05)),
    gates = new Map(drives.map(({ path, index }) => [index, landuse!.farmsteads[index].gate ?? path.at(-1)!])),
    line = (path: Polyline, width: number) => ({ path, options: { editorSource: roadSource(path, 'rural'), cls: 'track' as const, width, snap } });
  const world = addRoads({ ...source, landuse: { ...landuse!, farmsteads: landuse!.farmsteads.map((farm, i) => (gates.has(i) ? { ...farm, gate: { ...gates.get(i)! }, drive: [] } : { ...farm })), ways: landuse!.ways?.filter(path => !long(path)) ?? [] } }, [
    ...drives.map(({ path, index }) => ({ ...line(path, 2), site: { key: `farmstead:${index}`, at: gates.get(index)! } })),
    ...ways.map(path => line(path, 2.6)),
  ]).world;
  cached.set(source, world);
  cached.set(world, world);
  return world;
}
