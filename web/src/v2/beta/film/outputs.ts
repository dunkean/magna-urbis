/** What a film becomes: a video recorded from the map, or numbered pictures in a zip, each drawn to its end. */
import { Zip, ZipPassThrough } from 'fflate';
import { liveDevicePixelRatio } from '../../../render/displayQuality';
import { hourAt, type Film } from './model';
import type { Stage } from './stage';

export interface FilmSize {
  width: number;
  height: number;
}
export interface Making {
  size: FilmSize;
  rate: number;
  signal: AbortSignal;
  progress(share: number, label: string): void;
}
export interface Made {
  blob: Blob;
  extension: string;
}

const VIDEO_TYPES = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
export const videoType = (): string | undefined => VIDEO_TYPES.find(type => globalThis.MediaRecorder?.isTypeSupported(type));
/** The encoder stalls when it starts: that falls in a recording thrown away. */
const WARM_UP_S = 1,
  /** The picture stays still at the end. */
  HOLD_S = 0.4,
  /** Longest wait for the map to be complete at one place of the rehearsal. */
  REHEARSAL_MS = 2500;

const pause = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/** Gives the map the size of the film, shown whole in the window, for the time of `work`. */
async function atFilmSize<T>(map: HTMLElement, { width, height }: FilmSize, work: () => Promise<T>): Promise<T> {
  const before = map.getAttribute('style'),
    ratio = liveDevicePixelRatio(),
    w = width / ratio,
    h = height / ratio,
    fit = Math.min(1, innerWidth / w, innerHeight / h);
  Object.assign(map.style, { inset: 'auto', left: '50%', top: '50%', width: `${w}px`, height: `${h}px`, transform: `translate(-50%, -50%) scale(${fit})` });
  try {
    await pause(120);
    return await work();
  } finally {
    if (before === null) map.removeAttribute('style');
    else map.setAttribute('style', before);
  }
}

export async function filmed<T>(stage: Stage, film: Film, making: Making, work: (show: (time: number, exact: boolean) => void, seconds: number, context: CanvasRenderingContext2D) => Promise<T>): Promise<T> {
  const { sun } = film,
    canvas = document.createElement('canvas');
  Object.assign(canvas, making.size);
  const context = canvas.getContext('2d', { alpha: false })!;
  context.imageSmoothingQuality = 'high';
  if (sun) await stage.dayLook(true);
  return atFilmSize(stage.map, making.size, () => {
    const path = stage.path(film.views);
    return work(
      (time, exact) => {
        stage.show(path.at(time), path.free);
        if (sun) stage.light(hourAt(sun, time / path.seconds), exact);
      },
      path.seconds,
      context,
    );
  });
}

export function makeVideo(stage: Stage, film: Film, making: Making): Promise<Made> {
  return filmed(stage, film, making, async (show, seconds, context) => {
    const type = videoType();
    if (!type) throw new Error('This browser cannot record a video.');
    const { signal, progress, rate } = making;
    // Once along the way first: the ground and the houses it will show are then ready.
    const stops = Math.min(24, Math.ceil(seconds / 1.5));
    for (let i = 0; i <= stops; i++) {
      signal.throwIfAborted();
      progress(i / stops, 'Preparing the film…');
      show((seconds * i) / stops, true);
      await stage.nextDrawn();
      await Promise.race([stage.settled(), pause(REHEARSAL_MS)]);
    }
    const stream = context.canvas.captureStream(0),
      track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack,
      frameMs = 1000 / rate;
    const record = async (length: number, moving: boolean): Promise<Blob[]> => {
      const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: making.size.height > 720 ? 24_000_000 : 14_000_000 }),
        chunks: Blob[] = [];
      recorder.ondataavailable = event => chunks.push(event.data);
      const finished = new Promise<void>((resolve, reject) => {
        recorder.onstop = () => resolve();
        recorder.onerror = () => reject(new Error('The recording failed.'));
      });
      show(0, true);
      await stage.nextDrawn();
      stage.copyNow(context);
      track.requestFrame();
      await pause(100);
      recorder.start();
      const begin = performance.now();
      try {
        for (let taken = 0, now = begin; now - begin < length * 1000;) {
          signal.throwIfAborted();
          const time = (now - begin) / 1000;
          show(moving ? Math.min(seconds, time) : 0, false);
          await stage.nextDrawn();
          now = performance.now();
          // The nearest frame of the screen to each due time.
          if (now - begin < taken * frameMs - 8) continue;
          taken = Math.max(taken + 1, Math.floor((now - begin) / frameMs));
          stage.copyNow(context);
          track.requestFrame();
          if (moving) progress(Math.min(1, time / seconds), 'Recording…');
        }
      } finally {
        recorder.stop();
      }
      await finished;
      return chunks;
    };
    try {
      await record(WARM_UP_S, false);
      const chunks = await record(seconds + HOLD_S, true),
        kind = type.split(';')[0];
      return { blob: new Blob(chunks, { type: kind }), extension: kind === 'video/mp4' ? 'mp4' : 'webm' };
    } finally {
      track.stop();
    }
  });
}

export function makePictures(stage: Stage, film: Film, making: Making): Promise<Made> {
  return filmed(stage, film, making, async (show, seconds, context) => {
    const { signal, progress, rate } = making,
      count = Math.round(seconds * rate) + 1,
      parts: Uint8Array<ArrayBuffer>[] = [];
    let failed: Error | undefined;
    const zip = new Zip((error, data) => {
      if (error) failed = error;
      else parts.push(data as Uint8Array<ArrayBuffer>);
    });
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      progress(i / count, 'Drawing the pictures…');
      show(Math.min(seconds, i / rate), true);
      const picture = await stage.settledPicture();
      if (!picture) throw new Error('The view is not ready for a capture yet.');
      stage.copyTo(context, picture);
      picture.width = picture.height = 0;
      const png = await new Promise<Blob | null>(resolve => context.canvas.toBlob(resolve, 'image/png'));
      if (!png) throw new Error('PNG export failed');
      const file = new ZipPassThrough(`film-${String(i + 1).padStart(5, '0')}.png`);
      zip.add(file);
      file.push(new Uint8Array(await png.arrayBuffer()), true);
      if (failed) throw failed;
    }
    zip.end();
    return { blob: new Blob(parts, { type: 'application/zip' }), extension: 'png.zip' };
  });
}
