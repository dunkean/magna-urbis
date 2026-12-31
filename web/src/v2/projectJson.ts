export type ProjectRaster = ArrayBufferView & ArrayLike<number | bigint> & { readonly BYTES_PER_ELEMENT: number };
const number = (value: number) => (Number.isFinite(value) ? String(value === 0 ? 0 : value) : `{"$mu":"number","value":${JSON.stringify(String(value))}}`);

/** The JSON text of one raster, in pieces: no boxed-number array for the whole raster. */
export function* rasterJson(type: string, data: ArrayLike<number | bigint>): Generator<string> {
  yield `{"$mu":${JSON.stringify(type)},"data":[`;
  yield* rasterNumbers(data);
  yield ']}';
}
export function* rasterNumbers(data: ArrayLike<number | bigint>, first = true): Generator<string> {
  const block: number[] = [];
  for (let offset = 0; offset < data.length; offset += 2048) {
    block.length = Math.min(2048, data.length - offset);
    let special = false;
    for (let i = 0; i < block.length; i++) {
      const scalar = data[offset + i];
      if (typeof scalar === 'bigint') throw new TypeError('Do not know how to serialize a BigInt');
      block[i] = scalar;
      special ||= !Number.isFinite(scalar);
    }
    // The native JSON number formatter avoids allocating one JS string per cell.
    const text = special ? block.map(number).join(',') : JSON.stringify(block).slice(1, -1);
    yield `${offset || !first ? ',' : ''}${text}`;
  }
}

/** Write the existing JSON format as text chunks. */
export function projectJsonChunks(root: unknown): string[] {
  const chunks: string[] = [];
  writeProjectJson<string[]>(
    root,
    raster => [...rasterJson(raster.constructor.name, raster)],
    piece => (typeof piece === 'string' ? chunks.push(piece) : chunks.push(...piece)),
  );
  return chunks;
}

/** Walk a project once, emitting its JSON text in chunks. `raster` returns the text of a typed array, or a value of the
 * caller's own that is emitted at its place between two chunks. */
export function writeProjectJson<T extends object>(root: unknown, raster: (raster: ProjectRaster) => string | T, emit: (piece: string | T) => void, shared?: (child: object) => string | undefined): void {
  const active = new Set<object>();
  let pending = '';
  const flush = () => {
    if (pending) emit(pending);
    pending = '';
  };
  const write = (text: string) => {
    pending += text;
    if (pending.length >= 65536) flush();
  };
  const prepare = (value: unknown, key: string): unknown => (value && typeof value === 'object' && typeof (value as { toJSON?: unknown }).toJSON === 'function' ? (value as { toJSON(key: string): unknown }).toJSON(key) : value);
  const omitted = (value: unknown) => value === undefined || typeof value === 'function' || typeof value === 'symbol';
  function value(item: unknown): void {
    if (item === null) {
      write('null');
      return;
    }
    if (typeof item === 'number') {
      write(number(item));
      return;
    }
    if (typeof item !== 'object') {
      write(JSON.stringify(item) ?? 'null');
      return;
    }
    if (ArrayBuffer.isView(item) && !(item instanceof DataView)) {
      const written = raster(item as ProjectRaster);
      if (typeof written === 'string') write(written);
      else {
        flush();
        emit(written);
      }
      return;
    }
    const marker = shared?.(item);
    if (marker !== undefined) return write(marker);
    if (active.has(item)) throw new TypeError('Converting circular structure to JSON');
    const prototype = Object.getPrototypeOf(item);
    if (!Array.isArray(item) && prototype !== Object.prototype && prototype !== null) {
      write(
        JSON.stringify(item, (_key, child) => {
          if (ArrayBuffer.isView(child) && !(child instanceof DataView)) return { $mu: child.constructor.name, data: Array.from(child as Float32Array) };
          if (typeof child === 'number' && !Number.isFinite(child)) return { $mu: 'number', value: String(child) };
          return child;
        }) ?? 'null',
      );
      return;
    }
    active.add(item);
    if (Array.isArray(item)) {
      write('[');
      for (let index = 0; index < item.length; index++) {
        if (index) write(',');
        const child = prepare(item[index], String(index));
        if (omitted(child)) write('null');
        else value(child);
      }
      write(']');
    } else {
      write('{');
      let first = true;
      for (const key of Object.keys(item)) {
        const child = prepare((item as Record<string, unknown>)[key], key);
        if (omitted(child)) continue;
        write(`${first ? '' : ','}${JSON.stringify(key)}:`);
        value(child);
        first = false;
      }
      write('}');
    }
    active.delete(item);
  }
  const prepared = prepare(root, '');
  if (omitted(prepared)) return;
  value(prepared);
  flush();
}
