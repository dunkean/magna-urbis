import { strFromU8 } from 'fflate';
import { expect, it } from 'vitest';
import { A4, battlePdf } from '../../src/v2/battlemap/paper';

it('cuts a battlemap into sheets of an inch a square', () => {
  const { pdf, sheets } = battlePdf(new Uint8Array([255, 216, 255, 217]), [3000, 2000], [30, 20], A4),
    text = strFromU8(pdf, true);
  expect(sheets).toEqual([3, 3]);
  expect(text.match(/\/Type \/Page /g)).toHaveLength(9);
  // The table of an exact PDF names the byte where each object starts.
  const start = Number(/startxref\n(\d+)/.exec(text)![1]);
  expect(text.slice(start, start + 4)).toBe('xref');
  text
    .slice(start)
    .match(/\d{10} 00000 n/g)!
    .forEach((entry, i) => expect(text.slice(Number(entry.slice(0, 10))).startsWith(`${i + 1} 0 obj`)).toBe(true));
  // The last sheet holds what is left: 10 × 6 squares.
  expect(text).toContain('720 432 re W n');
});
it('turns the sheets when fewer are enough', () => expect(battlePdf(new Uint8Array(4), [700, 1000], [7, 10], A4).sheets).toEqual([1, 1]));
