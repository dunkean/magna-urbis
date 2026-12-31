import { deleteFence, insertFence, pollFence, type GpuFence } from '../gpu/submission';

/** Preparation slices the GPU may have in flight. A still view that waits for its picture takes more: with two, the
 * building meshes of an edited town spent half of their time waiting for a graphics card that had nothing to do. */
const MAX_FENCES = 2,
  AWAITED_FENCES = 4;
/** A fence still silent after this is given up; the next ones are, after the second, until one is heard again. */
const FENCE_PATIENCE_MS = 1500;
const FENCE_SILENT_MS = 100;

/** Back-pressure of the preparation. A slice queues work for the graphics process (tile bakes with the terrain
 * shader, mesh and texture uploads, overlay bakes) in a few milliseconds of main-thread time, but that work takes
 * the graphics process far longer: slices following each other at rest piled up hundreds of milliseconds of it, and
 * the first frame of the next gesture waited behind the pile (measured 100 to 580 ms on a large town). A fence
 * closes each slice. Two slices may be in flight, the second only in a later frame than the first (at rest, of the page: nothing new may be presented): the
 * fence reports a frame or more late (several on a loaded CPU, where the graphics process is starved), and one slice
 * per round trip left the tiles of a pan a frame or more apart. Each slice keeps its own budget, so a frame still
 * gets at most one slice of work and the pile is two slices at most. The poll never waits. */
export function preparationFences(gl: WebGL2RenderingContext, failed: (message: string) => void) {
  const fences: { fence: GpuFence; frame: number; at: number }[] = [];
  let fencePatience = FENCE_PATIENCE_MS;
  const releaseFences = (): void => {
    for (const { fence } of fences) deleteFence(gl, fence);
    fences.length = 0;
  };
  function admit(ticks: number, waiting: boolean): 'pending' | 'ready' | 'unavailable' {
    while (fences.length) {
      const state = pollFence(gl, fences[0].fence);
      // The fence only paces the preparation: one the driver never tells about (seen on Vulkan) must not end it for good.
      if (state === 'pending' && performance.now() - fences[0].at < fencePatience) break;
      if (state === 'failed') {
        failed('GPU preparation fence failed.');
        return 'unavailable';
      }
      if (state === 'lost') {
        releaseFences();
        return 'unavailable';
      }
      fencePatience = state === 'pending' ? FENCE_SILENT_MS : FENCE_PATIENCE_MS;
      deleteFence(gl, fences.shift()!.fence);
    }
    if (fences.length >= (waiting ? AWAITED_FENCES : MAX_FENCES) || fences[fences.length - 1]?.frame === ticks) return 'pending';
    return 'ready';
  }
  function submit(ticks: number): boolean {
    const fence = insertFence(gl);
    if (!fence.sync) {
      if (!gl.isContextLost()) failed('Could not insert a GPU preparation fence.');
      return false;
    }
    fences.push({ fence, frame: ticks, at: performance.now() });
    return true;
  }
  return {
    admit,
    submit,
    releaseFences,
    lost: () => {
      fences.length = 0;
    },
  };
}
