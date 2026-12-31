import type { World } from '../gen/types';
import type { V2Project, V2Settings } from './contracts';
import { parsedProject, projectDocument, reviveProject } from './project';
import { rasterNumbers, writeProjectJson, type ProjectRaster } from './projectJson';
import { siteVisualScene } from '../ui/urbanSilhouettes';
import { projectTowns } from './projectTowns';
import type { UrbanSiteVisual } from '../ui/urbanSiteStore';

// All offsets (including block alignment) are relative to the decompressed payload.
const MAGIC = new Uint8Array([0x4d, 0x55, 0x50, 0x52, 0x4f, 0x4a, 0, 1]);
export const MAX_BINARY_PROJECT_BYTES = 2 * 1024 ** 3;
/** The skeleton length is a 32-bit field. */
export const MAX_DECOMPRESSED_PROJECT_BYTES = 4 * 1024 ** 3 - 1;
const COMPRESSED_LIMIT = 'Binary project is too large (2 GiB compressed maximum).';
const DECOMPRESSED_LIMIT = 'Project is too large after decompression (4 GiB maximum).';
const ARRAY_ERROR = 'Invalid binary project array reference.';
const BLOCK_ERROR = 'Invalid or truncated binary project block.';
const arrayTypes = { Float32Array, Float64Array, Int8Array, Int16Array, Int32Array, Uint8Array, Uint8ClampedArray, Uint16Array, Uint32Array, BigInt64Array, BigUint64Array };
type TypedArray = InstanceType<(typeof arrayTypes)[keyof typeof arrayTypes]>;
type ArrayType = keyof typeof arrayTypes;
const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const aligned = (offset: number) => Math.ceil(offset / 8) * 8;

export function isBinaryProject(bytes: Uint8Array): boolean {
  return bytes.length >= MAGIC.length && MAGIC.every((byte, index) => bytes[index] === byte);
}

/** Keep the size bound on the stream, before collecting or allocating its full output. */
function limited(stream: ReadableStream<Uint8Array>, maximum: number, message: string): ReadableStream<Uint8Array> {
  let size = 0;
  return stream.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > maximum) throw new Error(message);
        controller.enqueue(chunk);
      },
    }),
  );
}

function reverseElements(bytes: Uint8Array, width: number): void {
  for (let offset = 0; offset < bytes.length; offset += width) bytes.subarray(offset, offset + width).reverse();
}

/** Text collected as Blobs: the browser keeps their bytes outside the page's own memory. */
class TextParts {
  readonly parts: Blob[] = [];
  /** Characters added so far. */
  size = 0;
  private pending: string[] = [];
  private length = 0;
  add(text: string): void {
    this.pending.push(text);
    this.size += text.length;
    this.length += text.length;
    if (this.length > 4 << 20) this.flush();
  }
  /** The text of a short part, never flushed yet. */
  text(): string {
    return this.pending.join('');
  }
  flush(): void {
    if (this.pending.length) this.parts.push(new Blob([this.pending.join('')]));
    this.pending = [];
    this.length = 0;
  }
}
const rasterType = (value: object): string => {
  const type = Object.prototype.toString.call(value).slice(8, -1);
  if (!Object.hasOwn(arrayTypes, type)) throw new Error('Unsupported binary project array type.');
  return type;
};

/** Objects down to this depth of the document (world > debug > v2RustCities > town > plan) get a skeleton line of their
 * own from this many characters on. */
const LINE_DEPTH = 5,
  LINE_MIN = 16384;

/**
 * The uncompressed binary project: skeleton length, skeleton, then the raster blocks. Built in one go on the thread that
 * owns the map, straight into Blobs: the map is never cloned, and a worker receives the result by reference
 * (projectWorkers.ts).
 *
 * The skeleton is JSON lines, the document last. A large object is a line of its own that `{"$mul": line}` stands for:
 * one the map holds twice is written once and is one object again when opened, and no line outgrows the longest string of
 * a browser. The unedited buildings of a town are its sites drawn as volumes: `{"$mus":true}` has them made again.
 */
