import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { deflateSync, inflateSync } from 'node:zlib';

const TOLERANCE = 0.01;
const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const RGBA8 = Buffer.from([8, 6, 0, 0, 0]);
const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(bytes) {
  let c = -1;
  for (const byte of bytes) c = CRC[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

export function encodePng(rgba, side) {
  if (rgba.length !== side * side * 4) throw Error(`expected ${side * side * 4} RGBA8 bytes, got ${rgba.length}`);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  header.set(RGBA8, 8);
  const stride = side * 4;
  const raw = Buffer.alloc(side * (stride + 1));
  for (let y = 0; y < side; y++) rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

function decodePng(file, side) {
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw Error('invalid PNG signature');
  let at = 8;
  const take = type => {
    if (at + 12 > file.length) throw Error(`missing ${type} chunk`);
    const end = at + 8 + file.readUInt32BE(at);
    if (file.toString('latin1', at + 4, at + 8) !== type || end + 4 > file.length || crc32(file.subarray(at + 4, end)) !== file.readUInt32BE(end)) throw Error(`invalid ${type} chunk`);
    const data = file.subarray(at + 8, end);
    at = end + 4;
    return data;
  };
  const header = take('IHDR');
  if (header.length !== 13 || !header.subarray(8).equals(RGBA8)) throw Error('expected RGBA8 PNG');
  const width = header.readUInt32BE(0),
    height = header.readUInt32BE(4);
  if (width !== side || height !== side) throw Error(`expected ${side}×${side}, got ${width}×${height}`);
  const stride = side * 4;
  const length = side * (stride + 1);
  const raw = inflateSync(take('IDAT'), { maxOutputLength: length });
  if (take('IEND').length || at !== file.length || raw.length !== length) throw Error('invalid PNG length');
  const rgba = Buffer.alloc(side * stride);
  for (let y = 0; y < side; y++) {
    const offset = y * (stride + 1);
    if (raw[offset] !== 0) throw Error('expected PNG filter 0');
    raw.copy(rgba, y * stride, offset + 1, offset + 1 + stride);
  }
  return rgba;
}

export const styleDirectory = style => style.replace('/', '-');
export const planeName = (tile, plane) => `${tile.level}-${tile.x}-${tile.y}-p${plane}.png`;

export function planeManifest(backend, fixture, inputHash, styles, expectations, options, record) {
  return {
    schema: 1,
    backend,
    fixture,
    inputHash,
    side: expectations.side,
    status: record.status === 'ok' && record.load?.loaded === false && !record.errors?.length ? 'ok' : 'unqualified',
    tiles: options.tiles.slice(0, options.dump),
    timing: options,
    styles: styles.map(style => ({ style, expected: expectations.styles[style], status: record.styles?.[style]?.status ?? 'missing', worldWidth: record.styles?.[style]?.worldWidth })),
  };
}

async function pngFiles(dir, prefix = '') {
  const entries = await readdir(join(dir, prefix), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...(await pngFiles(dir, path)));
    else if (/\.png$/i.test(entry.name)) files.push(path);
  }
  return files.sort();
}

const validTile = tile => tile && ['level', 'x', 'y'].every(key => Number.isInteger(tile[key]) && tile[key] >= 0) && tile.level <= 30 && tile.x < 2 ** tile.level && tile.y < 2 ** tile.level;

function expectedFiles(manifest, fail) {
  const files = new Set();
  if (
    manifest?.schema !== 1 ||
    !['d3d11', 'vulkan'].includes(manifest.backend) ||
    !manifest.fixture ||
    !/^[a-f\d]{64}$/.test(manifest.inputHash) ||
    !Number.isInteger(manifest.side) ||
    manifest.side < 1 ||
    manifest.side > 4096 ||
    !Array.isArray(manifest.styles) ||
    !manifest.styles.length ||
    !Array.isArray(manifest.tiles) ||
    !manifest.tiles.length
  ) {
    fail('missing or malformed manifest metadata, styles or tiles');
    return files;
  }
  if (manifest.status !== 'ok') fail(`run status ${manifest.status ?? 'missing'}`);
  const timing = manifest.timing;
  if (
    !timing ||
    !Array.isArray(timing.tiles) ||
    !timing.tiles.length ||
    !timing.tiles.every(validTile) ||
    new Set(timing.tiles.map(tile => planeName(tile, 0))).size !== timing.tiles.length ||
    ![
      ['repeats', 2],
      ['warmup', 0],
      ['compileRuns', 1],
      ['worldRuns', 1],
      ['dump', 1],
    ].every(([key, min]) => Number.isSafeInteger(timing[key]) && timing[key] >= min) ||
    timing.dump > timing.tiles.length ||
    !isDeepStrictEqual(manifest.tiles, timing.tiles.slice(0, timing.dump))
  )
    fail('timing and dump manifests disagree or are incomplete');
  for (const style of manifest.styles) {
    if (!/^[\w-]+(?:\/[\w-]+)?$/.test(style?.style) || !style.expected?.family || !style.expected.variant || !style.expected.recipe?.kind) {
      fail(`malformed style in manifest: ${JSON.stringify(style)}`);
      continue;
    }
    if (style.status !== 'ok') fail(`${style.style}: status ${style.status ?? 'missing'}`);
    if (!Number.isFinite(style.worldWidth) || style.worldWidth <= 0) fail(`${style.style}: missing or invalid world width`);
    for (const tile of manifest.tiles) {
      if (!validTile(tile)) {
        fail(`invalid tile address: ${JSON.stringify(tile)}`);
        continue;
      }
      for (let plane = 0; plane < 3; plane++) {
        const path = `${styleDirectory(style.style)}/${planeName(tile, plane)}`;
        if (files.has(path)) fail(`duplicate expected plane ${path}`);
        files.add(path);
      }
    }
  }
  return files;
}

async function readManifest(dir, label, errors) {
  const fail = message => errors.push(`${label} ${dir}: ${message}`);
  let manifest,
    files = [];
  try {
    manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
  } catch (error) {
    fail(`could not read manifest.json: ${error.message}`);
  }
  try {
    files = await pngFiles(dir);
  } catch (error) {
    fail(`could not list plane files: ${error.message}`);
  }
  if (!files.length) fail('zero plane files');
  const expected = expectedFiles(manifest, fail);
  const present = new Set(files);
  for (const name of expected) if (!present.has(name)) fail(`missing plane ${name}`);
  for (const name of present) if (!expected.has(name)) fail(`extra plane ${name}`);
  return { manifest, expected, present };
}

/** Per-pixel largest difference, with 16-bit height on plane 1 treated as one channel. */
function diff(path, a, b) {
  let max = 0,
    sum = 0,
    beyond = 0,
    differing = 0;
  const height = /-p1\.png$/.test(path);
  for (let at = 0; at < a.length; at += 4) {
    let d = 0;
    for (let channel = 0; channel < (height ? 2 : 4); channel++) d = Math.max(d, Math.abs(a[at + channel] - b[at + channel]));
    if (height) d = Math.max(d, Math.abs(a[at + 2] * 256 + a[at + 3] - b[at + 2] * 256 - b[at + 3]) / 257);
    max = Math.max(max, d);
    sum += d;
    if (d) differing++;
    if (d / 255 > TOLERANCE) beyond++;
  }
  const pixels = a.length / 4;
  return { path, max, mean: sum / pixels, differing: differing / pixels, beyond1pct: beyond / pixels };
}

export async function comparePlanes(reference, candidate) {
  const errors = [],
    rows = [];
  const [a, b] = await Promise.all([readManifest(reference, 'reference', errors), readManifest(candidate, 'candidate', errors)]);
  const dimensions = manifest => ['backend', 'fixture', 'inputHash', 'side', 'tiles', 'timing'].map(key => manifest?.[key]);
  if (!isDeepStrictEqual(dimensions(a.manifest), dimensions(b.manifest))) errors.push('manifest backend, fixture, input hash, dimensions, tile addresses or timing options differ');
  const styles = manifest => new Map((Array.isArray(manifest?.styles) ? manifest.styles : []).filter(Boolean).map(row => [row.style, [row.expected, row.worldWidth]]));
  if (!isDeepStrictEqual(styles(a.manifest), styles(b.manifest))) errors.push('manifest style, selected recipe, family or world dimensions differ');
  for (const path of a.expected) if (!b.expected.has(path)) errors.push(`candidate manifest omits reference plane ${path}`);
  for (const path of b.expected) if (!a.expected.has(path)) errors.push(`reference manifest omits candidate plane ${path}`);
  for (const path of [...b.expected].sort()) {
    if (!a.expected.has(path) || !a.present.has(path) || !b.present.has(path) || a.manifest.side !== b.manifest.side) continue;
    const images = await Promise.allSettled([reference, candidate].map(async dir => decodePng(await readFile(join(dir, path)), b.manifest.side)));
    for (const [i, image] of images.entries()) if (image.status === 'rejected') errors.push(`${i === 0 ? 'reference' : 'candidate'} ${path}: ${image.reason.message}`);
    if (images.every(image => image.status === 'fulfilled')) rows.push(diff(path, images[0].value, images[1].value));
  }
  if (!rows.length) errors.push('zero comparison files');
  const worst = rows.length ? rows.reduce((max, row) => Math.max(max, row.beyond1pct), 0) : null;
  if (worst !== null && worst > TOLERANCE) errors.push('more than 1% of pixels in a plane differ by more than 1%');
  return { qualified: errors.length === 0, errors, rows, worst };
}

export function printComparison({ qualified, errors, rows, worst }) {
  console.log('| Plane | max /255 | mean /255 | differing | beyond 1 % |\n|---|---|---|---|---|');
  for (const row of rows) console.log(`| ${row.path} | ${row.max.toFixed(6)} | ${row.mean.toFixed(6)} | ${(row.differing * 100).toFixed(3)} % | ${(row.beyond1pct * 100).toFixed(3)} % |`);
  for (const error of errors) console.error(error);
  console.log(`Plane comparison ${qualified ? 'qualified' : 'unqualified'} (${rows.length} rows, worst share beyond 1%: ${worst === null ? 'unavailable' : `${(worst * 100).toFixed(3)}%`}).`);
}
