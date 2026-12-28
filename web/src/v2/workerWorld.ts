import type { World } from '../gen/types';
import type { V2Action } from './contracts';

export class ExpiredWorkerWorld extends Error {
  constructor(readonly id: number) {
    super('The generation worker snapshot expired. Retry with the retained project.');
  }
}

/** The world of the last run, and the one its local edit was made from: undone, it is the input of the next edit. The page
 * and the worker keep the same two, no more. */
export interface RetainedWorld {
  id: number;
  world: World;
  base?: { id: number; world: World };
}
/** `world` after `last`; `base`: the world a local edit made it from. */
export function retainWorld(last: RetainedWorld | undefined, id: number, world: World, base?: World): RetainedWorld {
  const from = base && (last?.world === base ? last : last?.base?.world === base ? last.base : undefined);
  return from ? { id, world, base: { id: from.id, world: from.world } } : { id, world };
}

/** The bounded worker snapshots. Identity tokens never substitute an imported or edited world. */
export class WorkerWorld {
  private current?: RetainedWorld;
  resolve(id: number | undefined, provided: World | undefined): World | undefined {
    if (provided) return provided;
    if (id === undefined) return undefined;
    const held = id === this.current?.id ? this.current : id === this.current?.base?.id ? this.current.base : undefined;
    if (!held) throw new ExpiredWorkerWorld(id);
    return held.world;
  }
  retain(id: number, world: World, base?: World): void {
    this.current = retainWorld(this.current, id, world, base);
  }
  /** Names edited on the page (geometry unchanged): the next run still resolves this snapshot by its id. */
  updateNames(id: number, names: World['names']): void {
    if (this.current?.id === id) this.current = { ...this.current, world: { ...this.current.world, names } };
  }
  clear(): void {
    this.current = undefined;
  }
}
export function generationWorldInput(action: V2Action, world: World | undefined, retained?: RetainedWorld): { world?: World; retainedWorldId?: number } {
  if (action === 'terrain' || action === 'all') return {};
  const held = world && (world === retained?.world ? retained : world === retained?.base?.world ? retained.base : undefined);
  return held ? { retainedWorldId: held.id } : { world };
}

/** The culture each place is to be built in, as the page holds it. */
export function placeCultures(world: World): Record<string, string> {
  return Object.fromEntries((world.settlements ?? []).map(place => [place.key, String(world.stats['v2.culture:' + place.key] ?? place.culture)]));
}
/** The page writes a new choice of culture on its own copy of the places; the copy retained here takes it with the next
 * request. Same world when nothing changed. */
export function withPlaceCultures(world: World, cultures: Record<string, string>): World {
  const now = placeCultures(world),
    changed = Object.keys(now).filter(key => cultures[key] && cultures[key] !== now[key]);
  if (!changed.length) return world;
  return { ...world, stats: { ...world.stats, ...Object.fromEntries(changed.map(key => ['v2.culture:' + key, cultures[key]])) }, settlements: world.settlements!.map(place => (changed.includes(place.key) ? { ...place, culture: cultures[place.key] } : place)) };
}
