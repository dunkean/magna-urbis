/**
 * Text-free map display lists for live overlay bands and world drape tiles (liveHost.ts). Names belong to the live
 * text layer: even a host's semantic painter must not bake Canvas text at a tile's scale. Other unsupported Canvas
 * calls still fail the recording normally. Exact captures and exports keep their ordinary recording context.
 */
import { RecordingCanvas } from '../gpu/recorder';

const retainedContours = new WeakMap<object, boolean>();
export const isLiveMapRecording = (context: object): boolean => retainedContours.has(context);
export const hasRetainedInk = (context: object): boolean => retainedContours.get(context) === true;

export function createMapRecording(width: number, height: number, ink = false): RecordingCanvas {
  const canvas = new RecordingCanvas(width, height);
  const context = canvas.getContext('2d')!;
  retainedContours.set(context, ink);
  context.fillText = context.strokeText = () => {};
  return canvas;
}
