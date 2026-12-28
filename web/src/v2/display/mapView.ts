/** Map presentation, camera motion, and compositor readback. */
import type { TerrainData } from '../../../../rust/bridge/terrain';
import { noteFallbackFrame } from '../../render/live/liveStats';
import type { ResolvedAppearance } from '../../render/appearanceRecipe';
import { screenToWorld, type View } from '../../render/view';
import { hardwareWebgl, WEBGL_BACK_EVENT } from '../../render/softwareGl';
import { isTilted } from '../../render/world/camera';
import { getViewDepth } from '../../render/world/viewDepth';
import type { ExportFrame } from '../../render/live/readback';
import type { WorldRelief } from '../../render/world/contract';
import type { GpuStageError } from '../../render/gpu/submission';
import type { Terrain3dCollisions } from '../../render/world/terrain3dCollisions';
import { handheldDevice } from '../../../../rust/bridge/deviceClass';
import { ComposedView, GROUND_WARMING, type MapPick } from './composedView';
import type { AppearanceListener, DisplayParts, DrawnFrame, ViewFrame, ViewStatus } from './contract';
import { MinimalFallback } from './minimalFallback';
import { reportMachineCompositor } from '../machineTier';
import type { MapState } from './mapState';
import type { DisplayReadiness } from './readiness';
import { StandIn } from './standIn';
import { sameFrame, ViewMotion } from './viewMotion';

const WEBGL_WATCH_MS = 20_000;
/** Which view presented the last frame. */
type Presenter = 'none' | 'composed' | 'fallback';

interface FrozenPicture {
  element: HTMLDivElement;
  vegetation?: string;
  trees3d?: boolean;
  standingTrees: boolean;
  // Keep checking the replacement after a reversal: the hidden compositor may have drawn the intervening look.
  groundChanged: boolean;
  treesChanged: boolean;
  /** When the first frame after the passes found the replacement town incomplete. */
  townWaited?: number;
  /** When a composite was last drawn behind the frozen picture, and the timer of the next one. */
  drawn?: number;
  next?: ReturnType<typeof setTimeout>;
}

/** How long the frozen picture waits for the complete building volumes of the replacement town. A large town at the
 * crafted detail meshes for much longer: past this the view shows the volumes as they are, the replaced ones first,
 * then each block as it is built, and the districts appear without a camera move. */
const TOWN_VOLUMES_HOLD_MS = 2500;
/** The frozen picture leaves after this, whatever is still being made: the view then completes in sight, as it does when the
 * camera moves. A layer that never reported its end kept the old picture, and its progress, until the user moved the map. */
const FROZEN_HOLD_MS = 6000;
/** Behind the frozen picture nobody sees a composite, and each one costs the volumes a frame: while they are being made
 * it is drawn at this interval, only to hand the compositor what arrived. */
const FROZEN_FRAME_MS = 400;
/** The frame of a hidden page on a computer (frameRequested). Browsers hold the timers of a hidden page to about one
 * a second: the frame only hands the compositor what arrived, its preparation runs in its own tasks. */
const HIDDEN_FRAME_MS = 200;

