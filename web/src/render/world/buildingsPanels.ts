import { BUILDING_STRIDE as S } from './buildingsMesh';

// One strip B,C,A,D draws ABC and ACD. A and C are opposite corners. Every panel in a level
// shares these four corners and the level's vertex buffer. The zero w distinguishes the strip
// from the ordinary vec3 positions (implicit w=1) in WORLD_BUILDING_VS.
const corners = new Float32Array([1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0]);
export const PANEL_STRIDE = 16;
const locations = [1, 2, 4, 5];

export interface PanelBatch {
  vao: WebGLVertexArrayObject;
  offset: number;
  first: number;
  cellFirst: Int32Array;
}

/** The panels of a few buildings, as a worker sends them. */
export interface SentPanels {
  data: Float32Array;
  low: number;
  high: number;
}

/** Vertical windows, door surrounds, porch posts and walls. Only factor out a pair of triangles
 * when all six records can be reproduced exactly, including the diagonal, UVs and signed ink bits.
 * Slanted, irregular, seamed or independently seated faces stay in the ordinary mesh. */
export class FacadePanels {
  data = new Float32Array(0);
  count = 0;
  low = Infinity;
  high = -Infinity;
  readonly cellFirst: Int32Array;
  constructor(cells: number) {
    this.cellFirst = new Int32Array(cells + 1);
  }
  get bytes(): number {
    return this.count ? corners.byteLength + this.count * PANEL_STRIDE * 4 : 0;
  }
  private take(v: Float32Array, bits: Uint32Array, a: number): boolean {
    const b = a + S,
      c = b + S;
    if (v[a + 4] !== 0 || v[a + 1] === v[c + 1] || (v[a] === v[c] && v[a + 2] === v[c + 2])) return false;
    // Extrusions emit ABC ACD, and ear clipping also emits ABC CDA or ABC DAC.
    const vertical = v[b + 1] !== v[a + 1];
    const left = vertical ? a : c,
      right = vertical ? c : a;
    const end = a + 6 * S;
    for (let i = b; i < end; i += S) {
      if (v[i + 4] !== 0 || v[i + 3] !== v[a + 3] || v[i + 5] !== v[a + 5] || v[i + 9] !== v[a + 9] || bits[i + 8] !== bits[a + 8]) return false;
    }
    const corner = (i: number, x: number, y: number) => v[i] === v[x] && v[i + 2] === v[x + 2] && v[i + 1] === v[y + 1] && bits[i + 6] === bits[x + 6] && bits[i + 7] === bits[y + 7];
    if (!corner(b, left, right)) return false;
    const p = c + S,
      q = p + S,
      r = q + S;
    if (corner(p, a, a)) {
      if (!corner(q, c, c) || !corner(r, right, left)) return false;
    } else if (corner(p, c, c)) {
      if (!corner(q, right, left) || !corner(r, a, a)) return false;
    } else if (!corner(p, right, left) || !corner(q, a, a) || !corner(r, c, c)) return false;

    const k = this.count++ * PANEL_STRIDE;
    if (k === this.data.length) {
      const next = new Float32Array(Math.max(PANEL_STRIDE * 32, k * 2));
      next.set(this.data);
      this.data = next;
    }
    const out = this.data;
    out[k] = v[a];
    out[k + 1] = v[a + 2];
    out[k + 2] = v[c];
    out[k + 3] = v[c + 2];
    out[k + 4] = v[a + 1];
    out[k + 5] = v[c + 1];
    out[k + 6] = v[a + 3];
    out[k + 7] = v[a + 5];
    out[k + 8] = v[a + 6];
    out[k + 9] = v[a + 7];
    out[k + 10] = v[c + 6];
    out[k + 11] = v[c + 7];
    out[k + 12] = v[a + 9];
    out[k + 13] = v[a + 8];
    out[k + 14] = vertical ? 1 : 0;
    out[k + 15] = 0;
    this.low = Math.min(this.low, v[a + 9] + Math.min(v[a + 1], v[c + 1]));
    this.high = Math.max(this.high, v[a + 9] + Math.max(v[a + 1], v[c + 1]));
    return true;
  }
  /** Flush one painted building to the shared instance buffer before growing the next
   * one. Earlier vertices and the unused tail of the batch are outside this range. */
  compact(data: Float32Array, start: number, end: number): number {
    const bits = new Uint32Array(data.buffer, data.byteOffset, data.length);
    let at = start,
      from = start;
    for (let i = start; i + 6 * S <= end; i += 3 * S) {
      if (!this.take(data, bits, i)) continue;
      if (at !== from) data.copyWithin(at, from, i);
      at += i - from;
      from = i + 6 * S;
      i += 3 * S;
    }
    if (from === start) return end;
    data.copyWithin(at, from, end);
    return at + end - from;
  }
  /** The panels another thread took out of the next buildings. */
  append({ data, low, high }: SentPanels): void {
    const at = this.count * PANEL_STRIDE,
      end = at + data.length;
    if (end > this.data.length) {
      const next = new Float32Array(Math.max(end, 2 * this.data.length));
      next.set(this.data.subarray(0, at));
      this.data = next;
    }
    this.data.set(data, at);
    this.count = end / PANEL_STRIDE;
    this.low = Math.min(this.low, low);
    this.high = Math.max(this.high, high);
  }
  extract(data: Float32Array): Float32Array {
    const length = this.compact(data, 0, data.length);
    if (length === data.length) return data;
    return length < data.length / 2 ? data.slice(0, length) : data.subarray(0, length);
  }
  /** Append to the ordinary vertex storage, whose allocation already includes these bytes. */
  upload(gl: WebGL2RenderingContext, buffer: WebGLBuffer, offset: number): PanelBatch {
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, offset, corners);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, offset);
    offset += corners.byteLength;
    gl.bufferSubData(gl.ARRAY_BUFFER, offset, this.data, 0, this.count * PANEL_STRIDE);
    for (const loc of locations) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribDivisor(loc, 1);
    }
    panelPointers(gl, offset);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    return { vao, offset, first: 0, cellFirst: this.cellFirst };
  }
}

function panelPointers(gl: WebGL2RenderingContext, offset: number): void {
  for (let i = 0; i < locations.length; i++) gl.vertexAttribPointer(locations[i], 4, gl.FLOAT, false, PANEL_STRIDE * 4, offset + i * 16);
}

/** WebGL2 lacks baseInstance. Only a change of the first visible cell needs new offsets. */
export function drawPanels(gl: WebGL2RenderingContext, buffer: WebGLBuffer, batch: PanelBatch, first: number, count: number): void {
  gl.bindVertexArray(batch.vao);
  if (batch.first !== first) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    panelPointers(gl, batch.offset + first * PANEL_STRIDE * 4);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    batch.first = first;
  }
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
}
