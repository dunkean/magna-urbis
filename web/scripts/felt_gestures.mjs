import { setTimeout as sleep } from 'node:timers/promises';

export const CACHE_GESTURES = ['Zoom-out + sweep', 'Fling west', 'Fling east', 'Fling diagonal', 'Cursor zoom zigzags', 'Whole map + corner dive', 'Tilt orbit + zoom'];

export function feltGestures(crop, town) {
  const at = (x, y) => ({ x: Math.round(crop.x + x * crop.width), y: Math.round(crop.y + y * crop.height) });
  const centre = at(0.5, 0.5);
  const plan = build => {
    let ms = 0;
    const events = [];
    const send = (offset, type, pos, details) => events.push({ ms: ms + offset, input: { type, ...pos, pointerType: 'mouse', ...details } });
    const move = pos => send(0, 'mouseMoved', pos, { buttons: 0 });
    function wheel(pos, ticks, deltaY, duration) {
      move(pos);
      for (let i = 0; i < ticks; i++) {
        const t = i / (ticks - 1);
        send(duration * (0.7 * t + 0.3 * t * t), 'mouseWheel', pos, { deltaX: 0, deltaY, buttons: 0 });
      }
      ms += duration;
    }
    function drag(from, to, duration, button = 'left') {
      const buttons = button === 'left' ? 1 : 2;
      const steps = Math.ceil(duration / 12);
      move(from);
      send(0, 'mousePressed', from, { button, buttons, clickCount: 1, force: 0.5 });
      for (let i = 1; i <= steps; i++) {
        const fraction = Math.sin((i / steps) * Math.PI * 0.5);
        const pos = { x: Math.round(from.x + (to.x - from.x) * fraction), y: Math.round(from.y + (to.y - from.y) * fraction) };
        send((duration * i) / steps, 'mouseMoved', pos, { button, buttons, force: 0.5 });
      }
      send(duration, 'mouseReleased', to, { button, buttons: 0, clickCount: 1 });
      ms += duration;
    }
    const pause = duration => (ms += duration);
    build({ wheel, drag, pause });
    return events;
  };
  // Reposition with the button up between strokes, as with lifting a mouse at the edge of a pad.
  const fling = (from, to) =>
    plan(({ drag, pause }) => {
      for (let i = 0; i < 3; i++) {
        if (i) pause(5);
        drag(from, to, i === 2 ? 98 : 96);
      }
    });
  return {
    town: plan(({ wheel, drag, pause }) => {
      wheel(town, 12, -145, 360);
      pause(100);
      drag(town, centre, 160);
    }),
    'Zoom-out + sweep': plan(({ wheel, drag, pause }) => {
      wheel(centre, 11, 90, 350);
      pause(8);
      drag(at(0.9, 0.48), at(0.1, 0.48), 145);
      pause(8);
      drag(at(0.84, 0.55), at(0.16, 0.5), 145);
    }),
    // Both traversals climb in latitude so the eastward pass does not retrace the warm westward strip.
    'Fling west': fling(at(0.1, 0.44), at(0.9, 0.51)),
    'Fling east': fling(at(0.9, 0.43), at(0.1, 0.54)),
    // The eastward fling can hit the map edge. Turn back into the map and cross a fresh latitude.
    'Fling diagonal': fling(at(0.12, 0.61), at(0.88, 0.28)),
    'Cursor zoom zigzags': plan(({ wheel, pause }) => {
      const anchors = [
        [0.23, 0.28, -1],
        [0.76, 0.64, 1],
        [0.72, 0.25, -1],
        [0.29, 0.65, 1],
      ];
      for (const [x, y, direction] of anchors) {
        wheel(at(x, y), 9, direction * 105, 300);
        pause(35);
      }
    }),
    'Whole map + corner dive': plan(({ wheel, pause }) => {
      wheel(centre, 13, 175, 380);
      pause(130);
      wheel(at(0.68, 0.19), 13, -150, 380);
    }),
    'Tilt orbit + zoom': plan(({ wheel, drag, pause }) => {
      drag(at(0.34, 0.5), at(0.56, 0.47), 160, 'right');
      wheel(at(0.62, 0.56), 10, 125, 320);
      pause(10);
      drag(at(0.67, 0.49), at(0.38, 0.52), 165, 'right');
      wheel(at(0.31, 0.4), 12, -130, 360);
      drag(at(0.37, 0.52), at(0.56, 0.5), 140, 'right');
    }),
  };
}

export async function playFeltGesture(cdp, events) {
  const started = performance.now();
  const sent = [];
  for (const { ms, input } of events) {
    const delay = started + ms - performance.now();
    if (delay > 0) await sleep(delay);
    sent.push(
      cdp.send('Input.dispatchMouseEvent', input).then(
        () => null,
        error => error,
      ),
    );
  }
  // Pace the input on the host clock even when the renderer is slow to acknowledge an event.
  const inputEnd = performance.timeOrigin + performance.now();
  const failure = (await Promise.all(sent)).find(Boolean);
  if (failure) throw failure;
  return { inputStart: performance.timeOrigin + started, inputEnd, sent: sent.length, plannedMs: events.at(-1).ms };
}
