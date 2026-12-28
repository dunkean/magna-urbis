import { expect, it, vi } from 'vitest';
import { decodeDecor, decodeDecorBounded, encodeDecor, encodeDecorAsync, type Decor } from '../src/ui/decor';
import { downloadDecorFile, exportDecorFile, readDecorFile, type DecorSavePicker } from '../src/ui/decorFile';
function terrain(): Decor {
  return {
    meta: { format: 'magna-decor', version: 1, id: 'C', label: 'Ville C', tags: {}, seed: 'C', width: 160, query: '', created: '', settlements: [], roadConfig: null, roads: null, waterSvg: '', stats: { land: 1, minHeight: 30, maxHeight: 30, riverKm: 0, roadKm: 0 } },
    raster: { n: 2, width: 160, height: new Float32Array(4).fill(30), water: new Uint8Array(4), waterLevel: new Float32Array(4).fill(30), riverWidth: new Float32Array(4), riverIds: new Int32Array(4), geometry: { land: [], water: [] } },
  };
}
async function collect(source: AsyncIterable<Uint8Array>) {
  const parts: Uint8Array[] = [];
  for await (const part of source) parts.push(part);
  return parts;
}
function file(parts: Uint8Array[]): Blob {
  return new Blob(parts.map(part => new Uint8Array(part)));
}
it('round trips terrain gzip and limits decoded size', async () => {
  const decor = terrain(),
    old = encodeDecor(decor);
  expect(await readDecorFile(file([old]))).toEqual(decodeDecor(old));
  expect(await collect(exportDecorFile(decor))).toEqual([old]);
  expect(() => decodeDecorBounded(old, 16)).toThrow('byte budget');
});

it('requests disk picker synchronously before history resolves and closes only a complete stream', async () => {
  const decor = terrain();
  const writes: Uint8Array[] = [],
    close = vi.fn(async () => {}),
    abort = vi.fn(async () => {});
  const picker = vi.fn<DecorSavePicker>(async () => ({
    createWritable: async () => ({
      write: async bytes => {
        writes.push(bytes);
      },
      close,
      abort,
    }),
  }));
  let resolve!: (decor: Decor) => void;
  const pending = new Promise<Decor>(done => {
    resolve = done;
  });
  const saving = downloadDecorFile(pending, 'C.decor', { picker });
  expect(picker).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();
  resolve(decor);
  await saving;
  expect(close).toHaveBeenCalledTimes(1);
  expect(abort).not.toHaveBeenCalled();
  expect(writes).toEqual(await collect(exportDecorFile(decor)));
});

it('aborts a disk write on failure and keeps Blob compatibility downloads complete', async () => {
  const decor = terrain();
  const abort = vi.fn(async () => {}),
    close = vi.fn(async () => {});
  const picker: DecorSavePicker = async () => ({
    createWritable: async () => ({
      write: async () => {
        throw new Error('disk full');
      },
      close,
      abort,
    }),
  });
  await expect(downloadDecorFile(decor, 'C.decor', { picker })).rejects.toThrow('disk full');
  expect(abort).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();
  let saved!: Blob;
  await downloadDecorFile(decor, 'C.decor', {
    picker: null,
    saveBlob: blob => {
      saved = blob;
    },
  });
  expect(await readDecorFile(saved)).toEqual(decor);
});
