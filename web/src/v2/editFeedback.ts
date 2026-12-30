/** What an edit by hand leaves to do. An edit shows at once; when a heavier run would clean its surroundings, it is
 * announced here and the interface offers the button. Nothing here runs by itself. */

/** The smallest thing whose rebuild settles the edit. */
export type EditScope = 'building' | 'lot' | 'block' | 'quarter' | 'town' | 'roads' | 'land' | 'water';

export interface PendingUpdate {
  scope: EditScope;
  /** Stable per object: a second edit of the same object replaces the first announcement. */
  key: string;
  /** What is out of step, as a registered English text: "Two houses cross the new boundary". */
  reason: string;
  /** What the run replaces, for the "Replaces / Keeps" line, when known. */
  replaces?: { buildings?: number; lots?: number; roads?: number };
  /** What its button says, as a registered English text; without it: "Update". */
  action?: string;
  blocked?: boolean;
  /** Settles the announcement once it is done; after a refusal it still waits. */
  run(): Promise<void>;
  /** Gives the edit up: the object goes back to what the map shows. */
  drop?(): void;
}

export type EditStatus = { state: 'current' } | { state: 'updating'; scope: EditScope } | { state: 'pending'; updates: readonly PendingUpdate[] };

export interface EditFeedback {
  status(): EditStatus;
  /** The automatic update of an edit: shown while it runs. */
  update<T>(scope: EditScope, work: () => Promise<T>): Promise<T>;
  announce(update: PendingUpdate): void;
  /** The object was rebuilt, undone or removed. Without a key, everything is current (new map, project opened). */
  settle(key?: string): void;
  subscribe(listener: (status: EditStatus) => void): () => void;
}

export function createEditFeedback(): EditFeedback {
  const pending = new Map<string, PendingUpdate>(),
    running: EditScope[] = [],
    listeners = new Set<(status: EditStatus) => void>();
  const status = (): EditStatus => (running.length ? { state: 'updating', scope: running[running.length - 1] } : pending.size ? { state: 'pending', updates: [...pending.values()] } : { state: 'current' });
  const tell = (): void => {
    const now = status();
    for (const listener of listeners) listener(now);
  };
  return {
    status,
    async update(scope, work) {
      running.push(scope);
      tell();
      try {
        return await work();
      } finally {
        running.splice(running.indexOf(scope), 1);
        tell();
      }
    },
    announce(update) {
      pending.set(update.key, update);
      tell();
    },
    settle(key) {
      if (key === undefined ? !pending.size : !pending.has(key)) return;
      if (key === undefined) pending.clear();
      else pending.delete(key);
      tell();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The page has one map, hence one status. */
export const editFeedback = createEditFeedback();
