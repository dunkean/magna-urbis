import { afterEach, expect, it, vi } from 'vitest';
import { fakeWorld, mockCanvas } from '../../scripts/fakeworld';
import { presetComposition } from '../../src/render/composition';
import { setDisplayAppearanceQuality } from '../../src/render/displayQuality';
import { styleReport } from '../../src/render/style/report';
import { resolveStyle } from '../../src/render/style/resolve';
import type { DisplayParts } from '../../src/v2/display/contract';
import { ExactFrame } from '../../src/v2/display/exactFrame';
import { GroundProducts } from '../../src/v2/display/groundProducts';
import { MapState } from '../../src/v2/display/mapState';
import { ResourceCache } from '../../src/v2/passes/pass';
import { defaultSettings } from '../../src/v2/settings';

vi.mock('../../src/render/style/trace', () => ({ traceStyle: true }));

const view = { cx: 128, cy: 128, scale: 1 };
const canvas = () => Object.assign(mockCanvas(256, 256).canvas, { dataset: {} as DOMStringMap }) as HTMLCanvasElement;

function setup() {
  vi.stubGlobal('document', { createElement: canvas });
  const map = new MapState(
    () => {},
    { cache: new ResourceCache() },
    true,
    () => false,
  );
  const settings = (map.settings = defaultSettings());
  const world = (map.world = fakeWorld({ mapSize: 256, buildings: 0, streets: 0, landAreas: 0 }));
  const { stack: _material, ...fallback } = resolveStyle({ style: 'parchment', composition: presetComposition('parchment-light') }, { mapStyle: 'parchment' }, { nativeCities: false }, 'view2d');
  map.resolved = fallback;
  map.native = { width: world.mapSize, resolution: 8, globalMinHeight: 0, globalMaxHeight: 10 } as typeof map.native;
  const ground = new GroundProducts(map, () => {}, false);
  const parts = {
    ground,
    contours: { paintContours: vi.fn(() => false) },
    water: { vectorRaster: () => undefined },
    town: { draw: vi.fn<DisplayParts['town']['draw']>() },
    cartography: { paintOverlay: vi.fn(() => canvas()), prepareGroundWoods: vi.fn(), paintRural: vi.fn(() => false), exportRaster: undefined as DisplayParts['cartography']['exportRaster'] },
  };
  const exact = new ExactFrame(map, parts as unknown as DisplayParts);
  return { map, settings, parts, exact };
}

afterEach(() => {
  setDisplayAppearanceQuality('full');
  vi.unstubAllGlobals();
});

it('switches paper woods between the stepwise fallback overlay and a flattened fallback frame', async () => {
  const { map, parts, exact } = setup();
  const { ground, cartography } = parts;
  ground.gpuActive = true;
  ground.gpu = { setLook: vi.fn(), setView: vi.fn(), drawMs: 1.1, redrawForCapture: () => Object.assign(ground.gpuCanvas.dataset, { mapVariant: '0.0.01', mapVariantReady: '1' }) } as unknown as typeof ground.gpu;
  setDisplayAppearanceQuality('light');
  await ground.terrainLookPass();
  const surface = canvas();
  const paint = (stepwise: boolean) => exact.paint(surface, view, 256, 256, 1, { stepwise, groundBeneath: stepwise });
  paint(true);
  expect(ground.ownsPaperWoods()).toBe(false);
  expect(exact.paintedLayers.get(surface)?.groundWoods).toBe(false);

  paint(false);
  expect(cartography.prepareGroundWoods).toHaveBeenLastCalledWith(true);
  expect(cartography.paintOverlay).toHaveBeenLastCalledWith(view, 256, 256, false, true);
  ground.gpuCanvas.dataset.mapVariant = '0.0.00';
  expect(exact.paintedLayers.get(surface)).toMatchObject({ groundProgram: '0.0.01', groundDrawMs: 1.1 });
  const report = styleReport({ requested: map.resolved, tier: 'light', presentation: { presenter: 'fallback', exact: exact.paintedLayers.get(surface) } });
  expect(report.displayTier).toBe('light');
  expect(report.layers.map(({ inputs }) => inputs.ownsPaperWoods ?? inputs.paperWoodsInGround)).toEqual([true, true]);

  paint(true);
  expect(cartography.paintOverlay).toHaveBeenLastCalledWith(view, 256, 256, true, undefined);
  expect(exact.paintedLayers.get(surface)?.groundWoods).toBe(false);
  expect(ground.ownsPaperWoods()).toBe(false);
});

it('traces contours, rural land use and towns only when their painters submit them', () => {
  const { parts, exact } = setup();
  const surface = canvas();
  parts.cartography.exportRaster = { overlay: canvas(), groundWoods: false };
  const paint = () => {
    exact.paint(surface, view, 256, 256, 1, { stepwise: false, groundBeneath: false });
    return exact.paintedLayers.get(surface)?.order;
  };
  expect(paint()).toEqual(['overlay']);
  parts.contours.paintContours.mockReturnValue(true);
  expect(paint()).toEqual(['contours', 'overlay']);
  parts.cartography.paintRural.mockReturnValue(true);
  parts.town.draw.mockReturnValue({ submitted: true } as ReturnType<DisplayParts['town']['draw']>);
  expect(paint()).toEqual(['contours', 'rural land use', 'overlay', 'city']);
});