export function projectBinaryPayload(settings: V2Settings, world?: World, mods: unknown[] = []): Blob {
  const project = projectDocument(settings, world, mods);
  const towns = projectTowns(world);
  const indices = new Map<object, number>(),
    blocks: TypedArray[] = [],
    lines: Blob[] = [],
    lineOf = new Map<object, number>();
  // Only the skeleton becomes JSON; raster elements never become decimal strings.
  const reference = (raster: ProjectRaster): string => {
    const type = rasterType(raster);
    let index = indices.get(raster);
    if (index === undefined) {
      index = blocks.length;
      indices.set(raster, index);
      blocks.push(raster as unknown as TypedArray);
    }
    return JSON.stringify({ $mub: index, type, length: raster.length });
  };
  // Batch short geometry lines. Thousands of individual Blobs would make
  // streaming a large town through CompressionStream unnecessarily expensive.
  const short = new TextParts();
  let nextLine = 0;
  const flushShort = () => {
    short.flush();
    for (const part of short.parts) lines.push(part);
    short.parts.length = 0;
  };
  const line = (text: TextParts): number => {
    if (text.parts.length || text.size >= LINE_MIN) {
      flushShort();
      text.flush();
      lines.push(new Blob([...text.parts, '\n']));
    } else short.add(text.text() + '\n');
    return nextLine++;
  };
  const shared = (item: object): string | undefined => {
    const source = towns.aliases.get(item);
    if (!source) return;
    item = source;
    let known = lineOf.get(item);
    if (known === undefined) {
      const own = new TextParts();
      writeProjectJson<never>(
        item,
        reference,
        piece => own.add(piece),
        nested => (nested === item ? undefined : shared(nested)),
      );
      known = line(own);
      lineOf.set(item, known);
    }
    return `{"$mul":${known}}`;
  };
  function write(value: unknown, depth: number, out: TextParts): void {
    if (value && typeof value === 'object') {
      const marker = shared(value);
      if (marker) return out.add(marker);
    }
    const array = Array.isArray(value);
    if (depth > LINE_DEPTH || !value || typeof value !== 'object' || (!array && Object.getPrototypeOf(value) !== Object.prototype) || typeof (value as { toJSON?: unknown }).toJSON === 'function') {
      const before = out.size;
      writeProjectJson<never>(value, reference, piece => out.add(piece), shared);
      if (out.size === before) out.add('null');
      return;
    }
    let known = lineOf.get(value);
    if (known === undefined) {
      const own = new TextParts();
      own.add(array ? '[' : '{');
      let first = true;
      for (const key of array ? value.keys() : Object.keys(value)) {
        if (towns.omit(value, key)) continue;
        const child = (value as Record<string | number, unknown>)[key];
        if (!array && (child === undefined || typeof child === 'function' || typeof child === 'symbol')) continue;
        own.add(`${first ? '' : ','}${array ? '' : `${JSON.stringify(key)}:`}`);
        if (key === 'scene' && towns.scenes.has(value)) own.add('{"$mus":true}');
        else write(child, depth + 1, own);
        first = false;
      }
      own.add(array ? ']' : '}');
      if (own.size < LINE_MIN) return out.add(own.text());
      known = line(own);
      lineOf.set(value, known);
    }
    out.add(`{"$mul":${known}}`);
  }
  const root = new TextParts();
  write(project, 0, root);
  line(root);
  flushShort();
  const skeleton = new Blob(lines);
  let offset = 4 + skeleton.size;
  if (offset > MAX_DECOMPRESSED_PROJECT_BYTES) throw new Error(DECOMPRESSED_LIMIT);
  const header = new ArrayBuffer(4);
  new DataView(header).setUint32(0, skeleton.size, true);
  const parts: BlobPart[] = [header, skeleton];
  for (const block of blocks) {
    const start = aligned(offset);
    if (start + block.byteLength > MAX_DECOMPRESSED_PROJECT_BYTES) throw new Error(DECOMPRESSED_LIMIT);
    if (start > offset) parts.push(new Uint8Array(start - offset));
    let bytes = new Uint8Array(block.buffer, block.byteOffset, block.byteLength);
    if (!littleEndian && block.BYTES_PER_ELEMENT > 1) {
      bytes = bytes.slice();
      reverseElements(bytes, block.BYTES_PER_ELEMENT);
    }
    parts.push(bytes);
    offset = start + block.byteLength;
  }
  return new Blob(parts);
}

