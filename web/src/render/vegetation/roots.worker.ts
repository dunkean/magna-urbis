/** Makes the tree root blocks of the physical looks off the page (rootWorkers.ts). */
import { RootJobs, type RootMessage } from './rootJobs';

const ctx = self as unknown as DedicatedWorkerGlobalScope,
  jobs = new RootJobs();
ctx.onmessage = ({ data }: MessageEvent<RootMessage>) => {
  const reply = jobs.handle(data);
  if (!reply) return;
  const block = reply.block;
  ctx.postMessage(reply, block ? [block.data.buffer, block.ids.buffer, block.samples.water.buffer, block.samples.height.buffer, ...(block.samples.slope ? [block.samples.slope.buffer] : [])] : []);
};
