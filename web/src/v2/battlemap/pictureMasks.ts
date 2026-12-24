/**
 * What the picture itself says of the scene. A generated image drifts by a few pixels from the plan and invents details, so
 * the map tells where to look and the image's own colours give the exact edge: water, leaves, and chimneys. Pure.
 */
import { BANK_REACH, eachInside, sampleField, type SceneFields } from './fields';
import { ringArea, type Domain, type Frame, type Ring, type SceneBuilding } from './scene';

export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Share of red and green in a colour: the hue whatever the light. The offset calms the dark pixels. */
const chroma = (data: Uint8ClampedArray, i: number): [number, number] => {
  const sum = data[i] + data[i + 1] + data[i + 2] + 24;
  return [(data[i] + 8) / sum, (data[i + 1] + 8) / sum];
};
const median = (values: number[]): number => values.sort((a, b) => a - b)[values.length >> 1];

/** Summed area table, for boxes of any size at a constant cost. */
class Sums {
  private readonly table: Float64Array;
  constructor(
    readonly w: number,
    readonly h: number,
    value: (i: number) => number,
  ) {
    this.table = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        row += value(y * w + x);
        this.table[(y + 1) * (w + 1) + x + 1] = this.table[y * (w + 1) + x + 1] + row;
      }
    }
  }
  mean(x: number, y: number, r: number): number {
    const x0 = Math.max(0, x - r),
      y0 = Math.max(0, y - r),
      x1 = Math.min(this.w, x + r + 1),
      y1 = Math.min(this.h, y + r + 1),
      t = this.table,
      w = this.w + 1;
    return (t[y1 * w + x1] - t[y0 * w + x1] - t[y1 * w + x0] + t[y0 * w + x0]) / ((x1 - x0) * (y1 - y0));
  }
}

/** How far (m) the picture's banks and crowns may lie from the plan's. */
const DRIFT = 2.6;
/** Chroma distances: the same matter below, another one above. */
const WATER_LIKE = [0.07, 0.17] as const,
  LEAF_LIKE = [0.15, 0.27] as const,
  CROP_LIKE = [0.045, 0.1] as const;
/** Red over green beyond which a plot is bare earth: nothing on it to move. */
const BARE = 1.3;

/** RGB per pixel: water, leaves, crops (0..255), each located by the map and outlined by the picture. */
export function pictureMasks(pixels: Pixels, frame: Frame, fields: SceneFields, crops: readonly Domain[] = []): Uint8Array<ArrayBuffer> {
  const { width: w, height: h, data } = pixels,
    size = w * h,
    out = new Uint8Array(size * 3),
    bank = new Float32Array(size),
    crown = new Float32Array(size);
  const samples = { water: [[], []] as [number[], number[]], shore: [[], []] as [number[], number[]], leaf: [[], []] as [number[], number[]] };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        mx = frame.x0 + ((x + 0.5) / w) * frame.width,
        my = frame.y0 + ((y + 0.5) / h) * frame.height;
      bank[i] = sampleField(fields.grid, fields.bank, mx, my);
      crown[i] = sampleField(fields.grid, fields.ground, mx, my, 4, 3) / 127;
      const kind = crown[i] > 0.6 ? samples.leaf : crown[i] <= 0.02 && bank[i] < -0.4 ? samples.water : bank[i] > DRIFT && bank[i] < 0.9 * BANK_REACH && crown[i] <= 0.02 ? samples.shore : undefined;
      if (!kind || (kind !== samples.water && (x + y) % 5)) continue;
      const [r, g] = chroma(data, 4 * i);
      kind[0].push(r);
      kind[1].push(g);
    }
  const centre = ([r, g]: [number[], number[]]): [number, number] | undefined => (r.length > 40 ? [median(r), median(g)] : undefined);
  const water = centre(samples.water),
    shore = centre(samples.shore),
    leaf = centre(samples.leaf);
  // Water of the colour of its banks (an engraving, a paper map) cannot be told by colour: the plan's own banks then.
  const coloured = !!water && (!shore || Math.hypot(water[0] - shore[0], water[1] - shore[1]) > 0.08);
  const like =
    (to: [number, number], range: readonly [number, number]) =>
    (i: number): number => {
      const [r, g] = chroma(data, 4 * i);
      return 1 - smooth(range[0], range[1], Math.hypot(r - to[0], g - to[1]));
    };
  const pxPerMetre = w / frame.width;
  if (fields.hasWater) {
    const near = (i: number): number => (bank[i] < DRIFT ? 1 : 0);
    const likeness = coloured ? like(water!, WATER_LIKE) : undefined,
      sums = likeness && new Sums(w, h, i => (near(i) ? likeness(i) : 0)),
      r = Math.max(1, Math.round(0.2 * pxPerMetre));
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!near(i)) continue;
        // The local mean fills the pebbles and highlights of the water and drops lone blue pixels ashore.
        const value = sums ? smooth(0.45, 0.8, sums.mean(x, y, r)) * smooth(DRIFT, DRIFT - 1, bank[i]) : smooth(0.3, -0.5, bank[i]) * (1 - smooth(0, 0.15, crown[i]));
        out[3 * i] = Math.round(255 * value);
      }
  }
  if (leaf) {
    const sums = new Sums(w, h, like(leaf, LEAF_LIKE)),
      r = Math.max(1, Math.round(0.45 * pxPerMetre));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (crown[y * w + x] > 0) out[3 * (y * w + x) + 1] = Math.round(255 * smooth(0.45, 0.85, sums.mean(x, y, r)));
  }
  // Each plot by its own colour: the ruts, bushes and tracks the picture adds to it stay still.
  const grid = { frame, w, h, scale: pxPerMetre };
  for (const plot of crops) {
    const red: number[] = [],
      green: number[] = [];
    eachInside(grid, plot, i => {
      const [r, g] = chroma(data, 4 * i);
      red.push(r);
      green.push(g);
    });
    const crop = centre([red, green]);
    if (!crop || crop[0] / crop[1] > BARE) continue;
    const likeness = like(crop, CROP_LIKE);
    eachInside(grid, plot, i => (out[3 * i + 2] = Math.round(255 * likeness(i) * (1 - smooth(0, 0.1, crown[i])))));
  }
  return out;
}