export class MapView implements AppearanceListener, ViewStatus {
  /** The page element of the map: the canvases of the view in charge, the frozen picture and the capture frame. */
  readonly element = document.createElement('div');
  private readonly motion = new ViewMotion();
  private readonly composed: ComposedView;
  private fallback?: MinimalFallback;
  private readonly standIn: StandIn;
  private heldTimer?: ReturnType<typeof setTimeout>;
  private watch?: ReturnType<typeof setInterval>;
  private returns = 0;
  private presenter: Presenter = 'none';
  /** The last compositor frame stays at its original camera while the appearance passes run. */
  private frozen?: FrozenPicture;
  /** The captured frame covers the view through late invalidations until the camera moves or another render is asked
   * (an edit or a new look): that frame must be drawn, or the compositor would hold its work and the next capture. */
  private captured?: ViewFrame & { request?: number };
  private exporting = false;
  /** The last frame presented (drawnFrame). */
  private presented?: DrawnFrame;
  private presentedRevision = -1;
  private presentedDepth = 0;
  private readonly captureCanvas = document.createElement('canvas');
  private readonly unlisten: () => void;
  private hiddenFrame?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly map: MapState,
    private readonly parts: DisplayParts,
    private readonly readiness: DisplayReadiness,
  ) {
    this.element.className = 'viewer-direct';
    this.element.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
    this.standIn = new StandIn(this.element);
    this.composed = new ComposedView(map, parts, this.element, this.motion);
    if (handheldDevice()) document.addEventListener('visibilitychange', this.visibilityChanged);
    this.unlisten = () => document.removeEventListener('visibilitychange', this.visibilityChanged);
  }

  private visibilityChanged = (): void => {
    this.composed.syncWork();
    if (document.hidden) {
      this.motion.restDone();
    } else if (this.map.world) {
      this.map.repaint();
    }
  };

  /** The map asked for a frame (MapState's notify). A hidden page gets no animation frame, so on a computer the last
   * camera is drawn again from a timer: what arrived since (a generated town, a composed scene, a baked tile) reaches
   * the compositor and its layers select their work, as they would in front. Nothing is armed while the page shows,
   * on a handheld device, or before a first frame. */
  frameRequested(): void {
    if (this.hiddenFrame !== undefined || !this.composed.backgroundWork() || !this.motion.frame) return;
    this.hiddenFrame = setTimeout(() => {
      this.hiddenFrame = undefined;
      const frame = this.motion.frame;
      if (frame && !this.map.disposed && this.composed.backgroundWork()) this.draw(frame.view, frame.w, frame.h, frame.dpr);
    }, HIDDEN_FRAME_MS);
  }

  /** Leaves the simplified view as soon as the browser gives a hardware context again. */
  private backToWebgl(): boolean {
    const { map } = this;
    if (map.disposed || !map.webglUnavailable || !hardwareWebgl()) return false;
    clearInterval(this.watch);
    this.watch = undefined;
    map.webglUnavailable = false;
    this.composed.startAgain();
    reportMachineCompositor(true);
    // What the map draws from was not prepared meanwhile: the page shows it again.
    window.dispatchEvent(new Event(WEBGL_BACK_EVENT));
    return true;
  }
  /** The browser is asked again now and then. A card that fails again and again is left to the button of the notice. */
  private watchForWebgl(): void {
    if (this.watch !== undefined || this.returns >= 3) return;
    this.returns++;
    this.watch = setInterval(() => !document.hidden && this.backToWebgl(), WEBGL_WATCH_MS);
  }

  draw(view: View, w: number, h: number, dpr: number): void {
    if (handheldDevice() && document.hidden) return;
    const map = this.map;
    // A failed program is reported by settled()/exactReady() (the appearance status); the view keeps its picture.
    if (map.preparing) return;
    if (this.captured) {
      if (sameFrame(this.captured, view, w, h, dpr) && this.captured.request === map.request?.id) return;
      this.releaseCapture();
    }
    const now = performance.now(),
      moved = this.motion.note(view, w, h, dpr, now),
      revision = map.frameRevision,
      depth = getViewDepth();
    if (!moved && !this.frozen && this.presenter === 'composed' && this.presented && !this.presented.moving && this.presentedRevision === revision && this.presentedDepth === depth && sameFrame(this.presented, view, w, h, dpr)) return this.composed.presentDissolve();
    if (!moved && this.waitsBehindFrozen(view, w, h, dpr, now)) return;
    const blocked = this.composed.blocked(view, w, h, dpr);
    map.stats.live = blocked ?? 'compositor';
    if (!blocked) {
      if (this.presenter === 'fallback') this.fallback?.leave();
      this.present('composed');
      this.composed.draw(view, w, h, dpr, moved, now);
      this.readiness.noteCovered();
      const frozen = this.frozen;
      const frozenAtCamera = frozen && sameFrame(this.presented, view, w, h, dpr) ? frozen : undefined;
      if (frozenAtCamera) {
        frozenAtCamera.groundChanged ||= frozenAtCamera.vegetation !== this.parts.ground.vegetationRevision;
        frozenAtCamera.treesChanged ||= frozenAtCamera.trees3d !== undefined && frozenAtCamera.trees3d !== map.resolved?.city.trees3d;
      }
      if (frozenAtCamera && frozenAtCamera.townWaited === undefined) {
        frozenAtCamera.townWaited = now;
      }
      const held = frozenAtCamera && now - frozenAtCamera.townWaited! < FROZEN_HOLD_MS ? frozenAtCamera : undefined;
      if (held && !this.composed.townPresented(view, now - held.townWaited! < TOWN_VOLUMES_HOLD_MS)) {
        map.stats.live = 'holding: replacement town';
        this.askAgain();
        return;
      }
      if (held && this.composed.vegetationHandoverPending(held.groundChanged, held.treesChanged, held.standingTrees)) {
        map.stats.live = 'holding: replacement vegetation';
        this.askAgain();
        return;
      }
      this.releaseFrozen();
      this.standIn.hide();
      this.notePresented(now);
      if (!this.presented?.moving) this.readiness.notePresented();
      // Requests raised inside the draw are for the next frame, even when its camera is identical.
      this.presentedRevision = revision;
      this.presentedDepth = depth;
      return;
    }
    if (blocked === GROUND_WARMING || blocked === 'context lost') {
      map.stats.live = `holding: ${blocked}`;
      this.composed.standBy(true);
      // The canvas is empty before its first ground, and after the loss of its context.
      if (!this.frozen && (blocked === 'context lost' || !this.composed.shown)) this.showRelief(map.native, view, w, h);
      this.askAgain();
      return;
    }
    if (blocked !== 'no hardware WebGL2' || !map.scene) return;
    map.webglUnavailable = true;
    if (this.presenter === 'composed') this.composed.leave();
    this.present('fallback');
    this.composed.standBy(false);
    this.motion.restDone();
    noteFallbackFrame(blocked);
    this.watchForWebgl();
    (this.fallback ??= new MinimalFallback(this.element, () => this.backToWebgl())).drawScene(map.scene, view, w, h, dpr, map.settings!, map.resolved!, map.exportLayers.labels !== false);
    this.releaseFrozen();
    this.standIn.hide();
    this.notePresented(now);
    this.readiness.noteCovered();
    this.readiness.notePresented();
  }
  showRelief(terrain: TerrainData | undefined, view: View, w: number, h: number): void {
    this.standIn.show(terrain, this.map.world ? this.map.groundPaper : 'transparent', view, w, h);
  }
  /** While a picture is held the next frame comes from here too: the layer it waits for may have ended without asking for one. */
  private askAgain(): void {
    this.heldTimer ??= setTimeout(() => {
      this.heldTimer = undefined;
      if (this.viewportHeld() && !this.map.disposed) this.map.compose();
    }, FROZEN_FRAME_MS);
  }
  /** The frozen picture is on screen for this camera and the volumes it waits for are under way: no composite is due. */
  private waitsBehindFrozen(view: View, w: number, h: number, dpr: number, now: number): boolean {
    const frozen = this.frozen;
    if (!frozen || frozen.townWaited === undefined || now - frozen.townWaited >= TOWN_VOLUMES_HOLD_MS || !sameFrame(this.presented, view, w, h, dpr) || !this.composed.volumesUnderWay()) return false;
    const left = FROZEN_FRAME_MS - (now - (frozen.drawn ?? frozen.townWaited));
    if (left <= 0) {
      frozen.drawn = now;
      return false;
    }
    frozen.next ??= setTimeout(() => {
      frozen.next = undefined;
      if (this.frozen === frozen) this.map.compose();
    }, left);
    return true;
  }
  /** Notes the view in charge, and tells the viewer through the element whether it draws a tilted camera. */
  private present(presenter: Presenter): void {
    if (this.presenter === presenter) return;
    this.presenter = presenter;
    if (presenter === 'composed') this.element.dataset.camera = 'tilt';
    else delete this.element.dataset.camera;
  }
  /** The relief of the map on screen, for the viewer's zoom on the terrain (Viewer.setRelief). */
  /** The relief of the map on screen follows a brush stroke (composedView.ts). */
  followRelief(from: TerrainData, to: TerrainData): void {
    this.composed.followRelief(from, to);
  }
  relief(): WorldRelief | undefined {
    return this.composed.relief();
  }
  walkCollisions(): Terrain3dCollisions | undefined {
    return this.presenter === 'composed' ? this.composed.walkCollisions() : undefined;
  }
  // --- what the rest of the display asks or tells the view -----------------------------------------------------------

  viewportHeld(): boolean {
    return !!this.frozen || (typeof this.map.stats.live === 'string' && this.map.stats.live.startsWith('holding:'));
  }
  visibleVectorPending(): boolean {
    return this.presenter === 'composed' && this.composed.visibleVectorPending();
  }
  visibleTownPending(): boolean {
    const frame = this.motion.frame;
    return !!frame && this.composed.visibleTownPending(frame);
  }
  busy(): boolean {
    return this.motion.restOwed || this.motion.phase() === 'moving';
  }
  pendingViewOnly(): number {
    return this.presenter === 'fallback' ? 0 : Number(!!this.frozen) + this.composed.pendingViewOnly();
  }
  drawnFrame(): DrawnFrame | undefined {
    return this.presented && { ...this.presented, view: { ...this.presented.view } };
  }
  failure(): GpuStageError | undefined {
    return this.map.webglUnavailable ? undefined : this.composed.failure();
  }
  stylePresentation() {
    if (this.frozen || (this.presented && this.presented.request !== this.map.request?.id)) return { presenter: 'previous-frame' } as const;
    if (this.presented?.presenter === 'composed') return { presenter: 'composed', layers: this.composed.styleLayers() } as const;
    if (this.presented?.presenter === 'fallback') return { presenter: 'fallback' } as const;
    return { presenter: 'none' } as const;
  }
  /** Notes the frame just presented, as it was then: its camera, render request, and whether the camera still moved. */
  private notePresented(now: number): void {
    const frame = this.motion.frame!,
      moving = this.presenter === 'composed' && this.composed.tilted ? this.composed.tiltMoving(now) : this.presenter === 'composed' && (this.motion.restOwed || this.motion.phase(now) === 'moving');
    this.presented = { view: { ...frame.view }, w: frame.w, h: frame.h, dpr: frame.dpr, presenter: this.presenter, moving, request: this.map.request?.id };
  }
  /** Inside a compositor frame or work slice (MapState: a frame request raised there is a live layer's). */
  inCompositor(): boolean {
    return this.composed.inCompositor();
  }
  // --- style switch ---------------------------------------------------------------------------------------------------

  beginAppearanceChange(holdPicture: boolean): void {
    if (this.exporting) return;
    const map = this.map;
    this.composed.prepare();
    this.releaseCapture();
    this.motion.restDone();
    const sources = holdPicture && !this.frozen && this.presenter === 'composed' ? this.composed.frozenSources() : undefined;
    if (sources) {
      this.frozen = {
        element: this.freeze(sources),
        vegetation: this.parts.ground.vegetationRevision,
        trees3d: this.presented && isTilted(this.presented.view) ? map.resolved?.city.trees3d : undefined,
        standingTrees: this.composed.standingTreesDrawn(),
        groundChanged: false,
        treesChanged: false,
      };
    }
    // The terrain renderer draws nothing by itself, and no tile is baked, while the passes change its state.
    map.preparing = true;
    this.composed.syncWork();
  }
  prepareVolumes(): void {
    if (!this.exporting && this.presenter === 'composed') this.composed.prepareVolumes();
  }
  endAppearanceChange(): void {
    if (this.exporting) return;
    const map = this.map;
    map.preparing = false;
    this.composed.thaw();
    // Products can finish while preparing hides the frame. Publish the completed state even when no worker or
    // program has another callback left to wake the view (notably a regenerated town on an unchanged terrain).
    if (!map.disposed && map.world) map.repaint();
  }
  private releaseFrozen(): void {
    this.frozen?.element.remove();
    this.frozen = undefined;
  }
  contentChanged(before?: ResolvedAppearance): void {
    this.composed.contentChanged(before);
  }
  /** Flatten the currently presented map layers, redrawing non-preserved GPU buffers in this task. */
  snapshot(canvas = document.createElement('canvas')): HTMLCanvasElement | undefined {
    const sources = this.presenter === 'composed' ? this.composed.frozenSources() : undefined;
    if (!sources?.length) return undefined;
    canvas.width = Math.max(...sources.map(source => source.width));
    canvas.height = Math.max(...sources.map(source => source.height));
    if (!canvas.width || !canvas.height) return undefined;
    const context = canvas.getContext('2d')!;
    for (const source of sources) if (source.width && source.height) context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  /** One bounded backing store for the previous picture, including its composited overlays. */
  private freeze(sources: readonly HTMLCanvasElement[]): HTMLDivElement {
    const frozen = document.createElement('div');
    frozen.style.cssText = `position:absolute;inset:0;z-index:1;background:${this.map.paper};pointer-events:none`;
    const width = Math.max(1, ...sources.map(source => source.width));
    const height = Math.max(1, ...sources.map(source => source.height));
    const ratio = Math.min(1, Math.sqrt(2_000_000 / (width * height)));
    const copy = document.createElement('canvas');
    copy.width = Math.max(1, Math.floor(width * ratio));
    copy.height = Math.max(1, Math.floor(height * ratio));
    copy.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    const context = copy.getContext('2d')!;
    for (const source of sources) {
      if (!source.width || !source.height) continue;
      context.drawImage(source, 0, 0, copy.width, copy.height);
      source.style.visibility = 'hidden';
    }
    frozen.append(copy);
    this.element.append(frozen);
    return frozen;
  }
  // --- capture --------------------------------------------------------------------------------------------------------

  /** Hold the presented view while its compositor renders a separate export camera. */
  beginReadback(): void {
    this.beginAppearanceChange(true);
    this.exporting = true;
  }
  endReadback(): void {
    this.exporting = false;
    this.endAppearanceChange();
  }
  exportMap(frame: ExportFrame, groundOnly: boolean): Promise<Blob> {
    return this.composed.exportMap(frame, groundOnly);
  }

  /** Hold a copy of the settled presentation during a browser screenshot. False when the compositor cannot read it
   * back in this frame (its preparation still holds GPU work in flight): ask again on a later frame. */
  prepareCapture(): boolean {
    const frame = this.motion.frame,
      canvas = this.captureCanvas;
    if (!frame || !this.captureView(canvas)) return false;
    canvas.style.cssText = `position:absolute;left:0;top:0;z-index:1;width:${frame.w}px;height:${frame.h}px`;
    this.element.append(canvas);
    this.captured = { view: { ...frame.view }, w: frame.w, h: frame.h, dpr: frame.dpr, request: this.map.request?.id };
    return true;
  }
  /** The settled presentation at its displayed pixel ratio. */
  captureView(canvas = document.createElement('canvas')): HTMLCanvasElement | undefined {
    const frame = this.motion.frame;
    if (!frame || !this.presented || this.presented.moving || this.map.preparing || this.presenter !== 'composed') return undefined;
    return this.composed.readPresented(frame.view, frame.w, frame.h, frame.dpr, canvas) ? canvas : undefined;
  }
  /** Another camera drawn with what the compositor holds; false while it is busy. */
  readView(view: View, w: number, h: number, canvas: HTMLCanvasElement): boolean {
    return this.presenter === 'composed' && this.composed.readPresented(view, w, h, 1, canvas);
  }
  /** The ground point under the CSS pixel (sx, sy) of `view`, and in a tilted view the building volume in front of it;
   * undefined when the pixel shows no ground (the sky of a tilted view). */
  pick(view: View, w: number, h: number, sx: number, sy: number): MapPick | undefined {
    if (isTilted(view) && this.presenter === 'composed') return this.composed.pick(view, w, h, sx, sy);
    const [x, y] = screenToWorld(view, w, h, sx, sy);
    return { x, y, metresPerPixel: 1 / view.scale };
  }
  /** Tints the volume of the selected building in the tilted view (its volume id; undefined: none). */
  setGroundVeil(veil: import('../../render/world/groundVeil').GroundVeil | undefined): void {
    this.composed.setGroundVeil(veil);
  }
  openHouses(houses: readonly import('../../render/world/openHousesLayer').OpenHouseMesh[]): void {
    this.composed.openHouses(houses);
  }
  highlightBuilding(id: string | undefined): void {
    this.composed.highlightBuilding(id);
  }
  private releaseCapture(): void {
    if (!this.captured) return;
    this.captured = undefined;
    this.captureCanvas.remove();
    this.captureCanvas.width = this.captureCanvas.height = 0;
  }

  dispose(): void {
    this.unlisten();
    clearTimeout(this.hiddenFrame);
    clearTimeout(this.heldTimer);
    this.standIn.hide();
    this.hiddenFrame = undefined;
    this.motion.restDone();
    this.releaseCapture();
    this.releaseFrozen();
    clearInterval(this.watch);
    this.fallback?.leave();
    this.composed.leave();
    this.composed.dispose();
    this.present('none');
  }
}
