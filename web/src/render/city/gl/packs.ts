/**
 * Retained GPU data of the GPU town: a fill mesh with its per-state colour tables (`FillPack`) and segment
 * instances with their two colour tables (`StrokePack`). Each owns its buffers and textures; renderer.ts builds
 * them at upload and disposes them.
 */
import { META, STROKE_STRIDE, type CityGlFillMesh, type CityGlStrokes } from '../../cityGlBuild';
import type { CellPageMesh, MeshReindex, MeshUpload } from './cellMesh';
import { type CityGlDraws } from './styleTables';
import { gpuContext } from '../../gpu/context';
import { paintedStreetGrain } from '../../roadStyle';
import type { Allocation } from '../../gpu/allocation';

/** Feature colour tables are RGBA8 rows of `width` texels: feature `f` sits at (f & (width - 1), f >> shift). The width
 * is 4,096 where the context allows it and 2,048 (the WebGL2 minimum of MAX_TEXTURE_SIZE) otherwise; the shaders
 * (shaders.ts, TABLE_TEXEL) read it back with textureSize, so upload, patch and fetch always agree. */
export interface TableLayout {
  width: 2048 | 4096;
  shift: 11 | 12;
  /** MAX_TEXTURE_SIZE, the most rows a table may have. */
  maxRows: number;
}
export function tableLayout(gl: WebGL2RenderingContext): TableLayout {
  const max = gpuContext(gl).limits().maxTextureSize;
  if (max > 0 && max < 4096) return { width: 2048, shift: 11, maxRows: max };
  // A lost context reports no limit (0): plan for the common width; the restore rebuilds every table.
  return { width: 4096, shift: 12, maxRows: max > 0 ? max : Infinity };
}
export const tableRows = (layout: TableLayout, features: number): number => {
  const rows = Math.max(1, Math.ceil(features / layout.width));
  if (rows > layout.maxRows) throw new Error(`cityGl table of ${features} features exceeds ${layout.maxRows} rows of ${layout.width}`);
  return rows;
};
/** The texel of feature `f`, as TABLE_TEXEL computes it on the GPU. */
export const tableTexel = (layout: TableLayout, f: number): [number, number] => [f & (layout.width - 1), f >> layout.shift];
/** Specifies `texture` anew with `rgba`; returns its ledger charge, `held` returned once the new one is made. */
function uploadTable(gl: WebGL2RenderingContext, layout: TableLayout, texture: WebGLTexture, rgba: Uint8Array, held: Allocation | undefined): Allocation {
  const rows = tableRows(layout, rgba.length / 4),
    data = rgba.length === rows * layout.width * 4 ? rgba : new Uint8Array(rows * layout.width * 4);
  if (data !== rgba) data.set(rgba);
  const charge = gpuContext(gl).ledger.charge({ owner: 'town:tables', priority: 'required', format: 'RGBA8', width: layout.width, height: rows })!;
  held?.release();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, layout.width, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  return charge;
}

type FillExtra = 'hatch' | 'grain' | 'rim' | 'lay' | 'feather' | 'edgeStyle';
const FILL_EXTRAS: readonly FillExtra[] = ['hatch', 'grain', 'rim', 'lay', 'feather', 'edgeStyle'];
export interface CellColors {
  fill: Uint8Array;
  line: Uint8Array;
  draws?: CityGlDraws;
  extra?: Partial<Record<FillExtra, Uint8Array>>;
}
export interface CellPaint {
  cell: number;
  first: number;
  colors: CellColors;
}
function patchTable(gl: WebGL2RenderingContext, layout: TableLayout, t: WebGLTexture, first: number, rgba: Uint8Array): void {
  gl.bindTexture(gl.TEXTURE_2D, t);
  for (let offset = 0; offset < rgba.length;) {
    const [x, y] = tableTexel(layout, first),
      width = Math.min(layout.width - x, (rgba.length - offset) / 4);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, width, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba.subarray(offset, offset + width * 4));
    first += width;
    offset += width * 4;
  }
}
/** Colour tables kept per fill mesh: the four levels of detail of a look and a previous look or two. */
const TABLES_KEPT = 6;
/** A fill mesh on the GPU: shared vertices, one VAO for triangles, one for lines, two colour tables per kept state
 * (a zoom across levels of detail, or back to a recent look, binds kept tables instead of rebuilding them). */
