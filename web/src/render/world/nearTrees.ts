import modelsUrl from './forest/near.mesh?url';
import { TREE_PALM } from '../terrain3dTrees';
import type { Allocation } from '../gpu/allocation';
import { gpuContext } from '../gpu/context';
import { checkWorldUpload } from './worldTexture';

const ROWS = 9, STRIDE = 20;
export const NEAR_SEGMENTS = -5;
export const NEAR_RANGE = 48;
const NEAR_LIMIT = 48;

/** One budget across the block seams. Rank only eligible roots in the visible
 * prefix. Give incumbents some slack so panning doesn't trade two equal trees
 * for each other every frame. No allocation or full-stand sort per frame. */
export class NearestCrowns {
  private readonly score = new Float64Array(NEAR_LIMIT);
  private readonly masks: Uint8Array[] = [];
  private readonly index = new Uint32Array(NEAR_LIMIT);
  private count = 0;

  begin() { this.count = 0; }

  offer(mask: Uint8Array, root: number, distance2: number) {
    const score = distance2 * (mask[root] ? .80 : 1);
    let at = this.count;
    if (at === NEAR_LIMIT && score >= this.score[at - 1]) return;
    if (at < NEAR_LIMIT) this.count++;
    while (at > 0 && score < this.score[at - 1]) {
      if (at < NEAR_LIMIT) {
        this.score[at] = this.score[at - 1];
        this.masks[at] = this.masks[at - 1];
        this.index[at] = this.index[at - 1];
      }
      at--;
    }
    this.score[at] = score;
    this.masks[at] = mask;
    this.index[at] = root;
  }

  finish() {
    for (let i = 0; i < this.count; i++) this.masks[i][this.index[i]] = 1;
    this.masks.length = 0;
  }
}

// Keep this choice in step with forestFrame.glsl, including the float32 product.
export function nearRow(form: number, flags: number, phase: number): number {
  const x = Math.fround(phase * Math.fround(3.77)), pick = x - Math.floor(x);
  if (flags & TREE_PALM) return pick < Math.fround(.52) ? 7 : 8;
  if (form === 1 || form === 3) return pick < .5 ? 4 : 5;
  if (form >= 2) return pick < Math.fround(.54) ? 3 : 6;
  return Math.floor(Math.fround(pick * 3));
}

export function readNearModels(data: ArrayBuffer) {
  if (data.byteLength < ROWS * 4 || data.byteLength > 10 * 1024 * 1024) throw Error('Invalid tree mesh size');
  const counts = new Uint32Array(data, 0, ROWS).slice();
  const offsets = new Uint32Array(ROWS);
  let length = 0;
  for (let i = 0; i < ROWS; i++) {
    if (!counts[i] || counts[i] % 3 || counts[i] > 150000) throw Error('Invalid tree mesh range');
    offsets[i] = length * 4;
    length += counts[i];
  }
  const indices = new Uint32Array(data, ROWS * 4, length);
  const vertices = new Int16Array(data, ROWS * 4 + indices.byteLength);
  if (!vertices.length || vertices.byteLength % STRIDE) throw Error('Invalid tree vertex stride');
  // The baker emits wood before foliage for every row. Find the first
  // foliage triangle once, without walking or duplicating the index buffers.
  const wood = new Uint32Array(ROWS);
  for (let i = 0; i < ROWS; i++) {
    let lo = 0, hi = counts[i] / 3;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1, index = indices[offsets[i] / 4 + 3 * mid];
      if (vertices[index * 10 + 3] === 0) lo = mid + 1;
      else hi = mid;
    }
    wood[i] = lo * 3;
    if (!wood[i] || wood[i] === counts[i]) throw Error('Invalid branch range');
  }
  return { counts, wood, offsets, indices, vertices };
}

type Resident = {
  vao: WebGLVertexArrayObject;
  vertex: WebGLBuffer;
  index: WebGLBuffer;
  charge: Allocation;
  counts: Uint32Array;
  wood: Uint32Array;
  offsets: Uint32Array;
};

/** Optional geometry only. Until the full upload succeeds every instance stays
 * in its original atlas batch, including through a context loss or mode switch. */
export class NearTrees {
  private request?: AbortController;
  private pending?: ArrayBuffer;
  private resident?: Resident;

  get ready() { return !!this.resident; }

  prepare(gl: WebGL2RenderingContext, invalidate: () => void) {
    if (this.resident || gl.isContextLost()) return;
    if (!this.request) {
      const request = this.request = new AbortController();
      void fetch(modelsUrl, { signal: request.signal }).then(async response => {
        if (!response.ok) return;
        const data = await response.arrayBuffer();
        if (this.request !== request) return;
        this.pending = data;
        invalidate();
      }).catch(() => { /* Keep the sheet if offline or cancelled. */ });
    }
    const data = this.pending;
    if (!data) return;
    this.pending = undefined;
    const vao = gl.createVertexArray(), vertex = gl.createBuffer(), index = gl.createBuffer();
    try {
      if (!vao || !vertex || !index) return;
      const { counts, wood, offsets, vertices, indices } = readNearModels(data);
      checkWorldUpload(gl, 'Close trees', () => {
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vertex);
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
        for (let i = 0; i < 3; i++) {
          gl.enableVertexAttribArray(i + 3);
          gl.vertexAttribPointer(i + 3, i === 2 ? 2 : 4, gl.SHORT, true, STRIDE, i * 8);
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
      });
      // One bounded, shared mesh for the explicitly selected Ultra setting.
      const charge = gpuContext(gl).ledger.charge({ owner: 'trees:near', bytes: vertices.byteLength + indices.byteLength, priority: 'required' });
      if (charge) this.resident = { vao, vertex, index, charge, counts, wood, offsets };
    } catch {
      // A malformed or unavailable optional asset must not retire the forest.
    } finally {
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      if (!this.resident) {
        gl.deleteVertexArray(vao);
        gl.deleteBuffer(vertex);
        gl.deleteBuffer(index);
      }
    }
    if (this.resident) invalidate();
  }

  draw(gl: WebGL2RenderingContext, roots: Float32Array, at: number, bare: boolean): number {
    const { vao, counts, wood, offsets } = this.resident!;
    const row = nearRow(roots[at + 6], roots[at + 11], roots[at + 7]);
    gl.bindVertexArray(vao);
    for (let i = 0; i < 3; i++, at += 4) gl.vertexAttrib4f(i, roots[at], roots[at + 1], roots[at + 2], roots[at + 3]);
    const length = bare ? wood[row] : counts[row];
    gl.drawElements(gl.TRIANGLES, length, gl.UNSIGNED_INT, offsets[row]);
    return length / 3;
  }

  reset(gl: WebGL2RenderingContext, lost: boolean) {
    this.request?.abort();
    this.request = this.pending = undefined;
    if (!this.resident) return;
    const { vao, vertex, index, charge } = this.resident;
    if (!lost) {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vertex);
      gl.deleteBuffer(index);
    }
    charge.release();
    this.resident = undefined;
  }
}
