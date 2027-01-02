/** View capability and defaults shared by the page controls, appearance resolver and script hook.
 * Machine defaults never become persisted preferences; explicit project/browser values win. */
import { TREE_DISTANCE_DEFAULT, TREE_DISTANCE_MIN } from '../render/terrain3dTrees';
import { VIEW_DEPTH_DEFAULT } from '../render/world/viewDepth';
import type { ResolvedDisplayQuality } from '../render/displayQuality';
import { setPerformancePreference, type MachineDecision, type MachineTier, type PerformancePreference } from './machineTier';

export function machineViewDefaults(tier: MachineTier): { available: boolean; trees3d: boolean; treeDistance: number; viewDepth: number } {
  return { available: tier !== 'veryslow', trees3d: tier === 'capable', treeDistance: tier === 'capable' ? TREE_DISTANCE_DEFAULT : TREE_DISTANCE_MIN, viewDepth: VIEW_DEPTH_DEFAULT };
}
export interface PerformanceKnobs {
  /** Device pixels per CSS pixel of the live canvases; captures keep the device's own. */
  pixelRatioCap: number;
  /** Display quality Auto resolves to (the toolbar's Quality control); undefined means Full. */
  quality: ResolvedDisplayQuality | undefined;
  available3d: boolean;
}
/** Auto quality per level: a handheld follows its level, a desktop is Light only at Economy. An explicit Full or Light in
 * the Quality control always wins. */
export function performanceKnobs(d: Pick<MachineDecision, 'level' | 'reason' | 'handheld'>): PerformanceKnobs {
  const low = d.level === 'minimal' || d.level === 'economy';
  const quality = d.handheld ? (low ? 'light' : 'full') : d.level === 'economy' ? 'light' : d.reason === 'preference' ? 'full' : undefined;
  return { pixelRatioCap: d.handheld ? (low ? 1.5 : 2) : Infinity, quality, available3d: d.level !== 'minimal' };
}
/** The Settings › Performance choice sets the level, and so what Auto means; an explicit Full or Light stays. */
export function choosePerformance(preference: PerformancePreference): void {
  setPerformancePreference(preference);
}
