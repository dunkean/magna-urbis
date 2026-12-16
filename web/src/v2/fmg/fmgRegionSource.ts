export interface FmgBurgSource {
  key: string;
  id: number;
  x: number;
  y: number;
  sourceCulture?: string;
  walls?: boolean;
}

export interface FmgRegionSource {
  worldId: string;
  seed: string;
  width: number;
  height: number;
  crop: { x: number; y: number; side: number };
  burgs: FmgBurgSource[];
}

const nonempty = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 1;

export function validFmgRegionSource(value: unknown): value is FmgRegionSource {
  if (!value || typeof value !== 'object') return false;
  const source = value as Partial<FmgRegionSource>;
  const { width, height, crop, burgs } = source;
  if (!nonempty(source.worldId, 128) || !nonempty(source.seed, 400) || !positive(width) || !positive(height) || !Array.isArray(burgs) || burgs.length > 1000) return false;
  if (!crop || !Number.isFinite(crop.side) || crop.side <= 0 || !Number.isFinite(crop.x) || crop.x < 0 || crop.x + crop.side > width + 1e-8 || !Number.isFinite(crop.y) || crop.y < 0 || crop.y + crop.side > height + 1e-8) return false;
  const ids = new Set<number>();
  const keys = new Set<string>();
  return burgs.every(burg => {
    if (!burg || !Number.isSafeInteger(burg.id) || burg.id <= 0 || ids.has(burg.id) || (burg.key !== 'main' && burg.key !== `fmg:${burg.id}`) || keys.has(burg.key)) return false;
    if (!Number.isFinite(burg.x) || burg.x < crop.x || burg.x >= crop.x + crop.side || !Number.isFinite(burg.y) || burg.y < crop.y || burg.y >= crop.y + crop.side) return false;
    if (burg.sourceCulture !== undefined && !nonempty(burg.sourceCulture, 512)) return false;
    if (burg.walls !== undefined && typeof burg.walls !== 'boolean') return false;
    ids.add(burg.id);
    keys.add(burg.key);
    return true;
  });
}
