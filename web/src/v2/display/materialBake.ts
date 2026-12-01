import type { MaterialTilePayload } from './materialTileProtocol';

/** Keep a fine tile cancellable while preserving the original world pixel grid and plane layout. */
export async function bakeMaterialTile(x: number, y: number, side: number, bake: (x: number, y: number, side: number) => MaterialTilePayload, cancelled: () => boolean, yieldToMessages?: () => Promise<void>): Promise<MaterialTilePayload | undefined> {
  if (cancelled()) return undefined;
  if (side <= 256 || side % 2 !== 0) {
    const tile = bake(x, y, side);
    return cancelled() ? undefined : tile;
  }

  const half = side / 2,
    rowBytes = side * 4,
    halfRowBytes = half * 4;
  const planeBytes = side * rowBytes,
    halfPlaneBytes = half * halfRowBytes;
  let header: MaterialTilePayload['header'] | undefined, bytes: Uint8Array<ArrayBuffer> | undefined;
  let planeCount = 0;
  for (let quadrant = 0; quadrant < 4; quadrant++) {
    if (quadrant !== 0 && yieldToMessages) await yieldToMessages();
    if (cancelled()) return undefined;
    const dx = (quadrant % 2) * half,
      dy = Math.floor(quadrant / 2) * half;
    const tile = bake(x + dx, y + dy, half);
    if (!header || !bytes) {
      header = tile.header;
      planeCount = header.constantPlanes.filter(plane => plane === null).length;
      bytes = new Uint8Array(planeCount * planeBytes);
    } else if (JSON.stringify(tile.header) !== JSON.stringify(header)) {
      throw new Error('Material tile slices declared different planes');
    }
    for (let plane = 0; plane < planeCount; plane++) {
      for (let row = 0; row < half; row++) {
        const from = plane * halfPlaneBytes + row * halfRowBytes;
        const to = plane * planeBytes + (dy + row) * rowBytes + dx * 4;
        bytes.set(tile.bytes.subarray(from, from + halfRowBytes), to);
      }
    }
  }
  return !cancelled() && header && bytes ? { header, bytes } : undefined;
}
