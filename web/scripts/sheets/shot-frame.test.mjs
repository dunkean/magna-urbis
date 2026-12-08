import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frameTown } from './shot-frame.mjs';

function mapFixture(t, view, buildings, core = { x: 1700, y: 1100 }) {
  const place = { center: { x: 3500, y: 720 }, core, urban: { buildings } };
  let actual = view;
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  globalThis.document = { querySelector: () => ({ clientWidth: 1400, clientHeight: 1000 }) };
  globalThis.window = {
    __v2Test: {
      view: async () => view,
      world: () => ({ mapSize: 6000, settlements: [place] }),
      getView: () => actual,
      setView: next => {
        actual = next;
      },
    },
  };
  return () => actual;
}

function houses(startX, startY, size) {
  return Array.from({ length: size }, (_, i) => {
    const x = startX + (i % 8) * 8;
    const y = startY + Math.floor(i / 8) * 10;
    return {
      poly: [
        { x, y },
        { x: x + 4, y },
        { x: x + 4, y: y + 4 },
        { x, y: y + 4 },
      ],
    };
  });
}

const close = { kind: '2d-core', root: '.map-area' };

test('a close view follows the built town when the layout centre is mostly empty', async t => {
  const current = mapFixture(t, { cx: 3500, cy: 720, scale: 1.4 }, [...houses(3400, 750, 9), ...houses(1650, 1100, 100)]);
  assert.deepEqual(await frameTown(close), { before: 18, after: 200 });
  assert.ok(Math.abs(current().cx - 1700) < 80);
  assert.equal(current().scale, 1.4);
});

test('a close view with a built centre keeps its frame', async t => {
  const view = { cx: 1700, cy: 1100, scale: 1.4 };
  const current = mapFixture(t, view, houses(1670, 1080, 100));
  assert.deepEqual(await frameTown(close), { before: 200, after: 200 });
  assert.deepEqual(current(), view);
});

test('the close frame stays inside the map while finding houses along its edge', async t => {
  const current = mapFixture(t, { cx: 3500, cy: 720, scale: 1.4 }, houses(50, 1000, 10), { x: 50, y: 1050 });
  assert.deepEqual(await frameTown(close), { before: 0, after: 10 });
  assert.ok(Math.abs(current().cx - 500) < 1e-10);
});

test('an overview wider than the map leaves a balanced margin on that axis', async t => {
  const current = mapFixture(t, { cx: 3800, cy: 3000, scale: 0.199 }, []);
  await frameTown({ kind: '2d', root: '.map-area' });
  assert.deepEqual(current(), { cx: 3000, cy: 3000, scale: 0.199 });
});
