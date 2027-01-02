import { Retained } from './retained';
import type { Allocation } from '../gpu/allocation';
import { gpuContext } from '../gpu/context';
import { checkedRun } from '../gpu/targets';
import { brushFrame, stampHeight, type BrushFrame, type BrushLibrary } from '../../../../rust/bridge/fantasyPainting';
import type { Rect4 } from '../view';
import type { LiveLayer, LiveLayerStats } from './contract';
import { STAMP_DETAIL, STAMP_FLIP, STAMP_HEADER, STAMP_KIND_SHIFT, STAMP_STRIDE, type StampProduct } from './stampProducts';

const PAGE = 1024;
const LAST_MIP = 4;
const PAD = 1 << LAST_MIP;
const INSTANCE_FLOATS = 14;

const VERTEX = `#version 300 es
layout(location=0) in vec4 aFootprint;
layout(location=1) in vec4 aCell;
layout(location=2) in vec4 aTint;
layout(location=3) in vec2 aPageFlags;
uniform mat3 uWorldToClip;
uniform float uPixelsPerMetre;
out vec2 vWorld;
out vec3 vCell;
flat out vec4 vTint;
flat out int vKind;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  int flags = int(aPageFlags.y);
  int kind = flags >> ${STAMP_KIND_SHIFT};
  bool visible = kind != 2 || aFootprint.z * uPixelsPerMetre >= .9;
  vKind = kind;
  vWorld = aFootprint.xy + (corner - vec2(.5, .95)) * aFootprint.zw;
  float u = (flags & ${STAMP_FLIP}) != 0 ? 1. - corner.x : corner.x;
  vCell = vec3(mix(aCell.xy, aCell.zw, vec2(u, corner.y)), aPageFlags.x);
  vTint = aTint;
  gl_Position = visible ? vec4((uWorldToClip * vec3(vWorld, 1.)).xy, 0., 1.) : vec4(2., 2., 0., 1.);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform highp sampler2DArray uAtlas;
uniform sampler2D uHoldings;
uniform vec4 uWorld;
uniform vec3 uHoldingFrame;
in vec2 vWorld;
in vec3 vCell;
flat in vec4 vTint;
flat in int vKind;
out vec4 color;
void main() {
  if (any(lessThan(vWorld, uWorld.xy)) || any(greaterThanEqual(vWorld, uWorld.zw))) discard;
  vec2 field = (vWorld - uHoldingFrame.xy) * uHoldingFrame.z;
  if (vKind == 0 && uHoldingFrame.z > 0. && all(greaterThanEqual(field, vec2(0.))) && all(lessThan(field, vec2(1.))) && texture(uHoldings, field).r > 0.) discard;
  vec4 pigment = texture(uAtlas, vCell);
  color = vec4(pigment.rgb * vTint.rgb, pigment.a) * vTint.a;
}`;

interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
  page: number;
}

interface StampAtlas {
  texture: WebGLTexture;
  /** The ledger's charge, once the storage exists. */
  charge?: Allocation;
  cells: ReadonlyMap<string, Cell>;
  kind: StampProduct['atlas'];
  library: BrushLibrary;
}

function packAtlas(library: BrushLibrary) {
  const frames = new Map(library.frames.map(frame => [frame.token, frame]));
  const cells = new Map<string, Cell>();
  const ordered = [...frames.values()]
    .map(frame => {
      const [, , width, height] = frame.rect;
      const ratio = Math.min(1, (PAGE - 2 * PAD) / Math.max(width, height));
      return { frame, w: Math.max(1, Math.round(width * ratio)), h: Math.max(1, Math.round(height * ratio)) };
    })
    .sort((a, b) => b.h - a.h);
  let page = 0,
    x = PAD,
    y = PAD,
    row = 0;
  const align = (n: number): number => Math.ceil(n / PAD) * PAD;
  for (const { frame, w, h } of ordered) {
    if (x + w + PAD > PAGE) {
      x = PAD;
      y += align(row) + 2 * PAD;
      row = 0;
    }
    if (y + h + PAD > PAGE) {
      page++;
      x = y = PAD;
      row = 0;
    }
    cells.set(frame.token, { x, y, w, h, page });
    x += align(w) + 2 * PAD;
    row = Math.max(row, h);
  }
  const sheets = new Map<string, BrushFrame[]>();
  for (const frame of frames.values()) {
    const sheet = sheets.get(frame.atlas.url);
    if (sheet) sheet.push(frame);
    else sheets.set(frame.atlas.url, [frame]);
  }
  return { cells, sheets, pages: page + 1, library };
}

