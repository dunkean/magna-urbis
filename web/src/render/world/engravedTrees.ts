/** Upright version of paperScallops.glsl. Engraving and plain parchment share the six-metre grid,
 * but neither the point within a cell nor the survival, species and size draws. */
import { fieldHash, scallopNeedleRadius, scallopSpeciesSample } from '../ground/modules/paper/paper';
import type { TreeInputs } from '../terrain3dTrees';
import { smoothstep } from '../util';
import { crownJitter } from '../vegetation/drawnCrown';
import { family, gate, occupationAt } from '../vegetation/placement';

export const PAPER_SPACING = 6;
const PAPER = family('paper');

// Keep only the four samples of an octave at this point. No map-sized texture is needed by the tree layer.
function speciesAt(x: number, y: number, frequency: number): number {
  const u = (x * frequency) / 420,
    v = (y * frequency) / 420,
    i = Math.floor(u),
    j = Math.floor(v),
    a = smoothstep(0, 1, u - i),
    b = smoothstep(0, 1, v - j),
    offset = (9 + frequency * 13) * 74.7;
  const top = scallopSpeciesSample(i, j, offset) * (1 - a) + scallopSpeciesSample(i + 1, j, offset) * a,
    bottom = scallopSpeciesSample(i, j + 1, offset) * (1 - a) + scallopSpeciesSample(i + 1, j + 1, offset) * a;
  return top * (1 - b) + bottom * b;
}

export function engravedTree(inputs: TreeInputs, cx: number, cy: number, salt: number, rules: { density: number; conifer: number }) {
  const x = (cx + fieldHash(cx, cy, salt)) * PAPER_SPACING,
    y = (cy + fieldHash(cx, cy, salt + 7)) * PAPER_SPACING,
    o = occupationAt(inputs.occupation, x, y);
  if (o.woods <= 0) return;
  const size = fieldHash(cx, cy, salt + 23),
    scale = size > 0.94 ? 1.35 + (size - 0.94) * 4 : 0.72 + 0.55 * size * size,
    pick = fieldHash(cx, cy, salt + 29),
    depth = smoothstep(0, 7.5 * Math.max(o.cell, 0.01), o.woods);
  if (o.woods < 6.1 * scale || pick >= rules.density * (0.65 + 0.35 * depth)) return;
  // Neighbours compete across block boundaries, even if they fail their own occupation test.
  const priority = fieldHash(cx, cy, salt + 17);
  for (let j = cy - 1; j <= cy + 1; j++)
    for (let i = cx - 1; i <= cx + 1; i++) {
      if (fieldHash(i, j, salt + 17) >= priority) continue;
      const dx = x - (i + fieldHash(i, j, salt)) * PAPER_SPACING,
        dy = y - (j + fieldHash(i, j, salt + 7)) * PAPER_SPACING;
      if (dx * dx + dy * dy < 4.5 ** 2) return;
    }
  const ground = gate(inputs, PAPER, x, y, 6.1 * scale, fieldHash(cx, cy, salt + 1237), o);
  if (ground === undefined) return;
  const needle = rules.conifer > 0 && (pick * 53.3) % 1 < rules.conifer + (0.65 * speciesAt(x, y, 1) + 0.35 * speciesAt(x, y, 3.1) - 0.5) * 1.3,
    radius = scale * (needle ? scallopNeedleRadius(Math.floor(pick * 24)) : 6.1);
  // paperBrushHash on millimetres. Convert the four ink tones to the paper sprite's 0..255 tone byte.
  let brush = Math.imul(inputs.seed ^ Math.round(x * 1000), 0x85ebca6b);
  brush = Math.imul(brush ^ Math.round(y * 1000) ^ 83, 0xc2b2ae35);
  const tone = Math.floor((((brush ^ (brush >>> 16)) >>> 0) * 12) / 4294967296) % 4;
  return { x, y, ground, radius, needle, variant: Math.floor(pick * 24) / 24, tone: 60 * tone, jitter: crownJitter(Math.round(pick * 2 ** 32)) };
}
