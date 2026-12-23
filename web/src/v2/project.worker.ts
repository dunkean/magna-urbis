import { parseProjectInput } from './project';
import { compressBinaryProject, projectJsonBlob, unpackBinaryProject, type ProjectJsonPart } from './projectBinary';
import { resultTransferBuffers } from './transfer';
const ctx = self as unknown as Worker;
export type ProjectRequest = { action: 'parse'; text: string } | { action: 'unpack'; buffer: ArrayBuffer } | { action: 'write-binary'; payload: Blob } | { action: 'write-json'; parts: ProjectJsonPart[] };
ctx.onmessage = async ({ data }: MessageEvent<ProjectRequest>) => {
  try {
    if (data.action === 'write-binary') ctx.postMessage({ result: await compressBinaryProject(data.payload) });
    else if (data.action === 'write-json') ctx.postMessage({ result: await projectJsonBlob(data.parts) });
    else {
      const result = data.action === 'parse' ? parseProjectInput(data.text) : await unpackBinaryProject(data.buffer);
      ctx.postMessage({ result }, resultTransferBuffers(result));
    }
  } catch (error) {
    ctx.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
