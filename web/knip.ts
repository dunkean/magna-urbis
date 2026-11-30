import { defineConfig } from 'knip/config';

// These tools load named exports through computed browser URLs or tsx's tsImport.
// Keep the edges at symbol granularity so the other exports still get checked.
type DynamicToolImports = [
  // scripts/build_fantasy_painter.mjs exposes this name to the Neural Earth viewer.
  typeof import('../rust/bridge/fantasyPainting').paintingCanvas,
  // scripts/benchmark_compact_terrain.mjs and scripts/check_procedural_stages.mjs
  typeof import('../rust/bridge/terrainCompactErosion').generateCompactTerrain,
  // scripts/houses_render_check.mjs
  typeof import('../rust/bridge/houseRender').renderHouseSvg,
  // rust/scripts/check-house-contract.mjs and rust/scripts/check-house-parity.mjs
  typeof import('../rust/bridge/housesContract').parseHouseBatch,
];

// Knip follows .mjs imports to the implementation. Vitest's TypeScript consumers
// also need the corresponding declarations from these sidecars.
type TestToolDeclarations = [
  // tests/neuralPublication.test.ts
  typeof import('./scripts/neural_publication.d.mts').stageNeuralPublication,
  // tests/surface.repository-snapshot.test.ts
  typeof import('./scripts/surface_repository_snapshot.d.mts').captureSurfaceRepositorySnapshot,
  typeof import('./scripts/surface_repository_snapshot.d.mts').assertFrozenSurfaceSnapshots,
  // tests/v2RuntimeMessageCoverage.test.ts
  typeof import('./scripts/v2_runtime_message_check.d.mts').runtimeMessageSignature,
  typeof import('./scripts/v2_runtime_message_check.d.mts').checkRuntimeMessages,
  typeof import('./scripts/v2_runtime_message_check.d.mts').formatRuntimeMessageFailures,
  typeof import('./scripts/v2_runtime_message_sources.d.mts').runtimeMessageAllowlist,
  typeof import('./scripts/v2_runtime_message_sources.d.mts').rustMessageLiterals,
  typeof import('./scripts/v2_runtime_message_sources.d.mts').bridgeMessageLiterals,
  typeof import('./scripts/v2_runtime_message_sources.d.mts').runtimeMessageSample,
  // scripts/v2_runtime_message_check.d.mts
  import('./scripts/v2_runtime_message_sources.d.mts').RuntimeMessageSource,
];

export default defineConfig({
  workspaces: {
    '.': {
      entry: ['rust/scripts/{houses,terrain,check-house-contract,check-house-parity}.mjs'],
      project: ['rust/bridge/**/*.ts!'],
      // House checks import tsx by its path in web/node_modules. volcanicInitial
      // is a shader entry passed to the local require() collector in terrainErosion.ts.
      ignoreDependencies: ['^tsx$', '^volcanicInitial$'],
    },
    web: {
      entry: ['src/ui/{v2,index,embed}.html!', 'src/ui/{v2,main,mainLocaleEntry}.ts!', 'src/ui/public/{coi-serviceworker,visitor-counter}.js!', 'src/v2/{cityEmbed,cityEmbedOverlay}.ts!', 'scripts/**/*.{ts,js,mjs,cjs,mts,cts}', 'tests/tools/fields_{bench,crop,dev}.ts'],
      project: ['src/**/*.{ts,tsx,js,mjs}!', 'tests/**/*.ts', 'scripts/**/*.{ts,js,mjs,cjs,mts,cts}', 'vite*.ts'],
      // Vite roots (UI and web) and Playwright's intercepted illustration route.
      paths: {
        '/parameterForm.ts': ['./src/ui/parameterForm.ts'],
        '/terrainHeightmap.ts': ['./src/ui/terrainHeightmap.ts'],
        '/illustrationDepth.ts': ['./src/ui/illustrationDepth.ts'],
        '/illustration/index.mjs': ['../illustration/web/index.mjs'],
        '/urbanPanelLocale.ts': ['./src/ui/urbanPanelLocale.ts'],
        '/urbanRenderLocale.ts': ['./src/ui/urbanRenderLocale.ts'],
        '/src/v2/desktopUpdates.ts': ['./src/v2/desktopUpdates.ts'],
        '/src/v2/i18n.ts': ['./src/v2/i18n.ts'],
      },
      // Windows process utilities and the NVIDIA driver utility come from the host.
      ignoreBinaries: ['^taskkill\\.exe$', '^tasklist$', '^nvidia-smi$'],
      vite: { config: ['vite.config.ts', 'vite.v1.config.ts', 'vite.v2.config.ts', 'vite.v2.check.config.ts'] },
      vitest: { config: ['vitest.config.ts', 'vitest.workspace.ts', 'vitest.timing.ts'], entry: ['tests/**/*.test.ts', 'tests/setup/coreWasm.ts'] },
    },
  },
  includeEntryExports: true,
  ignoreIssues: {
    // Produced by web/scripts/wgsl_shaders.ts.
    'web/src/ui/terrainWgsl.generated.ts': ['files', 'exports', 'types', 'duplicates'],
    // Synced by Neural Earth's tools/assets/sync_render_v2.cjs.
    'rust/bridge/terrainRenderV2Environment.ts': ['files', 'exports', 'types', 'duplicates'],
  },
});
