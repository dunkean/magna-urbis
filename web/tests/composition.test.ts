import { TEXT_GROUPS } from '../src/render/textLayer';
import { buildMapLabels, placeMapLabels, estimateWidth, type MapLabelWorld } from '../src/render/mapLabels';
import { placedMapLabelsSvg } from '../src/render/svgLabels';
import { PALETTES } from '../src/render/styles';
import { tileRoadVisible, drawTileRoads } from '../src/render/tileNetworks';
import { describe, expect, it, vi } from 'vitest';
import { resolveStyle } from '../src/render/style/resolve';
import { groundVariants, STYLE_IDS, presetComposition, validateComposition, withGroundVariant, type CompositionRecipe } from '../src/render/composition';
import { ROOF_MODES } from '../src/render/roofMode';

const resolve = (composition: CompositionRecipe, target: 'view2d' | 'view3d' = 'view2d') => resolveStyle({ style: 'parchment', composition }, { mapStyle: 'parchment' }, { nativeCities: true }, target);
const edit = (id: Parameters<typeof presetComposition>[0], change: (c: CompositionRecipe) => void) => {
  const c = presetComposition(id);
  change(c);
  return c;
};
const moved = (a: CompositionRecipe, b: CompositionRecipe) => {
  const x = resolve(a).keys,
    y = resolve(b).keys;
  return (Object.keys(x) as (keyof typeof x)[]).filter(key => x[key] !== y[key]);
};

