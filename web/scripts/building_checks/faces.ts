/** The finished faces of a building of the gallery, with their materials: the same steps as src/gallery/produce.ts, stopped just before they are packed for the card. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initSync, urban_free_plot } from '../../../rust/pkg/wasm/magna_urbis_wasm.js';
import { shownBuilding, galleryFaces } from '../../src/gallery/produce';
import type { Job } from '../../src/gallery/protocol';
import type { BuildingTriangle } from '../../src/render/urbanBuildingGeometry';

/** Address of a native engine to try instead of the page's, such as http://127.0.0.1:8799. */
const native = process.env.MAGNA_ENGINE;
export const startEngine = (): void => void (native || initSync({ module: readFileSync(fileURLToPath(new URL('../../../rust/pkg/wasm/magna_urbis_wasm_bg.wasm', import.meta.url))) }));
/** The gallery asks its engine without waiting: the answer of a native one is fetched first. */
async function answerOf(job: Job): Promise<string> {
  let asked = '';
  const note = new Error('asked');
  try {
    shownBuilding({ urban_free_plot: request => ((asked = request), fail(note)) }, job);
  } catch (error) {
    if (error !== note) throw error;
  }
  const reply = await fetch(`${native}/urban`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...JSON.parse(asked), kind: 'freePlot' }) }),
    text = await reply.text();
  if (!reply.ok) throw new Error(text.slice(0, 200));
  return text;
}
const fail = (error: Error): never => {
  throw error;
};
export async function facesOf(job: Pick<Job, 'culture' | 'role' | 'seed' | 'detail'>): Promise<BuildingTriangle[]> {
  const answer = native && (await answerOf(job as Job)),
    { batch } = shownBuilding(answer ? { urban_free_plot: () => answer } : { urban_free_plot }, job as Job);
  return galleryFaces(batch, job.detail);
}
