import { ultraTown } from './ultraPilot';
/**
 * Live recipe quality and URL override. Captures always stay full.
 * Light is a flat cartographic display, at every zoom: palette + hillshade instead of procedural ground/crowns,
 * flat fills and essential network/contour/field lines instead of washes, hatches, furrows or individual plants.
 * Roof-coloured town footprints (tilted boxes), no texture/grain or modelled trees; text keeps its full settings.
 * Half-density ground tiers, no finer-tier prefetch and no MSAA keep fill rate and retained work bounded.
 * Quality is a choice of this browser, not of the map: recipes never carry it, so switching quality and exporting never
 * touch a style. It also owns the building detail level (low … Ultra): Light draws low, Full draws the chosen level.
 * Light is only ever chosen: by the user or the page's performance level. Nothing measures the page and demotes it on
 * its own (a cold shader compile once read as "slow" and silently degraded capable machines).
 */
import { craftedMode, DEFAULT_ROOF_MODE, ROOF_MODES, type RoofMode } from './roofMode';
export const DISPLAY_QUALITIES = ['auto', 'full', 'light'] as const;
export type DisplayQuality = (typeof DISPLAY_QUALITIES)[number];
export type ResolvedDisplayQuality = Exclude<DisplayQuality, 'auto'>;
export const DISPLAY_QUALITY_STORAGE_KEY = 'magna-urbis-display-quality';
export const BUILDING_DETAIL_STORAGE_KEY = 'magna-urbis-building-detail';
export const TREE_MODEL_STORAGE_KEY = 'magna-urbis-tree-model';
export type TreeModel = 'blob' | 'billboard';
/** `changed`: the effective quality, building detail or tree model differs from the last notice (a redraw is due). A policy notice
 * also comes when an explicit choice masks it, so the Auto label can follow the performance level. */
export type DisplayQualityChange = { quality: ResolvedDisplayQuality; detail: RoofMode; treeModel: TreeModel; reason: 'policy' | 'preference' | 'detail' | 'tree-model'; changed: boolean };
const listeners = new Set<(change: DisplayQualityChange) => void>();
const valid = (value: unknown): value is DisplayQuality => DISPLAY_QUALITIES.includes(value as DisplayQuality);
const read = (key: string): string | null => {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null; // Storage is optional.
  }
};
const write = (key: string, value: string): void => {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    /* Private mode remains usable. */
  }
};
const stored = read(DISPLAY_QUALITY_STORAGE_KEY),
  storedDetail = read(BUILDING_DETAIL_STORAGE_KEY),
  storedTreeModel = read(TREE_MODEL_STORAGE_KEY);
let override = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('quality');
if (override !== 'full' && override !== 'light') override = null;
let preference: DisplayQuality = valid(stored) ? stored : 'auto';
let detail: RoofMode = ultraTown && new URLSearchParams(location.search).get('villeUltra') === '1' ? 'ultra' : ROOF_MODES.includes(storedDetail as RoofMode) ? (storedDetail as RoofMode) : DEFAULT_ROOF_MODE;
let treeModel: TreeModel | 'auto' = storedTreeModel === 'blob' || storedTreeModel === 'billboard' ? storedTreeModel : 'auto';
const LIVE_PIXEL_RATIO_CAP = 1.5;
let policy: ResolvedDisplayQuality | undefined,
  pixelRatioCap = LIVE_PIXEL_RATIO_CAP;
