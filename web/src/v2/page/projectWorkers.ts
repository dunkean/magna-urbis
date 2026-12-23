/**
 * One-shot workers for project files: parse and serialize (JSON or binary .muproj) and compose a file with the current
 * project. Used by the import dialog (projects.ts) and the export dialog (exports.ts); each call starts and ends a worker.
 */
import type { V2Settings } from '../contracts';
import type { World } from '../../gen/types';
import { runtimeWorkerOptions } from '../platform';
import { projectBinaryPayload, projectJsonParts } from '../projectBinary';
import type { ProjectRequest } from '../project.worker';
import ProjectWorker from '../project.worker?worker';
import ComposeWorker from '../compose.worker?worker';

/** Writes a project file. Blobs reach the worker by reference: a large map is never copied inside the page. */
export function writeProject(format: 'binary' | 'json', { settings, world, mods }: { settings: V2Settings; world?: World; mods: unknown[] }): Promise<Blob> {
  return projectJob<Blob>(format === 'binary' ? { action: 'write-binary', payload: projectBinaryPayload(settings, world, mods) } : { action: 'write-json', parts: projectJsonParts(settings, world, mods) });
}

export function projectJob<T>(request: ProjectRequest, transfer: Transferable[] = []): Promise<T> {
  const worker = new ProjectWorker(runtimeWorkerOptions());
  return new Promise<T>((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = e => {
      worker.terminate();
      reject(new Error(e.message));
    };
    worker.postMessage(request, transfer);
  });
}

export function composeJob(request: unknown, transfer: Transferable[] = []): Promise<{ settings: V2Settings; world?: World; mods: unknown[] }> {
  const worker = new ComposeWorker(runtimeWorkerOptions());
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = e => {
      worker.terminate();
      reject(new Error(e.message));
    };
    worker.postMessage(request, transfer);
  });
}
