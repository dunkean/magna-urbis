/** Plain pictures of a building, its defects marked: npx vite-node scripts/building_checks/picture.ts <out.png> <culture>~<role>~<seed>~<detail> ... */
import { writeFileSync } from 'node:fs';
import { defects, KINDS } from './defects';
import { facesOf, startEngine } from './faces';
import { camera, png, seen } from './raster';
import { solidOf, type V3 } from './solidity';
import { roofModeOf, type Detail } from '../../src/gallery/address';

const [out, ...cases] = process.argv.slice(2),
  W = 460,
  H = 400,
  MARKS = { overhang: [230, 30, 30], floating: [240, 0, 240], door: [255, 140, 0], hidden: [0, 90, 255], open: [0, 200, 200] },
  rgb = new Uint8Array(W * 3 * H * cases.length * 3).fill(238);
startEngine();
for (const [row, name] of cases.entries()) {
  const [culture, role, seed, detail = 'ultra', only = ''] = name.split('~'),
    solid = solidOf(await facesOf({ culture, role, seed, detail: roofModeOf(detail as Detail) })),
    found = defects(solid).filter(d => !only || d.kind === only),
    views: [number, number][] = [
      [Math.PI / 2 - 0.6, 0.4],
      [Math.PI / 2 + 0.9, 0.3],
      [-Math.PI / 2 - 0.5, 0.45],
    ];
  console.log(`${row + 1}. ${name}`);
  for (const d of [...found].sort((a, b) => b.size - a.size).slice(0, 12)) console.log('   ', d.kind, d.size, d.at.map(v => v.toFixed(1)).join(' '), d.note);
  for (const [col, [turn, rise]] of views.entries()) {
    const probe = camera(solid, turn, rise, 1),
      size = Math.max((probe.w - 1) / (W - 10), (probe.h - 1) / (H - 10)),
      c = camera(solid, turn, rise, size),
      view = seen(solid, c),
      light: V3 = [c.toward[0] * 0.5 + c.right[0] * 0.5, c.toward[1] * 0.5 + c.right[1] * 0.5, 0.7],
      put = (x: number, y: number, color: readonly number[]): void => {
        if (x < 0 || y < 0 || x >= W || y >= H) return;
        const at = ((row * H + H - 1 - y) * W * 3 + col * W + x) * 3;
        for (let k = 0; k < 3; k++) rgb[at + k] = color[k];
      };
    for (let y = 0; y < view.h; y++)
      for (let x = 0; x < view.w; x++) {
        const i = view.face[y * view.w + x];
        if (i < 0) continue;
        const n = [solid.normal[i * 3], solid.normal[i * 3 + 1], solid.normal[i * 3 + 2]],
          facing = n[0] * c.toward[0] + n[1] * c.toward[1] + n[2] * c.toward[2],
          lit = 0.55 + 0.45 * Math.max(0, n[0] * light[0] + n[1] * light[1] + n[2] * light[2]),
          hex = /@([0-9a-f]{6})/.exec(solid.material[i])?.[1] ?? 'b0a48c',
          tint = [0, 2, 4].map(k => parseInt(hex.slice(k, k + 2), 16) * lit);
        put(x, y, facing < -0.02 ? [120, 220, 120] : tint);
      }
    for (const d of found) {
      const x = Math.round((c.right[0] * d.at[0] + c.right[1] * d.at[1] - c.x0) / size),
        y = Math.round((c.up[0] * d.at[0] + c.up[1] * d.at[1] + c.up[2] * d.at[2] - c.y0) / size);
      for (let r = 7; r < 10; r++) for (let a = 0; a < 90; a++) put(Math.round(x + r * Math.cos(a / 14)), Math.round(y + r * Math.sin(a / 14)), MARKS[d.kind]);
    }
  }
}
writeFileSync(out, png(W * 3, H * cases.length, rgb));
console.log(KINDS.map(k => `${k} ${MARKS[k]}`).join(' | '));
