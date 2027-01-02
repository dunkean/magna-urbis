/**
 * The page's common undo/redo stack over committed project states (backlog E09/E12). Pure: no DOM, no page state.
 *
 * The stack holds snapshots, not diffs. `head` is the last committed state; each undo entry is the state before one
 * operation and carries that operation's label. A snapshot clones the small recipe parts (settings, modifications) and
 * keeps the maps by reference: a page operation replaces the displayed map with a new object, it never edits a
 * committed one in place, so consecutive entries share their unchanged data instead of copying it.
 */
import type { V2Settings } from './contracts';

export interface HistoryStep<T> {
  /** The state to restore. */
  target: T;
  /** The operation that is undone or redone. */
  label: string;
  redo: boolean;
}

interface Entry<T> {
  snapshot: T;
  label: string;
}

export class EditHistory<T> {
  head: T | undefined;
  private undos: Entry<T>[] = [];
  private redos: Entry<T>[] = [];
  private coalesceKey: string | undefined;
  private coalesceAt = 0;

  constructor(
    readonly limit = 20,
    readonly coalesceMs = 1500,
  ) {}

  /** A project transition (load, new map, full regeneration): the old states do not belong to this project. */
  reset(head: T | undefined): void {
    this.head = head;
    this.undos = [];
    this.redos = [];
    this.coalesceKey = undefined;
  }

  /** The committed state changed without being an operation of its own (recipe form edits, a background build). */
  replaceHead(head: T): void {
    this.head = head;
  }

  /** Record a completed operation. A new operation cuts the redo branch. Successive operations with the same
   * `coalesce` key within `coalesceMs` (typing a name) form one entry, as long as nothing was undone in between. */
  commit(next: T, label: string, coalesce?: string, now = Date.now()): void {
    if (this.head === undefined) {
      this.reset(next);
      return;
    }
    const merge = coalesce !== undefined && coalesce === this.coalesceKey && now - this.coalesceAt <= this.coalesceMs && !this.redos.length && this.undos.length > 0;
    if (!merge) {
      this.undos.push({ snapshot: this.head, label });
      if (this.undos.length > this.limit) this.undos.splice(0, this.undos.length - this.limit);
    }
    this.redos = [];
    this.head = next;
    this.coalesceKey = coalesce;
    this.coalesceAt = now;
  }

  canUndo(): boolean {
    return this.undos.length > 0;
  }
  canRedo(): boolean {
    return this.redos.length > 0;
  }
  undoLabel(): string | undefined {
    return this.undos.at(-1)?.label;
  }
  redoLabel(): string | undefined {
    return this.redos.at(-1)?.label;
  }
  get depth(): { undo: number; redo: number } {
    return { undo: this.undos.length, redo: this.redos.length };
  }

  /** Moves the head back one operation; the caller restores `target`, or calls `revert` when it could not. */
  undo(): HistoryStep<T> | undefined {
    const entry = this.undos.pop();
    if (!entry || this.head === undefined) return undefined;
    this.redos.push({ snapshot: this.head, label: entry.label });
    this.head = entry.snapshot;
    this.coalesceKey = undefined;
    return { target: entry.snapshot, label: entry.label, redo: false };
  }

  redo(): HistoryStep<T> | undefined {
    const entry = this.redos.pop();
    if (!entry || this.head === undefined) return undefined;
    this.undos.push({ snapshot: this.head, label: entry.label });
    this.head = entry.snapshot;
    this.coalesceKey = undefined;
    return { target: entry.snapshot, label: entry.label, redo: true };
  }

  /** An editor with its own undo put a known state back: the head moves to it, as an undo or a redo would, instead of
   * recording one more operation. `head` makes the new head of the state found. False when no state matches. */
  retrace(is: (snapshot: T) => boolean, head: (found: T) => T): boolean {
    const distance = (entries: readonly Entry<T>[]): number => {
      for (let n = 1; n <= entries.length; n++) if (is(entries[entries.length - n].snapshot)) return n;
      return Infinity;
    };
    const back = distance(this.undos),
      ahead = distance(this.redos),
      steps = Math.min(back, ahead);
    if (steps === Infinity) return false;
    for (let n = 0; n < steps; n++) {
      if (back <= ahead) this.undo();
      else this.redo();
    }
    this.head = head(this.head!);
    return true;
  }

