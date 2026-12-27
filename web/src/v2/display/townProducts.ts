/** Retained towns and layer visibility for the compositor. */
import type { ExportLayers } from '../../render/exportLayers';
import { createNativeCityMapAsync, type NativeCityMap } from '../nativeCityMap';
import type { CityScene } from '../../render/city/model/contract';
import type { Town } from './contract';
import type { MapState } from './mapState';
import { activityScene } from '../activitySites';
import { buildingPaints } from '../buildingPalettes';

export class TownProducts implements Town {
  city?: NativeCityMap;
  streetFilter?: (street: Pick<CityScene['streets'][number], 'role'>) => boolean;
  constructor(private readonly map: MapState) {}

  async cityPass(): Promise<void> {
    // Interactive views request roof detail as they need it, so switching to another town presentation keeps the same map.
    const world = this.map.world!;
    const next = this.map.scene?.cities.length || activityScene(world) ? await createNativeCityMapAsync(world, !this.map.planarTown && this.map.resolved?.target === 'view2d', this.streetFilter) : undefined;
    next?.paint(this.paints());
    this.city?.dispose();
    this.city = next;
  }
  private readonly paints = () => buildingPaints(this.map.world!, this.map.settings?.palettes);
  /** The user's roof and wall colours on the towns already built: no pass runs for them. */
  repaint(): void {
    this.city?.paint(this.paints());
  }

  private cityVisibility?: { layers: Partial<ExportLayers>; shown: Partial<ExportLayers> };
  /** The layers the town of the view on screen is drawn with: one object per set of export layers, which the live
   * town layer compares. */
  shownLayers(): Partial<ExportLayers> {
    if (this.cityVisibility?.layers !== this.map.exportLayers) this.cityVisibility = { layers: this.map.exportLayers, shown: { ...this.map.exportLayers, labels: false } };
    return this.cityVisibility.shown;
  }
  dispose(): void {
    this.city?.dispose();
  }
}
