import { describe, expect, it } from 'vitest';
import { bakeFields, distanceTo, fieldGrid, sampleField } from '../../src/v2/battlemap/fields';
import { birds, BIRD, flocks, smokePuffs } from '../../src/v2/battlemap/motion';
import { pictureChimneys, pictureMasks, type Pixels } from '../../src/v2/battlemap/pictureMasks';
import { chimneyPoint, clipRing, emptyScene, mergeScenes, ringArea, unionFrame, type BattlemapScene, type Frame } from '../../src/v2/battlemap/scene';
import { browserStore, collectionOrder, placePicture, type BattlemapDraft, type KeyValue } from '../../src/v2/battlemap/store';

const frame: Frame = { x0: 100, y0: 200, width: 60, height: 40 };
const box = (x0: number, y0: number, x1: number, y1: number): number[] => [x0, y0, x1, y0, x1, y1, x0, y1];
/** A river across the frame at y 220, 8 m wide, a tree over its north bank, a house. */
const scene: BattlemapScene = { ...emptyScene(frame), rivers: [[90, 220, 170, 220, 8, 8]], crowns: [[130, 214, 5]], buildings: [{ rings: [box(102, 228, 118, 238)], height: 6 }] };

describe('battlemap scene', () => {
  it('clips a ring to its frame', () => {
    expect(ringArea(clipRing(box(90, 190, 110, 210), frame))).toBeCloseTo(100);
    expect(clipRing(box(0, 0, 10, 10), frame)).toEqual([]);
  });
  it('keeps what two neighbours both captured once', () => {
    const east = { ...scene, frames: [{ ...frame, x0: 160 }], crowns: [...scene.crowns, [170, 210, 4] as [number, number, number]] },
      merged = mergeScenes([scene, east]);
    expect(merged.crowns).toHaveLength(2);
    expect(merged.buildings).toHaveLength(1);
    expect(unionFrame(merged.frames)).toEqual({ x0: 100, y0: 200, width: 120, height: 40 });
  });
  it('puts a derived chimney on the ridge', () => {
    const [x, y] = chimneyPoint('house-1', box(102, 228, 118, 238));
    expect(y).toBeCloseTo(233);
    expect(x).toBeGreaterThan(104);
    expect(x).toBeLessThan(116);
  });
});

describe('battlemap fields', () => {
  it('measures distances to the nearest target texel', () => {
    const mask = new Uint8Array(25);
    mask[0] = 1;
    expect(distanceTo(mask, 5, 5, 1)[24]).toBeCloseTo(Math.hypot(4, 4));
  });
  it('signs the banks, negative in the water', () => {
    const { bank, grid } = bakeFields(scene, fieldGrid(frame));
    expect(sampleField(grid, bank, 150, 220)).toBeCloseTo(-4, 0);
    expect(sampleField(grid, bank, 150, 230)).toBeCloseTo(6, 0);
  });
});

describe('battlemap motion', () => {
  const wind = { angle: 0.4, speed: 1 };
  it('closes the loop', () => {
    for (const loop of [8, 60]) {
      const list = flocks(frame, 7, loop),
        smoke = (t: number) => smokePuffs([[110, 230]], wind, 7, t, loop);
      const [from, to] = [smoke(1.25), smoke(1.25 + loop)];
      from.forEach((v, i) => expect(to[i]).toBeCloseTo(v, 3));
      const [here, there] = [birds(list, 7, 1.25, loop), birds(list, 7, 1.25 + loop, loop)];
      here.forEach((v, i) => expect(there[i]).toBeCloseTo(v, 3));
    }
  });
  it('lets no bird appear or vanish inside the frame at the seam', () => {
    const wide: Frame = { x0: 0, y0: 0, width: 256, height: 171 };
    for (const loop of [8, 60])
      for (let seed = 1; seed < 20; seed++) {
        const inside = (time: number): [number, number][] => {
          const all = birds(flocks(wide, seed, loop), seed, time, loop),
            seen: [number, number][] = [];
          for (let i = 0; i < all.length; i += BIRD) if (all[i] > 0 && all[i] < 256 && all[i + 1] > 0 && all[i + 1] < 171) seen.push([all[i], all[i + 1]]);
          return seen.sort((a, b) => a[0] - b[0]);
        };
        const before = inside(loop - 1e-6),
          after = inside(0);
        expect(after).toHaveLength(before.length);
        before.forEach(([x, y], i) => expect(Math.hypot(x - after[i][0], y - after[i][1])).toBeLessThan(0.01));
      }
  });
});

