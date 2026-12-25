import { describe, expect, it } from 'vitest';
import prompts from '../../illustration/tests/prompts.json';
import { bounds, gridLines, mosaicLayout, overlap } from '../../illustration/web/direct.mjs';
import { openAiDimensions, paintWithOpenAi } from '../../illustration/web/openai.mjs';
import { compilePrompt } from '../../illustration/web/prompt.mjs';
import { captureCamera } from '../src/v2/illustration';

describe('illustration prompt compiled in the page', () => {
  it('says word for word what the Python service says', () => {
    for (const { context, settings, description, prompt, style, eligible } of prompts) {
      const compiled = compilePrompt(context, settings);
      expect(compiled.description).toBe(description);
      expect(compiled.prompt).toBe(prompt);
      expect([compiled.style, compiled.battlemap.eligible]).toEqual([style, eligible]);
    }
  });
  it('describes a tilted view as tilted, and a map seen from above as a map', () => {
    expect(captureCamera({ cx: 1, cy: 2, scale: 1 }, 900, () => 0)).toBeUndefined();
    const camera = captureCamera({ cx: 1, cy: 2, scale: 1, pitch: Math.PI / 3, yaw: 0.5 }, 900, () => 0)!;
    expect(camera.viewAngleDegrees).toBeCloseTo(30);
    const prompt = compilePrompt({ projection: 'perspective', camera, viewport: { width: 1500, height: 900 } }, { style: 'fineart-photo' }).prompt;
    expect(prompt).toContain('looking down 30 degrees below the horizon');
    expect(prompt).not.toContain('top-down');
  });
});

describe('GPT Image called from the page', () => {
  it('asks for sizes the API takes, in the proportions of the source', () => {
    for (const [w, h] of [
      [1500, 560],
      [1024, 1536],
      [1901, 877],
    ])
      for (const pixels of [393216, 1048576, 4194304, 8294400]) {
        const { width, height } = openAiDimensions(w, h, pixels);
        expect([width % 16, height % 16]).toEqual([0, 0]);
        expect(Math.max(width, height)).toBeLessThanOrEqual(3840);
        expect(width * height).toBeGreaterThanOrEqual(655360);
        expect(width * height).toBeLessThanOrEqual(8294400);
        expect(Math.abs(width / height / (w / h) - 1)).toBeLessThan(0.05);
      }
    expect(() => openAiDimensions(4000, 1000, 1048576)).toThrow();
  });
  const request = { key: 'sk-test', model: '', quality: 'high', prompt: 'Repaint', images: [['source', new Blob(['source'])]] as [string, Blob][], size: { width: 1536, height: 1024 } };
  it('sends the source, the prompt and the key to OpenAI only, and gives the picture back', async () => {
    const calls: [string, RequestInit][] = [];
    const { image } = await paintWithOpenAi(request, (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response(JSON.stringify({ data: [{ b64_json: btoa('picture') }] }));
    }) as unknown as typeof fetch);
    expect(await image.text()).toBe('picture');
    expect(calls.map(call => call[0])).toEqual(['https://api.openai.com/v1/images/edits']);
    expect(calls[0][1].headers).toEqual({ Authorization: 'Bearer sk-test' });
    const form = calls[0][1].body as FormData;
    expect(['model', 'prompt', 'quality', 'size', 'n'].map(name => form.get(name))).toEqual(['gpt-image-2.6-sunburst', 'Repaint', 'high', '1536x1024', '1']);
    expect(form.getAll('image[]')).toHaveLength(1);
  });
  it('says why OpenAI refused, even when the browser hides the refusal', async () => {
    const refuse = (status: number, message: string) => paintWithOpenAi(request, (async () => new Response(JSON.stringify({ error: { message } }), { status })) as unknown as typeof fetch);
    await expect(refuse(400, 'Invalid size')).rejects.toThrow('Invalid size (HTTP 400)');
    await expect(refuse(401, 'Incorrect API key provided: sk-t***est')).rejects.toThrow(/^OpenAI a refusé cette clé API\. \(HTTP 401\)$/);
    const hidden = (check: () => Promise<Response>) => paintWithOpenAi(request, (async (url: string) => (url.endsWith('/models') ? check() : Promise.reject(new TypeError('Failed to fetch')))) as unknown as typeof fetch);
    await expect(hidden(async () => new Response('{}', { status: 401 }))).rejects.toThrow('refusé cette clé');
    await expect(hidden(async () => new Response('{}'))).rejects.toThrow('accepte cette clé');
    await expect(hidden(() => Promise.reject(new TypeError('Failed to fetch')))).rejects.toThrow('injoignable');
  });
});

describe('battlemap geometry in the page', () => {
  const at = (cx: number, cy: number) => ({ projection: 'orthographic', camera: { cx, cy, scale: 5 }, viewport: { width: 1500, height: 1000 }, extentMetres: { width: 300, height: 200 } });
  it('starts the grid in the upper left corner, as the files of the virtual tabletops', () => {
    const lines = gridLines(at(1000, 500), { grid: 'square', cellMetres: 10 }, 1500, 1000);
    expect(lines).toHaveLength(31 + 21);
    expect(lines[0]).toEqual([0, 0, 0, 1000]);
    expect(gridLines(at(1003, 500), { grid: 'square', cellMetres: 10 }, 1500, 1000)).toEqual(lines);
    expect(gridLines(at(0, 0), { grid: 'square', cellMetres: 1.5 }, 1500, 1000)[1][0]).toBeCloseTo(7.5);
    expect(gridLines(at(0, 0), { grid: 'none' }, 1500, 1000)).toEqual([]);
    expect(gridLines(at(0, 0), { grid: 'hex', cellMetres: 10 }, 1500, 1000).length).toBeGreaterThan(1000);
  });
  it('lays neighbours on the same pixels, and reads their common band', () => {
    const job = (id: string, cx: number) => ({ id, status: 'succeeded', settings: { output: 'battlemap' }, context: at(cx, 100), outputSize: [1500, 1000], ...(id === 'a' ? {} : { continuation: { rootId: 'a' } }) });
    const layout = mosaicLayout([job('a', 0), job('b', 240)]);
    expect([layout.width, layout.height, layout.tiles[1].x]).toEqual([2700, 1000, 1200]);
    expect(overlap(bounds(at(240, 100)), bounds(at(0, 100)), [1500, 1000], [1500, 1000])).toEqual({ from: [1200, 0, 300, 1000], to: [0, 0, 300, 1000] });
    expect(() => mosaicLayout([job('a', 0), job('b', 240.03)])).toThrow('alignées');
  });
});
