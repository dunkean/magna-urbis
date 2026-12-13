import { describe, expect, it } from 'vitest';
import type { World } from '../src/gen/types';
import { LABEL_FONTS } from '../src/render/labelStyles';
import { buildMapLabels, estimateWidth, placeMapLabels } from '../src/render/mapLabels';
import { placedMapLabelsSvg } from '../src/render/svgLabels';
import { PALETTES } from '../src/render/styles';
import { decodeCityCode, encodeCityCode } from '../src/v2/cityCode';
import { applyLabelEdits, applyRpgPins } from '../src/v2/mapLabels';
import { parseProject, serializeProject } from '../src/v2/project';
import { defaultSettings } from '../src/v2/settings';
import { resetToponymName } from '../src/v2/toponymOverrides';

const nameId = 'settlement:main';
const point = { x: 100, y: 120 };
function fixture(): World {
  return {
    names: { family: 'english', town: 'Arches', entries: [{ id: nameId, kind: 'town', rank: 0, text: 'Arches', anchor: { ...point } }] },
    settlements: [{ key: 'main', name: 'Arches', population: 9500, center: { ...point } }],
  } as unknown as World;
}

describe('V2 map typography and annotations', () => {
  it('lets an individual style override category settings per property across map styles', () => {
    const world = fixture();
    const options = defaultSettings();
    options.naming = {
      labelTypography: { places: { family: 'georgia', size: 2, color: '#b02020', bold: true } },
      labels: { [nameId]: { style: { family: 'monospace', bold: false, caps: 'upper' }, description: 'Harbour & market', activity: 'Trade' } },
    };
    const restored = parseProject(serializeProject(options)).settings;
    const shared = decodeCityCode(encodeCityCode(options)).settings;
    expect(shared.naming?.labels).toEqual(options.naming.labels);
    expect(shared.naming?.labelTypography).toEqual(options.naming.labelTypography);
    applyLabelEdits(world, restored.naming?.labels);
    applyRpgPins(world, restored.naming);

    for (const pal of Object.values(PALETTES)) {
      const base = buildMapLabels(fixture(), pal.name, pal)[0];
      const labels = buildMapLabels(world, pal.name, pal);
      expect(labels[0].st).toMatchObject({ family: LABEL_FONTS.monospace, color: '#b02020', minPx: base.st.minPx * 2, bold: false, caps: 'upper' });
    }
    const pal = PALETTES.parchment;
    const placed = placeMapLabels(buildMapLabels(world, pal.name, pal), { cx: point.x, cy: point.y, scale: 0.6 }, 700, 500, estimateWidth);
    const svg = placedMapLabelsSvg(placed, pal);
    expect(svg).toContain('font-family="\'Courier New\', monospace"');
    expect(svg).toContain('<desc>Harbour &amp; market\nTrade</desc>');
    expect(svg).toContain('ARCHES');
  });

  it('keeps metadata through a name reset and follows the original place anchor when it moves', () => {
    const options = defaultSettings();
    options.naming = {
      labels: { [nameId]: { text: 'Renamed', description: 'A piece of furniture', activity: 'Trade', anchor: { x: 10, y: 20 } } },
      rpgLabels: true,
      rpgPins: [{ id: 'fountain', kind: 'fountain', text: 'Fountain', description: 'Stone', x: 110, y: 130, place: { id: nameId, dx: 10, dy: 10 }, zoom: { minScale: 0.3, maxScale: 0.9 } }],
    };
    const restored = parseProject(serializeProject(options)).settings;
    resetToponymName(restored, { id: nameId });
    expect(restored.naming?.labels?.[nameId]).toMatchObject({ description: 'A piece of furniture', activity: 'Trade' });
    const world = fixture();
    world.names!.entries[0].anchor = { x: 190, y: 260 };
    applyLabelEdits(world, restored.naming?.labels);
    applyRpgPins(world, restored.naming);
    expect(world.mapAnnotations?.pins).toMatchObject([{ x: 200, y: 270, description: 'Stone', zoom: { minScale: 0.3, maxScale: 0.9 } }]);
    expect(restored.naming?.rpgPins?.[0]).toMatchObject({ x: 110, y: 130 });
  });

  it('uses the independent pixel-per-metre range for population markers', () => {
    const world = fixture();
    applyRpgPins(world, { populationMarkers: { enabled: true, minScale: 0.3, maxScale: 0.6 } });
    const labels = buildMapLabels(world, 'parchment', PALETTES.parchment);
    const placed = (scale: number) => placeMapLabels(labels, { cx: point.x, cy: point.y, scale }, 700, 500, estimateWidth);
    expect(placed(0.2).map(p => p.label.id)).toEqual([nameId]);
    const visible = placed(0.6);
    expect(visible).toMatchObject([
      { label: { id: nameId } },
      { label: { id: 'population:main', text: '9,500' }, symbol: { anchor: point } },
    ]);
    expect(visible[1].symbol!.y).toBeGreaterThan(visible[0].cy + visible[0].size * 0.62 + visible[1].symbol!.r);
    expect(placed(0.7).map(p => p.label.id)).toEqual([nameId]);
  });
});
