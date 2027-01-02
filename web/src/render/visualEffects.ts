import type { RoofMode } from './roofMode';

export const effectNames = ['light', 'shadows', 'ao', 'bump', 'patina', 'culture', 'lamps', 'flowers', 'ivy', 'roofTrim', 'courts', 'studioSun', 'sample'] as const;
export type Effect = (typeof effectNames)[number];
/** The studio lighting of the tilted map (studioLight.ts): never on by itself. */
export const studioEffects = ['studioSun'] as const satisfies readonly Effect[];
export type StudioEffect = (typeof studioEffects)[number];
const chosenOnly: ReadonlySet<Effect> = new Set<Effect>([...studioEffects, 'sample']);
/** What Extra shows of the light of Ultra: relief in the matter of the walls, shade under the eaves, ridge and edge tiles one by one. */
const extra: ReadonlySet<Effect> = new Set<Effect>(['bump', 'ao', 'roofTrim']);
type Effects = Readonly<Record<Effect, boolean>>;
/** What a change asks of the map beyond its next frame: another picture size, another ground. */
export interface EffectsChange {
  resize: boolean;
  ground: boolean;
}
const key = 'mu.visualEffects.2';
const listeners = new Set<(change: EffectsChange) => void>();
/** What was ticked or unticked at each level: the rest follows the level. */
let saved: Partial<Record<RoofMode, Partial<Effects>>> = {};
try {
  const data = JSON.parse(localStorage.getItem(key) || '{}');
  if (data && typeof data === 'object') saved = data;
} catch {
  /* Defaults also work without storage. */
}
const memo = new Map<RoofMode, Effects>();
const usual = (mode: RoofMode, name: Effect): boolean => (mode === 'crafted' ? extra.has(name) : mode === 'ultra' && !chosenOnly.has(name));
export function visualEffects(mode: RoofMode = 'minimal'): Effects {
  let effects = memo.get(mode);
  if (!effects) {
    const values = {} as Record<Effect, boolean>;
    for (const name of effectNames) {
      const flag = saved[mode]?.[name];
      values[name] = typeof flag === 'boolean' ? flag : usual(mode, name);
    }
    memo.set(mode, (effects = values));
  }
  return effects;
}
/** In a worker: what the page shows at this level. */
export const setEffects = (mode: RoofMode, effects: Effects): void => void memo.set(mode, effects);
export function updateEffects(mode: RoofMode, patch?: Partial<Effects>): void {
  const before = visualEffects(mode),
    chosen = patch ? { ...saved[mode], ...patch } : {};
  for (const name of effectNames) if (chosen[name] === usual(mode, name)) delete chosen[name];
  if (Object.keys(chosen).length) saved[mode] = chosen;
  else delete saved[mode];
  memo.delete(mode);
  try {
    localStorage.setItem(key, JSON.stringify(saved));
  } catch {
    /* Session only. */
  }
  const now = visualEffects(mode),
    change = { resize: before.sample !== now.sample, ground: before.courts !== now.courts };
  for (const notify of listeners) notify(change);
}
export function onEffectsChange(fn: (change: EffectsChange) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function fittingsKey(f: Effects): number {
  return +f.lamps | (+f.flowers << 1) | (+f.ivy << 2) | (+f.roofTrim << 3) | (+f.culture << 4);
}
