/** What a map plate carries over the map: border, title, scale and north. The same strokes on the page and in the file. */
import { scaleBar, type Measure } from './model';

export type PartId = 'title' | 'scale' | 'north';
export interface Plate {
  title: string;
  measure: Measure;
  shown: Record<PartId | 'border', boolean>;
  /** Middle of each part, as fractions of the frame. */
  at: Record<PartId, [number, number]>;
  locale: string;
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const INK = '#3b2a1a',
  PAPER = '#fbf6e9',
  SERIF = "'Goudy Bookletter 1911', Georgia, serif",
  SANS = 'Cabin, sans-serif';

/** Draws the plate on a frame of `w` × `h` pixels showing `metres` across; returns where its parts are. */
export function paintPlate(ctx: CanvasRenderingContext2D, w: number, h: number, metres: number, plate: Plate): Partial<Record<PartId, Box>> {
  const u = Math.min(w, h) / 100,
    boxes: Partial<Record<PartId, Box>> = {},
    band = plate.shown.border ? 2.2 * u : 0,
    perPixel = metres / w;
  const place = (id: PartId, width: number, height: number): Box => {
    const edge = band + u,
      keep = (value: number, size: number, room: number): number => Math.max(edge, Math.min(room - edge - size, value - size / 2));
    return (boxes[id] = { x: keep(plate.at[id][0] * w, width, w), y: keep(plate.at[id][1] * h, height, h), w: width, h: height });
  };
  const paper = ({ x, y, w: width, h: height }: Box): void => {
    ctx.fillStyle = PAPER;
    ctx.fillRect(x, y, width, height);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.22 * u;
    ctx.strokeRect(x, y, width, height);
    ctx.lineWidth = 0.09 * u;
    ctx.strokeRect(x + 0.55 * u, y + 0.55 * u, width - 1.1 * u, height - 1.1 * u);
  };
  ctx.save();
  ctx.lineJoin = 'miter';

  if (plate.shown.border) {
    ctx.fillStyle = PAPER;
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.rect(band, band, w - 2 * band, h - 2 * band);
    ctx.fill('evenodd');
    // The rule of the edge counts the same distance as the scale.
    const { step } = scaleBar(metres / 4, plate.measure === 'miles' ? 'miles' : 'metric'),
      part = step / perPixel,
      from = 0.75 * u,
      thick = 0.8 * u;
    ctx.fillStyle = INK;
    for (let x = band, dark = true; x < w - band; x += part, dark = !dark) {
      const length = Math.min(part, w - band - x);
      if (dark) for (const y of [from, h - from - thick]) ctx.fillRect(x, y, length, thick);
    }
    for (let y = band, dark = true; y < h - band; y += part, dark = !dark) {
      const length = Math.min(part, h - band - y);
      if (dark) for (const x of [from, w - from - thick]) ctx.fillRect(x, y, thick, length);
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.12 * u;
    for (const inset of [from, from + thick]) ctx.strokeRect(inset, inset, w - 2 * inset, h - 2 * inset);
    ctx.lineWidth = 0.3 * u;
    ctx.strokeRect(band, band, w - 2 * band, h - 2 * band);
    ctx.strokeRect(0.15 * u, 0.15 * u, w - 0.3 * u, h - 0.3 * u);
  }

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  if (plate.shown.title && plate.title.trim()) {
    const text = plate.title.trim();
    let size = 5 * u;
    ctx.font = `${size}px ${SERIF}`;
    // A long title gets smaller before it gets out of the sheet.
    const fit = Math.min(1, (w * 0.86 - 2 * band - 5 * u) / ctx.measureText(text).width);
    size *= fit;
    ctx.font = `${size}px ${SERIF}`;
    const box = place('title', ctx.measureText(text).width + 5 * u, size + 3.4 * u);
    paper(box);
    ctx.fillStyle = INK;
    ctx.fillText(text, box.x + box.w / 2, box.y + box.h / 2 + size * 0.04);
  }

  if (plate.shown.scale) {
    const bars = (plate.measure === 'both' ? (['metric', 'miles'] as const) : [plate.measure]).map(measure => scaleBar(metres * 0.3, measure)),
      longest = Math.max(...bars.map(bar => (bar.step * bar.parts) / perPixel)),
      row = 4.1 * u,
      box = place('scale', longest + 9 * u, row * bars.length + 1.2 * u);
    paper(box);
    ctx.font = `600 ${1.75 * u}px ${SANS}`;
    bars.forEach((bar, index) => {
      const x = box.x + 3 * u,
        y = box.y + 3.2 * u + row * index,
        part = bar.step / perPixel;
      ctx.lineWidth = 0.14 * u;
      ctx.strokeStyle = ctx.fillStyle = INK;
      for (let n = 0; n < bar.parts; n++) {
        if (n % 2 === 0) ctx.fillRect(x + n * part, y, part, 0.8 * u);
        ctx.strokeRect(x + n * part, y, part, 0.8 * u);
      }
      const number = (n: number): string => (Math.round(bar.value * n * 1000) / 1000).toLocaleString(plate.locale);
      for (let n = 0; n < bar.parts; n++) if (part > ctx.measureText(number(bar.parts)).width * 1.25 || n === 0) ctx.fillText(number(n), x + n * part, y - 1.2 * u);
      ctx.textAlign = 'left';
      const last = number(bar.parts),
        end = x + bar.parts * part - ctx.measureText(last).width / 2;
      ctx.fillText(`${last} ${bar.unit}`, end, y - 1.2 * u);
      ctx.textAlign = 'center';
    });
  }

  if (plate.shown.north) {
    const size = 9 * u,
      box = place('north', size, size * 1.25),
      x = box.x + size / 2,
      y = box.y + size * 0.78,
      r = size / 2;
    const ray = (angle: number, length: number, breadth: number): void => {
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(0, -length);
        ctx.lineTo(side * breadth, -breadth);
        ctx.lineTo(0, 0);
        ctx.closePath();
        ctx.fillStyle = side < 0 ? INK : PAPER;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    };
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 0.9 * u;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.12 * u;
    for (const radius of [0.57, 0.67]) {
      ctx.beginPath();
      ctx.arc(x, y, r * radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let turn = 0; turn < 4; turn++) ray(Math.PI / 4 + (turn * Math.PI) / 2, r * 0.58, r * 0.13);
    for (let turn = 0; turn < 4; turn++) ray((turn * Math.PI) / 2, r * (turn ? 0.86 : 1), r * 0.17);
    ctx.font = `${3 * u}px ${SERIF}`;
    ctx.lineWidth = 0.8 * u;
    ctx.strokeStyle = PAPER;
    ctx.strokeText('N', x, y - r - 1.5 * u);
    ctx.fillStyle = INK;
    ctx.fillText('N', x, y - r - 1.5 * u);
  }
  ctx.restore();
  return boxes;
}