const inRing = (ring: Ring, x: number, y: number): boolean => {
  let hit = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) if (ring[i + 1] > y !== ring[j + 1] > y && x < ((ring[j] - ring[i]) * (y - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) hit = !hit;
  return hit;
};
/** Half side of a chimney's top and of the roof around it (m), and the least contrast of the first on the second. */
const CHIMNEY = 0.8,
  AROUND = 2.4,
  CONTRAST = 34;

/** The dark mouth of a chimney seen from above, pale stone on every side, when the picture draws one; else the stack itself. */
function flue(pale: Sums, at: [number, number], frame: Frame, scale: number): [number, number] {
  const cx = Math.round((at[0] - frame.x0) * scale - 0.5),
    cy = Math.round((at[1] - frame.y0) * scale - 0.5),
    reach = Math.round(1.3 * scale),
    dot = Math.max(1, Math.round(0.12 * scale));
  let best = 22,
    found = at;
  for (let y = cy - reach; y <= cy + reach; y++)
    for (let x = cx - reach; x <= cx + reach; x++) {
      const hole = pale.mean(x, y, dot);
      for (const radius of [0.5, 0.75, 1]) {
        let rim = Infinity;
        for (let k = 0; k < 8; k++) rim = Math.min(rim, pale.mean(Math.round(x + Math.cos((k * Math.PI) / 4) * radius * scale), Math.round(y + Math.sin((k * Math.PI) / 4) * radius * scale), dot));
        if (rim - hole > best) {
          best = rim - hole;
          found = [frame.x0 + (x + 0.5) / scale, frame.y0 + (y + 0.5) / scale];
        }
      }
    }
  return found;
}

/** The chimneys the picture shows: the palest small block standing out of each mapped roof. A picture that draws none (a plain
 * capture) takes the plan's plausible ones. */
export function pictureChimneys(pixels: Pixels, frame: Frame, buildings: readonly SceneBuilding[]): [number, number][] {
  const { width: w, height: h, data } = pixels,
    scale = w / frame.width,
    pale = new Sums(w, h, i => Math.min(data[4 * i], data[4 * i + 1], data[4 * i + 2])),
    small = Math.max(1, Math.round(CHIMNEY * scale)),
    large = Math.round(AROUND * scale),
    step = Math.max(1, Math.round(0.25 * scale)),
    seen: [number, number][] = [];
  for (const { rings } of buildings) {
    const ring = rings[0];
    if (ringArea(ring) < 30) continue;
    const px = ring.map((v, i) => (i & 1 ? (v - frame.y0) * scale : (v - frame.x0) * scale)),
      xs = px.filter((_, i) => !(i & 1)),
      ys = px.filter((_, i) => i & 1);
    let best = CONTRAST,
      at: [number, number] | undefined;
    for (let y = Math.max(small, Math.floor(Math.min(...ys))); y < Math.min(h - small, Math.max(...ys)); y += step)
      for (let x = Math.max(small, Math.floor(Math.min(...xs))); x < Math.min(w - small, Math.max(...xs)); x += step) {
        // The whole block stands on the roof: the pale streets and copings along the walls are no chimney.
        const e = 1.6 * scale;
        if (!inRing(px, x - e, y) || !inRing(px, x + e, y) || !inRing(px, x, y - e) || !inRing(px, x, y + e)) continue;
        const contrast = pale.mean(x, y, small) - pale.mean(x, y, large);
        if (contrast > best) {
          best = contrast;
          at = [frame.x0 + (x + 0.5) / scale, frame.y0 + (y + 0.5) / scale];
        }
      }
    if (at) seen.push(flue(pale, at, frame, scale));
  }
  if (seen.length) return seen;
  return buildings.flatMap(b => (b.chimney && b.chimney[0] > frame.x0 && b.chimney[0] < frame.x0 + frame.width && b.chimney[1] > frame.y0 && b.chimney[1] < frame.y0 + frame.height ? [b.chimney] : []));
}
