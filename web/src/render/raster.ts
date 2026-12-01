import { terrainLights, type TerrainLighting } from './terrainLighting';
import { waterSampler } from './waterStyle';
import { Zlib, zlibSync } from 'fflate';
import type { World } from '../gen/types';
import { Palette, hexToRgb } from './styles';

// ---------- PNG encoder ----------
let crcTable: Uint32Array | null = null;
function crc32(buf: Uint8Array, start: number, end: number): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = crcTable[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
  return out;
}

/** Encode 8-bit RGB (channels=3) or RGBA (channels=4) pixels as PNG. */
export function encodePng(pixels: Uint8Array | Uint8ClampedArray, w: number, h: number, channels: 3 | 4 = 3, compression: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 = 6): Uint8Array {
  const stride = w * channels;
  const raw = new Uint8Array((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const ro = y * (stride + 1);
    raw[ro] = 1; // Sub filter
    const po = y * stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? pixels[po + x - channels] : 0;
      raw[ro + 1 + x] = (pixels[po + x] - left) & 255;
    }
  }
  const idat = zlibSync(raw, { level: compression });
  const parts = [...pngHeader(w, h, channels), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function pngHeader(w: number, h: number, channels: 3 | 4): Uint8Array<ArrayBuffer>[] {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr[8] = 8;
  ihdr[9] = channels === 3 ? 2 : 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', ihdr)];
}

/** Incremental PNG encoder used when the output bitmap exceeds the render target. */
export function pngRows(width: number, height: number) {
  const parts: BlobPart[] = pngHeader(width, height, 4);
  const stream = new Zlib({ level: 3 }, bytes => {
    if (bytes.length) parts.push(chunk('IDAT', bytes));
  });
  const scanline = new Uint8Array(width * 4 + 1);
  scanline[0] = 1;
  return {
    row(rgba: Uint8Array): void {
      for (let x = 0; x < rgba.length; x++) scanline[x + 1] = rgba[x] - (x < 4 ? 0 : rgba[x - 4]);
      stream.push(scanline);
    },
    finish(): Blob {
      stream.push(new Uint8Array(0), true);
      parts.push(chunk('IEND', new Uint8Array(0)));
      return new Blob(parts, { type: 'image/png' });
    },
  };
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(b: Uint8Array): string {
  // Native encoding avoids constructing four tiny strings for every 3 bytes.
  // Keep the portable path for runtimes without either browser primitive.
  const native = b as Uint8Array & { toBase64?: () => string };
  if (native.toBase64) return native.toBase64();
  if (typeof btoa === 'function') {
    const chunks: string[] = [];
    for (let i = 0; i < b.length; i += 32768) chunks.push(String.fromCharCode(...b.subarray(i, i + 32768)));
    return btoa(chunks.join(''));
  }
  const parts: string[] = [];
  const n = b.length;
  let s = '';
  for (let i = 0; i < n; i += 3) {
    const a = b[i],
      c = i + 1 < n ? b[i + 1] : 0,
      d = i + 2 < n ? b[i + 2] : 0;
    s += B64[a >> 2] + B64[((a & 3) << 4) | (c >> 4)] + (i + 1 < n ? B64[((c & 15) << 2) | (d >> 6)] : '=') + (i + 2 < n ? B64[d & 63] : '=');
    if (s.length > 8192) {
      parts.push(s);
      s = '';
    }
  }
  parts.push(s);
  return parts.join('');
}
export const pngDataUrl = (png: Uint8Array): string => 'data:image/png;base64,' + toBase64(png);

// ---------- Terrain raster ----------
function hash2(x: number, y: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export interface RasterResult {
  png: Uint8Array;
  w: number;
  h: number;
  /** Raw 8-bit RGB pixels (w*h*3), used by the canvas renderer. */ rgb?: Uint8Array;
}
export interface TerrainPixels {
  w: number;
  h: number;
  rgb: Uint8Array;
}
export interface TerrainRasterOptions {
  smooth?: boolean;
  pixels?: number;
  /** Already sampled continuous surface and unit normals, aligned to output pixels. */
  surface?: Float32Array;
  normals?: { x: Float32Array; y: Float32Array; z: Float32Array };
  heightRange?: { min: number; max: number };
  exaggeration?: number;
  lighting?: TerrainLighting;
  /** Signed distance to the coast in metres, aligned to the sampled surface. */
  sea?: { distance: Float32Array; bandWidth: number };
  /** Keep paper grain anchored in world coordinates across camera regions. */
  grainCoordinates?: { x: number; y: number; cell: number };
  /** Ground colour under woodland, sampled in map metres. */
  canopy?: { color: string; coverageAt: (x: number, y: number) => number };
}

/** Sample a positive, C2 cubic B-spline surface at output pixel centers.
 * Separable sampling precomputes weights once per axis; no RGB blur or overshoot.
 * This opt-in display surface leaves the generator's height samples untouched.
 */
export function resampleTerrainSurface(height: { w: number; data: Float32Array }, pixels: number): Float32Array {
  const n = height.w,
    size = Math.max(2, Math.min(1024, Math.round(pixels)));
  const indices = new Int32Array(size * 4),
    weights = new Float64Array(size * 4);
  for (let x = 0; x < size; x++) {
    const coordinate = ((x + 0.5) * n) / size - 0.5;
    const base = Math.floor(coordinate),
      t = coordinate - base,
      u = 1 - t;
    const offset = x * 4;
    weights[offset] = (u * u * u) / 6;
    weights[offset + 1] = (3 * t * t * t - 6 * t * t + 4) / 6;
    weights[offset + 2] = (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6;
    weights[offset + 3] = (t * t * t) / 6;
    for (let k = 0; k < 4; k++) indices[offset + k] = Math.max(0, Math.min(n - 1, base + k - 1));
  }
  const rows = new Float64Array(n * size);
  for (let y = 0; y < n; y++) {
    const source = y * n,
      target = y * size;
    for (let x = 0; x < size; x++) {
      const i = x * 4;
      rows[target + x] = height.data[source + indices[i]] * weights[i] + height.data[source + indices[i + 1]] * weights[i + 1] + height.data[source + indices[i + 2]] * weights[i + 2] + height.data[source + indices[i + 3]] * weights[i + 3];
    }
  }
  const output = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const i = y * 4,
      target = y * size;
    const a = indices[i] * size,
      b = indices[i + 1] * size,
      c = indices[i + 2] * size,
      d = indices[i + 3] * size;
    for (let x = 0; x < size; x++) {
      output[target + x] = rows[a + x] * weights[i] + rows[b + x] * weights[i + 1] + rows[c + x] * weights[i + 2] + rows[d + x] * weights[i + 3];
    }
  }
  return output;
}

/** Hillshaded, hypsometric-tinted land image covering the whole map. */
export function renderTerrainPixels(world: World, pal: Palette, options: TerrainRasterOptions = {}): TerrainPixels {
  const hg = world.terrain.height;
  const n = hg.w;
  const up = pal.hatch > 0 ? Math.min(4, 1700 / n) : n >= 400 ? 1.5 : 2;
  const defaultWidth = Math.round(n * up);
  const W = options.pixels === undefined ? (options.smooth ? Math.min(1024, defaultWidth) : defaultWidth) : Math.max(2, Math.min(1024, Math.round(options.pixels)));
  const H = W;
  const hs = options.surface ?? (options.smooth ? resampleTerrainSurface(hg, W) : new Float32Array(W * H));
  const wt = world.terrain;
  let landMax = 1;
  if (!options.heightRange) {
    const vals: number[] = [];
    for (let i = 0; i < hg.data.length; i += 7) if (wt.water[i] !== 1) vals.push(hg.data[i]);
    vals.sort((a, b) => a - b);
    landMax = vals.length ? Math.max(1, vals[Math.floor(vals.length * 0.99)]) : 1;
  }
  const sampleUp = options.pixels === undefined ? up : W / n;
  if (!options.smooth && !options.surface)
    for (let y = 0; y < H; y++) {
      const fy = Math.min(n - 1.0001, Math.max(0, (y + 0.5) / sampleUp - 0.5));
      const y0 = Math.floor(fy),
        ty = fy - y0;
      for (let x = 0; x < W; x++) {
        const fx = Math.min(n - 1.0001, Math.max(0, (x + 0.5) / sampleUp - 0.5));
        const x0 = Math.floor(fx),
          tx = fx - x0;
        const a = hg.data[y0 * n + x0],
          b = hg.data[y0 * n + x0 + 1],
          c = hg.data[(y0 + 1) * n + x0],
          d = hg.data[(y0 + 1) * n + x0 + 1];
        hs[y * W + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
      }
    }
  const pxM = world.mapSize / W;
  const slopes: number[] = [];
  if (options.exaggeration === undefined)
    for (let y = 1; y < H - 1; y += 3)
      for (let x = 1; x < W - 1; x += 3) {
        if (hs[y * W + x] <= 0) continue;
        const gx = (hs[y * W + x + 1] - hs[y * W + x - 1]) / (2 * pxM),
          gy = (hs[(y + 1) * W + x] - hs[(y - 1) * W + x]) / (2 * pxM);
        slopes.push(Math.hypot(gx, gy));
      }
  slopes.sort((a, b) => a - b);
  const p90 = slopes[Math.floor(slopes.length * 0.9)] || 0.01;
  const exag = options.lighting?.exaggeration ?? options.exaggeration ?? Math.max(1.2, Math.min(6, 0.3 / p90));

  const stops = pal.hypso.map(([t, hex]) => ({ t, c: hexToRgb(hex) }));
  const colorAt = (t: number): [number, number, number] => {
    if (t <= stops[0].t) return stops[0].c;
    for (let i = 1; i < stops.length; i++) {
      if (t <= stops[i].t) {
        const a = stops[i - 1],
          b = stops[i];
        const u = (t - a.t) / (b.t - a.t);
        return [a.c[0] + (b.c[0] - a.c[0]) * u, a.c[1] + (b.c[1] - a.c[1]) * u, a.c[2] + (b.c[2] - a.c[2]) * u];
      }
    }
    return stops[stops.length - 1].c;
  };
  const paper = hexToRgb(pal.paper);
  const sea = options.sea;
  const seaColor = sea && waterSampler(pal.water);
  const inkRgb = hexToRgb(pal.ink);
  const canopyColor = options.canopy && hexToRgb(options.canopy.color);
  const HP = 6; // hatch period in raster px
  const out = new Uint8Array(W * H * 3);
  const lights = options.lighting ? terrainLights(options.lighting) : undefined;
  const [lx, ly, lz] = lights?.primary ?? [-0.5, -0.5, 0.7071];
  const [l2x, l2y, l2z] = lights?.secondary ?? [0.2, -0.75, 0.63];
  const flat = lights?.flat ?? 0.7071;
  const shade = pal.shade * (options.lighting ? (options.lighting.enabled ? options.lighting.strength : 0) : 1);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const hv = hs[i];
      const o = i * 3;
      if (hv <= 0 && !seaColor) {
        out[o] = paper[0];
        out[o + 1] = paper[1];
        out[o + 2] = paper[2];
        continue;
      }
      const xl = x > 0 ? x - 1 : x,
        xr = x < W - 1 ? x + 1 : x,
        yu = y > 0 ? y - 1 : y,
        yd = y < H - 1 ? y + 1 : y;
      const normals = options.normals;
      const gx = normals ? (-normals.x[i] / Math.max(1e-8, normals.z[i])) * exag : ((hs[y * W + xr] - hs[y * W + xl]) / ((xr - xl) * pxM)) * exag;
      const gy = normals ? (-normals.y[i] / Math.max(1e-8, normals.z[i])) * exag : ((hs[yd * W + x] - hs[yu * W + x]) / ((yd - yu) * pxM)) * exag;
      const inv = 1 / Math.sqrt(gx * gx + gy * gy + 1);
      const nx = -gx * inv,
        ny = -gy * inv,
        nz = inv;
      const s1 = nx * lx + ny * ly + nz * lz;
      const s2 = nx * l2x + ny * l2y + nz * l2z;
      const sh = 0.75 * s1 + 0.25 * s2;
      const dd = sh - flat;
      let f = 1 + shade * (dd > 0 ? 1.0 : 0.8) * dd * 1.15;
      f = f < 0.58 ? 0.58 : f > 1.25 ? 1.25 : f;
      if (hv <= 0 && seaColor) {
        const c = seaColor(Math.max(0, sea.distance[i]) / Math.max(1e-6, sea.bandWidth));
        for (let channel = 0; channel < 3; channel++) out[o + channel] = Math.round(c[channel]);
        continue;
      }
      const t = options.heightRange ? Math.max(0, Math.min(1, (hv - options.heightRange.min) / Math.max(1, options.heightRange.max - options.heightRange.min))) : Math.min(1, hv / landMax);
      const c = colorAt(Math.pow(t, 0.85));
      const cover = options.canopy ? options.canopy.coverageAt((x + 0.5) * pxM, (y + 0.5) * pxM) * 0.85 : 0;
      const grain = options.grainCoordinates;
      const grainX = grain ? Math.floor((grain.x + (x + 0.5) * pxM) / grain.cell) : x;
      const grainY = grain ? Math.floor((grain.y + (y + 0.5) * pxM) / grain.cell) : y;
      const g = pal.grain ? 1 + (hash2(grainX, grainY) - 0.5) * 2 * pal.grain : 1;
      let k = f * g;
      let a = 0;
      if (pal.hatch > 0) {
        // engraved look: the flat tone barely follows the light, the shadow side is hatched (cross-hatched when deep)
        k = 1 + (f - 1) * 0.3;
        const dn = Math.max(0, 1 - f) / 0.2;
        if (dn > 0.22) {
          const th = 0.8 + Math.min(1, dn) * 1.9;
          if ((x + y) % HP < th) a = Math.min(1, (dn - 0.22) * 2.2);
          if (dn > 0.8 && (((x - y) % HP) + HP) % HP < th * 0.8) a = Math.max(a, Math.min(1, (dn - 0.8) * 3));
        }
        a *= pal.hatch * 0.85;
        k *= g;
      }
      for (let channel = 0; channel < 3; channel++) {
        const tint = cover && canopyColor ? c[channel] + (canopyColor[channel] - c[channel]) * cover : c[channel];
        out[o + channel] = Math.max(0, Math.min(255, tint * k * (1 - a) + inkRgb[channel] * a));
      }
    }
  }
  return { w: W, h: H, rgb: out };
}

/** Export encoding is deliberately separate from the interactive pixel path. */
export function renderTerrainRaster(world: World, pal: Palette): RasterResult {
  const pixels = renderTerrainPixels(world, pal);
  return { ...pixels, png: encodePng(pixels.rgb, pixels.w, pixels.h, 3) };
}
