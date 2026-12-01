/** GPU-versus-Rust comparison of one baked tile, for the V2 test hook (`__v2Test.groundBakeParity`). */

export interface PlaneDifference {
  /** Mean and largest absolute byte difference over the plane's four channels. */
  mean: number;
  max: number;
}

export interface GroundParity {
  tier: number;
  x: number;
  y: number;
  side: number;
  planes: PlaneDifference[];
  gpuAlbedo: string;
  rustAlbedo: string;
}

/** Rust planes may be constant quartets; both sides become full north-first RGBA8 planes of `side` x `side`. */
export function fullPlane(plane: Uint8Array | readonly number[], side: number): Uint8Array {
  if (plane.length === side * side * 4) return plane instanceof Uint8Array ? plane : Uint8Array.from(plane);
  const full = new Uint8Array(side * side * 4);
  for (let i = 0; i < full.length; i += 4) full.set(plane, i);
  return full;
}

export function planeDifference(a: Uint8Array, b: Uint8Array): PlaneDifference {
  let sum = 0,
    max = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    sum += d;
    if (d > max) max = d;
  }
  return { mean: sum / a.length, max };
}

/** Albedo as an opaque PNG data URL (canopy alpha dropped so the colour reads). */
export function albedoUrl(plane: Uint8Array, side: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const context = canvas.getContext('2d')!,
    image = context.createImageData(side, side);
  for (let i = 0; i < plane.length; i += 4) {
    image.data[i] = plane[i];
    image.data[i + 1] = plane[i + 1];
    image.data[i + 2] = plane[i + 2];
    image.data[i + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}
