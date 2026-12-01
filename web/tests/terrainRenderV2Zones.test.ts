import { describe, expect, it } from 'vitest';
import { CLIMATE_ZONES } from '../../rust/bridge/terrainClimate';
import { renderV2ZoneUniform } from '../../rust/bridge/terrainRenderV2Zones';

describe('Render v2 climate zone table', () => {
  it('maps an absent zone to 0 and each zone to its index + 1', () => {
    expect(renderV2ZoneUniform(undefined)).toBe(0);
    CLIMATE_ZONES.forEach((zone, i) => expect(renderV2ZoneUniform(zone)).toBe(i + 1));
  });
});