export class FillPack {
  vbo: WebGLBuffer[] = [];
  tri: WebGLVertexArrayObject;
  line: WebGLVertexArrayObject;
  fill: WebGLTexture | null = null;
  edge: WebGLTexture | null = null;
  mats?: WebGLTexture;
  private geometryBytes: number;
  outlines?: StrokePack;
  feather: WebGLTexture | null = null;
  edgeStyle: WebGLTexture | null = null;
  /** Extra per-feature tables of the current state (live look): parchment hatch strength (plan), roof grain data and
   * wall-rim colours and how the grain tile lies on each pan (buildings, styleTables CityGlRoofGrain); null when the
   * state has none. */
  hatch: WebGLTexture | null = null;
  grain: WebGLTexture | null = null;
  rim: WebGLTexture | null = null;
  lay: WebGLTexture | null = null;
  private tables = new Map<string, { fill: WebGLTexture; edge: WebGLTexture; extra: Partial<Record<FillExtra, WebGLTexture>>; draws?: CityGlDraws; dirty: Set<number>; cellDraws: Map<number, CityGlDraws> }>();
  private matKey?: string;
  private matDirty = new Set<number>();
  private readonly layout: TableLayout;
  /** The ledger's charge of every table texture (render/gpu/allocation.ts): the town cannot draw without them. */
  private readonly charges = new Map<WebGLTexture, Allocation>();
  constructor(
    private gl: WebGL2RenderingContext,
    readonly mesh: CityGlFillMesh,
  ) {
    this.layout = tableLayout(gl);
    const buffer = (target: number, data: ArrayBufferView): WebGLBuffer => {
      const b = gl.createBuffer()!;
      gl.bindBuffer(target, b);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      this.vbo.push(b);
      return b;
    };
    const pos = buffer(gl.ARRAY_BUFFER, mesh.positions),
      feat = buffer(gl.ARRAY_BUFFER, mesh.vertexFeatures);
    const vao = (indices: Uint32Array): WebGLVertexArrayObject => {
      const v = gl.createVertexArray()!;
      gl.bindVertexArray(v);
      gl.bindBuffer(gl.ARRAY_BUFFER, pos);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, feat);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, 0, 0);
      buffer(gl.ELEMENT_ARRAY_BUFFER, indices);
      gl.bindVertexArray(null);
      return v;
    };
    this.tri = vao(mesh.triangles);
    this.line = vao(mesh.lines);
    this.geometryBytes = mesh.positions.byteLength + mesh.vertexFeatures.byteLength + mesh.triangles.byteLength + mesh.lines.byteLength;
  }
  get bytes(): number {
    // Every table texture of every kept state, the optional per-state ones and the materials included.
    let tables = 0;
    for (const charge of this.charges.values()) tables += charge.bytes;
    return (this.outlines?.bytes ?? 0) + this.geometryBytes + tables;
  }
  /** One instance per kept line, in the same index order so chunk culling is shared. */
  *prepareOutlines(): Generator<void, void> {
    if (this.outlines || !this.mesh.lines.length) return;
    const { lines, positions, vertexFeatures } = this.mesh;
    const count = lines.length / 2,
      data = new ArrayBuffer(count * STROKE_STRIDE * 4);
    const f = new Float32Array(data),
      u = new Uint32Array(data);
    let at = 0,
      previous = -1,
      along = 0;
    for (let i = 0; i < lines.length; i += 2, at += STROKE_STRIDE) {
      if ((i & 4095) === 0 && i) yield;
      const a = lines[i],
        b = lines[i + 1];
      if (previous !== a) along = 0;
      f[at] = positions[a * 2];
      f[at + 1] = positions[a * 2 + 1];
      f[at + 2] = positions[b * 2];
      f[at + 3] = positions[b * 2 + 1];
      f[at + 6] = along;
      along += Math.hypot(f[at + 2] - f[at], f[at + 3] - f[at + 1]);
      u[at + 7] = vertexFeatures[a];
      previous = b;
    }
    this.outlines = new StrokePack(this.gl, { data, count, firstWithRank: [] });
  }
  /** COPY_WRITE_BUFFER does not disturb the element binding of any VAO in the shared context. */
  readonly uploadRange: MeshUpload = (stream, offset, data) => {
    const gl = this.gl,
      i = stream === 'positions' ? 0 : stream === 'vertexFeatures' ? 1 : stream === 'triangles' ? 2 : 3;
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, this.vbo[i]);
    gl.bufferSubData(gl.COPY_WRITE_BUFFER, offset, data);
  };
  readonly moveIndices: MeshReindex = (stream, indices, moves) => {
    const gl = this.gl,
      i = stream === 'triangles' ? 2 : 3,
      vao = stream === 'triangles' ? this.tri : this.line;
    const previous = this.vbo[i],
      next = gl.createBuffer()!;
    // Establish the element-buffer type before a GPU copy from another element buffer.
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, next);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.COPY_READ_BUFFER, previous);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, next);
    gl.bufferData(gl.COPY_WRITE_BUFFER, indices.byteLength, gl.DYNAMIC_DRAW);
    for (const { from, start, count } of moves) {
      if (from === undefined) gl.bufferSubData(gl.COPY_WRITE_BUFFER, start * 4, indices.subarray(start, start + count));
      else gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, from * 4, start * 4, count * 4);
    }
    gl.deleteBuffer(previous);
    this.vbo[i] = next;
    this.geometryBytes = this.mesh.positions.byteLength + this.mesh.vertexFeatures.byteLength + this.mesh.triangles.byteLength + this.mesh.lines.byteLength;
  };
  removeCell(cell: number): void {
    this.outlines?.dispose();
    this.outlines = undefined;
    for (const t of this.tables.values()) {
      t.cellDraws.delete(cell);
      t.dirty.delete(cell);
      t.draws = this.drawFlags(t.cellDraws);
    }
    this.matDirty.delete(cell);
  }
  private drawFlags(flags: Map<number, CityGlDraws>): CityGlDraws | undefined {
    let result: CityGlDraws | undefined;
    for (const d of flags.values()) {
      if (!result) result = { ...d };
      else for (const k of Object.keys(d) as (keyof CityGlDraws)[]) if (d[k]) result[k] = true;
    }
    return result;
  }
  invalidateCell(cell: number): void {
    this.outlines?.dispose();
    this.outlines = undefined;
    for (const t of this.tables.values()) t.dirty.add(cell);
    this.matDirty.add(cell);
  }
  needsCell(key: string, cell: number): boolean {
    const t = this.tables.get(key);
    return !t || t.dirty.has(cell);
  }
  private texture(): WebGLTexture {
    const gl = this.gl,
      t = gl.createTexture()!,
      rows = tableRows(this.layout, this.mesh.featureCount);
    this.charges.set(t, gpuContext(gl).ledger.charge({ owner: 'town:tables', priority: 'required', format: 'RGBA8', width: this.layout.width, height: rows })!);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.layout.width, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return t;
  }
  colors(key: string, patches: readonly CellPaint[]): void {
    const gl = this.gl;
    let t = this.tables.get(key);
    if (!t) {
      if (this.tables.size >= TABLES_KEPT) {
        // A sliced preparation can outlive a frame that still draws the current table.
        const stale = this.tables.entries();
        let [oldest, old] = stale.next().value!;
        if (old.fill === this.fill) [oldest, old] = stale.next().value!;
        this.tables.delete(oldest);
        this.deleteTable(old.fill);
        this.deleteTable(old.edge);
        for (const x of Object.values(old.extra)) this.deleteTable(x);
      }
      t = { fill: this.texture(), edge: this.texture(), extra: {}, dirty: new Set(), cellDraws: new Map() };
      this.tables.set(key, t);
    }
    for (const { cell, first, colors } of patches) {
      patchTable(gl, this.layout, t.fill, first, colors.fill);
      patchTable(gl, this.layout, t.edge, first, colors.line);
      for (const name of FILL_EXTRAS) {
        const data = colors.extra?.[name];
        if (data) patchTable(gl, this.layout, (t.extra[name] ??= this.texture()), first, data);
        else if (t.extra[name]) patchTable(gl, this.layout, t.extra[name]!, first, new Uint8Array(colors.fill.length));
      }
      if (colors.draws) t.cellDraws.set(cell, colors.draws);
      t.dirty.delete(cell);
    }
    t.draws = this.drawFlags(t.cellDraws);
    this.current(t);
  }
  private current(t: { fill: WebGLTexture; edge: WebGLTexture; extra: Partial<Record<FillExtra, WebGLTexture>> }): void {
    this.fill = t.fill;
    this.edge = t.edge;
    this.hatch = t.extra.hatch ?? null;
    this.grain = t.extra.grain ?? null;
    this.rim = t.extra.rim ?? null;
    this.lay = t.extra.lay ?? null;
    this.edgeStyle = t.extra.edgeStyle ?? null;
    this.feather = t.extra.feather ?? null;
  }
  /** Makes the kept tables of state `key` current; undefined when they are not kept. */
  table(key: string): { draws?: CityGlDraws } | undefined {
    const t = this.tables.get(key);
    if (t) this.current(t);
    return t;
  }
  /** The tables of state `key` are kept (nothing made current). */
  has(key: string): boolean {
    return this.tables.get(key)?.dirty.size === 0;
  }
  materials<T>(key: string, page: CellPageMesh<T>, make: (part: T, mesh: CityGlFillMesh) => Uint8Array): void {
    if (this.matKey === key && !this.matDirty.size) return;
    const t = (this.mats ??= this.texture());
    for (const c of page.cells.values()) if (this.matKey !== key || this.matDirty.has(c.key)) patchTable(this.gl, this.layout, t, page.slots.get(c.key)!.feature.start, make(c.part, c.mesh));
    this.matKey = key;
    this.matDirty.clear();
  }
  private deleteTable(t: WebGLTexture): void {
    this.gl.deleteTexture(t);
    this.charges.get(t)?.release();
    this.charges.delete(t);
  }
  dispose(): void {
    const gl = this.gl;
    this.outlines?.dispose();
    if (this.mats) this.deleteTable(this.mats);
    this.vbo.forEach(b => gl.deleteBuffer(b));
    gl.deleteVertexArray(this.tri);
    gl.deleteVertexArray(this.line);
    for (const t of this.tables.values()) {
      this.deleteTable(t.fill);
      this.deleteTable(t.edge);
      for (const x of Object.values(t.extra)) if (x) this.deleteTable(x);
    }
    this.tables.clear();
    this.fill = this.edge = this.hatch = this.grain = this.rim = this.lay = this.feather = this.edgeStyle = null;
  }
}
/** Preserve painter order by copying relocated records on the GPU. Only newly packed records cross the bus. */
export function replaceBufferParts(gl: WebGL2RenderingContext, vbo: WebGLBuffer, bytes: number, previousParts: readonly ArrayBuffer[], next: readonly ArrayBuffer[]): { vbo: WebGLBuffer; bytes: number } {
  const old = new Map<ArrayBuffer, number>();
  let offset = 0;
  for (const part of previousParts) {
    old.set(part, offset);
    offset += part.byteLength;
  }
  let size = 0,
    moves = false;
  for (const part of next) {
    const from = old.get(part);
    if (from !== undefined && from !== size) moves = true;
    size += part.byteLength;
  }
  const previous = vbo,
    replace = moves || size > bytes;
  if (replace) {
    vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.COPY_READ_BUFFER, previous);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, vbo);
    gl.bufferData(gl.COPY_WRITE_BUFFER, size, gl.DYNAMIC_DRAW);
    bytes = size;
  } else gl.bindBuffer(gl.COPY_WRITE_BUFFER, vbo);
  offset = 0;
  let copyFrom = 0,
    copyTo = 0,
    copyBytes = 0;
  const flush = () => {
    if (copyBytes) gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, copyFrom, copyTo, copyBytes);
    copyBytes = 0;
  };
  for (const part of next) {
    const from = old.get(part);
    if (from === undefined) {
      flush();
      if (part.byteLength) gl.bufferSubData(gl.COPY_WRITE_BUFFER, offset, new Uint8Array(part));
    } else if (replace) {
      if (!copyBytes || copyFrom + copyBytes !== from || copyTo + copyBytes !== offset) {
        flush();
        copyFrom = from;
        copyTo = offset;
      }
      copyBytes += part.byteLength;
    }
    offset += part.byteLength;
  }
  flush();
  if (replace) gl.deleteBuffer(previous);
  return { vbo, bytes };
}
/** Segment instances on the GPU, with outer/inner colour tables. */
export class StrokePack {
  grain?: WebGLTexture;
  private grainCharge?: Allocation;
  get grainBytes(): number {
    return this.grainCharge?.bytes ?? 0;
  }
  prepareGrain(): void {
    if (this.grain) return;
    const gl = this.gl;
    const pixels = paintedStreetGrain(),
      side = Math.sqrt(pixels.length),
      levels = Math.log2(side) + 1;
    const charge = gpuContext(gl).ledger.charge({ owner: 'town:street-grain', priority: 'optional', format: 'R8', width: side, height: side, levels });
    if (!charge) return;
    const texture = gl.createTexture();
    if (!texture) {
      charge.release();
      return;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl.R8, side, side);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, side, side, gl.RED, gl.UNSIGNED_BYTE, pixels);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.grainCharge = charge;
    this.grain = texture;
  }
  vbo: WebGLBuffer;
  vao: WebGLVertexArrayObject;
  outer: WebGLTexture;
  inner: WebGLTexture;
  mats?: WebGLTexture;
  /** Capacity of the instance buffer (replaceBufferParts); the colour tables are charged to the ledger apart. */
  bytes: number;
  readonly layout: TableLayout;
  private boundFirst = -1;
  /** A town repeatedly draws the same visible chunk starts for depth, paint and consecutive frames. */
  private readonly rangeVaos?: Map<number, WebGLVertexArrayObject>;
  /** The ledger's charge of the outer, inner and material tables, once uploaded. */
  private readonly charges: { outer?: Allocation; inner?: Allocation; mats?: Allocation } = {};
  constructor(
    private gl: WebGL2RenderingContext,
    public strokes: CityGlStrokes,
    dynamic = false,
  ) {
    this.layout = tableLayout(gl);
    const data = strokes.data;
    this.vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    this.vao = gl.createVertexArray()!;
    if (strokes.streetSlots) this.rangeVaos = new Map();
    this.bind(0);
    this.enableAttributes();
    this.outer = gl.createTexture()!;
    this.inner = gl.createTexture()!;
    this.bytes = data.byteLength;
  }
  /** Reuse contiguous unchanged runs on the GPU, including when a changed gate moves a later run.
   * A relocation uses a second buffer because overlapping copies within one WebGL buffer are invalid. */
  replaceParts(next: CityGlStrokes, streetIndices?: readonly number[]): void {
    if (streetIndices && next.streetSlots && next.streetSlots === this.strokes.streetSlots) {
      const gl = this.gl;
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, this.vbo);
      for (const i of next.changedStreetGeometry ?? streetIndices) {
        const data = next.streets![i].data;
        if (data !== this.strokes.streets![i].data && data.byteLength) gl.bufferSubData(gl.COPY_WRITE_BUFFER, next.streetSlots[i].offset, new Uint8Array(data));
      }
      this.strokes = next;
      return;
    }
    const updated = replaceBufferParts(this.gl, this.vbo, this.bytes, this.strokes.parts!, next.parts!);
    if (updated.vbo !== this.vbo) {
      this.vbo = updated.vbo;
      this.clearRangeVaos();
      this.boundFirst = -1;
      this.bind(0);
    }
    this.bytes = updated.bytes;
    this.strokes = next;
  }
  private enableAttributes(): void {
    for (let index = 0; index < 4; index++) {
      this.gl.enableVertexAttribArray(index);
      this.gl.vertexAttribDivisor(index, 1);
    }
  }
  private clearRangeVaos(): void {
    if (!this.rangeVaos) return;
    for (const vao of this.rangeVaos.values()) this.gl.deleteVertexArray(vao);
    this.rangeVaos.clear();
  }
  /** Attribute pointers from instance `first` (WebGL2 has no base instance). */
  bind(first: number): void {
    const gl = this.gl,
      ranges = this.rangeVaos;
    if (first && ranges) {
      let vao = ranges.get(first);
      if (vao) {
        gl.bindVertexArray(vao);
        return;
      }
      // A long navigation must not retain one object for every street chunk visited.
      if (ranges.size >= 64) {
        const oldest = ranges.keys().next().value!;
        vao = ranges.get(oldest)!;
        ranges.delete(oldest);
        gl.bindVertexArray(vao);
      } else {
        vao = gl.createVertexArray() ?? undefined;
        if (vao) {
          gl.bindVertexArray(vao);
          this.enableAttributes();
        }
      }
      if (vao) {
        ranges.set(first, vao);
        this.pointAt(first);
        return;
      }
    }
    gl.bindVertexArray(this.vao);
    if (this.boundFirst === first) return;
    this.boundFirst = first;
    this.pointAt(first);
  }
  private pointAt(first: number): void {
    const gl = this.gl,
      stride = STROKE_STRIDE * 4,
      o = first * stride;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, stride, o);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, o + 16);
    gl.vertexAttribIPointer(2, 2, gl.UNSIGNED_INT, stride, o + 28);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, o + 36);
  }
  colors(outer: Uint8Array, inner: Uint8Array): void {
    this.charges.outer = uploadTable(this.gl, this.layout, this.outer, outer, this.charges.outer);
    this.charges.inner = uploadTable(this.gl, this.layout, this.inner, inner, this.charges.inner);
  }
  patchColors(first: number, outer: Uint8Array, inner: Uint8Array): void {
    patchTable(this.gl, this.layout, this.outer, first, outer);
    patchTable(this.gl, this.layout, this.inner, first, inner);
  }
  patchMaterials(first: number, data: Uint8Array): void {
    if (this.mats) patchTable(this.gl, this.layout, this.mats, first, data);
  }
  materials(table: Uint8Array): void {
    this.charges.mats = uploadTable(this.gl, this.layout, (this.mats ??= this.gl.createTexture()!), table, this.charges.mats);
  }
  dispose(): void {
    const gl = this.gl;
    if (this.mats) gl.deleteTexture(this.mats);
    if (this.grain) gl.deleteTexture(this.grain);
    this.grainCharge?.release();
    this.clearRangeVaos();
    gl.deleteBuffer(this.vbo);
    gl.deleteVertexArray(this.vao);
    gl.deleteTexture(this.outer);
    gl.deleteTexture(this.inner);
    for (const charge of Object.values(this.charges)) charge?.release();
  }
}
/** First street stroke that is a crossing (bridge, ford, pier, boardwalk): crossings are sorted last. */
export function crossingStart(strokes: CityGlStrokes | undefined): number {
  if (!strokes) return 0;
  if (strokes.crossingStart !== undefined) return strokes.crossingStart;
  const u = new Uint32Array(strokes.data);
  for (let i = 0; i < strokes.count; i++) if (u[i * STROKE_STRIDE + 8] & META.crossing) return i;
  return strokes.count;
}
/** One page of a paged fill (pages.ts): its own scene part, mesh, buffers and colour tables. */
export interface FillPage<T> {
  key: number;
  /** The page's part of the scene (a plan page or a building page) its tables are computed from. */
  geometry: CellPageMesh<T>;
  pack: FillPack;
  box: [number, number, number, number];
}
/** The fills of a scene as spatial pages, each a FillPack with its own feature numbering: a frame draws the pages in
 * view one after the other in each pass; an edit replaces only the pages it changed. */
