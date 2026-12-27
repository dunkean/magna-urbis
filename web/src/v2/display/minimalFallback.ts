/** Retained flat geometry keeps the map readable when a browser cannot provide usable WebGL2. */
import { registerMessages, translate } from '../i18n';
import { isLanguage } from '../languages';
import { minimalFeatures } from '../minimalFeatures';
import type { RenderScene } from '../renderScene';
import type { MinimalFeature, MinimalPoint } from '../../render/flatMapGeometry';
import type { View } from '../../render/view';
import type { V2Settings } from '../contracts';
import type { ResolvedAppearance } from '../../render/appearanceRecipe';
import { mixHex } from '../../render/cartography/geometry';
import { mapWeather } from './mapWeather';
import { planRelief } from '../cityEmbedRelief';
import { buildMapLabels, placeMapLabels } from '../../render/mapLabels';
import { drawMapLabels, textPlacement } from '../../render/textLayer';
import { fontString } from '../../render/labelStyles';
import { PALETTES } from '../../render/styles';
import { reportDrawnLabels } from '../drawnLabels';

const message = 'WebGL2 is unavailable. Showing the simplified Canvas 2D map.';
const again = 'Back to the full map';
const refused = 'The browser still refuses the graphics card. Close all its windows and open it again.';
registerMessages({
  [message]: { en: message, fr: 'WebGL2 est indisponible. Affichage de la carte simplifiée en Canvas 2D.' },
  [again]: { en: again, fr: 'Revenir à la carte complète' },
  [refused]: { en: refused, fr: 'Le navigateur refuse encore la carte graphique. Fermez toutes ses fenêtres, puis rouvrez-le.' },
});
/** `retry` true: the graphics card answers again, and the full map takes over. */
function createFallbackSurface(host: HTMLElement, retry?: () => boolean) {
  const canvas = document.createElement('canvas');
  const notice = document.createElement('div');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  canvas.setAttribute('aria-hidden', 'true');
  // Placed by the page's layout (ui.css, phoneLayout.css .fallback-notice) clear of its map controls and panels.
  notice.className = 'glass fallback-notice';
  notice.setAttribute('role', 'status');
  const said = document.createElement('span'),
    back = document.createElement('button');
  let shown = message;
  const write = (): void => {
    const current = document.documentElement.lang,
      language = isLanguage(current) ? current : undefined,
      text = translate(shown, language),
      label = translate(again, language);
    if (said.textContent !== text) said.textContent = text;
    if (back.textContent !== label) back.textContent = label;
  };
  back.type = 'button';
  // The notice lies on the map: a press here is not one on the ground below.
  for (const kind of ['pointerdown', 'pointerup', 'click', 'dblclick']) back.addEventListener(kind, event => event.stopPropagation());
  back.onclick = () => {
    if (retry?.()) return;
    shown = refused;
    write();
  };
  notice.append(said, ...(retry ? [' ', back] : []));
  return {
    draw(w: number, h: number, dpr: number, paint: (ctx: CanvasRenderingContext2D) => void): void {
      write();
      if (!canvas.parentNode) host.append(canvas, notice);
      dpr = Math.min(dpr, 1.5);
      const width = Math.max(1, Math.round(w * dpr)),
        height = Math.max(1, Math.round(h * dpr));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paint(ctx);
    },
    leave(): void {
      shown = message;
      canvas.remove();
      notice.remove();
      canvas.width = canvas.height = 0;
    },
  };
}

const styles = { contour: { stroke: '#8f8a73' }, sea: { fill: '#99c4d2' }, water: { fill: '#99c4d2' }, river: { fill: '#99c4d2' }, road: { stroke: '#806446' }, bridge: { fill: '#d1c5a8' }, building: { stroke: '#58504b' }, wall: { stroke: '#49463a' } } satisfies Record<
  string,
  { fill?: string; stroke?: string }
>;
type Ink = keyof typeof styles;
const inks = Object.keys(styles) as Ink[];
const groundContours = new WeakMap<RenderScene['world']['terrain']['height'], MinimalFeature[]>();

function fallbackContours(scene: RenderScene): MinimalFeature[] {
  const grid = scene.world.terrain.height;
  const retained = groundContours.get(grid);
  if (retained) return retained;
  const contours = planRelief(scene.world)?.contours.map(({ pts, closed }) => ({ layer: 'contour', points: pts, closed })) ?? [];
  groundContours.set(grid, contours);
  return contours;
}

function trace(path: Path2D, points: readonly MinimalPoint[], closed: boolean): void {
  if (!points.length) return;
  path.moveTo(points[0].x, points[0].y);
  for (const { x, y } of points.slice(1)) path.lineTo(x, y);
  if (closed) path.closePath();
}

