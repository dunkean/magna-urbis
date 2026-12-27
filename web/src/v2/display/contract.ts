/**
 * Contract of the 2D map display (v2/display/): the types its modules share.
 *
 * `set()` (appearance.ts) makes five families of products; each is one object that owns its state and is the only one
 * to write it. Every other module of the display receives them as `DisplayParts`, through the read-only interfaces
 * below: what it may read and call, nothing more.
 *
 *   ground      groundProducts.ts       written by the terrain data, look and forest passes
 *   water       waterProducts.ts        written by the water and frame passes, and by its own rasterizations
 *   contours    contours.ts             written by the worker results it waits for
 *   cartography cartographyProducts.ts  written by the cartography, overlays and semantic passes
 *   town        townProducts.ts         written by the city pass
 *
 * The map itself (world, settings, appearance) is `MapState` (mapState.ts), whose header lists its writers.
 */
import type { LandKind } from '../../gen/types';
import type { ResolvedAppearance } from '../../render/appearanceRecipe';
import type { LiveCartography } from '../../render/retainedCartography';
import type { SemanticLook } from '../../render/composition';
import type { ExportLayers } from '../../render/exportLayers';
import type { GpuStageError } from '../../render/gpu/submission';
import type { WaterInk } from '../../render/live/waterInk';
import type { StampProduct } from '../../render/live/stampProducts';
import type { MaterialGroundTiles } from '../../render/live/contract';
import type { ContourInkSource, OverlayInk } from '../../render/live/contourInk';
import type { View } from '../../render/view';
import type { NativeCityMap } from '../nativeCityMap';
import type { ResourceCache } from '../passes/pass';

/** Resources the page's renderer shares with its export renderers: derived products keyed by revisions, and the native city map. */
export interface SharedPassResources {
  cache: ResourceCache;
}

/** The view of a frame and the size it is drawn at. */
export interface ViewFrame {
  view: View;
  w: number;
  h: number;
  dpr: number;
}

/** A world rectangle in map metres. */
export type WorldBox = { minX: number; minY: number; maxX: number; maxY: number };

/** A raster of the vector water and the region of the map it covers. */
export interface Ground {
  readonly ownsMaterialGround: boolean;
  readonly ownsMaterialWater: boolean;
  readonly ownsMaterialCaverns: boolean;
  readonly ownsMaterialStamps: boolean;
  readonly stampProduct?: StampProduct;
  readonly materialRevision?: number;
  readonly materialPresentedRevision?: number;
  readonly waitingForGroundFields?: boolean;
  readonly vegetationRevision?: string;
  readonly materialRivers?: Float32Array;
  readonly programWork?: Promise<void>;
  readonly programError?: unknown;
  readonly forestJob?: Promise<void>;
  materialReady(): Promise<void>;
  /** The 2D copy of the whole-map capture of the GPU ground (miniature, ground stand-in). */
  miniGround(): HTMLCanvasElement | undefined;
  /** The terrain renderer as the live ground layer bakes from it; undefined while it cannot draw the map. */
  groundTiles(): MaterialGroundTiles | undefined;
  /** Whether the active ground program owns the paper woods at the requested draw quality. */
  ownsPaperWoods(): boolean;
}

export interface Water {
  readonly ink?: WaterInk;
  readonly standaloneInk?: WaterInk;
  readonly revision: number;
  readonly cityWater?: Float32Array;
  readonly streetWater?: Float32Array;
  readonly waterShownDue: boolean;
  noteWaterShown(): void;
  readonly regime: string;
  waterAboveLand(): boolean;
  paintAboveLand(ctx: CanvasRenderingContext2D, scale: number): void;
}

export interface Contours {
  surveySource?(): ContourInkSource | undefined;
  createLiveInk(gl: WebGL2RenderingContext): OverlayInk | undefined;
  releaseLiveInk(gl: WebGL2RenderingContext): void;
  dispose(): void;
  /** Changes with every new set of paths. */
  readonly revision: number;
  /** Paths still being computed. */
  pending(): number;
  /** The set `paintContours` draws at `mpp` is still in the worker (it draws the last set, or none, meanwhile). */
  pendingAt(mpp: number): boolean;
  /** The landform the contours are drawn for; undefined when the look has none. */
  contourLook(): { landform: string } | undefined;
  paintContours(ctx: CanvasRenderingContext2D, viewport: WorldBox, mpp: number, light?: boolean): boolean;
}

/** Semantic land-use state: looks, opacity and classes. */
export interface SemanticState {
  readonly rural: SemanticLook;
  readonly urban: SemanticLook;
  readonly opacity: number;
  readonly classes: Readonly<Record<LandKind, boolean>>;
  readonly key: string;
}

export interface Cartography {
  /** The overlay renderer, and the canvas it draws into (the composed view places that canvas in the page). */
  readonly renderer?: LiveCartography;
  readonly overlay: HTMLCanvasElement;
  readonly semantic?: SemanticState;
  /** Paints rural semantics and reports whether it submitted any ink. */
  paintRural(ctx: CanvasRenderingContext2D, viewport: WorldBox, mpp: number, light?: boolean): boolean;
  retainedBytes(): number;
}

export interface Town {
  readonly city?: NativeCityMap;
  /** The layers the town is drawn with: one object per set of export layers (the live town layer compares it). */
  shownLayers(): Partial<ExportLayers>;
}

export interface DisplayParts {
  readonly ground: Ground;
  readonly water: Water;
  readonly contours: Contours;
  readonly cartography: Cartography;
  readonly town: Town;
}

/** What `set()` tells the view on screen (mapView.ts). */
export interface AppearanceListener {
  /** The passes are about to change the products: the picture on screen is kept as it is until they end. */
  beginAppearanceChange(holdPicture: boolean): void;
  /** The map and its look are set, their passes run: what a top view stands on the ground may be made meanwhile. */
  prepareVolumes(): void;
  endAppearanceChange(): void;
  /** The new appearance passes have installed their products. */
  contentChanged(before?: ResolvedAppearance): void;
}

/** What the readiness and the miniature ask the view on screen. */
export interface ViewStatus {
  /** The view moves, or its picture at rest is still owed. */
  busy(): boolean;
  /** Pending work that only concerns the view on screen (the picture at rest, the town paint, names being prepared). */
  pendingViewOnly(): number;
  /** The last frame presented, and by which view (read by DisplayReadiness.frameState; no work of its own). */
  drawnFrame(): DrawnFrame | undefined;
  /** Why a contributor the view shows cannot show the current content: readiness rejects on it instead of waiting. */
  failure(): GpuStageError | undefined;
}
/** The last frame presented on screen, as it was when presented: its camera, the view that presented it (`composed`:
 * the live compositor, `fallback`: the fallback view), whether the camera still moved, and its render request (one per
 * look, RenderReadiness.id). */
export interface DrawnFrame extends ViewFrame {
  presenter: 'none' | 'composed' | 'fallback';
  moving: boolean;
  request?: number;
}
