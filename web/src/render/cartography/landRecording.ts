import { mapDrawing } from '../style';
import { RecordingContext, type RecordedSection } from '../gpu/recorder';
import { forestLandPaint, getLanduseForestTone } from '../landuseForestTone';
import { LAND_ORDER, type Scene } from '../scene';
import { seasonInkOf } from '../seasonPalette';
import type { CartographyContext } from './context';
import type { VectorFrame } from './frame';
import { paintLandUseSteps } from './landuse';
import { literalPalette } from './bandRecording';
import type { Palette } from '../styles';

/** The op and blending choices of a land pass; its actual pigments are all colour slots. */
export function landRecordingLook(p: Palette): string {
  const drawing = mapDrawing(p);
  return JSON.stringify([!!drawing.engravedVegetation, !!drawing.flatLanduse, p.landBlend, p.landOpacity, forestLandPaint(p).alpha, p.furrowAlpha, p.stripAlpha, p.furlongAlpha, !!p.tex.garden, p.landClasses]);
}

/** Keep land geometry across looks while giving each drawing its own pigments. */
export class LandRecording {
  private entry?: { world: CartographyContext['world']; scene: Scene; brushes: CartographyContext['brushes']; key: string; section: RecordedSection; furrows: number };

  *paint(c: CartographyContext, f: VectorFrame): Generator<void> {
    const rec = f.ctx;
    if (!(rec instanceof RecordingContext) || !f.luOn) {
      yield* paintLandUseSteps(c, f);
      return;
    }
    const { world, scene, brushes, pal } = c,
      r = f.budgetRect;
    // View and target size determine the recorded transform, budget rectangle bounds the field
    // detail. The scene and source determine the map clip, widths, paint margins and geometry.
    const kinds = !c.activeLight && c.deps.fullLanduse ? LAND_ORDER.filter(c.deps.fullLanduse).join(',') : '*';
    const key = JSON.stringify([f.view.cx, f.view.cy, f.sc, f.dpr, f.cssW, f.cssH, f.rect, r, c.activeLight, kinds, !!c.deps.groundTrees?.(), getLanduseForestTone(), landRecordingLook(literalPalette(pal))]);
    const e = this.entry;
    if (e && e.scene === c.scene && e.world === c.world && e.brushes === c.brushes && e.key === key) {
      const ops = e.section.ops.map(op => {
        if (op.type !== 'fill' && op.type !== 'stroke') return op;
        const paint = op.paint,
          name = paint.kind !== 'pattern' && paint.slot && seasonInkOf(paint.slot);
        if (!name) return op;
        const slot = c.ink(name);
        if (paint.slot === slot) return op;
        return { ...op, paint: { ...paint, slot, rgba: slot.rgba } };
      });
      rec.appendSection({ ...e.section, ops });
      f.fs.furrowsDrawn = (f.fs.furrowsDrawn ?? 0) + e.furrows;
      return;
    }
    this.entry = undefined;
    const before = f.fs.furrowsDrawn ?? 0;
    const section = yield* rec.captureSection(paintLandUseSteps(c, f));
    if (section && c.pal === pal && c.scene === scene && c.world === world) this.entry = { world, scene, brushes, key, section, furrows: (f.fs.furrowsDrawn ?? 0) - before };
  }
}