/** The city embed's own inks and widths (m). The studio's simplified map leaves them out. */
export interface FallbackPlan {
  block: string;
  bank: string;
  road: string;
  roadEdge: string;
  roofEdge: string;
  wall: string;
  wallWork: string;
  width: { wall: number; road: number; casing: number; bank: number };
}

export class MinimalFallback {
  private plan?: FallbackPlan;
  private readonly blocks: Path2D[] = [];
  private size = 0;
  private places: { name: string; point: MinimalPoint }[] = [];
  private readonly surface: ReturnType<typeof createFallbackSurface>;
  private scene?: RenderScene;
  private ground?: ResolvedAppearance['ground'];
  private showContours = false;
  private colors = { paper: '#e2e8d6', sea: styles.sea.fill, water: styles.water.fill, roof: '', contour: styles.contour.stroke };
  private paths: Record<Ink, Path2D> = { contour: new Path2D(), sea: new Path2D(), water: new Path2D(), river: new Path2D(), road: new Path2D(), bridge: new Path2D(), building: new Path2D(), wall: new Path2D() };
  private groundWash?: HTMLCanvasElement;
  private readonly waters: Record<'river' | 'water' | 'sea', Path2D[]> = { river: [], water: [], sea: [] };
  private readonly roofColors = new Map<string, Path2D>();
  private readonly wallWorks: Path2D[] = [];

  constructor(host: HTMLElement, retry?: () => boolean) {
    this.surface = createFallbackSurface(host, retry);
  }

  setWeather({ snow = 0, seaIce = 0, freshIce = 0 }: { snow?: number; seaIce?: number; freshIce?: number }, palette?: { paper: string; sea: string; water: string; roof: string; contour?: string; plan?: FallbackPlan }): void {
    this.plan = palette?.plan;
    this.colors = { paper: mixHex('#e2e8d6', '#eeefe9', snow), sea: mixHex(styles.sea.fill, '#d7e5e6', seaIce), water: mixHex(styles.water.fill, '#d7e5e6', freshIce), roof: snow > 0 ? mixHex('#a88063', '#ebeae6', 0.9 * snow) : '', contour: styles.contour.stroke, ...palette };
  }

  setGroundWash(wash: HTMLCanvasElement): void {
    this.groundWash = wash;
  }

  drawScene(scene: RenderScene, view: View, w: number, h: number, dpr: number, settings: V2Settings, appearance: ResolvedAppearance, showLabels: boolean): void {
    const { ground } = appearance;
    if (this.scene !== scene || this.ground !== ground) {
      this.ground = ground;
      this.setWeather(mapWeather(scene.world, settings, ground.season, ground.calendar));
    }
    if (this.scene !== scene || this.showContours !== ground.contours) {
      this.scene = scene;
      this.showContours = ground.contours;
      const features = minimalFeatures(scene.world, scene);
      this.setMap(scene.world.mapSize, this.showContours ? [...fallbackContours(scene), ...features] : features);
    }
    this.draw(view, w, h, dpr, ctx => {
      if (!showLabels || !appearance.cartography.labels) {
        reportDrawnLabels([]);
        return;
      }
      const style = appearance.palette.mapStyle;
      const palette = PALETTES[style];
      const text = appearance.composition.text;
      const labels = buildMapLabels(scene.world, style, palette, text);
      const placed = placeMapLabels(
        labels,
        view,
        w,
        h,
        (value, size, kind) => {
          ctx.font = fontString(kind, size, palette.fontFamily);
          return ctx.measureText(value).width;
        },
        textPlacement(text),
      );
      drawMapLabels(ctx, placed, palette, palette.fontFamily);
      reportDrawnLabels(placed.map(p => p.label.id));
    });
  }