export async function compressBinaryProject(payload: Blob): Promise<Blob> {
  if (typeof CompressionStream === 'undefined') throw new Error('Gzip compression is unavailable in this runtime.');
  const stream = payload.stream().pipeThrough(new CompressionStream('gzip'));
  const gzip = await new Response(limited(stream, MAX_BINARY_PROJECT_BYTES - MAGIC.length, COMPRESSED_LIMIT)).blob();
  return new Blob([MAGIC, gzip], { type: 'application/octet-stream' });
}

export async function serializeProjectBinary(settings: V2Settings, world?: World, mods: unknown[] = []): Promise<Blob> {
  return compressBinaryProject(projectBinaryPayload(settings, world, mods));
}

/** A JSON project before its rasters are written as text: finished text, or the raw bytes of one raster. */
export type ProjectJsonPart = Blob | { type: string; bytes: Blob };

/** Built like `projectBinaryPayload`; the slow number formatting is left to the worker (`projectJsonBlob`). */
export function projectJsonParts(settings: V2Settings, world?: World, mods: unknown[] = []): ProjectJsonPart[] {
  const parts: ProjectJsonPart[] = [],
    rasters = new Map<object, ProjectJsonPart>();
  let text = new TextParts();
  const flush = () => {
    text.flush();
    parts.push(...text.parts);
    text = new TextParts();
  };
  writeProjectJson<{ type: string; bytes: Blob }>(
    projectDocument(settings, world, mods),
    raster => {
      let part = rasters.get(raster) as { type: string; bytes: Blob } | undefined;
      if (!part) {
        part = { type: rasterType(raster), bytes: new Blob([raster as ArrayBufferView<ArrayBuffer>]) };
        rasters.set(raster, part);
      }
      return part;
    },
    piece => {
      if (typeof piece === 'string') text.add(piece);
      else {
        flush();
        parts.push(piece);
      }
    },
  );
  flush();
  return parts;
}

export async function projectJsonBlob(parts: ProjectJsonPart[]): Promise<Blob> {
  const output: Blob[] = [],
    written = new Map<object, Blob>();
  for (const part of parts) {
    if (part instanceof Blob) {
      output.push(part);
      continue;
    }
    let raster = written.get(part);
    if (!raster) {
      const text = new TextParts(),
        array = arrayTypes[part.type as ArrayType];
      text.add(`{"$mu":${JSON.stringify(part.type)},"data":[`);
      for (let start = 0; start < part.bytes.size; start += 4 << 20) {
        const data = new array(await part.bytes.slice(start, start + (4 << 20)).arrayBuffer());
        for (const piece of rasterNumbers(data, start === 0)) text.add(piece);
      }
      text.add(']}');
      text.flush();
      raster = new Blob(text.parts);
      written.set(part, raster);
    }
    output.push(raster);
  }
  return new Blob(output, { type: 'application/json' });
}

export async function parseProjectBinary(buffer: ArrayBuffer): Promise<V2Project> {
  return openProjectPayload(await unpackBinaryProject(buffer));
}

