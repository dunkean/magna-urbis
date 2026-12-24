import { RecPath2D } from '../gpu/path';
import { parseColor } from '../gpu/colors';
import { RecordingContext } from '../gpu/recorder';

type Context = CanvasRenderingContext2D;
type Paint = (ctx: Context, scale: number) => void;

export interface WaterInk {
  paint(ctx: Context, scale: number): void;
}

const numberPattern = /[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g;
const numbers = (value: string): number[] => [...value.matchAll(numberPattern)].map(match => Number(match[0]));

function arc(path: RecPath2D, x: number, y: number, rx: number, ry: number, degrees: number, large: number, sweep: number, endX: number, endY: number): void {
  if (x === endX && y === endY) return;
  if (!rx || !ry) {
    path.lineTo(endX, endY);
    return;
  }
  const angle = degrees * (Math.PI / 180),
    c = Math.cos(angle),
    s = Math.sin(angle);
  const dx = (x - endX) / 2,
    dy = (y - endY) / 2;
  const u = c * dx + s * dy,
    v = -s * dx + c * dy;
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  const stretch = Math.max(1, Math.hypot(u / rx, v / ry));
  rx *= stretch;
  ry *= stretch;
  const q = (u / rx) ** 2 + (v / ry) ** 2;
  const ratio = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 / q - 1));
  const cx = (ratio * rx * v) / ry,
    cy = (-ratio * ry * u) / rx;
  const start = Math.atan2((v - cy) / ry, (u - cx) / rx),
    end = Math.atan2((-v - cy) / ry, (-u - cx) / rx);
  path.ellipse(c * cx - s * cy + (x + endX) / 2, s * cx + c * cy + (y + endY) / 2, rx, ry, angle, start, end, !sweep);
}

const commands: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, Q: 4, C: 6, A: 7 };
function svgPath(data: string): RecPath2D {
  const values = data.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g) ?? [];
  const path = new RecPath2D();
  let x = 0,
    y = 0,
    sx = 0,
    sy = 0,
    command = '';
  for (let i = 0; i < values.length;) {
    if (/^[A-Za-z]$/.test(values[i])) command = values[i++];
    const upper = command.toUpperCase(),
      relative = command !== upper;
    if (upper === 'Z') {
      path.closePath();
      x = sx;
      y = sy;
      command = '';
      continue;
    }
    const size = commands[upper];
    if (!size) throw new Error(`Unsupported retained water path command: ${command}`);
    const args = values.slice(i, i + size).map(Number);
    if (args.length !== size || args.some(n => !Number.isFinite(n))) throw new Error('Invalid retained water path.');
    i += size;
    const ox = relative ? x : 0,
      oy = relative ? y : 0;
    const [a, b, c, d, e, f, g] = args;
    switch (upper) {
      case 'M':
        path.moveTo((x = sx = a + ox), (y = sy = b + oy));
        command = relative ? 'l' : 'L';
        break;
      case 'L':
        path.lineTo((x = a + ox), (y = b + oy));
        break;
      case 'H':
        path.lineTo((x = a + ox), y);
        break;
      case 'V':
        path.lineTo(x, (y = a + oy));
        break;
      case 'Q':
        path.quadraticCurveTo(a + ox, b + oy, (x = c + ox), (y = d + oy));
        break;
      case 'C':
        path.bezierCurveTo(a + ox, b + oy, c + ox, d + oy, (x = e + ox), (y = f + oy));
        break;
      case 'A':
        arc(path, x, y, a, b, c, d, e, f + ox, g + oy);
        x = f + ox;
        y = g + oy;
        break;
    }
  }
  return path;
}

type Style = { fill: string; stroke: string; alpha: number; fillAlpha: number; strokeAlpha: number; width: number; rule: CanvasFillRule; cap: CanvasLineCap; join: CanvasLineJoin; constantWidth: boolean };

function moon(rgb: readonly number[]): [number, number, number] {
  const lum = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  return [rgb[0] * 0.16 + 0.018 * (89.25 + lum), rgb[1] * 0.23 + 0.029 * (89.25 + lum), rgb[2] * 0.38 + 0.065 * (89.25 + lum)];
}

