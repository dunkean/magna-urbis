import { defineWorkspace } from 'vitest/config';
import { fast } from './vitest.workspace';

// Smoke tier (npm run test:smoke, docs/TESTING.md): the fast project plus the culture invariant suites reduced to the fixed
// sample of tests/cultureCases.ts (MU_TEST_TIER=smoke), enough to catch a crash or a broken invariant in the town generator.
const cultureSuites = ['hamlet', 'village', 'town', 'city'].map(size => `tests/urban.cultures.${size}.test.ts`);

export default defineWorkspace([fast, { extends: './vitest.config.ts', test: { name: 'smoke-cultures', include: cultureSuites, env: { MU_TEST_TIER: 'smoke' } } }]);
