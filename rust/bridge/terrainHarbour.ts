import { distanceField, smoothstep } from '../../web/src/gen/core/field';

/** Local coastal ground reserved by a declared port, in map metres. */
export interface HarbourApron {
  x: number;
  y: number;
  radius: number;
}

export function validateHarbourApron(value: unknown): asserts value is HarbourApron {
  const p = value as HarbourApron;
  if (!p || Object.keys(p).some(k => !['x', 'y', 'radius'].includes(k)) || ![p.x, p.y, p.radius].every(Number.isFinite) || p.x < 0 || p.y < 0 || p.x > 200000 || p.y > 200000 || p.radius < 100 || p.radius > 10000) throw new Error('Invalid terrain.harbourApron.');
}

/** Keep the signed shoreline and seabed exactly. Lower only the port's hinterland to a
 * gentle coastal ramp before drainage, settlement placement and roads see the terrain.
 * The outer transition rejoins the original hills; a port never needs a floating quay. */
export function applyHarbourApron(base: Float32Array, n: number, width: number, port: HarbourApron): Float32Array {
  validateHarbourApron(port);
  const cell = width / n,
    reach = port.radius * 2;
  const x0 = Math.max(0, Math.floor((port.x - reach) / cell)),
    y0 = Math.max(0, Math.floor((port.y - reach) / cell));
  const x1 = Math.min(n, Math.ceil((port.x + reach) / cell)),
    y1 = Math.min(n, Math.ceil((port.y + reach) / cell));
  const w = x1 - x0,
    h = y1 - y0;
  if (w <= 0 || h <= 0) return base;
  const sea = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) sea[y * w + x] = Number(base[(y + y0) * n + x + x0] <= 0);
  if (!sea.some(Boolean)) return base;
  const { dist } = distanceField(sea, w, h, cell),
    out = base.slice();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y + y0) * n + x + x0;
      if (base[i] <= 0) continue;
      const r = Math.hypot((x + x0 + 0.5) * cell - port.x, (y + y0 + 0.5) * cell - port.y);
      const weight = 1 - smoothstep(r, port.radius, reach);
      const ceiling = Math.max(0.05, dist[y * w + x] - cell * 0.5) * 0.04;
      out[i] = base[i] - Math.max(0, base[i] - ceiling) * weight;
    }
  return out;
}
