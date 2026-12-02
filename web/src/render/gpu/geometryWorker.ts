import { packMeshes, type MeshRequest, type MeshResponse } from './meshPacking';

self.onmessage = ({ data }: MessageEvent<MeshRequest>) => {
  try {
    const meshes = packMeshes(data.batch);
    const response: MeshResponse = { id: data.id, meshes };
    self.postMessage(response, { transfer: meshes.flatMap(blocks => blocks.map(block => block.data.buffer as ArrayBuffer)) });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error) } satisfies MeshResponse);
  }
};
