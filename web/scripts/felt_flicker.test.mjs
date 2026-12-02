import assert from 'node:assert/strict';
import test from 'node:test';
import { traceFlicker } from './felt_flicker.mjs';

const viewport = { width: 240, height: 180 };
const crop = { x: 0, y: 0, ...viewport };

function picture(xOffset, flat = false) {
  const { width, height } = viewport;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4;
      const color = flat ? 126 : (Math.floor((x + xOffset) / 8) + Math.floor(y / 8)) % 2 ? 200 : 52;
      data[index] = data[index + 1] = data[index + 2] = color;
      data[index + 3] = 255;
    }
  return { width, height, data };
}

function replay(samples) {
  const timeOrigin = 100_000;
  const frames = samples.map(({ at, cx = 0, blank = false }, mapFrame) => ({ at, mapFrame, camera: [cx, 0, 1, 0, 0, null], layers: { ground: { otherTier: blank ? 4 : 0 }, city: { configured: true, ready: true, drawCalls: 1 } }, presentation: { presenter: 'composed' } }));
  const images = samples.map(({ at, cx = 0, blank }) => ({ at: timeOrigin + at, png: picture(cx, blank) }));
  return { frames, trace: traceFlicker(images, { start: 0, timeOrigin, frames }, crop, viewport) };
}

test('joins the pixel return to the intervening coarse ground change', () => {
  const { frames, trace } = replay([{ at: 0 }, { at: 100, blank: true }, { at: 200 }]);
  assert.equal(trace.events.length, 1);
  assert.equal(trace.events[0].source, 'render/live/groundLayer.ts:buildTopItems');
  assert.equal(trace.events[0].durationMs, 100);
  assert.equal(trace.events[0].regions.length, 48);
  assert.ok(trace.events[0].regions.every(region => region.kind === 'empty'));
  assert.deepEqual(frames[1].layerChanges, { ground: { otherTier: [0, 4] } });
});

test('ignores a return outside one second', () => {
  const { trace } = replay([{ at: 0 }, { at: 100, blank: true }, { at: 1200 }]);
  assert.equal(trace.events.length, 0);
});

test('aligns top-view map coordinates through panning and back', () => {
  const { trace } = replay([{ at: 0 }, { at: 100, cx: 16 }, { at: 200 }]);
  assert.equal(trace.events.length, 0);
  assert.equal(trace.comparedFrames, 2);
});
