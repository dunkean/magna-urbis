import { worldToScreen, type View } from '../render/view';
import type { FmgRoadInk } from './cityPreviewMap';
import './fmgMapFrame.css';

/** Screen-space frame and imported-road ink for a top-down FMG map. */
export function createFmgMapFrame(host: HTMLElement) {
  const edge = document.createElement('div');
  edge.className = 'fmg-map-edge';
  edge.hidden = true;
  edge.setAttribute('aria-hidden', 'true');
  host.append(edge);
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  svg.classList.add('fmg-road-ink');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const paths = (['road-casing', 'trail-casing', 'road-line', 'trail-line'] as const).map(style => {
    const path = document.createElementNS(namespace, 'path');
    path.classList.add('fmg-' + style);
    path.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(path);
    return path;
  });
  edge.append(svg);
  return {
    set(size: number, roads?: FmgRoadInk) {
      svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
      paths.forEach((path, i) => path.setAttribute('d', (i % 2 === 0 ? roads?.roads : roads?.trails) ?? ''));
    },
    draw(view: View, width: number, height: number, size: number) {
      const [left, top] = worldToScreen(view, width, height, 0, 0);
      edge.style.transform = `translate(${left}px, ${top}px)`;
      edge.style.width = edge.style.height = `${size * view.scale}px`;
      edge.hidden = false;
    },
    hide() {
      edge.hidden = true;
    },
  };
}
