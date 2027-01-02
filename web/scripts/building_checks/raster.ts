/** A depth buffer in plain code: which face is seen first from a side, for the holes, and the pictures of the cases. */
import { deflateSync } from 'node:zlib';
import type { Solid, V3 } from './solidity';

export interface Seen {
  w: number;
  h: number;
  /** The face seen in each pixel, or -1. */
  face: Int32Array;
  depth: Float32Array;
}
export interface Camera {
  right: V3;
  up: V3;
  toward: V3;
  x0: number;
  y0: number;
  w: number;
  h: number;
  size: number;
}
const dot = (a: V3, x: number, y: number, z: number): number => a[0] * x + a[1] * y + a[2] * z;
/** A parallel view from `turn` (radians round the building) and `rise` above the horizon, over the whole building, `size` metres a pixel. */
export function camera(s: Solid, turn: number, rise: number, size: number, box?: readonly number[]): Camera {
  const toward: V3 = [Math.cos(rise) * Math.cos(turn), Math.cos(rise) * Math.sin(turn), Math.sin(rise)],
    right: V3 = [-Math.sin(turn), Math.cos(turn), 0],
    up: V3 = [-Math.sin(rise) * Math.cos(turn), -Math.sin(rise) * Math.sin(turn), Math.cos(rise)];
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  const take = (x: number, y: number, z: number): void => {
    const u = dot(right, x, y, z),
      v = dot(up, x, y, z);
    x0 = Math.min(x0, u);
    x1 = Math.max(x1, u);
    y0 = Math.min(y0, v);
    y1 = Math.max(y1, v);
  };
  if (box) for (let k = 0; k < 8; k++) take(box[k & 1 ? 3 : 0], box[k & 2 ? 4 : 1], box[k & 4 ? 5 : 2]);
  else for (let i = 0; i < s.p.length; i += 3) take(s.p[i], s.p[i + 1], Math.max(0, s.p[i + 2]));
  return { right, up, toward, x0: x0 - size, y0: y0 - size, w: Math.ceil((x1 - x0) / size) + 3, h: Math.ceil((y1 - y0) / size) + 3, size };
}
/** Calls `put` for every pixel a face covers, with its place towards the eye. */
export function each(s: Solid, c: Camera, put: (face: number, cell: number, depth: number) => void, wanted?: (face: number) => boolean): void {
  const q = new Float64Array(9);
  for (let i = 0; i < s.n; i++) {
    if (wanted && !wanted(i)) continue;
    for (let k = 0; k < 3; k++) {
      const [x, y, z] = [s.p[i * 9 + k * 3], s.p[i * 9 + k * 3 + 1], s.p[i * 9 + k * 3 + 2]];
      q[k * 3] = (dot(c.right, x, y, z) - c.x0) / c.size;
      q[k * 3 + 1] = (dot(c.up, x, y, z) - c.y0) / c.size;
      q[k * 3 + 2] = dot(c.toward, x, y, z);
    }
    const area = (q[3] - q[0]) * (q[7] - q[1]) - (q[4] - q[1]) * (q[6] - q[0]);
    if (Math.abs(area) < 1e-9) continue;
    const left = Math.max(0, Math.floor(Math.min(q[0], q[3], q[6]))),
      right = Math.min(c.w - 1, Math.ceil(Math.max(q[0], q[3], q[6]))),
      low = Math.max(0, Math.floor(Math.min(q[1], q[4], q[7]))),
      high = Math.min(c.h - 1, Math.ceil(Math.max(q[1], q[4], q[7])));
    for (let y = low; y <= high; y++)
      for (let x = left; x <= right; x++) {
        const px = x + 0.5,
          py = y + 0.5,
          a = ((q[3] - px) * (q[7] - py) - (q[4] - py) * (q[6] - px)) / area,
          b = ((q[6] - px) * (q[1] - py) - (q[7] - py) * (q[0] - px)) / area,
          g = 1 - a - b;
        if (a >= 0 && b >= 0 && g >= 0) put(i, y * c.w + x, a * q[2] + b * q[5] + g * q[8]);
      }
  }
}
/** `front` keeps the faces that look at the eye, or only those that turn their back to it. */
export function seen(s: Solid, c: Camera, front?: boolean): Seen {
  const face = new Int32Array(c.w * c.h).fill(-1),
    depth = new Float32Array(c.w * c.h).fill(-Infinity),
    facing = (i: number): number => dot(c.toward, s.normal[i * 3], s.normal[i * 3 + 1], s.normal[i * 3 + 2]);
  each(
    s,
    c,
    (i, cell, d) => {
      if (d > depth[cell]) {
        depth[cell] = d;
        face[cell] = i;
      }
    },
    front === undefined ? undefined : i => (front ? facing(i) > 0 : facing(i) < 0),
  );
  return { w: c.w, h: c.h, face, depth };
}

const CRC = new Int32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]),
    out = Buffer.alloc(body.length + 8);
  let crc = -1;
  for (const byte of body) crc = CRC[(crc ^ byte) & 255] ^ (crc >>> 8);
  out.writeUInt32BE(data.length);
  body.copy(out, 4);
  out.writeInt32BE(~crc, body.length + 4);
  return out;
}
export function png(w: number, h: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h),
    head = Buffer.alloc(13);
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
