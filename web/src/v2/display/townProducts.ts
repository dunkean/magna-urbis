/** Retained towns and layer visibility for the compositor. */
import type { ExportLayers } from '../../render/exportLayers';
import { createNativeCityMapAsync, type NativeCityMap } from '../nativeCityMap';
import type { CityScene } from '../../render/cityCanvas';
import { volumeTownBuildings } from '../../render/cityDrawOptions';
import type { Town } from './contract';
import type { MapState } from './mapState';

export class TownProducts implements Town {
  city?: NativeCityMap;
  streetFilter?: (street: Pick<CityScene['streets'][number], 'role'>) => boolean;
  constructor(private readonly map: MapState) {}

  async cityPass(): Promise<void> {
    const next = await createNativeCityMapAsync(this.map.world!, () => this.map.invalidate(), !this.map.planarTown && volumeTownBuildings(this.map.resolved) && this.map.resolved?.target === 'view2d', this.streetFilter);
    this.city?.dispose();
    this.city = next;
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
