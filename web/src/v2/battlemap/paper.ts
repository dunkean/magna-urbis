/**
 * A battlemap on paper: an inch a square, cut into sheets that a home printer takes and that are laid edge to edge. A PDF
 * holding the picture once, each page showing its part of it with marks to cut along.
 */
import { strToU8 } from 'fflate';

export interface Paper {
  /** Lying down, in points (72 an inch). */
  width: number;
  height: number;
}
export const A4: Paper = { width: 841.89, height: 595.28 };
export const LETTER: Paper = { width: 792, height: 612 };
/** Squares of an inch on a sheet: both papers keep more than a printer's margins around them. */
export const SHEET_SQUARES = [10, 7] as const;
const INCH = 72;

/** `jpeg`: `pixels` wide and high, covering `squares` across and down. Sheets are named A1, A2… by row then column. */
export function battlePdf(jpeg: Uint8Array, pixels: readonly [number, number], squares: readonly [number, number], paper: Paper): { pdf: Uint8Array<ArrayBuffer>; sheets: readonly [number, number] } {
  const upright = Math.ceil(squares[0] / SHEET_SQUARES[1]) * Math.ceil(squares[1] / SHEET_SQUARES[0]) < Math.ceil(squares[0] / SHEET_SQUARES[0]) * Math.ceil(squares[1] / SHEET_SQUARES[1]),
    [across, down] = upright ? [SHEET_SQUARES[1], SHEET_SQUARES[0]] : SHEET_SQUARES,
    [width, height] = upright ? [paper.height, paper.width] : [paper.width, paper.height],
    columns = Math.ceil(squares[0] / across - 1e-6),
    rows = Math.ceil(squares[1] / down - 1e-6),
    count = columns * rows;
  const chunks: Uint8Array[] = [],
    offsets: number[] = [];
  let size = 0;
  const write = (data: string | Uint8Array): void => {
    const bytes = typeof data === 'string' ? strToU8(data, true) : data;
    chunks.push(bytes);
    size += bytes.length;
  };
  const object = (body: string, stream?: string | Uint8Array): void => {
    offsets.push(size);
    write(`${offsets.length} 0 obj\n${body}\n`);
    if (stream !== undefined) (write('stream\n'), write(stream), write('\nendstream\n'));
    write('endobj\n');
  };
  const n = (value: number): string => String(Math.round(value * 1000) / 1000);
  write('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
  object('<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>');
  object(`<< /Type /Pages /Count ${count} /Kids [${Array.from({ length: count }, (_, i) => `${5 + 2 * i} 0 R`).join(' ')}] >>`);
  object(`<< /Type /XObject /Subtype /Image /Width ${pixels[0]} /Height ${pixels[1]} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg);
  object('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const w = Math.min(across, squares[0] - column * across) * INCH,
        h = Math.min(down, squares[1] - row * down) * INCH,
        x = (width - across * INCH) / 2,
        // Paper counts from its foot.
        top = height - (height - down * INCH) / 2,
        y = top - h;
      const marks = [x, x + w]
        .flatMap(at => [`${n(at)} ${n(top + 4)} m ${n(at)} ${n(top + 14)} l`, `${n(at)} ${n(y - 4)} m ${n(at)} ${n(y - 14)} l`])
        .concat([y, top].flatMap(at => [`${n(x - 14)} ${n(at)} m ${n(x - 4)} ${n(at)} l`, `${n(x + w + 4)} ${n(at)} m ${n(x + w + 14)} ${n(at)} l`]));
      const drawing = [
        `q ${n(x)} ${n(y)} ${n(w)} ${n(h)} re W n`,
        `${n(squares[0] * INCH)} 0 0 ${n(squares[1] * INCH)} ${n(x - column * across * INCH)} ${n(top + row * down * INCH - squares[1] * INCH)} cm /Map Do Q`,
        `0.5 w 0.35 G ${marks.join(' ')} S`,
        `BT /F 9 Tf 0.35 g ${n(x + 6)} ${n(y - 13)} Td (${String.fromCharCode(65 + (row % 26))}${column + 1}) Tj ET`,
      ].join('\n');
      object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(width)} ${n(height)}] /Resources << /XObject << /Map 3 0 R >> /Font << /F 4 0 R >> >> /Contents ${offsets.length + 2} 0 R >>`);
      object(`<< /Length ${drawing.length} >>`, drawing);
    }
  const start = size;
  write(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map(at => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  const pdf = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) (pdf.set(chunk, at), (at += chunk.length));
  return { pdf, sheets: [columns, rows] };
}
