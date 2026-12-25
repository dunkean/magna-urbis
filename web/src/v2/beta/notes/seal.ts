/** The seals of the notes, drawn once for the page (SVG) and for the exported pictures (canvas). */
import { isSealed } from '../../gameNotes';
import type { MapPin } from '../../contracts';

/** Red wax: a secret inside. Ink: open to all. Dashed: the whole note is kept out of what you share. */
export interface Seal {
  wax: boolean;
  hidden: boolean;
}
export const sealOf = (pin: MapPin): Seal => ({ wax: isSealed(pin), hidden: !!pin.hidden });

/** Pressed wax: a round that ran a little, in a box of 40 units centred on 0. */
export const WAX = `M${Array.from({ length: 60 }, (_, i) => {
  const a = (i * Math.PI) / 30,
    r = 16.2 + 1.3 * Math.sin(3 * a + 1) + 0.9 * Math.sin(5 * a + 2.4) + 0.5 * Math.sin(9 * a);
  return `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
}).join('L')}Z`;
const CRACK = 'M-3-18L2-9L-4-2L3 5L-2 11L2 18';

export function sealSvg({ wax, hidden }: Seal, mark: string, broken = false): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '-20 -20 40 40');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `bt-n-seal${wax ? ' is-wax' : ''}${hidden ? ' is-hidden' : ''}${broken ? ' is-broken' : ''}`);
  svg.innerHTML = `${wax || broken ? `<path class="body" d="${WAX}"/><path class="gleam" d="M-12-5a13 13 0 0 1 9-8"/><circle class="press" r="11.5"/>` : '<circle class="body" r="14"/>'}${hidden ? '<circle class="veil" r="18.500"/>' : ''}${broken ? `<path class="crack" d="${CRACK}"/>` : '<text y="4.700" text-anchor="middle"></text>'}`;
  const number = svg.querySelector('text');
  if (number) number.textContent = mark;
  return svg;
}

/** The same seal on a picture, `size` pixels across, with its title beside it. */
export function paintSeal(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, { wax, hidden }: Seal, mark: string, title = ''): void {
  const k = size / 40;
  ctx.save();
  ctx.setTransform(k, 0, 0, k, x, y);
  const body = wax ? new Path2D(WAX) : new Path2D();
  if (!wax) body.arc(0, 0, 14, 0, 2 * Math.PI);
  ctx.fillStyle = wax ? '#a3322f' : '#fbf8f0';
  ctx.strokeStyle = wax ? '#6d1d1b' : '#2a2622';
  ctx.lineWidth = wax ? 1.2 : 2;
  ctx.fill(body);
  ctx.stroke(body);
  if (hidden) {
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(0, 0, 18.5, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.fillStyle = wax ? '#fdeee6' : '#2a2622';
  ctx.font = '700 14px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(mark, 0, 4.8);
  if (title) {
    ctx.textAlign = 'start';
    ctx.font = '20px Georgia, serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#fbf8f0';
    ctx.strokeText(title, 24, 6.5);
    ctx.fillStyle = '#2a2622';
    ctx.fillText(title, 24, 6.5);
  }
  ctx.restore();
}