describe('render composition', () => {
  it('validates Minimal and resolves its independent path, palette and optional layers', () => {
    const c = presetComposition('minimal');
    expect(() => validateComposition(c)).not.toThrow();
    expect(c.ground).toEqual({ look: 'minimal', variant: 'minimal', contours: false });
    expect(c.effects.relief).toBe(true);
    expect(c.vegetation.look).toBe('none');
    expect(c.landuse).toMatchObject({ rural: 'off', urban: 'off' });
    expect(c.buildings).toMatchObject({ visible: true, look: 'footprints' });
    expect(resolve(c).city.layers).toMatchObject({ blocks: true, parcels: true, parcelOverlay: true, lotEnclosures: false });
    expect(c.annotations).toEqual({ legend: false, cartouche: false });
    expect(
      Object.entries(c.text.groups)
        .filter(([, visible]) => visible)
        .map(([group]) => group),
    ).toEqual(['places']);
    c.effects.ambience = 'night';
    c.effects.relief = true;
    c.landuse.rural = 'categorical';
    c.landuse.classes = { forest: false };
    c.landuse.opacity = 0.65;
    expect(() => validateComposition(c)).not.toThrow();
    for (const target of ['view2d', 'view3d', 'export'] as const) {
      const r = resolveStyle({ style: 'minimal', composition: c }, { mapStyle: 'parchment' }, { nativeCities: true }, target);
      expect(r.styleId).toBe('minimal');
      expect(r.palette.mapStyle).toBe('minimal');
      expect(r.traits.family).toBe('map');
      expect(r.composition.ambience).toBe('day');
      expect(r.ground.layers.relief).toBe(true);
      expect(r.composition.landuse.classes.forest).toBe(false);
    }
    expect(resolve(c).composition.buildings.look).toBe('footprints');
    const invalid = structuredClone(c);
    invalid.ground.variant = 'missing' as never;
    expect(() => validateComposition(invalid)).toThrow();
  });

  it('fills a valid recipe from every preset', () => {
    for (const id of STYLE_IDS) {
      const c = presetComposition(id);
      expect(() => validateComposition(c), id).not.toThrow();
      expect(groundVariants(c.ground.look)).toContain(c.ground.variant);
      expect(!!c.buildings.edges, id).toBe(id === 'atlas' || id === 'painted-map');
    }
  });
  it.each(ROOF_MODES)('resolves the %s building detail from the browser in both views, low at Light quality', roof => {
    const c = presetComposition('parchment'),
      at = (target: 'view2d' | 'view3d', effectiveQuality: 'full' | 'light' = 'full') => resolveStyle({ style: 'parchment', composition: c }, { mapStyle: 'parchment' }, { nativeCities: true }, target, { buildingDetail: roof, effectiveQuality });
    expect(at('view2d').composition.buildings.roof).toBe(roof);
    expect(at('view3d').composition.buildings.roof).toBe(roof);
    expect(at('view2d', 'light').composition.buildings.roof).toBe('minimal');
  });
  it('keeps roof edges apart from the detail level and rejects a non-boolean', () => {
    const c = edit('parchment', recipe => {
      recipe.buildings.edges = true;
    });
    expect(() => validateComposition(c)).not.toThrow();
    expect(resolve(c).composition.buildings).toMatchObject({ roof: 'v2', edges: true });
    c.buildings.edges = 'yes' as never;
    expect(() => validateComposition(c)).toThrow('buildings.edges');
  });
  it('draws the mixed recipe on the same ground with its canonical detailed 2D buildings', () => {
    const r = resolve(
      edit('parchment', c => {
        c.vegetation.look = 'procedural-canopy';
        c.landuse.rural = 'categorical';
        c.buildings.look = 'footprints';
      }),
    );
    expect(r.ground.style).toBe('parchment');
    expect(r.composition.vegetation).toMatchObject({ procedural: true, cartographic: false });
    expect(r.composition.landuse.rural).toBe('categorical');
    expect(r.city.buildingStyle).toBe('cartographic');
    expect(r.composition.buildings.look).toBe('detailed-volumes');
  });
  it('keeps semantic data on a material ground', () => {
    const r = resolve(
      edit('satellite', c => {
        c.landuse.rural = 'subtle';
      }),
    );
    expect(r.composition.landuse.rural).toBe('subtle');
    expect(r.composition.vegetation.procedural).toBe(true);
  });
  it('moves only the semantic key for opacity and looks', () => {
    const base = edit('atlas', () => {});
    expect(
      moved(
        base,
        edit('atlas', c => {
          c.landuse.opacity = 0.9;
        }),
      ),
    ).toEqual(['semantic']);
    expect(
      moved(
        base,
        edit('atlas', c => {
          c.landuse.rural = 'subtle';
          c.landuse.urban = 'categorical';
        }),
      ),
    ).toEqual(['semantic']);
  });
  it('leaves the other passes alone when one is hidden or changed', () => {
    const base = presetComposition('parchment');
    expect(
      moved(
        base,
        edit('parchment', c => {
          c.buildings.edges = true;
        }),
      ),
    ).toEqual(['city']);
    expect(
      moved(
        base,
        edit('parchment', c => {
          c.networks.roads.visible = false;
        }),
      ),
    ).not.toContain('forest');
    expect(
      moved(
        base,
        edit('parchment', c => {
          c.networks.roads.visible = false;
        }),
      ),
    ).not.toContain('semantic');
  });
  it('keeps the night ambience on a natural ground without a limitation', () => {
    expect(
      resolve(
        edit('atlas', x => {
          x.effects.ambience = 'night';
        }),
      ).ground.style,
    ).toBe('night');
    const c = edit('satellite', x => {
      x.effects.ambience = 'night';
    });
    expect(resolve(c).composition.limitations.map(l => l.pass)).not.toContain('ambience');
    expect(resolve(c).composition.recipe.effects.ambience).toBe('night');
  });
  it('lists the styles, a cadastre default variant and validated global effects', () => {
    expect(STYLE_IDS).toEqual(['minimal', 'atlas', 'cadastre', 'topographic', 'satellite', 'satellite-2', 'painted-map', 'parchment', 'parchment-ink', 'illustration']);
    expect(groundVariants('cadastre')[0]).toBe('cadastre');
    expect(resolve(presetComposition('parchment')).stack.material).toMatchObject({ kind: 'paper', params: { paperMarks: { pastel: 0.5, shadow: 0 } } });
    expect(resolve(presetComposition('parchment-ink')).stack.material).toMatchObject({ kind: 'paper', params: { paperMarks: { pastel: 0, shadow: 0.8 } } });
    expect(presetComposition('cadastre').ground.variant).toBe('cadastre');
    expect(presetComposition('atlas').effects).toMatchObject({ ambience: 'day', season: 0.5, relief: true });
    for (const bad of [
      (c: CompositionRecipe) => {
        c.effects.season = 1.1;
      },
      (c: CompositionRecipe) => {
        c.effects.lighting.azimuth = 361;
      },
      (c: CompositionRecipe) => {
        c.effects.lighting.elevation = 4;
      },
    ])
      expect(() => validateComposition(edit('atlas', bad))).toThrow('effects');
    expect(resolve(presetComposition('atlas')).composition.limitations.map(l => l.field)).not.toContain('composition.effects.season');
    expect(resolve(presetComposition('satellite')).composition.limitations.map(l => l.field)).not.toContain('composition.effects.season');
  });
  it('changes the ground variant without touching the other passes', () => {
    const next = withGroundVariant(presetComposition('cadastre'), 'render-v2');
    expect(next).toMatchObject({ preset: 'cadastre', ground: { look: 'satellite', variant: 'render-v2' }, landuse: { rural: 'categorical' }, buildings: { look: 'footprints' } });
  });
});

