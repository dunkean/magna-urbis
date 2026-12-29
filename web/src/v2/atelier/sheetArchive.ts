import type { painter } from './sheetPreview';
import { sheetDesign } from './sheetPreview';
import { sheetSeeds } from './sheetReview';
import { cultures } from './catalogue';
export function installArchive(roles: string[], labels: Record<string, string>, paint: ReturnType<typeof painter>) {
  const strip = document.createElement('canvas'),
    frame = document.createElement('canvas');
  const width = 312,
    height = 192;
  strip.width = width * sheetSeeds.length;
  strip.height = height;
  const g = strip.getContext('2d')!;
  const scratch = document.querySelector<HTMLCanvasElement>('.scratch')!;
  scratch.style.width = width + 'px';
  scratch.style.height = height + 'px';
  Object.assign(window, {
    workshopSheets: {
      roles,
      labels,
      cultures,
      seeds: sheetSeeds,
      async row(c: string, role: string) {
        const errors: string[] = [];
        g.fillStyle = '#ded9c8';
        g.fillRect(0, 0, strip.width, height);
        let lot = '';
        for (const [i, seed] of sheetSeeds.entries()) {
          try {
            const d = await sheetDesign(role, c, 55, seed);
            lot = d.lot?.width + ' × ' + d.lot?.depth + ' m';
            paint(d, frame);
            g.drawImage(frame, i * width, 0, width, height);
          } catch (e) {
            errors.push(seed + ' ' + String(e));
            g.fillStyle = '#762d20';
            g.font = '17px sans-serif';
            g.fillText('Échec · ' + seed, i * width + 65, height / 2);
          }
          g.fillStyle = '#414035';
          g.fillRect(i * width, 0, 1, height);
        }
        return { image: strip.toDataURL('image/webp', 0.84), lot, errors };
      },
    },
  });
}
