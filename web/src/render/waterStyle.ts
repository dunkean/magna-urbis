/** Water is a style material, independent of the body of water and renderer.
 * Positions are distance from shore / (reference map width × bandFraction).
 * The reference width belongs to the source map, never the camera or a crop.
 */
export interface WaterStyle {
  stops: readonly (readonly [number, string])[];
  bandFraction: number;
}

export function waterRamp(shore: string, offshore: string): WaterStyle {
  return {
    stops: [
      [0, shore],
      [1, offshore],
    ],
    bandFraction: 0.016,
  };
}

const rgb = (hex: string): number[] => {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};

/** Compile once per material, outside pixel loops. */
export function waterSampler(style: WaterStyle): (position: number) => number[] {
  validateWaterStyle(style);
  const stops = style.stops.map(([t, color]) => ({ t, color: rgb(color) }));
  return position => {
    if (position <= stops[0].t) return stops[0].color;
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1],
        b = stops[i];
      if (position <= b.t) {
        const t = Math.max(0, Math.min(1, (position - a.t) / Math.max(1e-9, b.t - a.t))),
          u = t * t * (3 - 2 * t);
        return a.color.map((c, channel) => c + (b.color[channel] - c) * u);
      }
    }
    return stops[stops.length - 1].color;
  };
}

function validateWaterStyle(style: WaterStyle): void {
  if (style.stops.length < 2 || style.stops.length > 8 || !Number.isFinite(style.bandFraction) || style.bandFraction <= 0 || style.stops.some(([position, color], i) => !Number.isFinite(position) || (i > 0 && position <= style.stops[i - 1][0]) || !/^#[0-9a-f]{6}$/i.test(color))) {
    throw new Error('Water material requires 2–8 ordered color stops and a positive finite band fraction.');
  }
}