describe('independent text composition', () => {
  it('moves only the overlays key for every text setting', () => {
    const base = presetComposition('parchment');
    const changes: ((c: CompositionRecipe) => void)[] = [
      c => {
        c.text.visible = false;
      },
      c => {
        c.text.look = 'sans';
      },
      c => {
        c.text.size = 1.8;
      },
      c => {
        c.text.density = 'high';
      },
      c => {
        c.text.halo = 'strong';
      },
      ...TEXT_GROUPS.map(group => (c: CompositionRecipe) => {
        c.text.groups[group] = false;
      }),
    ];
    for (const change of changes) expect(moved(base, edit('parchment', change))).toEqual(['overlays']);
    expect(base.annotations).not.toHaveProperty('labels');
  });
  it('validates the complete group table and finite size bounds', () => {
    for (const size of [0.6, 1.8])
      expect(() =>
        validateComposition(
          edit('cadastre', c => {
            c.text.size = size;
          }),
        ),
      ).not.toThrow();
    for (const size of [0.59, 1.81, NaN, Infinity])
      expect(() =>
        validateComposition(
          edit('cadastre', c => {
            c.text.size = size;
          }),
        ),
      ).toThrow('text.size');
    const c = presetComposition('cadastre');
    delete (c.text.groups as Partial<typeof c.text.groups>).pins;
    expect(() => validateComposition(c)).toThrow('text.groups.pins');
  });
  it('filters name sources, site markers and RPG pins independently and caches equivalent palettes', () => {
    const world: MapLabelWorld = {
      names: {
        family: 'french',
        town: 'Test',
        entries: [
          { id: 'river', kind: 'river', text: 'River', rank: 0, anchor: { x: 100, y: 100 } },
          { id: 'street', kind: 'street', text: 'Street', rank: 0, anchor: { x: 120, y: 100 } },
          { id: 'castle', kind: 'castle', text: 'Castle', rank: 0, anchor: { x: 140, y: 100 } },
        ],
      },
      site: { center: { x: 200, y: 200 } },
      mapAnnotations: { enabled: true, pins: [{ id: 'quest', kind: 'quest', text: 'Quest', x: 160, y: 100 }] },
    };
    const text = presetComposition('parchment').text,
      pal = PALETTES.parchment;
    text.levels = { ...text.levels, pins: 100 };
    text.groups.water = false;
    text.groups.pins = false;
    const labels = buildMapLabels(world, pal.name, pal, text);
    expect(labels.map(l => l.kind)).toEqual(['street', 'castle']);
    expect(buildMapLabels(world, pal.name, { ...pal }, { ...text, groups: { ...text.groups } })).toBe(labels);
    text.groups.pins = true;
    expect(buildMapLabels(world, pal.name, pal, text).map(l => l.kind)).toEqual(['street', 'castle', 'rpg:quest', 'site']);
  });
  it('shares explicit fonts, size and night contrast with SVG', () => {
    const text = presetComposition('atlas').text;
    text.look = 'sans';
    text.halo = 'strong';
    text.size = 1.5;
    const world: MapLabelWorld = { mapAnnotations: { enabled: true, pins: [{ id: 'pin', kind: 'label', text: 'Readable', x: 200, y: 200 }] } };
    const labels = buildMapLabels(world, 'night', PALETTES.night, text),
      st = labels[0].st;
    expect(st.family).toContain('sans-serif');
    expect(st.color).toBe('#f2e9cc');
    expect(st.halo).toBe('#111d2b');
    const normal = buildMapLabels(world, 'night', PALETTES.night, { ...text, size: 1 });
    expect(st.minPx).toBe(normal[0].st.minPx * 1.5);
    const placed = placeMapLabels(labels, { cx: 200, cy: 200, scale: 1 }, 800, 600, estimateWidth);
    const svg = placedMapLabelsSvg(placed, PALETTES.night);
    expect(svg).toContain('sans-serif');
    expect(svg).toContain('stroke="#111d2b"');
    expect(svg).toContain('fill="#f2e9cc"');
  });
  it('retains roads that cross a tile without any vertex inside, and skips empty tiles', () => {
    const road = {
        path: [
          { x: -100, y: 50 },
          { x: 200, y: 50 },
        ],
        widths: [3, 3],
        rank: 1,
        role: 'regional',
      },
      box = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    expect(tileRoadVisible(road, box, 1)).toBe(true);
    expect(tileRoadVisible({ ...road, path: road.path.map(p => ({ ...p, y: 500 })) }, box, 1)).toBe(false);
    const ctx = {
      strokes: 0,
      setLineDash() {},
      stroke() {
        this.strokes++;
      },
      beginPath() {},
      moveTo() {},
      lineTo() {},
    };
    drawTileRoads(ctx as unknown as CanvasRenderingContext2D, [], box, 1);
    expect(ctx.strokes).toBe(0);
    drawTileRoads(ctx as unknown as CanvasRenderingContext2D, [road], box, 1);
    expect(ctx.strokes).toBe(2);
  });
});
