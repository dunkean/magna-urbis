import { members, roofSurfaces } from './roofLayer';
import type { Design, Part, Roof } from './types';

/** A level with no exposed eaves has no editable roof. All fragments belonging
 * to one roof share a single profile, even where an upper tower cuts across. */
export function exposedIds(d: Design, i: number) {
  const l = d.levels[i];
  if (!l || (l.fixed ?? l.layout)?.wall === 0) return [];
  const visible = roofSurfaces(d, i);
  return members(
    l,
    visible.map(p => p.id),
  ).map(p => p.id);
}
export function roofLevel(d: Design, current: number) {
  if (exposedIds(d, current).length) return current;
  for (let i = d.levels.length - 1; i >= 0; i--) if (exposedIds(d, i).length) return i;
  return -1;
}
export function setProfile(p: Part, roof: Roof) {
  p.roof = roof;
  if (roof === 'auto' || roof === 'none' || roof === 'flat') p.pitch = 0;
  else if (!p.pitch) p.pitch = 35;
}