export const getDisplayQualityPreference = (): DisplayQuality => (override as DisplayQuality | null) ?? preference;
/** What Auto means on this device now: the performance level's choice. */
export const getDisplayQualityPolicy = (): ResolvedDisplayQuality => policy ?? 'full';
export function getDisplayQuality(): ResolvedDisplayQuality {
  const choice = getDisplayQualityPreference();
  return choice !== 'auto' ? choice : (policy ?? 'full');
}
/** The building detail chosen for Full quality (Light always draws low). */
export const getBuildingDetailPreference = (): RoofMode => detail;
/** The detail a draw uses: low in Light, the chosen level otherwise. */
export const buildingDetailFor = (quality: ResolvedDisplayQuality): RoofMode => (quality === 'light' ? 'minimal' : detail);
export function setBuildingDetailPreference(next: RoofMode): void {
  if (detail === next) return;
  detail = next;
  write(BUILDING_DETAIL_STORAGE_KEY, next);
  emit('detail');
}
/** Before an explicit choice, keep each detail level's historical tree model. */
export const defaultTreeModel = (): TreeModel => (craftedMode(detail) ? 'billboard' : 'blob');
export const getTreeModelChoice = (): TreeModel | 'auto' => treeModel;
export const getTreeModelPreference = (): TreeModel => (treeModel === 'auto' ? defaultTreeModel() : treeModel);
export function setTreeModelPreference(next: TreeModel | 'auto'): void {
  // Compare choices so pinning the currently automatic model survives later detail changes.
  if (next === treeModel) return;
  treeModel = next;
  write(TREE_MODEL_STORAGE_KEY, next);
  emit('tree-model');
}
/** Quality chosen by the page's performance level; undefined restores Full for Auto. */
export function setDisplayQualityPolicy(quality: ResolvedDisplayQuality | undefined): void {
  if (policy === quality) return;
  policy = quality;
  emit('policy');
}
/** A page that fixes its own quality (the city embed's fast satellite), above any stored preference, never saved. */
export function setDisplayQualityOverride(quality: ResolvedDisplayQuality | undefined): void {
  if (override === (quality ?? null)) return;
  override = quality ?? null;
  emit('preference');
}
/** Device pixel ratio of the live display canvases, capped by the performance level. Captures and exports pass their own ratio. */
export const liveDevicePixelRatio = (): number => Math.min(((typeof window === 'undefined' ? globalThis : window) as { devicePixelRatio?: number }).devicePixelRatio || 1, pixelRatioCap);
/** Returns whether the cap changed: the owner then re-sizes its live canvases. */
export function setDisplayPixelRatioCap(cap: number): boolean {
  const liveCap = Math.min(cap, LIVE_PIXEL_RATIO_CAP);
  if (pixelRatioCap === liveCap) return false;
  pixelRatioCap = liveCap;
  return true;
}
/** Every non-live draw, including sheet screenshots, is exact and full quality. */
export const displayQualityFor = (live: boolean): ResolvedDisplayQuality => (live ? getDisplayQuality() : 'full');
/** Shared shader ABI, including offscreen/capture draws and sheet screenshots. */
export const displayQualityUniform = (live: boolean): 0 | 1 => (displayQualityFor(live) === 'light' ? 1 : 0);
export function onDisplayQualityChange(listener: (change: DisplayQualityChange) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
let notified = { quality: getDisplayQuality(), detail: buildingDetailFor(getDisplayQuality()), treeModel: getTreeModelPreference() };
function emit(reason: DisplayQualityChange['reason']): void {
  const quality = getDisplayQuality(),
    effective = { quality, detail: buildingDetailFor(quality), treeModel: getTreeModelPreference() };
  const change = { ...effective, reason, changed: effective.quality !== notified.quality || effective.detail !== notified.detail || effective.treeModel !== notified.treeModel };
  notified = effective;
  for (const listener of listeners) listener(change);
}
export function setDisplayQualityPreference(choice: DisplayQuality): void {
  override = null;
  preference = choice;
  write(DISPLAY_QUALITY_STORAGE_KEY, choice);
  // An explicit choice supersedes the URL for this browser and future reloads.
  if (typeof history !== 'undefined' && typeof location !== 'undefined') {
    const url = new URL(location.href);
    url.searchParams.delete('quality');
    try {
      history.replaceState(history.state, '', url);
    } catch {
      /* Sandboxed hosts may disallow history changes. */
    }
  }
  emit('preference');
}
