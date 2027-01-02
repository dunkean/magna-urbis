import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { initSync, urban_free_plot } from '../../../rust/pkg/wasm/magna_urbis_wasm.js';
import { DEFAULT_STATE, readAddress, writeAddress, type GalleryState } from '../../src/gallery/address';
import { Builder, keyOf, type Port, type Wanted } from '../../src/gallery/client';
import { produce } from '../../src/gallery/produce';
import type { Answer, Job, Made } from '../../src/gallery/protocol';
import { Review } from '../../src/gallery/review';
import { fixUniforms } from '../../src/render/fixedUniforms';
import { BUILDING_STRIDE } from '../../src/render/world/buildingsMesh';
import { equivalent, functionNamed, functionOf, functionRoles, isPlace } from '../../src/v2/buildingFunctions';
import { builds, buildingTypes, functionOfType, rolesIn, typeShowing, COMMON, CULTURE_ROWS, FAMILIES, isDocumented, shownRows } from '../../src/gallery/rows';
import { freshBase, seedsOf, zoneOf } from '../../src/gallery/seeds';

describe('rows of the gallery', () => {
  it('shows every culture of the app once, common ones first, then by family', () => {
    expect(CULTURE_ROWS.slice(0, COMMON.length).map(row => row.culture)).toEqual([...COMMON]);
    expect(new Set(CULTURE_ROWS.map(row => row.culture)).size).toBe(CULTURE_ROWS.length);
    const order = CULTURE_ROWS.map(row => FAMILIES.indexOf(row.family));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
  it('puts the documented houses first inside each family', () => {
    for (const family of FAMILIES.slice(1)) {
      const documented = CULTURE_ROWS.filter(row => row.family === family).map(row => isDocumented(row.culture));
      expect(documented).toEqual([...documented].sort((a, b) => Number(b) - Number(a)));
    }
  });
  it('searches the names in the language of the page and hides what a culture does not build', () => {
    expect(shownRows('dwelling.house', 'hanse', false).map(row => row.culture)).toContain('hanseatic');
    expect(shownRows('dwelling.house', 'médiné', false, row => (row.culture === 'medina' ? 'Médiné' : row.label)).map(row => row.culture)).toEqual(['medina']);
    const stations = shownRows('for.confine', '', true);
    expect(stations.length).toBeGreaterThan(0);
    expect(stations.length).toBeLessThan(CULTURE_ROWS.length);
    expect(stations.every(row => builds(row.culture, 'for.confine'))).toBe(true);
  });
  it('offers the types that have walls', () => {
    const types = buildingTypes();
    expect(types.map(one => one.type)).toContain('dwelling.house');
    expect(types.flatMap(one => one.roles)).not.toContain('commerce.market');
    expect([...new Set(types.map(one => one.group))]).toEqual(['housing', 'shared', 'trade', 'special']);
  });
});

describe('types by function', () => {
  it('answers with the building the engine gives the culture: the pairs of its own test', () => {
    const rust = readFileSync(new URL('../../../rust/crates/core/src/urban/functions.rs', import.meta.url), 'utf8'),
      pairs = [...rust.matchAll(/\("([a-z.-]+)", "([a-z-]+)", "([a-z.-]+)"\)/g)];
    expect(pairs.length).toBeGreaterThan(12);
    for (const [, role, culture, own] of pairs) expect(equivalent(role, culture), `${role} in ${culture}`).toBe(own);
  });
  it('shows every people its own building of a function, and the others it has for the same use', () => {
    expect(['european-organic', 'chinese', 'inca'].map(culture => rolesIn(culture, 'for.govern')[0])).toEqual(['civic.townhall', 'civic.yamen', 'civic.kallanka']);
    expect(rolesIn('chinese', 'for.great-worship').length).toBeGreaterThan(1);
    for (const { type, group } of buildingTypes()) expect(shownRows(type, '', true).length, type).toBeGreaterThan(group === 'trade' ? CULTURE_ROWS.length - 1 : 0);
    // Nothing of the kind in its towns: the building itself, in its manner. A place never answers for a building.
    expect(equivalent('civic.arena', 'inca')).toBe('civic.arena');
    expect([builds('inca', 'for.play'), rolesIn('inca', 'for.play')]).toEqual([false, ['civic.theatre']]);
    for (const { culture } of CULTURE_ROWS) for (const { type } of buildingTypes()) for (const role of rolesIn(culture, type)) expect(isPlace(role), `${type} in ${culture}`).toBe(false);
  });
  it('lists every building with walls once, under a function named in every language', () => {
    const types = buildingTypes(),
      roles = types.flatMap(one => one.roles);
    expect(new Set(roles).size).toBe(roles.length);
    for (const { type } of types) {
      const name = functionOfType(type);
      if (!name) continue;
      expect(functionNamed(name), type).toBe(true);
      for (const role of functionRoles(name)) expect(functionOf(role)).toBe(name);
      expect(typeShowing(functionRoles(name)[0])).toBe(type);
    }
  });
});

describe('details', () => {
  it('gives the same house more triangles at every step from Low to Ultra', async () => {
    initSync({ module: readFileSync(new URL('../../../rust/pkg/wasm/magna_urbis_wasm_bg.wasm', import.meta.url)) });
    for (const [culture, role] of [
      ['european-organic', 'dwelling.house'],
      ['medina', 'dwelling.house'],
      ['hanseatic', 'dwelling.townhouse'],
    ]) {
      const counts: number[] = [];
      for (const detail of ['flat', 'v2', 'crafted', 'ultra'] as const) counts.push((await produce({ urban_free_plot }, { id: 1, culture, role, seed: '1-1', detail }, 0)).vertices.length / BUILDING_STRIDE / 3);
      for (let i = 1; i < counts.length; i++) expect(counts[i], `${culture} ${counts.join(' ')}`).toBeGreaterThan(counts[i - 1]);
    }
  });
});

describe('programs with fixed inputs', () => {
  it('turns only the named uniforms into constants', () => {
    const source = 'uniform float uRise,uStand;\nuniform highp sampler2D uLook;\nuniform vec3 uHaze;';
    expect(fixUniforms(source, { uStand: '1.', uHaze: 'vec3(0.)' })).toBe('uniform float uRise;const float uStand=1.;\nuniform highp sampler2D uLook;\nconst vec3 uHaze=vec3(0.);');
  });
});

describe('seeds', () => {
  it('draws the same five every time and others for a new base', () => {
    expect(seedsOf('1')).toEqual(['1-1', '1-2', '1-3', '1-4', '1-5']);
    expect(seedsOf(freshBase(() => 0.3))).not.toEqual(seedsOf(freshBase(() => 0.6)));
    expect(zoneOf('dwelling.house', '1-1')).toBe(zoneOf('dwelling.house', '1-1'));
    expect(zoneOf('worship.temple', '1-1')).toBeUndefined();
  });
});

describe('address', () => {
  const types = new Set(['dwelling.house', 'for.worship']),
    cultures = new Set(['medina']);
  it('holds the whole state and keeps the parameters of others', () => {
    const state: GalleryState = { type: 'for.worship', role: 'worship.temple', query: 'mé', detail: 'ultra', wear: 'shabby', view: 'open', seeds: 'ab12c', hide: true, open: { culture: 'medina', seed: 'ab12c-2' }, review: true };
    const text = writeAddress(state, '?lang=fr');
    expect(text).toContain('lang=fr');
    expect(readAddress(text, types, typeShowing, cultures)).toEqual(state);
    expect(writeAddress({ ...DEFAULT_STATE })).toBe('');
  });
  it('falls back on what it knows', () => {
    expect(readAddress('?type=nothing&detail=huge&view=up&open=atlantis~1-1&seeds=<b>', types, typeShowing, cultures)).toEqual(DEFAULT_STATE);
  });
});

describe('builder', () => {
  class Hand implements Port {
    jobs: Job[] = [];
    onmessage: ((event: MessageEvent<Answer>) => void) | null = null;
    postMessage(job: Job): void {
      this.jobs.push(job);
    }
    say(data: Answer): void {
      this.onmessage!({ data } as MessageEvent<Answer>);
    }
    make(job: Job, ms = 5, floats = 100): void {
      this.say({ made: { id: job.id, ms, vertices: new Float32Array(floats), look: new Float32Array(0), named: { first: 0, list: [] } } as unknown as Made });
    }
  }
  const one = (culture: string, seed = '1'): Wanted => ({ culture, role: 'dwelling.house', seed, detail: 'v2' });
  it('makes two at a time and drops what was scrolled past', () => {
    const hand = new Hand(),
      builder = new Builder(hand, () => {});
    builder.want(['a', 'b', 'c', 'd'].map(culture => one(culture)));
    expect(hand.jobs).toHaveLength(0);
    hand.say({ ready: true, ms: 1 });
    expect(hand.jobs.map(job => job.culture)).toEqual(['a', 'b']);
    builder.want([one('z')]);
    hand.make(hand.jobs[0]);
    hand.make(hand.jobs[1]);
    expect(hand.jobs.map(job => job.culture)).toEqual(['a', 'b', 'z']);
    hand.make(hand.jobs[2]);
    expect(builder.busy).toBe(false);
    expect(builder.get(one('a'))).toBeDefined();
  });
  it('lets the slow ones go last', () => {
    const hand = new Hand(),
      builder = new Builder(hand, () => {}),
      list = ['a', 'b', 'c', 'slow', 'd', 'e'].map(culture => one(culture));
    hand.say({ ready: true, ms: 1 });
    builder.want(list);
    for (let i = 0; i < 6; i++) hand.make(hand.jobs[i], hand.jobs[i].culture === 'slow' ? 400 : 5);
    builder.want([one('slow', '2'), one('f'), one('g')]);
    expect(hand.jobs.slice(6).map(job => job.culture)).toEqual(['f', 'g']);
  });
  it('stays under its memory', () => {
    const hand = new Hand(),
      builder = new Builder(hand, () => {}, 1000);
    hand.say({ ready: true, ms: 1 });
    builder.want(['a', 'b', 'c', 'd'].map(culture => one(culture)));
    for (let i = 0; i < 4; i++) hand.make(hand.jobs[i]);
    expect(builder.held).toBeLessThanOrEqual(1000);
    expect(builder.get(one('a'))).toBeUndefined();
    expect(builder.get(one('d'))).toBeDefined();
    expect(keyOf(one('d'))).not.toBe(keyOf({ ...one('d'), inside: true }));
  });
});

describe('review', () => {
  it('keeps its marks and writes one line for each', () => {
    const held = new Map<string, string>(),
      shelf = { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value) },
      review = new Review(shelf);
    review.set({ culture: 'medina', type: 'dwelling.house', seed: '1-2' }, 'no door\nin front');
    review.set({ culture: 'aztec', type: 'dwelling.house' }, '');
    const again = new Review(shelf);
    expect(again.count).toBe(2);
    expect(again.text().split('\n')).toEqual(['culture\ttype\tseed\tnote', 'aztec\tdwelling.house\twhole row\t', 'medina\tdwelling.house\t1-2\tno door in front']);
    again.set({ culture: 'aztec', type: 'dwelling.house' }, undefined);
    expect(new Review(shelf).count).toBe(1);
  });
});