describe('battlemap birds', () => {
  it('sends several species, each its own way, and water birds only where there is water', () => {
    const wide: Frame = { x0: 0, y0: 0, width: 300, height: 220 };
    for (let seed = 1; seed < 20; seed++) {
      const list = flocks(wide, seed, 60, { water: false, houses: true }),
        kinds = list.map(flock => flock.species);
      expect(new Set(kinds).size).toBeGreaterThanOrEqual(4);
      expect(kinds).not.toContain('gull');
      expect(kinds).not.toContain('duck');
    }
  });
  it('flies them at the pace of their species', () => {
    const list = flocks(frame, 3, 60);
    const [a, b] = [birds(list, 3, 10, 60), birds(list, 3, 10.05, 60)];
    for (let i = 0; i < a.length; i += BIRD) {
      const pace = Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1]) / 0.05;
      expect(pace).toBeGreaterThan(1);
      expect(pace).toBeLessThan(26);
    }
  });
});

describe('battlemap picture', () => {
  /** The scene painted at 4 px/m with the river 1 m further south than on the map, and a pale chimney on the house. */
  const picture = (): Pixels => {
    const width = 240,
      height = 160,
      data = new Uint8ClampedArray(4 * width * height);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const mx = 100 + (x + 0.5) / 4,
          my = 200 + (y + 0.5) / 4;
        const color = Math.hypot(mx - 130, my - 214) < 5 ? [70, 120, 30] : Math.abs(my - 221) < 4 ? [30, 105, 115] : Math.abs(mx - 108) < 0.8 && Math.abs(my - 233) < 0.8 ? [215, 210, 200] : mx > 102 && mx < 118 && my > 228 && my < 238 ? [150, 60, 35] : [150, 135, 100];
        data.set([...color, 255], 4 * (y * width + x));
      }
    return { width, height, data };
  };
  const pixels = picture(),
    masks = pictureMasks(pixels, frame, bakeFields(scene, fieldGrid(frame))),
    at = (x: number, y: number, channel: number): number => masks[3 * (Math.floor((y - 200) * 4) * 240 + Math.floor((x - 100) * 4)) + channel];
  it('follows the bank the picture drew', () => {
    expect(at(150, 224.2, 0)).toBeGreaterThan(200);
    expect(at(150, 216.4, 0)).toBeLessThan(40);
  });
  it('keeps the water off the crown that hangs over it', () => {
    expect(at(130, 217.5, 0)).toBeLessThan(40);
    expect(at(130, 214, 1)).toBeGreaterThan(200);
  });
  it('finds the chimney on the mapped roof', () => {
    const [[x, y]] = pictureChimneys(pixels, frame, scene.buildings);
    expect(Math.hypot(x - 108, y - 233)).toBeLessThan(1);
  });
});

describe('battlemap collection', () => {
  const memory = (): KeyValue => {
    const held = new Map<string, unknown>();
    return {
      get: async key => held.get(key),
      set: async entries => entries.forEach(([key, value]) => held.set(key, value)),
      delete: async keys => keys.forEach(key => held.delete(key)),
      all: async prefix => [...held].filter(([key]) => key.startsWith(prefix)).map(([, value]) => value),
    };
  };
  const draft: BattlemapDraft = { name: 'Quay', frame, map: { seed: 'a', size: 6000 }, prompt: 'Repaint', source: new Blob(['source']), scene };
  it('keeps one picture once, and another picture of the same frame beside it', async () => {
    let next = 0;
    const store = browserStore(
        memory(),
        async image => image,
        () => `id${next++}`,
      ),
      item = await store.create(draft),
      first = await placePicture(store, item, new Blob(['one'])),
      again = await placePicture(store, first.item, new Blob(['one'])),
      other = await placePicture(store, first.item, new Blob(['two']));
    expect(first.item.id).toBe(item.id);
    expect(again).toEqual({ item: first.item, added: false });
    expect(other.item.id).not.toBe(item.id);
    expect(await store.scene(other.item.id)).toEqual(scene);
    await store.rename(item.id, 'Old quay');
    await store.remove(other.item.id);
    expect((await store.list()).map(i => i.name)).toEqual(['Old quay']);
    expect(await store.image(other.item.id, 'picture')).toBeUndefined();
  });
  it('lists the battlemaps of the current map first', () => {
    const item = (id: string, seed: string, createdAt: number) => ({ id, name: id, createdAt, frame, map: { seed, size: 6000 }, prompt: '' });
    expect(collectionOrder([item('x', 'b', 9), item('y', 'a', 1), item('z', 'a', 2)], { seed: 'a', size: 6000 }).map(i => i.id)).toEqual(['z', 'y', 'x']);
  });
});
