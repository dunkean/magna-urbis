/** Map treatment of the shared final sRGB colours; no independent lot jitter. */
import { cityPaletteLook } from './style/cityPalette';
import { buildingPaintHash, buildingTint, type PaletteRgb } from './buildingPalette';
import { mapGroundSnow } from './seasonPalette';
import { snowRoofTint } from './roofSnow';
import type { Rgb01 } from './roofContrast';
import { turfCover, turfRoof } from './city/turfLook';
import type { CityBuilding, CityPalette, CityRoofs } from './city/model/contract';

const hex = (c: PaletteRgb): string =>
  `#${c
    .map(v =>
      Math.max(0, Math.min(255, Math.round(v * 255)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
const tints = new WeakMap<CityBuilding, Map<string, { wall: string; roof: string }>>();
function mapTint(c: PaletteRgb, palette: CityPalette): string {
  const paper: PaletteRgb = [0.81, 0.72, 0.55],
    ink: PaletteRgb = [0.29, 0.22, 0.15];
  const look = cityPaletteLook(palette);
  if (look.roofSepia) {
    const grey = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    // Keep the warm paper/ink cast, but preserve most lot value differences.
    // The old parchment slope (.432) flattened neighbouring roofs into one wash.
    const { strength, paperMix } = look.roofSepia;
    return hex(c.map((v, i) => (grey * (1 - paperMix) + paper[i] * paperMix) * strength + ink[i] * (1 - strength) + (v - grey) * 0.34) as PaletteRgb);
  }
  const wash = look.roofWash ?? 0;
  return hex(c.map((v, i) => v * (1 - wash) + [0.95, 0.92, 0.85][i] * wash) as PaletteRgb);
}
export function planBuildingColors(b: CityBuilding, palette: CityPalette, cover = b.material?.cover ?? '', wall = b.material?.wall ?? '', tone = b.material?.tone ?? 0.5): { wall: string; roof: string } {
  const role = `${b.role ?? ''} ${b.family}${b.landmark || wall === 'stone' ? ' monument' : ''}`;
  const key = `${palette}|${cover}|${wall}|${tone}|${role}`;
  let cache = tints.get(b);
  if (!cache) tints.set(b, (cache = new Map()));
  const cached = cache.get(key);
  if (cached) return cached;
  const colors = buildingTint(b.material?.culture ?? b.building.culture?.culture ?? '', wall, cover, tone, role);
  const look = cityPaletteLook(palette);
  const pigments = !b.landmark && look.roofPigments;
  let roof = pigments ? pigments[buildingPaintHash(b.id) % pigments.length] : mapTint(colors.roof, palette);
  if (look.naturalMaterials && turfCover(cover, wall)) {
    const rgb = [1, 3, 5].map(i => parseInt(roof.slice(i, i + 2), 16) / 255) as Rgb01;
    roof = hex(turfRoof(rgb));
  }
  const wallColor = mapTint(colors.wall, palette);
  const value = look.buildingValue;
  const mapped = value === undefined ? { wall: wallColor, roof } : { wall: planShade(wallColor, value - 1), roof: planShade(roof, value - 1) };
  cache.set(key, mapped);
  return mapped;
}
export function planShade(color: string, k: number): string {
  const v = parseInt(color.slice(1), 16),
    c = (s: number): number => Math.max(0, Math.min(255, Math.round(((v >> s) & 255) * (1 + k))));
  return `#${((c(16) << 16) | (c(8) << 8) | c(0)).toString(16).padStart(6, '0')}`;
}
const roofRelief = (palette: CityPalette, terrace = false): number => (terrace ? 1 : (cityPaletteLook(palette).roofRelief ?? 1));
export function planRoofColor(b: CityBuilding, roofs: CityRoofs, k: number, palette: CityPalette, custom?: string, relief = 1, panLight = roofs.light[k], snowShare = roofs.snow?.[k] ?? 0): string {
  const light = Math.max(cityPaletteLook(palette).roofShadeFloor ?? -Infinity, panLight * roofRelief(palette, roofs.flat?.[k] === 2) * relief);
  const color = planShade(custom ?? planBuildingColors(b, palette, roofs.cover[k], roofs.wall?.[k], roofs.tone[k]).roof, light);
  const snow = snowShare * mapGroundSnow(b.snowAltitude ?? b.building.ground_z_m);
  return snow > 0 ? hex(snowRoofTint([1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255) as PaletteRgb, snow, light)) : color;
}