function programFor(gl: WebGL2RenderingContext, noteSubmission: () => void): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new Error('Could not allocate stamp program');
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) {
      gl.deleteProgram(program);
      throw new Error('Could not allocate stamp shader');
    }
    gl.shaderSource(shader, source);
    noteSubmission();
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`Could not link stamp program: ${log}`);
  }
  return program;
}

interface InstanceSpan {
  start: number;
  landforms: number;
  anchors: Float32Array;
  tallest: number;
}

function instances(product: StampProduct, atlas: StampAtlas) {
  const { plan } = product;
  const total = (plan.length - STAMP_HEADER) / STAMP_STRIDE;
  let coarseCount = 0;
  for (let i = STAMP_HEADER; i < plan.length; i += STAMP_STRIDE) if (!(plan[i + 8] & STAMP_DETAIL)) coarseCount++;
  const separate = coarseCount !== total;
  const data = new Float32Array((total + (separate ? coarseCount : 0)) * INSTANCE_FLOATS);
  const full: InstanceSpan = { start: 0, landforms: 0, anchors: new Float32Array(total), tallest: 0 };
  const coarse: InstanceSpan = separate ? { start: total, landforms: 0, anchors: new Float32Array(coarseCount), tallest: 0 } : full;
  const stamp = { x: 0, y: 0, width: 0, height: 0, heightScale: 1, brush: 0, variant: 0, flip: false, opacity: 1 };
  let low = 0;
  for (let i = STAMP_HEADER, j = 0; i < plan.length; i += STAMP_STRIDE, j += INSTANCE_FLOATS) {
    const flags = plan[i + 8];
    stamp.brush = flags & 31;
    stamp.variant = (flags >> 5) & 31;
    const frame = brushFrame(atlas.library, stamp);
    const cell = atlas.cells.get(frame.token)!;
    stamp.width = plan[i + 2];
    stamp.heightScale = plan[i + 3];
    data[j] = plan[i];
    data[j + 1] = plan[i + 1];
    data[j + 2] = stamp.width;
    data[j + 3] = stampHeight(stamp, frame);
    data[j + 4] = cell.x / PAGE;
    data[j + 5] = cell.y / PAGE;
    data[j + 6] = (cell.x + cell.w) / PAGE;
    data[j + 7] = (cell.y + cell.h) / PAGE;
    for (let channel = 0; channel < 4; channel++) data[j + 8 + channel] = plan[i + 4 + channel];
    data[j + 12] = cell.page;
    data[j + 13] = flags;
    const landform = flags >> STAMP_KIND_SHIFT === 0;
    full.anchors[j / INSTANCE_FLOATS] = plan[i + 1];
    if (landform) full.landforms++;
    else full.tallest = Math.max(full.tallest, data[j + 3]);
    if (separate && !(flags & STAMP_DETAIL)) {
      data.copyWithin((total + low) * INSTANCE_FLOATS, j, j + INSTANCE_FLOATS);
      coarse.anchors[low++] = plan[i + 1];
      if (landform) coarse.landforms++;
      else coarse.tallest = Math.max(coarse.tallest, data[j + 3]);
    }
  }
  return { data, full, coarse };
}

function instanceOffsets(gl: WebGL2RenderingContext, start: number): void {
  for (let i = 0; i < 4; i++) {
    gl.vertexAttribPointer(i, i === 3 ? 2 : 4, gl.FLOAT, false, INSTANCE_FLOATS * 4, start * INSTANCE_FLOATS * 4 + i * 16);
  }
}

function firstAt(span: InstanceSpan, y: number): number {
  let low = span.landforms,
    high = span.anchors.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (span.anchors[middle] < y) low = middle + 1;
    else high = middle;
  }
  return low;
}

