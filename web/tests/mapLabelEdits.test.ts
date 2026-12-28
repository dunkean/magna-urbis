import { describe, expect, it } from 'vitest';
import { applyLabelEdits, labelCandidates } from '../src/v2/mapLabels';
import type { World } from '../src/gen/types';
import { labelGroups, queueNameRedraw } from '../src/v2/mapLabelEditor';
import { drawnLabelIds, onDrawnLabelsChange, reportDrawnLabels } from '../src/v2/drawnLabels';
import { nextToponymVisibility, toggleToponymVisibility, toponymVisibility } from '../src/v2/toponymOverrides';
import { defaultSettings } from '../src/v2/settings';
import { buildMapLabels, placeMapLabels } from '../src/render/mapLabels';
import { PALETTES } from '../src/render/styles';
import { defaultText } from '../src/render/textLayer';

describe('authored map labels', () => {
  it('groups the list by named feature and finds accented names without accents', () => {
    const labels = (['town', 'quarter', 'street', 'river', 'peak', 'building'] as const).map((kind, i) => ({ id: kind, kind, anchor: { x: 0, y: 0 }, text: ['Aubrac', 'Quais', 'Rue du blé', 'Bléone', 'Crête', ''][i] }));
    const grouped = (term: string, filter = 'all') =>
      labelGroups(
        labels,
        filter,
        term,
        c => c.kind,
        () => true,
      );
    expect([...grouped('')].filter(([, group]) => group.length).map(([id]) => id)).toEqual(['places', 'districts', 'streets', 'water', 'relief', 'unnamed']);
    expect([...grouped('BLE').values()].flat().map(c => c.text)).toEqual(['Rue du blé', 'Bléone']);
    expect([...grouped('ble', 'water').values()].flat()).toEqual([labels[3]]);
  });

  it('updates the stored eye state off-screen and redraws once the edit is idle', async () => {
    const settings = defaultSettings();
    const target = { id: 'river:off-screen', kind: 'river' };
    reportDrawnLabels(['river:in-frame']);
    expect(drawnLabelIds()?.has(target.id)).toBe(false);
    let busy = true;
    const delivered: string[] = [];
    const redraw = queueNameRedraw(() => busy);
    const clickEye = () => {
      toggleToponymVisibility(settings, target, drawnLabelIds()?.has(target.id));
      redraw.request(() => delivered.push(toponymVisibility(settings, target.id)));
    };

    clickEye();
    expect(settings.naming?.labels?.[target.id]?.hidden).toBe(false);
    clickEye();
    expect(settings.naming?.labels?.[target.id]?.hidden).toBe(true);
    await Promise.resolve();
    expect(delivered).toEqual([]);
    busy = false;
    redraw.flush();
    await Promise.resolve();
    expect(delivered).toEqual(['hide']);
  });

  it('updates subscribers when the presented ids change and uses them only for the Auto action', () => {
    const issued: boolean[] = [];
    reportDrawnLabels([]);
    const unsubscribe = onDrawnLabelsChange(() => issued.push(!!drawnLabelIds()?.has('street:1')));
    try {
      reportDrawnLabels(['street:1', 'street:1', undefined]);
      reportDrawnLabels(['street:1']);
      reportDrawnLabels([]);
      expect(issued).toEqual([true, false]);
      expect(nextToponymVisibility('auto', true)).toBe('hide');
      expect(nextToponymVisibility('auto', false)).toBe('show');
      expect(nextToponymVisibility('auto', undefined)).toBe('show');
      expect(nextToponymVisibility('show', false)).toBe('hide');
      expect(nextToponymVisibility('hide', true)).toBe('show');
    } finally {
      unsubscribe();
    }
  });

  it('forces a street excluded by zoom and uses the automatic zoom thresholds again on reset', () => {
    const id = 'street:1';
    const source = {
      names: {
        entries: [
          {
            id,
            kind: 'street',
            text: 'High Street',
            rank: 1,
            anchor: { x: 500, y: 500 },
            path: [
              { x: 0, y: 500 },
              { x: 1000, y: 500 },
            ],
          },
        ],
      },
    } as unknown as World;
    const shown = (scale: number, style: 'parchment' | 'night', edit?: Parameters<typeof applyLabelEdits>[1], text = defaultText()) => {
      const world = structuredClone(source);
      applyLabelEdits(world, edit);
      const labels = buildMapLabels(world, style, PALETTES[style], text);
      return placeMapLabels(labels, { scale, cx: 500, cy: 500 }, 500, 300, (s, px) => s.length * px * 0.6).map(label => label.label.id);
    };
    expect(shown(0.01, 'parchment')).toEqual([]);
    expect(shown(0.5, 'parchment')).toEqual([id]);
    expect(shown(0.01, 'parchment', { [id]: { hidden: false } })).toEqual([id]);
    expect(shown(0.01, 'night', { [id]: { hidden: false } })).toEqual([id]);
    expect(shown(0.5, 'parchment', { [id]: { hidden: true } })).toEqual([]);
    expect(shown(0.01, 'parchment', { [id]: { hidden: false } }, defaultText({ visible: false }))).toEqual([]);
    expect(shown(0.01, 'parchment', { [id]: { anchor: { x: 510, y: 500 } } })).toEqual([]);
    expect(shown(0.5, 'parchment', { [id]: { anchor: { x: 510, y: 500 } } })).toEqual([id]);
  });

  it('overwrites generated labels and adds free and native parcel labels', () => {
    const world = {
      names: {
        family: 'english',
        town: 'Town',
        entries: [
          {
            id: 'n1',
            kind: 'river',
            text: 'River',
            rank: 0,
            anchor: { x: 1, y: 2 },
            path: [
              { x: 1, y: 2 },
              { x: 3, y: 4 },
            ],
          },
        ],
      },
      debug: {
        v2RustCities: {
          main: {
            layouts: [],
            partitions: [
              {
                key: 'main',
                parcels: [
                  {
                    id: 'p1',
                    shape: {
                      outer: [
                        { x: 0, y: 0 },
                        { x: 2, y: 0 },
                        { x: 2, y: 2 },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    } as unknown as World;
    const parcel = labelCandidates(world).find(c => c.kind === 'parcel')!;
    applyLabelEdits(world, { n1: { text: 'New river', anchor: { x: 5, y: 6 }, style: { color: '#123456', size: 1.5 } }, [parcel.id]: { text: 'Garden' }, 'free:one': { kind: 'free', text: 'Note', anchor: { x: 7, y: 8 } } });
    expect(world.names!.entries.map(e => e.text)).toEqual(['New river', 'Garden', 'Note']);
    expect(world.names!.entries[0]).toMatchObject({ anchor: { x: 1, y: 2 }, labelAnchor: { x: 5, y: 6 }, labelStyle: { color: '#123456', size: 1.5 } });
    expect(buildMapLabels(world, 'parchment', PALETTES.parchment).find(label => label.id === 'n1')).toMatchObject({ x: 5, y: 6, path: undefined });
    expect(world.names!.entries[1].anchor.x).toBeCloseTo(4 / 3);
  });

  it('ignores vanished toponym edits without visiting unrelated candidates', () => {
    const world = {
      names: { entries: [] },
      get roads() {
        throw new Error('Unrelated road scan');
      },
      get landuse() {
        throw new Error('Unrelated land-use scan');
      },
    } as unknown as World;
    applyLabelEdits(world, { 'peak:gone': { text: 'Old Summit' }, 'field:gone': { hidden: true } });
    expect(world.names!.entries).toEqual([]);
  });
});
