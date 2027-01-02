/** Map treatment of the shared final sRGB colours; no independent lot jitter. */
import { cityPaletteLook } from './style/cityPalette';
import { buildingPaintHash, houseKey, type PaletteRgb } from './buildingPalette';
import { paintedTint } from './city/model/paint';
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
    const { strength, paperMix, hue = 0.34 } = look.roofSepia;
    return hex(c.map((v, i) => (grey * (1 - paperMix) + paper[i] * paperMix) * strength + ink[i] * (1 - strength) + (v - grey) * hue) as PaletteRgb);
  }
  const wash = look.roofWash ?? 0;
  return hex(c.map((v, i) => v * (1 - wash) + [0.95, 0.92, 0.85][i] * wash) as PaletteRgb);
}
/** A painted map's roof: the culture's material colour (thatch straw, ichu grass, adobe ochre, terracotta, slate grey...)
 * laid as paint, livelier and under a warm glaze, each lot its own mix of the pigment (value and a touch of hue): the
 * town keeps its culture's roofscape instead of one fixed palette. */
function paintedRoof(c: PaletteRgb, paint: NonNullable<ReturnType<typeof cityPaletteLook>['roofPaint']>, hash: number): string {
  const grey = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11,
    glaze = [1, 3, 5].map(i => parseInt(paint.glaze.slice(i, i + 2), 16) / 255),
    value = 1 + paint.jitter * ((hash & 255) / 255 - 0.5),
    hue = 0.3 * paint.jitter * (((hash >>> 8) & 255) / 255 - 0.5),
    warm = [1 + hue, 1, 1 - hue];
  return hex(c.map((v, i) => ((grey + (v - grey) * paint.saturation) * (1 - paint.glazeShare) + glaze[i] * paint.glazeShare) * value * warm[i]) as PaletteRgb);
}
export function planBuildingColors(b: CityBuilding, palette: CityPalette, cover = b.material?.cover ?? '', wall = b.material?.wall ?? '', tone = b.material?.tone ?? 0.5): { wall: string; roof: string } {
  const role = `${b.role ?? ''} ${b.family}${b.landmark || wall === 'stone' ? ' monument' : ''}`;
  const key = `${palette}|${cover}|${wall}|${tone}|${role}`;
  let cache = tints.get(b);
  if (!cache) tints.set(b, (cache = new Map()));
  const cached = cache.get(key);
  if (cached) return cached;
  const colors = paintedTint(b.paint, b.material?.culture ?? b.building.culture?.culture ?? '', wall, cover, tone, role);
  const look = cityPaletteLook(palette);
  const paint = !b.landmark && look.roofPaint;
  let roof = paint ? paintedRoof(colors.roof, paint, buildingPaintHash(houseKey(b.building))) : mapTint(colors.roof, palette);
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
  return snow > 0 ? hex(snowRoofTint([1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255) as PaletteRgb, snow, light, roofSnowGrade(palette))) : color;
}

// snowRoofTint's sunlit snow, which a palette's own roof snow replaces.
const SATELLITE_SNOW: PaletteRgb = [0.955, 0.965, 0.97];
/** The snow grade of a town palette: painted and parchment towns take their ground's softened snow (CityPaletteLook.roofSnow),
 * keeping snowRoofTint's sunlit-to-shaded ratio, instead of Satellite's bright blue-white. Pass it as snowRoofTint's `grade`
 * wherever roofs are snowed (plan and 3D). */
export function roofSnowGrade(palette: CityPalette | undefined): ((snow: PaletteRgb) => PaletteRgb) | undefined {
  const own = cityPaletteLook(palette).roofSnow;
  return own && (snow => snow.map((v, i) => (v * own[i]) / SATELLITE_SNOW[i]) as PaletteRgb);
}