/** The decompressed project, ready for `openProjectPayload`: a Blob, since a large one does not fit in one buffer. */
export async function unpackBinaryProject(buffer: ArrayBuffer): Promise<Blob> {
  if (buffer.byteLength > MAX_BINARY_PROJECT_BYTES) throw new Error(COMPRESSED_LIMIT);
  if (!isBinaryProject(new Uint8Array(buffer))) throw new Error('Invalid binary project magic or unsupported format version.');
  if (typeof DecompressionStream === 'undefined') throw new Error('Gzip decompression is unavailable in this runtime.');
  try {
    const stream = new Blob([new Uint8Array(buffer, MAGIC.length)]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(limited(stream, MAX_DECOMPRESSED_PROJECT_BYTES, DECOMPRESSED_LIMIT)).blob();
  } catch (error) {
    if (error instanceof Error && error.message === DECOMPRESSED_LIMIT) throw error;
    throw new Error('Invalid or truncated gzip project data.');
  }
}

/** The skeleton's lines, read in slices. */
async function* skeletonLines(skeleton: Blob): AsyncGenerator<string> {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pieces: string[] = [];
  for (let start = 0; start < skeleton.size; start += 16 << 20) {
    const bytes = new Uint8Array(await skeleton.slice(start, start + (16 << 20)).arrayBuffer());
    for (let from = 0; from < bytes.length;) {
      const newline = bytes.indexOf(10, from),
        end = newline < 0 ? bytes.length : newline;
      pieces.push(decoder.decode(bytes.subarray(from, end), { stream: newline < 0 }));
      if (newline >= 0) {
        yield pieces.join('');
        pieces = [];
      }
      from = end + 1;
    }
  }
  const last = pieces.join('') + decoder.decode();
  if (last) yield last;
}

/** Runs on the thread that keeps the map: a large one cannot be cloned out of a worker. */
export async function openProjectPayload(payload: Blob): Promise<V2Project> {
  const skeletonError = 'Invalid or truncated project skeleton.';
  if (payload.size < 4) throw new Error(skeletonError);
  const length = new DataView(await payload.slice(0, 4).arrayBuffer()).getUint32(0, true);
  if (!length || 4 + length > payload.size) throw new Error(skeletonError);
  const lines: unknown[] = [];
  try {
    for await (const line of skeletonLines(payload.slice(4, 4 + length))) lines.push(JSON.parse(line));
  } catch {
    throw new Error(skeletonError);
  }
  for (let i = 0; i < lines.length; i++) lines[i] = reviveProject(lines[i]);
  // The raster blocks; their offsets below count from the start of the payload.
  const origin = 4 + length,
    rasters = await payload.slice(origin).arrayBuffer();
  let offset = origin;
  const restored: unknown[] = [];
  /** A line only stands for lines before it, so no reference can loop. */
  function restoreLine(index: number, depth: number): unknown {
    if (!(index in restored)) restored[index] = restore(lines[index], depth, index);
    return restored[index];
  }
  const blocks: { type: ArrayType; length: number; array: TypedArray }[] = [];
  function restore(value: unknown, depth: number, line: number): unknown {
    if (depth > 100) throw new Error('Project structure is too complex.');
    if (!value || typeof value !== 'object' || ArrayBuffer.isView(value)) return value;
    const record = value as Record<string, unknown>;
    if (Object.hasOwn(record, '$mul')) {
      const target = record.$mul;
      if (Object.keys(record).length !== 1 || !Number.isSafeInteger(target) || Number(target) < 0 || Number(target) >= line) throw new Error(skeletonError);
      return restoreLine(Number(target), depth);
    }
    if (Object.hasOwn(record, '$mub')) {
      const index = record.$mub,
        type = record.type,
        count = record.length;
      if (Object.keys(record).length !== 3 || !Number.isSafeInteger(index) || Number(index) < 0 || Number(index) > blocks.length || typeof type !== 'string' || !Object.hasOwn(arrayTypes, type) || !Number.isSafeInteger(count) || Number(count) < 0) throw new Error(ARRAY_ERROR);
      const known = blocks[Number(index)];
      if (known) {
        if (known.type !== type || known.length !== count) throw new Error(ARRAY_ERROR);
        return known.array;
      }
      const constructor = arrayTypes[type as ArrayType],
        size = Number(count) * constructor.BYTES_PER_ELEMENT;
      const start = aligned(offset),
        end = start + size;
      if (!Number.isSafeInteger(end) || end > payload.size) throw new Error(BLOCK_ERROR);
      if (new Uint8Array(rasters, offset - origin, start - offset).some(byte => byte !== 0)) throw new Error(BLOCK_ERROR);
      // Copy only this view's bytes into a fresh, aligned buffer, independent of the input.
      const bytes = new Uint8Array(rasters.slice(start - origin, end - origin));
      if (!littleEndian && constructor.BYTES_PER_ELEMENT > 1) reverseElements(bytes, constructor.BYTES_PER_ELEMENT);
      const array = new constructor(bytes.buffer);
      blocks.push({ type: type as ArrayType, length: Number(count), array });
      offset = end;
      return array;
    }
    for (const key of Object.keys(record)) if (record[key] && typeof record[key] === 'object') record[key] = restore(record[key], depth + 1, line);
    if ((record.scene as { $mus?: unknown } | undefined)?.$mus === true) {
      if (!Array.isArray(record.sites)) throw new Error(skeletonError);
      record.scene = siteVisualScene(record.sites as UrbanSiteVisual[]);
    }
    return value;
  }
  const project = restoreLine(lines.length - 1, 0);
  if (offset !== payload.size) throw new Error('Unexpected trailing binary project data.');
  return parsedProject(project);
}
