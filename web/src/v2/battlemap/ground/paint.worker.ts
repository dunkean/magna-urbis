import { grid, paintDetails, type PaintJob } from './draw';
self.onmessage = async ({ data: job }: MessageEvent<PaintJob>) => {
  try {
    const bitmap = await createImageBitmap(job.blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw Error('No offscreen 2D context');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const scale = canvas.width / job.scene.rect.width;
    // This worker owns one export. Drain the same steps without queueing timers.
    for (const _ of paintDetails(ctx, job.scene, job, scale)) {
      /* draw */
    }
    grid(ctx, scale, job);
    self.postMessage(await canvas.convertToBlob({ type: 'image/png' }));
  } catch (error) {
    self.postMessage(error instanceof Error ? error : new Error(String(error)));
  }
};