export class FillPages<T> {
  /** Triangles and outline edges of each layer over every page (what a frame checks before a pass). */
  readonly byKey: Map<number, FillPage<T>>;
  readonly counts: Record<string, { triangles: number; lines: number }> = {};
  readonly featureCount: number;
  private draws = new Map<string, CityGlDraws | undefined>();
  constructor(readonly pages: FillPage<T>[]) {
    this.byKey = new Map(pages.map(p => [p.key, p]));
    let features = 0;
    for (const p of pages) {
      features += p.pack.mesh.featureCount;
      for (const [name, l] of Object.entries(p.pack.mesh.layers)) {
        const c = (this.counts[name] ??= { triangles: 0, lines: 0 });
        c.triangles += l.triangles.count;
        c.lines += l.lines.count;
      }
    }
    this.featureCount = features;
  }
  get bytes(): number {
    return this.pages.reduce((s, p) => s + p.pack.bytes, 0);
  }
  /** Every page keeps the tables of state `key`. */
  has(key: string): boolean {
    return this.pages.every(p => p.pack.has(key));
  }
  /** Makes the kept tables of `key` current on every page; the draw list of the pages together (undefined when a page
   * lacks them). */
  table(key: string): { draws?: CityGlDraws } | undefined {
    if (!this.has(key)) return undefined;
    for (const p of this.pages) p.pack.table(key);
    let draws = this.draws.get(key);
    if (!this.draws.has(key)) {
      for (const p of this.pages) {
        const d = p.pack.table(key)?.draws;
        if (!d) continue;
        if (!draws) draws = { ...d };
        else for (const k of Object.keys(d) as (keyof CityGlDraws)[]) draws[k] = !!(draws[k] || d[k]);
      }
      this.draws.set(key, draws);
    }
    return { draws };
  }
  /** Drops the merged draw list of `key` (a page's tables of that key were made again). */
  forget(key: string): void {
    this.draws.delete(key);
  }
  dispose(): void {
    for (const p of this.pages) p.pack.dispose();
  }
}
