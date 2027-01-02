/**
 * The colours and materials a user gives a building over those of its culture: the one place where a town item is
 * painted. Every view reads its houses through the painted items (v2/nativeCityMap.ts), and their colours through
 * `paintedTint`; the geometry, the plan links and the snow of a roof stay those of the building.
 */
import { buildingPaintHash, buildingTint, type BuildingTint, type PaletteRgb } from '../../buildingPalette';
import { COVER_GRAINS, roofGrain } from '../../buildingMaterials';
import type { WearSetting } from '../../houseWear';
import type { CityBuilding, CityBuildings, CityRoofs } from './contract';

/** A colour is "#rrggbb"; a material alone takes its own natural colour. */
export interface BuildingPaint extends WearSetting {
  cover?: string;
  roof?: string;
  wall?: string;
  wallColor?: string;
}
/** By building id. */
export type BuildingPaints = ReadonlyMap<string, BuildingPaint>;
const ages = new WeakMap<BuildingPaints, string>();
/** The chosen ages alone: they change what hangs on the houses, and so their meshes. */
export function wearKey(paints: BuildingPaints | undefined): string {
  if (!paints) return '';
  let key = ages.get(paints);
  if (key === undefined) {
    let hash = 0;
    for (const [id, { wear, ownWear, strain }] of paints) if (wear || strain) hash = Math.imul(hash ^ buildingPaintHash(`${id}${wear}${ownWear}${strain}`), 16777619) >>> 0;
    ages.set(paints, (key = hash ? hash.toString(36) : ''));
  }
  return key;
}

/** The broken tops of a ruin and the caps of a mushroom are no roof covering. */
const paintedCover = (paint: BuildingPaint | undefined, cover: string): string => (paint?.cover && cover !== 'ruin' && cover !== 'fungal' ? paint.cover : cover);
/** The cover, wall and asked wall tint of a volume once painted. */
export function paintedMassing<T extends { cover: string; wall: string; tint?: string }>(paint: BuildingPaint | undefined, massing: T): T {
  return paint ? { ...massing, cover: paintedCover(paint, massing.cover), wall: paint.wall ?? massing.wall, tint: paint.wall || paint.wallColor ? undefined : massing.tint } : massing;
}
const rgb = (hex: string): PaletteRgb => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as PaletteRgb;
/** `buildingTint` of a painted building. */
export function paintedTint(paint: BuildingPaint | undefined, culture: string, wall: string, cover: string, tone: number, role?: string): BuildingTint {
  const own = buildingTint(culture, wall, cover, tone, role);
  if (!paint) return own;
  const covered = paintedCover(paint, cover),
    // Without a culture, a material shows its own colour.
    natural = buildingTint('', paint.wall ?? wall, covered, tone, role);
  return { wall: paint.wallColor ? rgb(paint.wallColor) : paint.wall ? natural.wall : own.wall, roof: cover === 'ruin' ? own.roof : paint.roof ? rgb(paint.roof) : covered === paint.cover ? natural.roof : own.roof };
}

/** One item per building and paint, so that whoever compares items sees only the houses that changed. */
const painted = new WeakMap<CityBuilding, { paint: BuildingPaint; item: CityBuilding }>();
function paintItem(item: CityBuilding, paint: BuildingPaint): CityBuilding {
  let held = painted.get(item);
  if (held?.paint !== paint) painted.set(item, (held = { paint, item: { ...item, paint, ...(item.material ? { material: paintedMassing(paint, item.material) } : {}) } }));
  return held.item;
}
/** The grain of a pan under its new cover. A pan without one though its cover has one (a dormer, a living crown) keeps none. */
function paintedGrain(roofs: CityRoofs, k: number, paint: BuildingPaint, culture: string): number {
  const own = roofs.grain![k],
    cover = paintedCover(paint, roofs.cover[k]),
    grain = (of: string) => roofGrain(of, !!roofs.flat?.[k], culture);
  if (cover === roofs.cover[k] || (!own && grain(roofs.cover[k]))) return own;
  const next = grain(cover);
  return next ? COVER_GRAINS.indexOf(next) + 1 : 0;
}
/** The buildings of a town in their paint; the same object when none of them has any. */
export function paintBuildings(base: CityBuildings, paints: BuildingPaints): CityBuildings {
  if (!base.items.some(item => paints.has(item.id))) return base;
  const items = base.items.map(item => {
    const paint = paints.get(item.id);
    return paint ? paintItem(item, paint) : item;
  });
  const roofs = base.roofs;
  if (!roofs) return { ...base, items };
  const cover = roofs.cover.slice(),
    wall = roofs.wall?.slice(),
    tint = roofs.tint?.slice(),
    grain = roofs.grain?.slice();
  roofs.owner.forEach((owner, k) => {
    const { paint, material } = items[owner];
    if (!paint) return;
    const next = paintedMassing(paint, { cover: roofs.cover[k], wall: roofs.wall?.[k] ?? '', tint: roofs.tint?.[k] });
    if (grain) grain[k] = paintedGrain(roofs, k, paint, material?.culture ?? '');
    cover[k] = next.cover;
    if (wall) wall[k] = next.wall;
    if (tint) tint[k] = next.tint;
  });
  return { ...base, items, roofs: { ...roofs, cover, wall, tint, grain } };
}
