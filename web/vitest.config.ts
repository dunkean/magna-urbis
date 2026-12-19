import { defineConfig } from 'vitest/config';

export default defineConfig({
  cacheDir: './out/.vitest-cache',
  test: {
    testTimeout: 60000,
    pool: 'forks',
    minWorkers: 1,
    maxWorkers: 2,
    // Loads the core WASM package in every test file (see the file).
    setupFiles: ['./tests/setup/coreWasm.ts'],
    // Rerun everything only for this package's own manifests and configs: the default
    // '**/package.json/**' also matched untracked package.json files outside web/ and made test:changed run the whole suite.
    forceRerunTriggers: ['**/web/package.json', '**/web/vitest.*.ts', '**/web/tests/setup/**'],
  },
});
