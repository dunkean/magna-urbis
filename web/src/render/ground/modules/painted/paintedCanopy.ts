import type { PaintedMapPaint } from '../../../style/spec';

/** Glaze the species brush with the same four pigments in both the
 * baked overhead crowns and the modelled branches. Keep the pigment's
 * relative brightness so darker forest ink actually darkens the wood. */
export function canopyPigments(crowns: PaintedMapPaint['crowns']) {
  const mean = [0, 1, 2].map(i => crowns.reduce((sum, c) => sum + c[i], 0) / crowns.length);
  const luma = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const tints = crowns.flatMap(own => {
    const value = luma(own) / Math.max(luma(mean), 0.02);
    return own.map((c, i) => {
      const hue = c / Math.max(mean[i] * value, 0.02);
      const glaze = Math.min(1.05, 0.4 + mean[i] / [0.83, 1.24, 0.77][i]);
      return value * (1 + (hue - 1) * 0.48) * glaze * [0.98, 1.045, 0.96][i];
    });
  });
  return { mean, tints };
}
