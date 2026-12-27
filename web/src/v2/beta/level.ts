/** What a click of the Select tool takes: whatever stands there, or always the lot, the block, the quarter or the town. */
import type { EntityKind } from '../entityPick';

export const PICK_LEVELS = [
  ['', 'Anything'],
  ['settlement', 'Town'],
  ['quarter', 'Quarter'],
  ['block', 'Block'],
  ['parcel', 'Lot'],
  ['building', 'House'],
] as const satisfies readonly (readonly [EntityKind | '', string])[];
export type PickLevel = (typeof PICK_LEVELS)[number][0];
let level: PickLevel = '';
const listeners = new Set<() => void>();
export const pickLevel = (): PickLevel => level;
export function setPickLevel(next: PickLevel): void {
  if (next === level) return;
  level = next;
  listeners.forEach(listener => listener());
}
export const onPickLevel = (listener: () => void): void => void listeners.add(listener);