  setMap(size: number, features: Iterable<MinimalFeature>, places: { name: string; point: MinimalPoint }[] = []): void {
    this.size = size;
    this.places = places;
    this.roofColors.clear();
    this.wallWorks.length = this.blocks.length = 0;
    this.waters.river = [];
    this.waters.water = [];
    this.waters.sea = [];
    for (const key of inks) this.paths[key] = new Path2D();
    for (const { layer, points, holes, closed } of features) {
      if (layer === 'wall-work') {
        const path = new Path2D();
        trace(path, points, true);
        for (const hole of holes ?? []) trace(path, hole, true);
        this.wallWorks.push(path);
        continue;
      }
      if (layer === 'block' && this.plan) {
        const path = new Path2D();
        trace(path, points, true);
        for (const hole of holes ?? []) trace(path, hole, true);
        this.blocks.push(path);
        continue;
      }
      const [base, color] = layer.split('#');
      const ink =
        base === 'contour' || base === 'sea' || base === 'water' || base === 'river' || base === 'wall' || base === 'bridge' ? base : /^(major|minor|path|streetMajor|streetMinor)$/.test(base) ? 'road' : base === 'building' || base === 'landmark' ? 'building' : undefined;
      if (!ink) continue;
      const water = ink === 'river' || ink === 'water' || ink === 'sea';
      const path = water ? new Path2D() : this.paths[ink];
      trace(path, points, !!closed);
      for (const hole of holes ?? []) trace(path, hole, true);
      if (water) this.waters[ink].push(path);
      if (ink === 'building' && /^[a-f0-9]{6}$/i.test(color ?? '')) {
        const path = this.roofColors.get(color) ?? new Path2D();
        this.roofColors.set(color, path);
        trace(path, points, !!closed);
        for (const hole of holes ?? []) trace(path, hole, true);
      }
    }
  }

  draw(view: View, w: number, h: number, dpr: number, drawNames?: (ctx: CanvasRenderingContext2D) => void): void {
    this.surface.draw(w, h, dpr, ctx => {
      ctx.fillStyle = '#edece5';
      ctx.fillRect(0, 0, w, h);
      const scale = view.scale,
        x = w / 2 - view.cx * scale,
        y = h / 2 - view.cy * scale;
      ctx.save();
      ctx.transform(scale, 0, 0, scale, x, y);
      ctx.beginPath();
      ctx.rect(0, 0, this.size, this.size);
      ctx.clip();
      ctx.fillStyle = this.colors.paper;
      ctx.fillRect(0, 0, this.size, this.size);
      if (this.groundWash) ctx.drawImage(this.groundWash, 0, 0, this.size, this.size);
      ctx.lineWidth = 0.45 / scale;
      ctx.strokeStyle = this.colors.contour;
      ctx.stroke(this.paths.contour);
      const plan = this.plan;
      if (plan) {
        ctx.lineJoin = 'round';
        ctx.fillStyle = plan.block;
        for (const path of this.blocks) ctx.fill(path, 'evenodd');
        ctx.strokeStyle = plan.bank;
        ctx.lineWidth = plan.width.bank;
        for (const path of [...this.waters.river, ...this.waters.water, ...this.waters.sea]) ctx.stroke(path);
      }
      ctx.fillStyle = this.colors.water;
      for (const path of this.waters.river) ctx.fill(path, 'evenodd');
      for (const path of this.waters.water) ctx.fill(path, 'evenodd');
      ctx.fillStyle = this.colors.sea;
      for (const path of this.waters.sea) ctx.fill(path, 'evenodd');
      if (plan) {
        ctx.lineWidth = plan.width.road + plan.width.casing;
        ctx.strokeStyle = plan.roadEdge;
        ctx.stroke(this.paths.road);
      }
      ctx.lineWidth = plan?.width.road ?? 1.25 / scale;
      ctx.strokeStyle = plan?.road ?? styles.road.stroke;
      ctx.stroke(this.paths.road);
      ctx.lineWidth = 0.85 / scale;
      ctx.fillStyle = styles.bridge.fill;
      ctx.fill(this.paths.bridge);
      ctx.stroke(this.paths.bridge);
      if (this.colors.roof) {
        ctx.fillStyle = this.colors.roof;
        ctx.fill(this.paths.building, 'evenodd');
      }
      for (const [color, path] of this.roofColors) {
        ctx.fillStyle = '#' + color;
        ctx.fill(path, 'evenodd');
      }
      if (plan) ctx.lineWidth = Math.min(0.7, 0.85 / scale);
      ctx.strokeStyle = plan?.roofEdge ?? styles.building.stroke;
      ctx.stroke(this.paths.building);
      ctx.lineWidth = plan?.width.wall ?? Math.max(2 / scale, 2);
      ctx.strokeStyle = plan?.wall ?? styles.wall.stroke;
      ctx.stroke(this.paths.wall);
      ctx.lineWidth = plan ? Math.min(1.15, 1 / scale) : 1 / scale;
      ctx.fillStyle = plan?.wallWork ?? '#d1c5a8';
      for (const path of this.wallWorks) {
        ctx.fill(path, 'evenodd');
        ctx.stroke(path);
      }
      ctx.restore();
      if (drawNames) drawNames(ctx);
      else {
        ctx.font = '12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#30362d';
        for (const { point, name } of this.places) ctx.fillText(name, point.x * scale + x, point.y * scale + y - 5);
      }
    });
  }

  leave(): void {
    this.surface.leave();
  }
}
