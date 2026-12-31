import { paintGround } from './matter';
import { paintCourses, paintCrowns, paintDoorsteps, paintProps, placePropsSteps } from './props';
import type { BattleScene } from './scene';
export interface PaintJob {
  blob: Blob;
  scene: BattleScene;
  ground: boolean;
  props: boolean;
  squares?: number;
}
/** Direction and length of the shadow of one metre of height, as the houses of the map throw theirs. */
const SHADOW: readonly [number, number] = [0.62, -0.42];
export function* paintDetails(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, scene: BattleScene, look: Omit<PaintJob, 'blob' | 'scene'>, scale: number): Generator<void> {
  if (look.ground) yield* paintGround(ctx, scene);
  ctx.setTransform(scale, 0, 0, scale, -scene.rect.x * scale, -scene.rect.y * scale);
  if (look.ground) yield* paintCourses(ctx, scene.sheds);
  if (look.props) {
    yield* paintDoorsteps(ctx, scene, SHADOW);
    const props = yield* placePropsSteps(scene);
    yield* paintProps(ctx, props, SHADOW);
  }
  // Over the goods, which stand under the leaves.
  if (look.ground) yield* paintCrowns(ctx, scene, SHADOW);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export function grid(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, scale: number, look: { squares?: number }) {
  const canvas = ctx.canvas;
  if (look.squares) {
    const step = look.squares * scale;
    ctx.beginPath();
    for (let x = step; x < canvas.width - 1; x += step) (ctx.moveTo(Math.round(x), 0), ctx.lineTo(Math.round(x), canvas.height));
    for (let y = step; y < canvas.height - 1; y += step) (ctx.moveTo(0, Math.round(y)), ctx.lineTo(canvas.width, Math.round(y)));
    ctx.strokeStyle = 'rgb(20 16 10 / 0.34)';
    ctx.lineWidth = Math.max(1, step / 60);
    ctx.stroke();
  }
}
