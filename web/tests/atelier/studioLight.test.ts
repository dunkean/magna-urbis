import { afterEach, describe, expect, it } from 'vitest';
import { CLOSE_LIGHT_GLSL } from '../../src/render/closeLighting';
import { setBuildingDetailPreference } from '../../src/render/displayQuality';
import type { MaterialLight } from '../../src/render/live/materialLight';
import { frameStudio, studioChoice, studioLevel } from '../../src/render/studioLight';
import { LIGHT_TONE_GLSL, STUDIO_TONE_GLSL } from '../../src/render/studioTone';
import { ROOF_MODES } from '../../src/render/roofMode';
import { studioEffects, updateEffects, visualEffects } from '../../src/render/visualEffects';
import { WORLD_BUILDING_FS, WORLD_HOUSE_FS, WORLD_STUDIO_FS } from '../../src/render/world/buildingsShader';

const day = { direction: [-0.5, -0.5, 0.707], fill: [0, 0, 1], strength: 1, exaggeration: 1, night: false, heightMin: 0, heightSpan: 1 } as MaterialLight;

describe('studio lighting', () => {
  afterEach(() => {
    updateEffects('ultra');
    setBuildingDetailPreference('v2');
  });

  it('is off at every detail level until the user switches it on', () => {
    for (const mode of ROOF_MODES) {
      for (const name of studioEffects) expect(visualEffects(mode)[name]).toBe(false);
      expect(studioChoice(mode)).toBeUndefined();
    }
    expect(studioLevel('ultra')).toBe(true);
    updateEffects('ultra', { studioSun: true });
    expect(studioChoice('ultra')?.studioSun).toBe(true);
    expect(studioChoice('crafted')).toBeUndefined();
    updateEffects('ultra');
    expect(studioChoice('ultra')).toBeUndefined();
  });

  it('shows only by day, tilted, in full quality and in a style lit by the sun', () => {
    setBuildingDetailPreference('ultra');
    expect(frameStudio(true, 'full', day)).toBeUndefined();
    updateEffects('ultra', { studioSun: true });
    expect(frameStudio(true, 'full', day)?.studioSun).toBe(true);
    expect(frameStudio(false, 'full', day)).toBeUndefined();
    expect(frameStudio(true, 'light', day)).toBeUndefined();
    expect(frameStudio(true, 'full', { ...day, night: true })).toBeUndefined();
    expect(frameStudio(true, 'full', { ...day, strength: 0 })).toBeUndefined();
    expect(frameStudio(true, 'full', { ...day, mode: 'hillshade' })).toBeUndefined();
    expect(frameStudio(true, 'full', { ...day, mode: 'unlit' })).toBeUndefined();
    expect(frameStudio(true, 'full', undefined)).toBeUndefined();
  });

  it('keeps its code out of the programs of the map without options', () => {
    for (const source of [WORLD_BUILDING_FS, WORLD_HOUSE_FS]) expect(source).not.toMatch(/uStudio|studioLight|studioDisplay/);
    expect(WORLD_STUDIO_FS).toContain('uStudio.x>0.');
  });

  it('applies one tone curve, after every amount of light and every change of pigment', () => {
    const main = WORLD_STUDIO_FS.slice(WORLD_STUDIO_FS.indexOf('void main()'));
    expect(main.match(/studioDisplay\(/g)).toHaveLength(1);
    const at = main.indexOf('studioDisplay(');
    for (const earlier of ['lightAmounts(reliefNormal', 'roofSnow(', 'vec3 pigment=rgb']) {
      expect(main.indexOf(earlier)).toBeGreaterThan(0);
      expect(main.indexOf(earlier)).toBeLessThan(at);
    }
    expect(main.indexOf('float haze=')).toBeGreaterThan(at);
  });

  it('has one set of light amounts and one tone curve for the workshop, the near houses and the studio light', () => {
    expect(CLOSE_LIGHT_GLSL).toContain(LIGHT_TONE_GLSL);
    expect(STUDIO_TONE_GLSL).toContain('lightCurve(');
    // The workshop compiles the same text as the map: no variant of it behind a define.
    expect(LIGHT_TONE_GLSL).not.toContain('#if');
    for (const source of [WORLD_HOUSE_FS, WORLD_STUDIO_FS]) {
      for (const once of ['void lightAmounts(', 'vec3 lightCurve(', 'vec3(1.63,1.325,.998)', 'vec3(.40,.51,.685)', '1.17-.34*aside']) expect(source.split(once)).toHaveLength(2);
      const light = source.slice(source.indexOf('vec3 inspectionLight('));
      expect(light.slice(0, light.indexOf('\n}'))).not.toMatch(/vec3\([\d.]/);
    }
  });
});