  /** Puts back a step whose restoration failed: the stacks are as before the move. */
  revert(step: HistoryStep<T>): void {
    const from = step.redo ? this.undos : this.redos,
      to = step.redo ? this.redos : this.undos;
    const moved = from.pop();
    if (!moved) return;
    to.push({ snapshot: step.target, label: step.label });
    this.head = moved.snapshot;
  }
}

/**
 * Deep copy of recipe data (settings, modifications) that shares binary payloads: typed arrays and buffers (an imported
 * heightmap, a sculpt layer) are kept by reference, as the page replaces them instead of writing into them.
 */
export function cloneRecipe<T>(value: T, seen = new WeakMap<object, unknown>()): T {
  if (value === null || typeof value !== 'object') return value;
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return value;
  if (typeof Blob !== 'undefined' && value instanceof Blob) return value;
  const known = seen.get(value);
  if (known !== undefined) return known as T;
  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(value, copy);
    for (const item of value) copy.push(cloneRecipe(item, seen));
    return copy as T;
  }
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (value instanceof Map) {
    const copy = new Map();
    seen.set(value, copy);
    value.forEach((item, key) => copy.set(key, cloneRecipe(item, seen)));
    return copy as T;
  }
  if (value instanceof Set) {
    const copy = new Set();
    seen.set(value, copy);
    value.forEach(item => copy.add(cloneRecipe(item, seen)));
    return copy as T;
  }
  const copy: Record<string, unknown> = Object.create(Object.getPrototypeOf(value));
  seen.set(value, copy);
  for (const key of Object.keys(value)) copy[key] = cloneRecipe((value as Record<string, unknown>)[key], seen);
  return copy as T;
}

/** The choices made for single towns, their quarters, blocks and lots, and their houses. */
export type TownChoices = Pick<NonNullable<V2Settings['urban']>, 'local' | 'buildings'>;
export const townChoices = ({ urban }: Pick<V2Settings, 'urban'>): TownChoices => ({ ...(urban?.local && { local: urban.local }), ...(urban?.buildings && { buildings: urban.buildings }) });
/** The recipe with these town choices in place of its own; everything else of it stays. */
export function withTownChoices<T extends Pick<V2Settings, 'urban'>>(settings: T, choices: TownChoices): T {
  if (!settings.urban) return settings;
  const { local: _local, buildings: _buildings, ...urban } = settings.urban;
  return { ...settings, urban: { ...urban, ...choices } };
}

/** The recipe `kept` with the look in use: style, season and light are no edit of the map, and neither is the tracing paper. */
export const withLook = (kept: V2Settings, { appearance, scene, tracing }: V2Settings): V2Settings => ({ ...kept, appearance, scene, tracing });

/** A focused text control or editable region owns Ctrl/Cmd+Z: it undoes typing, not the map. */
export function ownsTextUndo(target: EventTarget | null): boolean {
  const element = target as { tagName?: string; isContentEditable?: boolean; closest?(selector: string): unknown } | null;
  if (!element || typeof element.tagName !== 'string') return false;
  if (element.isContentEditable) return true;
  const field = element.closest?.('input,textarea,[contenteditable=""],[contenteditable="true"]') as { type?: string } | null | undefined;
  return !!field && !/^(range|checkbox|radio|button|submit|reset|color|file|image)$/.test(field.type ?? '');
}

/** Ctrl/Cmd+Z → undo, Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y → redo; anything else → undefined. */
export function historyShortcut(event: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): 'undo' | 'redo' | undefined {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return undefined;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && !event.shiftKey) return 'redo';
  return undefined;
}
