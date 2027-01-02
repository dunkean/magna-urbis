/** Makes the meshes of the houses next to the camera off the page (houseMeshers.ts). */
import { visualEffects, setEffects } from '../visualEffects';
import { meshHouses, type HouseLook, type HouseReply, type HouseRequest } from './houseTasks';
import { SlotsSpent } from './buildingsSlots';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let look: HouseLook | undefined;
ctx.onmessage = ({ data }: MessageEvent<HouseRequest>) => {
  if ('look' in data) {
    look = data.look;
    for (const [mode, effects] of look.effects) setEffects(mode, effects as ReturnType<typeof visualEffects>);
    return;
  }
  const { id } = data.task;
  let reply: HouseReply;
  try {
    reply = { id, mesh: meshHouses(data.task, look!) };
  } catch (error) {
    reply = { id, error: error instanceof SlotsSpent ? 'slots' : String(error) };
  }
  const { mesh } = reply;
  ctx.postMessage(reply, mesh ? [mesh.part.data.buffer, mesh.part.indices.buffer, mesh.panels.data.buffer] : []);
};
