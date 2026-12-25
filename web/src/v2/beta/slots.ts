/**
 * Where the other modules plug into the new interface. Each registration is a function that fills a host element and
 * may return its clean-up; the interface calls it only while the part is on screen. Registering before or after the
 * interface is mounted gives the same result.
 *
 * - `cardPart(kind, mount)`: a part of the card of one kind of object (a house, a lot, a field...), above its settings.
 * - `toolTray(tool, mount)`: a part of the tray of one tool, under its own buttons.
 * - `lookGroup(name, mount)`: a group of the Look settings ("Construction layers").
 */
import type { Entity, EntityKind } from '../entityPick';

export type ToolId = 'hand' | 'select' | 'ground' | 'water' | 'land' | 'town' | 'road' | 'wall' | 'building' | 'name' | 'more';
/** What a click can select: the picked entities, and the kinds other modules add. */
export type CardKind = EntityKind | (string & {});
export interface CardTarget {
  kind: CardKind;
  town?: string;
  /** The picked entity, then those that hold it. */
  chain: readonly Entity[];
}
type CleanUp = (() => void) | void;
export type CardMount = (host: HTMLElement, target: CardTarget) => CleanUp;
export type PartMount = (host: HTMLElement) => CleanUp;

const cards = new Map<CardKind, CardMount[]>(),
  trays = new Map<ToolId, PartMount[]>(),
  looks = new Map<string, PartMount>(),
  listeners = new Set<() => void>();
const add = <K, V>(map: Map<K, V[]>, key: K, value: V): void => {
  map.set(key, [...(map.get(key) ?? []), value]);
  listeners.forEach(listener => listener());
};

export const cardPart = (kind: CardKind, mount: CardMount): void => add(cards, kind, mount);
export const toolTray = (tool: ToolId, mount: PartMount): void => add(trays, tool, mount);
export function lookGroup(name: string, mount: PartMount): void {
  looks.set(name, mount);
  listeners.forEach(listener => listener());
}

/** Fills `host` with the parts registered; the returned function empties it. */
function fill<A extends unknown[]>(host: HTMLElement, mounts: readonly ((host: HTMLElement, ...rest: A) => CleanUp)[], ...rest: A): () => void {
  const undo: (() => void)[] = [];
  for (const mount of mounts) {
    const part = document.createElement('div');
    host.append(part);
    const clean = mount(part, ...rest);
    undo.push(() => {
      clean?.();
      part.remove();
    });
  }
  return () => undo.splice(0).forEach(run => run());
}
export const fillCard = (host: HTMLElement, target: CardTarget): (() => void) => fill(host, cards.get(target.kind) ?? [], target);
export const fillTray = (host: HTMLElement, tool: ToolId): (() => void) => fill(host, trays.get(tool) ?? []);
export const lookGroups = (): ReadonlyMap<string, PartMount> => looks;
export function onSlotsChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