export interface StampLayer extends LiveLayer {
  /** Clear on a revision change. The caller publishes the matching completed product. */
  setContent(product?: StampProduct): void;
}

/** Replays the Rust instance order in the live or draped projection using the authored atlas cells. */
export function createStampLayer(gl: WebGL2RenderingContext, invalidate: () => void): StampLayer {
  let content: StampProduct | undefined;
  const drawing = new Retained<StampProduct | undefined, StampProduct>();
  let atlas: StampAtlas | undefined;
  type AtlasJob = { atlas?: StampAtlas; kind: StampProduct['atlas']; abort: AbortController; bitmaps: { cell: Cell; image: ImageBitmap }[]; packed?: ReturnType<typeof packAtlas> };
  let preparing: AtlasJob | undefined;
  let gpu: { program: WebGLProgram; vao: WebGLVertexArrayObject; uniforms: Record<string, WebGLUniformLocation | null> } | undefined;
  let atlasError: unknown;
  let resident: { buffer: WebGLBuffer; holdings: WebGLTexture; charge: Allocation } | undefined;
  let spans: Pick<ReturnType<typeof instances>, 'full' | 'coarse'> | undefined;
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, instanceUploads: 0 };
  let submitted = false;
  const noteSubmission = (): void => {
    submitted = true;
  };

  /** Atlas and instance storage go back to the context ledger with their handles (a no-op after a loss). */
  const dropAtlas = (dropped: StampAtlas): void => {
    gl.deleteTexture(dropped.texture);
    dropped.charge?.release();
  };
  const dropResident = (): void => {
    if (!resident) return;
    gl.deleteBuffer(resident.buffer);
    gl.deleteTexture(resident.holdings);
    resident.charge.release();
    resident = undefined;
  };

  const cancelAtlas = (): void => {
    if (!preparing) return;
    preparing.abort.abort();
    if (preparing.atlas) dropAtlas(preparing.atlas);
    for (const { image } of preparing.bitmaps) image.close();
    preparing = undefined;
  };

  const prepareAtlas = (kind: StampProduct['atlas']): void => {
    const job: AtlasJob = { kind, abort: new AbortController(), bitmaps: [] };
    preparing = job;
    void (async () => {
      const { signal } = job.abort;
      const { fantasyLibraries } = await import('../fantasyBrushAssets');
      signal.throwIfAborted();
      const packed = packAtlas(fantasyLibraries[kind === 'ink' ? 'fantasy-ink' : 'fantasy-color']);
      const { cells, sheets } = packed;
      const load = async (url: string): Promise<Blob> => {
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error(`Stamp sheet rejected with HTTP ${response.status}`);
        return response.blob();
      };
      // Downloaded together, decoded one by one: a decoded sheet is many times its file.
      const files = await Promise.all([...sheets].map(async ([url, frames]) => ({ file: await load(url), frames })));
      for (const { file, frames } of files) {
        const sheet = await createImageBitmap(file);
        try {
          for (const frame of frames) {
            signal.throwIfAborted();
            const cell = cells.get(frame.token)!;
            const image = await createImageBitmap(sheet, ...frame.rect, { resizeWidth: cell.w, resizeHeight: cell.h, resizeQuality: 'high', premultiplyAlpha: 'premultiply' });
            if (signal.aborted) {
              image.close();
              return;
            }
            job.bitmaps.push({ cell, image });
          }
        } finally {
          sheet.close();
        }
      }
      job.packed = packed;
      invalidate();
    })().catch(error => {
      if (job.abort.signal.aborted) return;
      atlasError = error;
      cancelAtlas();
      invalidate();
    });
  };

  const uploadAtlas = (budgetMs: number): boolean => {
    const job = preparing;
    const packed = job?.packed;
    if (!job || !packed) return false;
    try {
      const code = checkedRun(gl, () => {
        submitted = true;
        if (!job.atlas) {
          const texture = gl.createTexture();
          if (!texture) throw new Error('Could not allocate stamp atlas');
          job.atlas = { texture, cells: packed.cells, kind: job.kind, library: packed.library };
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
          gl.texStorage3D(gl.TEXTURE_2D_ARRAY, LAST_MIP + 1, gl.RGBA8, PAGE, PAGE, packed.pages);
          job.atlas.charge = gpuContext(gl).ledger.charge({ owner: 'stamps:atlas', priority: 'required', format: 'RGBA8', width: PAGE, height: PAGE, layers: packed.pages, levels: LAST_MIP + 1 });
          gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAX_LEVEL, LAST_MIP);
          gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        } else gl.bindTexture(gl.TEXTURE_2D_ARRAY, job.atlas.texture);
        const start = performance.now();
        while (job.bitmaps.length) {
          const { cell, image } = job.bitmaps.pop()!;
          try {
            gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, cell.x, cell.y, cell.page, cell.w, cell.h, 1, gl.RGBA, gl.UNSIGNED_BYTE, image);
          } finally {
            image.close();
          }
          if (performance.now() - start > budgetMs) break;
        }
        if (!job.bitmaps.length) gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      });
      if (code !== gl.NO_ERROR) throw new Error('Could not upload stamp atlas');
      return job.bitmaps.length > 0;
    } finally {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    }
  };

  const upload = (product: StampProduct, nextAtlas: StampAtlas): void => {
    if (!gpu) {
      const program = programFor(gl, noteSubmission);
      const vao = gl.createVertexArray();
      if (!vao) {
        gl.deleteProgram(program);
        gl.deleteVertexArray(vao);
        throw new Error('Could not allocate stamp buffers');
      }
      gl.bindVertexArray(vao);
      for (let i = 0; i < 4; i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribDivisor(i, 1);
      }
      gl.bindVertexArray(null);
      const uniforms = Object.fromEntries(['uWorldToClip', 'uAtlas', 'uHoldings', 'uWorld', 'uHoldingFrame', 'uPixelsPerMetre'].map(name => [name, gl.getUniformLocation(program, name)]));
      gpu = { program, vao, uniforms };
    }
    const { data, full, coarse } = instances(product, nextAtlas);
    const holdings = full.landforms ? product.holdings : undefined;
    const n = holdings ? Math.min(holdings.n, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : 1;
    const mask = new Uint8Array(n * n);
    if (holdings) {
      const step = holdings.n / n;
      for (let y = 0; y < n; y++) {
        const row = Math.floor((y + 0.5) * step) * holdings.n;
        for (let x = 0; x < n; x++) mask[y * n + x] = holdings.rgba[(row + Math.floor((x + 0.5) * step)) * 4 + 3];
      }
    }
    const buffer = gl.createBuffer(),
      texture = gl.createTexture();
    try {
      if (!buffer || !texture) throw new Error('Could not allocate stamp instances');
      const code = checkedRun(gl, () => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        submitted = true;
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        stats.instanceUploads++;
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, n, n, 0, gl.RED, gl.UNSIGNED_BYTE, mask);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.bindTexture(gl.TEXTURE_2D, null);
      });
      if (code !== gl.NO_ERROR) throw new Error('Could not upload stamp instances');
    } catch (error) {
      gl.deleteBuffer(buffer);
      gl.deleteTexture(texture);
      throw error;
    } finally {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }
    dropResident();
    resident = { buffer, holdings: texture, charge: gpuContext(gl).ledger.charge({ owner: 'stamps:instances', priority: 'required', bytes: data.byteLength + n * n })! };
    spans = { full, coarse };
    if (atlas && atlas !== nextAtlas) dropAtlas(atlas);
    atlas = nextAtlas;
    preparing = undefined;
    drawing.promote(drawing.request(product), product);
  };

  const current = (): boolean => !content || content.plan.length === STAMP_HEADER || drawing.matches(content);
  let fullDetail = false;
  const matrix = new Float32Array(9);
  const draw = (worldToClip: Float32Array, rect: Rect4, ppm: number, light: boolean, drape = false): void => {
    const uploaded = drawing.shown;
    if (!content || content.plan.length === STAMP_HEADER || !gpu || !resident || !atlas || !spans || !uploaded) return;
    const px = 11 * uploaded.size * ppm;
    if (!drape) fullDetail = !light && px >= (fullDetail ? 3.6 : 4.4);
    const span = (drape ? px >= 4 : fullDetail) ? spans.full : spans.coarse;
    const first = firstAt(span, rect.minY - span.tallest * 0.05);
    const end = firstAt(span, rect.maxY + span.tallest * 0.95);
    if (end === first && !span.landforms) return;
    const start = performance.now();
    const { program, vao, uniforms: u } = gpu;
    const [x, y, width] = uploaded.plan;
    const field = uploaded.holdings;
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, resident.buffer);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, atlas.texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, resident.holdings);
    gl.uniform1i(u.uAtlas, 0);
    gl.uniform1i(u.uHoldings, 1);
    gl.uniformMatrix3fv(u.uWorldToClip, false, worldToClip);
    gl.uniform4f(u.uWorld, x, y, x + width, y + width);
    gl.uniform3f(u.uHoldingFrame, field?.x ?? 0, field?.y ?? 0, field ? 1 / field.width : 0);
    gl.uniform1f(u.uPixelsPerMetre, ppm);
    const drawSpan = (first: number, count: number): void => {
      if (!count) return;
      instanceOffsets(gl, span.start + first);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      stats.drawCalls++;
      stats.triangles += count * 2;
    };
    if (first === span.landforms) drawSpan(0, end);
    else {
      drawSpan(0, span.landforms);
      drawSpan(first, end - first);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.useProgram(null);
    stats.ms = performance.now() - start;
  };

  const dispose = (): void => {
    cancelAtlas();
    if (atlas) dropAtlas(atlas);
    if (gpu) {
      gl.deleteProgram(gpu.program);
      gl.deleteVertexArray(gpu.vao);
    }
    dropResident();
    gpu = atlas = undefined;
    drawing.reset();
    spans = undefined;
  };

  const setContent = (product?: StampProduct): void => {
    if (content === product) return;
    const uploaded = drawing.shown,
      ticket = drawing.request(product);
    if (uploaded && product && uploaded.plan === product.plan && uploaded.atlas === product.atlas && uploaded.holdings === product.holdings) drawing.promote(ticket, product);
    if (product?.atlas !== preparing?.kind) cancelAtlas();
    if (atlas && !product) {
      dropAtlas(atlas);
      atlas = undefined;
      drawing.reset();
    }
    content = product;
    atlasError = undefined;
    invalidate();
  };

  return {
    name: 'stamps',
    setContent,
    ready: frame => current() || (frame?.exportBackground === undefined && !!drawing.shown),
    submittedWork: () => submitted,
    draw(frame) {
      stats.drawCalls = stats.triangles = stats.ms = 0;
      draw(frame.worldToClip, frame.rect, frame.view.scale * frame.dpr, frame.quality === 'light');
    },
    work(budgetMs) {
      submitted = false;
      if (atlasError !== undefined) {
        const error = atlasError;
        atlasError = undefined;
        drawing.reject(drawing.request(content));
        throw error;
      }
      if (!content || drawing.status === 'failed' || current()) return false;
      try {
        if (atlas?.kind !== content.atlas) {
          if (!preparing) prepareAtlas(content.atlas);
          if (!preparing?.packed) return false;
          if (uploadAtlas(budgetMs)) return true;
        }
        upload(content, preparing?.atlas ?? atlas!);
      } catch (error) {
        cancelAtlas();
        drawing.reject(drawing.request(content));
        throw error;
      }
      invalidate();
      return false;
    },
    drape: {
      key: () => (current() ? ['stamps', content?.atlas, content?.plan, content?.size, content?.holdings] : undefined),
      ready: current,
      paint(tile) {
        const { minX, minY, maxX, maxY }: Rect4 = tile.rect;
        const sx = 2 / (maxX - minX),
          sy = -2 / (maxY - minY);
        matrix.set([sx, 0, 0, 0, sy, 0, -minX * sx - 1, 1 - minY * sy, 1]);
        draw(matrix, tile.rect, tile.scale, false, true);
      },
    },
    contextLost() {
      dispose();
      atlasError = undefined;
    },
    stats() {
      stats.pending = Number(!!content && drawing.status !== 'failed' && !current());
      return stats;
    },
    dispose,
  };
}