async function imageOf(url: string, night: boolean): Promise<CanvasImageSource> {
  const image = new Image();
  image.src = url;
  await image.decode();
  if (!night) return image;
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < data.data.length; i += 4) {
    const [r, g, b] = moon([data.data[i], data.data[i + 1], data.data[i + 2]]);
    data.data[i] = r;
    data.data[i + 1] = g;
    data.data[i + 2] = b;
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

/** Compiles the retained water shapes into replayable paths. Only existing diagnostic and lake colour grids use images. */
export async function compileWaterInk(body: string, night: boolean, retained: Map<string, RecPath2D>): Promise<WaterInk | undefined> {
  if (!body) return undefined;
  const document = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${body}</svg>`, 'image/svg+xml');
  if (document.documentElement.localName !== 'svg') throw new Error('Invalid retained water geometry.');
  const paths = new WeakMap<Element, { key: string; path: RecPath2D }>();
  const loadImages = new Map<string, Promise<CanvasImageSource>>();
  const attr = (node: Element, name: string, fallback = '') => node.getAttribute(name) ?? fallback;
  const num = (node: Element, name: string, fallback = 0) => Number(attr(node, name, String(fallback)));
  const keep = (key: string, make: () => RecPath2D): RecPath2D => {
    const path = retained.get(key);
    if (path) return path;
    const made = make();
    retained.set(key, made);
    return made;
  };
  const shape = (node: Element): { key: string; path: RecPath2D } => {
    const cached = paths.get(node);
    if (cached) return cached;
    const name = node.localName;
    const args = name === 'rect' ? [num(node, 'x'), num(node, 'y'), num(node, 'width'), num(node, 'height')] : [num(node, 'cx'), num(node, 'cy'), num(node, 'r')];
    const key = name === 'path' ? `path ${attr(node, 'd')}` : `${name} ${args.join(' ')}`;
    const path = keep(key, () => {
      if (name === 'path') return svgPath(attr(node, 'd'));
      const path = new RecPath2D();
      if (name === 'rect') path.rect(args[0], args[1], args[2], args[3]);
      if (name === 'circle') path.arc(args[0], args[1], args[2], 0, 2 * Math.PI);
      return path;
    });
    const entry = { key, path };
    paths.set(node, entry);
    return entry;
  };
  const maskPath = (node: Element, mask: boolean): RecPath2D => {
    const rect = mask ? [num(node, 'x'), num(node, 'y'), num(node, 'width'), num(node, 'height')] : [];
    const children = Array.from(node.children)
      .filter(child => !mask || attr(child, 'fill') === 'black')
      .map(shape);
    return keep(JSON.stringify([rect, children.map(child => child.key)]), () => {
      const path = new RecPath2D();
      if (mask) path.rect(rect[0], rect[1], rect[2], rect[3]);
      for (const child of children) path.addPath(child.path);
      return path;
    });
  };
  const colour = (value: string): string => {
    if (!night || value === 'none') return value;
    const parsed = parseColor(value);
    if (!parsed) return value;
    return `rgba(${moon(parsed.slice(0, 3).map(v => 255 * v)).join(',')},${parsed[3]})`;
  };
  const clipRef = (node: Element, name: string): Element | null => {
    const id = /^url\(#([^)]*)\)$/.exec(attr(node, name))?.[1];
    return id ? document.getElementById(id) : null;
  };
  // One width function per constant width, so the strokes of every river of a class stay one draw (recorder interleave).
  const constantWidths = new Map<number, () => number>();
  const constantWidth = (width: number): (() => number) => {
    let at = constantWidths.get(width);
    if (!at) constantWidths.set(width, (at = () => width));
    return at;
  };
  let sections: number[] | undefined;
  const inherited: Style = { fill: 'black', stroke: 'none', alpha: 1, fillAlpha: 1, strokeAlpha: 1, width: 1, rule: 'nonzero', cap: 'butt', join: 'miter', constantWidth: false };
  function compile(node: Element, parent: Style): Paint | undefined {
    const name = node.localName;
    if (!['svg', 'g', 'path', 'rect', 'circle', 'image'].includes(name)) return undefined;
    const style: Style = {
      fill: attr(node, 'fill', parent.fill),
      stroke: attr(node, 'stroke', parent.stroke),
      alpha: num(node, 'opacity', 1) * parent.alpha,
      fillAlpha: num(node, 'fill-opacity', parent.fillAlpha),
      strokeAlpha: num(node, 'stroke-opacity', parent.strokeAlpha),
      width: num(node, 'stroke-width', parent.width),
      rule: attr(node, 'fill-rule', parent.rule) as CanvasFillRule,
      cap: attr(node, 'stroke-linecap', parent.cap) as CanvasLineCap,
      join: attr(node, 'stroke-linejoin', parent.join) as CanvasLineJoin,
      constantWidth: attr(node, 'vector-effect') === 'non-scaling-stroke',
    };
    const children = Array.from(node.children).flatMap(child => compile(child, style) ?? []);
    const transform = (node as SVGGraphicsElement).transform?.baseVal.consolidate()?.matrix;
    const clip = clipRef(node, 'clip-path'),
      mask = clipRef(node, 'mask');
    const clipShape = clip && maskPath(clip, false),
      maskShape = mask && maskPath(mask, true);
    const fill = colour(style.fill),
      stroke = colour(style.stroke);
    const strokeFirst = attr(node, 'paint-order') === 'stroke';
    const [vx, vy, vw, vh] = numbers(attr(node, 'viewBox'));
    const x = num(node, 'x'),
      y = num(node, 'y'),
      w = num(node, 'width'),
      h = num(node, 'height');
    const path = ['path', 'rect', 'circle'].includes(name) ? shape(node).path : undefined;
    const source = name === 'image' ? attr(node, 'href', attr(node, 'xlink:href')) : '';
    let image: CanvasImageSource | undefined;
    if (/^data:image\/png;base64,/i.test(source)) {
      let loaded = loadImages.get(source);
      if (!loaded) loadImages.set(source, (loaded = imageOf(source, night)));
      void loaded.then(
        value => {
          image = value;
        },
        () => {},
      );
    }
    return (ctx, scale) => {
      if (sections && (path || name === 'image')) sections.push((ctx as unknown as RecordingContext).sectionStart());
      ctx.save();
      if (transform) ctx.transform(transform.a, transform.b, transform.c, transform.d, transform.e, transform.f);
      if (name === 'svg' && w > 0 && h > 0) {
        ctx.translate(x, y);
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();
        if (vw > 0 && vh > 0) {
          ctx.scale(w / vw, h / vh);
          ctx.translate(-vx, -vy);
        }
      }
      if (clip && clipShape) ctx.clip(clipShape, attr(clip.firstElementChild ?? clip, 'clip-rule') === 'evenodd' ? 'evenodd' : 'nonzero');
      if (maskShape) ctx.clip(maskShape, 'evenodd');
      const filled = (): void => {
        if (!path || fill === 'none') return;
        ctx.globalAlpha = style.alpha * style.fillAlpha;
        ctx.fillStyle = fill;
        ctx.fill(path, style.rule);
      };
      if (!strokeFirst) filled();
      if (path && stroke !== 'none' && style.width > 0) {
        ctx.globalAlpha = style.alpha * style.strokeAlpha;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = style.width / (style.constantWidth ? scale : 1);
        ctx.lineCap = style.cap;
        ctx.lineJoin = style.join;
        if (style.constantWidth && ctx instanceof RecordingContext) ctx.strokePaths([path], constantWidth(style.width));
        else ctx.stroke(path);
      }
      if (strokeFirst) filled();
      if (image) {
        ctx.globalAlpha = style.alpha;
        ctx.imageSmoothingEnabled = !attr(node, 'style').includes('pixelated');
        ctx.drawImage(image, x, y, w, h);
      }
      for (const paint of children) paint(ctx, scale);
      ctx.restore();
    };
  }
  const paint = compile(document.documentElement, inherited)!;
  await Promise.all(loadImages.values());
  return {
    paint(ctx, scale) {
      if (!(ctx instanceof RecordingContext)) return paint(ctx, scale);
      // Each shape records its own ops; regrouped by kind, the rivers of one ink become one fill and one stroke instead
      // of a pair of draws per river (and one erase op for the overlay's water cut).
      sections = [];
      try {
        paint(ctx, scale);
        ctx.interleave(sections);
      } finally {
        sections = undefined;
      }
    },
  };
}
