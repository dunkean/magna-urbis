import { describe, expect, it } from 'vitest';
import { bakeFields, distanceTo, fieldGrid, sampleField } from '../../src/v2/battlemap/fields';
import { birds, BIRD, flocks, smokePuffs } from '../../src/v2/battlemap/motion';
import { pictureChimneys, pictureMasks, type Pixels } from '../../src/v2/battlemap/pictureMasks';
import { imageSize, paintWithOpenAi } from '../../src/v2/battlemap/openai';
import { battlemapPrompt, PAINT_STYLES, styledPrompt } from '../../src/v2/battlemap/prompt';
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
    at = (x: number, y: number, channel: number): number => masks[2 * (Math.floor((y - 200) * 4) * 240 + Math.floor((x - 100) * 4)) + channel];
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

describe('painting with GPT Image from the page', () => {
  it('asks for sizes the API takes, in the proportions of the source', () => {
    expect(imageSize(1536, 1024, 1536)).toEqual({ width: 1536, height: 1024 });
    expect(imageSize(1536, 1536, 1536)).toEqual({ width: 1536, height: 1536 });
    for (const [w, h] of [
      [1500, 500],
      [1024, 1536],
      [1536, 1536],
      [1901, 877],
    ])
      for (const side of [1536, 2304, 3072]) {
        const { width, height } = imageSize(w, h, side);
        expect([width % 16, height % 16]).toEqual([0, 0]);
        expect(Math.max(width, height)).toBeLessThanOrEqual(3840);
        expect(width * height).toBeGreaterThanOrEqual(655360);
        expect(width * height).toBeLessThanOrEqual(8294400);
        expect(Math.abs(width / height / (w / h) - 1)).toBeLessThan(0.04);
      }
    expect(() => imageSize(4000, 1000, 1536)).toThrow();
  });
  const request = { key: 'sk-test', model: 'gpt-image-2.6-sunburst', quality: 'high', prompt: 'Repaint', source: new Blob(['source']), size: { width: 1536, height: 1024 } };
  it('sends the source, the prompt and the key to OpenAI only, and gives the picture back', async () => {
    const calls: [string, RequestInit][] = [];
    const picture = await paintWithOpenAi(request, (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response(JSON.stringify({ data: [{ b64_json: btoa('picture') }] }));
    }) as unknown as typeof fetch);
    expect(await picture.text()).toBe('picture');
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe('https://api.openai.com/v1/images/edits');
    expect(calls[0][1].headers).toEqual({ Authorization: 'Bearer sk-test' });
    const form = calls[0][1].body as FormData;
    expect(['model', 'prompt', 'quality', 'size', 'n'].map(name => form.get(name))).toEqual(['gpt-image-2.6-sunburst', 'Repaint', 'high', '1536x1024', '1']);
    expect(form.getAll('image[]')).toHaveLength(1);
  });
  it('says why OpenAI refused, without repeating a refused key', async () => {
    const refuse = (status: number, message: string) => paintWithOpenAi(request, (async () => new Response(JSON.stringify({ error: { message } }), { status })) as unknown as typeof fetch);
    await expect(refuse(400, 'Invalid size')).rejects.toThrow('Invalid size (HTTP 400)');
    await expect(refuse(401, 'Incorrect API key provided: sk-t***est')).rejects.toThrow(/^OpenAI refused this key\. \(HTTP 401\)$/);
  });
  it('finds the reason of a refusal that the browser hides', async () => {
    const hidden = (check: () => Promise<Response>) => paintWithOpenAi(request, (async (url: string) => (url.endsWith('/models') ? check() : Promise.reject(new TypeError('Failed to fetch')))) as unknown as typeof fetch);
    await expect(hidden(async () => new Response('{}', { status: 401 }))).rejects.toThrow('OpenAI refused this key.');
    await expect(hidden(async () => new Response('{}'))).rejects.toThrow('OpenAI accepts this key');
    await expect(hidden(() => Promise.reject(new TypeError('Failed to fetch')))).rejects.toThrow('OpenAI cannot be reached');
  });
  it('paints every style over the same locked geometry', () => {
    const prompt = battlemapPrompt(scene, {});
    for (const { id, words } of PAINT_STYLES) {
      const styled = styledPrompt(prompt, id, 'autumn');
      expect(styled).toContain(`as ${words}, seen strictly from above`);
      expect(styled).toContain('GEOMETRY IS LOCKED');
      expect(styled).toContain('autumn');
    }
  });
});
