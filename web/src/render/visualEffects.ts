import type { RoofMode } from './roofMode';

export const effectNames = ['light', 'shadows', 'ao', 'bump', 'patina', 'culture', 'lamps', 'flowers', 'ivy', 'roofTrim', 'courts', 'sample'] as const;
export type Effect = (typeof effectNames)[number];
type Effects = Readonly<Record<Effect, boolean>>;
const key = 'mu.visualEffects.1';
const listeners = new Set<(resize: boolean) => void>();
let saved: Partial<Record<RoofMode, Partial<Effects>>> = {};
try {
  const data = JSON.parse(localStorage.getItem(key) || '{}');
  if (data && typeof data === 'object') saved = data;
} catch {
  /* Defaults also work without storage. */
}
const memo = new Map<RoofMode, Effects>();
export function visualEffects(mode: RoofMode = 'minimal'): Effects {
  let effects = memo.get(mode);
  if (!effects) {
    const values = {} as Record<Effect, boolean>;
    for (const name of effectNames) {
      const flag = saved[mode]?.[name];
      values[name] = typeof flag === 'boolean' ? flag : mode === 'ultra' && name !== 'sample';
    }
    memo.set(mode, (effects = values));
  }
  return effects;
}
export function updateEffects(mode: RoofMode, patch?: Partial<Effects>): void {
  const before = visualEffects(mode);
  if (patch) saved[mode] = { ...before, ...patch };
  else delete saved[mode];
  memo.delete(mode);
  try {
    localStorage.setItem(key, JSON.stringify(saved));
  } catch {
    /* Session only. */
  }
  for (const notify of listeners) notify(before.sample !== visualEffects(mode).sample);
}
export function onEffectsChange(fn: (resize: boolean) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function fittingsKey(f: Effects): number {
  return +f.lamps | (+f.flowers << 1) | (+f.ivy << 2) | (+f.roofTrim << 3) | (+f.culture << 4);
}
