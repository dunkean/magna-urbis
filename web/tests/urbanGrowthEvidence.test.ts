import { expect, it } from 'vitest';
import { defaultLayoutConfig, normalizeLayoutConfig } from '../../rust/bridge/urbanConfig';
import { urbanControlFields } from '../src/v2/urbanControlSchema';

it('exposes ordinal growth steps and source periods as separate V2 controls', () => {
  const fields = urbanControlFields();
  const growth = fields.find(field => field.path === 'layout.footprint.epochs');
  const period = fields.find(field => field.path === 'layout.programme.period');
  expect(growth).toMatchObject({ section: 'footprint', type: 'number', step: 1, help: expect.stringContaining('no calendar dates') });
  expect(period).toMatchObject({ section: 'programme' });
  const config = defaultLayoutConfig();
  config.footprint.epochs = 4;
  config.programme.period = 'M';
  const restored = normalizeLayoutConfig(JSON.parse(JSON.stringify(config)));
  expect(restored.footprint.epochs).toBe(4);
  expect(restored.programme.period).toBe('M');
});
