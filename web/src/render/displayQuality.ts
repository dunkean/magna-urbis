/**
 * Live recipe quality and URL override. Captures always stay full.
 * Light is a flat cartographic display, at every zoom: palette + hillshade instead of procedural ground/crowns,
 * flat fills and essential network/contour/field lines instead of washes, hatches, furrows or individual plants.
 * Roof-coloured town footprints (tilted boxes), no texture/grain or modelled trees; text keeps its full settings.
 * Half-density ground tiers, no finer-tier prefetch and no MSAA keep fill rate and retained work bounded.
 * Recipes retain their full choices so switching quality and exporting never destroys style customizations.
 * Light is only ever chosen: by the user, a light preset, or the page's performance level. Nothing measures the page
 * and demotes it on its own (a cold shader compile once read as "slow" and silently degraded capable machines).
 */
export const DISPLAY_QUALITIES = ['auto', 'full', 'light'] as const;
export type DisplayQuality = (typeof DISPLAY_QUALITIES)[number];
export type ResolvedDisplayQuality = Exclude<DisplayQuality, 'auto'>;
export const DISPLAY_QUALITY_STORAGE_KEY = 'magna-urbis-display-quality';
/** 'auto': the page's performance level changed the policy. */
type Change = { quality: ResolvedDisplayQuality; reason: 'auto' | 'preference' | 'appearance' };
const listeners = new Set<(change: Change) => void>();
const valid = (value: unknown): value is DisplayQuality => DISPLAY_QUALITIES.includes(value as DisplayQuality);
let stored: string | null = null;
try {
  stored = globalThis.localStorage?.getItem(DISPLAY_QUALITY_STORAGE_KEY) ?? null;
} catch {
  /* Storage is optional. */
}
let override = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('quality');
if (override !== 'full' && override !== 'light') override = null;
let preference: DisplayQuality = valid(stored) ? stored : 'auto';
let appearanceQuality: ResolvedDisplayQuality = 'full';
let policy: ResolvedDisplayQuality | undefined,
  pixelRatioCap = Infinity;
export const getDisplayQualityPreference = (): DisplayQuality => (override as DisplayQuality | null) ?? preference;
export const getDisplayQuality = (): ResolvedDisplayQuality => displayQualityForAppearance(appearanceQuality);
export function displayQualityForAppearance(quality: ResolvedDisplayQuality): ResolvedDisplayQuality {
  if (override) return override as ResolvedDisplayQuality;
  if (quality === 'light') return 'light';
  const choice = getDisplayQualityPreference();
  return choice !== 'auto' ? choice : (policy ?? 'full');
}
/** Quality chosen by the page's performance level; undefined restores Full for Auto. */
export function setDisplayQualityPolicy(quality: ResolvedDisplayQuality | undefined): void {
  if (policy === quality) return;
  const before = getDisplayQuality();
  policy = quality;
  if (getDisplayQuality() !== before) emit('auto');
}
/** Device pixel ratio of the live display canvases, capped by the performance level. Captures and exports pass their own ratio. */
export const liveDevicePixelRatio = (): number => Math.min(((typeof window === 'undefined' ? globalThis : window) as { devicePixelRatio?: number }).devicePixelRatio || 1, pixelRatioCap);
/** Returns whether the cap changed: the owner then re-sizes its live canvases. */
export function setDisplayPixelRatioCap(cap: number): boolean {
  if (pixelRatioCap === cap) return false;
  pixelRatioCap = cap;
  return true;
}
/** Set only from the live view owner, never while resolving controls or exports. */
export function setDisplayAppearanceQuality(quality: ResolvedDisplayQuality): void {
  if (appearanceQuality === quality) return;
  appearanceQuality = quality;
  emit('appearance');
}
/** Every non-live draw, including sheet screenshots, is exact and full quality. */
export const displayQualityFor = (live: boolean): ResolvedDisplayQuality => (live ? getDisplayQuality() : 'full');
/** Shared shader ABI, including offscreen/capture draws and sheet screenshots. */
export const displayQualityUniform = (live: boolean): 0 | 1 => (displayQualityFor(live) === 'light' ? 1 : 0);
export function onDisplayQualityChange(listener: (change: Change) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function emit(reason: Change['reason']): void {
  const change = { quality: getDisplayQuality(), reason };
  for (const listener of listeners) listener(change);
}
export function setDisplayQualityPreference(choice: DisplayQuality): void {
  override = null;
  preference = choice;
  try {
    globalThis.localStorage?.setItem(DISPLAY_QUALITY_STORAGE_KEY, choice);
  } catch {
    /* Private mode remains usable. */
  }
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
