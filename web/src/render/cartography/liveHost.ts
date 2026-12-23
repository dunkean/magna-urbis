/** Records the map in metres. Only cartography content and paint participate in its key. */
import { groundRoadLook } from '../composition';
import { mapLandSeasonRevision, mapLandSnowKey } from '../seasonPalette';
import { getLanduseForestTone } from '../landuseForestTone';
import { roadCanopyRevision, roadGroundKey, type RoadStyle } from '../roadStyle';
import { LAND_ORDER } from '../scene';
import { RegionalRevision } from '../regionalRevision';
import type { Rect4 } from '../view';
import type { LiveLayer, CoverageQuery } from '../live/contract';
import { createOverlayLayer, type OverlayHost } from '../live/overlayLayer';
import { noteLiveUnit } from '../live/liveStats';
import type { CanvasLike } from './contract';
import type { CartographyContext } from './context';
import { BandLook } from './bandRecording';
import { LandRecording, landRecordingLook } from './landRecording';
import { RoadRecording } from './roadRecording';
import { materialBedSlot, roadCanopyRegions, trackSlot } from './roads';
import { seasonRecording, type SeasonRecording } from './seasonRecording';
import { createMapRecording } from './mapRecording';
import { drawVectorSteps } from './vector';

export function createLiveHost(c: CartographyContext) {
  const { deps, now, S } = c,
    rect = { minX: 0, minY: 0, maxX: S, maxY: S },
    view = { cx: S / 2, cy: S / 2, scale: 1 };
  const content = new RegionalRevision();
  let seenCanopy = roadCanopyRevision(),
    seenEmbedded = deps.semantic?.embeddedRevision?.(),
    seenScene = c.scene;
  const recordings = new Map<string, SeasonRecording>();
  let land = new LandRecording(),
    roads = new RoadRecording();

  const contentRevision = (): number => {
    const embedded = deps.semantic?.embeddedRevision?.();
    if (embedded !== seenEmbedded) {
      seenEmbedded = embedded;
      content.bump(undefined);
    }
    const revision = roadCanopyRevision();
    if (seenCanopy !== revision) {
      const boxes = roadCanopyRegions(c, seenCanopy);
      seenCanopy = revision;
      if (!boxes || boxes.length) content.bump(boxes);
    }
    return content.value();
  };

  // These values change operations or literal paint. Colours held in slots are rebound by seasonRecording.
  const recordingKey = (light: boolean): string => {
    const road: RoadStyle = deps.roadStyle?.() ?? { look: deps.roadLook ?? 'ink', emphasis: 1, night: false, colors: deps.colors };
    return JSON.stringify([
      light,
      deps.semantic?.look(),
      deps.urbanPlan?.(),
      deps.buildingRoofs?.(),
      deps.volumeBuildings?.(),
      deps.groundCaverns?.(),
      deps.groundTrees?.(),
      deps.regionalRoadsOnGround?.(),
      !light && deps.fullLanduse ? LAND_ORDER.filter(deps.fullLanduse) : undefined,
      !!c.brushes,
      !!c.canopy,
      landRecordingLook(c.pal),
      getLanduseForestTone(),
      road.look,
      road.emphasis,
      road.night,
      road.simple,
      road.snow,
      road.pavement,
      road.urban,
      road.look === 'wash' && [deps.townRoadTone?.(), road.colors?.road, road.colors?.roadEdge],
      groundRoadLook(road.look) ? [roadGroundKey(), mapLandSnowKey(), materialBedSlot(c, road, false) ? true : road.colors?.road, materialBedSlot(c, road, true) ? true : road.colors?.track] : trackSlot(c.pal),
    ]);
  };

  function createLiveLayer(gl: WebGL2RenderingContext, grass?: () => CoverageQuery | undefined, sheetTrees?: () => CoverageQuery | undefined, overWater?: OverlayHost['overWater']): LiveLayer | undefined {
    if (deps.raster === false || !deps.invalidate) return undefined;
    const ink = deps.semantic?.createInk?.(gl);
    return createOverlayLayer(gl, {
      size: S,
      ink,
      active: () => !c.disposed,
      key(light) {
        c.syncPalette();
        return `${c.paintRevision()}|${recordingKey(light)}`;
      },
      drapeInputs: light => [c.scene, c.world.terrain, c.world.landuse, c.basePalette, JSON.stringify(deps.colors), recordingKey(light), seenCanopy, deps.terrain ? mapLandSeasonRevision() : 0],
      contentRevision,
      contentChanges: since => content.changesSince(since),
      *record(light) {
        c.syncPalette();
        const key = `${contentRevision()}|${!!ink}|${recordingKey(light)}`;
        const cached = recordings.get(key)?.replay();
        if (cached) return { list: cached.list, rebound: true };
        const rec = createMapRecording(S, S, !!ink),
          palette = c.pal,
          look = new BandLook(palette),
          steps = drawVectorSteps(c, view, rec as unknown as CanvasLike, 'map', rect, land, roads, true);
        try {
          for (;;) {
            const before = { stepwise: c.stepwise, light: c.activeLight, dpr: c.activeDpr, clip: c.recordingClip, crisp: c.markCrisp, recording: c.recordingNow },
              started = now();
            c.stepwise = true;
            c.activeLight = light;
            c.activeDpr = 1;
            c.recordingClip = undefined;
            c.markCrisp = true;
            c.recordingNow = true;
            c.pal = look.palette;
            let done: boolean | undefined;
            try {
              done = steps.next().done;
            } finally {
              c.pal = palette;
              c.stepwise = before.stepwise;
              c.activeLight = before.light;
              c.activeDpr = before.dpr;
              c.recordingClip = before.clip;
              c.markCrisp = before.crisp;
              c.recordingNow = before.recording;
              noteLiveUnit('record:overlay', started);
            }
            if (done) break;
            yield;
          }
          const list = rec.finish(),
            source = seasonRecording(c, list, look);
          if (source) {
            recordings.delete(key);
            recordings.set(key, source);
            if (recordings.size > 2) recordings.delete(recordings.keys().next().value!);
          }
          return { list, rebound: false };
        } finally {
          steps.return(c.stats);
        }
      },
      invalidate: deps.invalidate,
      now,
      grass,
      sheetTrees,
      overWater,
    });
  }

  const invalidateLayers = (boxes?: readonly Rect4[], sameContent = false): void => {
    if (sameContent && c.scene === seenScene) return;
    seenScene = c.scene;
    content.bump(boxes);
    recordings.clear();
    land = new LandRecording();
    roads = new RoadRecording();
  };
  return { createLiveLayer, invalidateLayers, retainedBytes: () => [...recordings.values()].reduce((bytes, recording) => bytes + recording.bytes, 0) };
}
