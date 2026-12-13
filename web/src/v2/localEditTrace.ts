import type { World } from '../gen/types';

export interface LocalEditWorkerTrace {
  /** Epoch-relative worker timestamps, converted back to the page's clock on receipt. */
  received: number;
  started?: number;
  computing?: number;
  computed?: number;
  packing?: number;
  packed?: number;
  sent?: number;
  transferBytes?: number;
  retainedInput?: boolean;
}

export type LocalEditPhase =
  | 'accepted'
  | 'queueStopped'
  | 'engineStart'
  | 'inputPacking'
  | 'workerSent'
  | 'workerReceived'
  | 'internStart'
  | 'internEnd'
  | 'engineEnd'
  | 'showStart'
  | 'showEnd'
  | 'worldUiEnd'
  | 'displayWaitEnd'
  | 'inspectorStart'
  | 'inspectorEnd'
  | 'unlocked';

export interface LocalEditRunTrace {
  phase(phase: LocalEditPhase): void;
  worker(data: LocalEditWorkerTrace): void;
  world(before: World | undefined, after: World): void;
  finish(status: 'done' | 'refused' | 'cancelled', error?: string, renderRequest?: number): void;
}

export interface LocalEditCommand {
  action: 'town';
  town: string;
  stage?: string;
}

/** It stays undefined unless the dynamically loaded test hook explicitly starts tracing. */
export let beginLocalEditTrace: ((command: LocalEditCommand) => LocalEditRunTrace) | undefined;

export function setLocalEditTrace(begin?: typeof beginLocalEditTrace): void {
  beginLocalEditTrace = begin;
}
