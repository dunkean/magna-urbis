/** Keep a fine tile cancellable while preserving the original world pixel grid and plane layout. */
export async function bakeSatelliteTile(x: number, y: number, side: number, bake: (x: number, y: number, side: number) => Uint8Array, cancelled: () => boolean, yieldToMessages?: () => Promise<void>): Promise<Uint8Array | undefined> {
  if (cancelled()) return undefined;
  if (side <= 256 || side % 2 !== 0) return bake(x, y, side);

  const half = side / 2,
    rowBytes = side * 4,
    halfRowBytes = half * 4,
    planeBytes = side * rowBytes,
    halfPlaneBytes = half * halfRowBytes,
    result = new Uint8Array(3 * planeBytes);
  for (let quadrant = 0; quadrant < 4; quadrant++) {
    if (quadrant !== 0 && yieldToMessages) await yieldToMessages();
    if (cancelled()) return undefined;
    const dx = (quadrant % 2) * half,
      dy = Math.floor(quadrant / 2) * half,
      bytes = bake(x + dx, y + dy, half);
    for (let plane = 0; plane < 3; plane++) {
      for (let row = 0; row < half; row++) {
        const from = plane * halfPlaneBytes + row * halfRowBytes,
          to = plane * planeBytes + (dy + row) * rowBytes + dx * 4;
        result.set(bytes.subarray(from, from + halfRowBytes), to);
      }
    }
  }
  return cancelled() ? undefined : result;
}
