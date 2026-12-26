/** What a root worker does with its messages (roots.worker.ts), apart from the worker itself so that tests call it directly. */
import type { FarmTree, FarmTreeIndex } from '../farmTrees';
import type { TreeInputs, YardTree } from '../terrain3dTrees';
import { rootBlockSteps, type RootBlock } from './rootCache';
import { treeRootInputs, type TreeRootSource } from './rootSource';

export type RootArray = Uint8Array | Int16Array | Uint32Array | Float32Array | Float64Array;
/** Stands for an array sent before, in a source's message. */
export interface ArrayRef {
  array: number;
}
export type RootMessage =
  | { kind: 'array'; array: number; data: RootArray }
  /** The blocks asked from here on are of this source, whose arrays are ArrayRefs. The arrays it does not name are forgotten. */
  | { kind: 'source'; source: unknown }
  /** The farm and town trees rooted in the block come with it: most blocks have none. */
  | { kind: 'block'; id: number; bx: number; by: number; farms?: readonly FarmTree[]; yards?: readonly YardTree[] };
export interface RootReply {
  id: number;
  block?: RootBlock;
  error?: string;
  ms: number;
}

/** A plain source with each of its arrays replaced by what `swap` gives. Lists of anything but arrays (rings, names) pass as they are. */
export function swapArrays(value: unknown, isArray: (value: object) => boolean, swap: (array: never) => unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  if (isArray(value)) return swap(value as never);
  if (Array.isArray(value)) return value[0] && typeof value[0] === 'object' && isArray(value[0]) ? value.map(swap as (array: unknown) => unknown) : value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, swapArrays(child, isArray, swap)]));
}

export class RootJobs {
  private arrays = new Map<number, RootArray>();
  private inputs?: TreeInputs;
  private failure?: string;

  handle(message: RootMessage): RootReply | undefined {
    const started = performance.now();
    if (message.kind === 'array') {
      this.arrays.set(message.array, message.data);
      return;
    }
    if (message.kind === 'source') {
      const kept = new Map<number, RootArray>();
      try {
        const source = swapArrays(
          message.source,
          value => 'array' in value,
          ({ array }: ArrayRef) => {
            const data = this.arrays.get(array);
            if (!data) throw new Error('A tree root worker lacks an array of its source');
            kept.set(array, data);
            return data;
          },
        );
        this.inputs = treeRootInputs(source as TreeRootSource);
        this.arrays = kept;
        this.failure = undefined;
      } catch (error) {
        // No answer is due to a source: its blocks report the failure.
        this.inputs = undefined;
        this.failure = String(error);
      }
      return;
    }
    const { id, bx, by, farms, yards } = message;
    try {
      if (!this.inputs) throw new Error(this.failure ?? 'A tree root worker has no source');
      const steps = rootBlockSteps({ ...this.inputs, farms: farms && ({ in: () => farms } as unknown as FarmTreeIndex), yards }, bx, by);
      let step = steps.next();
      while (!step.done) step = steps.next();
      return { id, block: step.value, ms: performance.now() - started };
    } catch (error) {
      return { id, error: String(error), ms: performance.now() - started };
    }
  }
}
