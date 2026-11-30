# Development scripts

Run from `web/`; install the declared dependencies first. Browser scripts require installed Chrome/Edge via Playwright. They write evidence under `out/`. Commands that need an existing app server, native engine or GPU say so below.

## Entry points

Use the commands in [`package.json`](../package.json) for application builds, development servers and test suites. The [contribution guide](../../CONTRIBUTING.md) describes setup and verification. Desktop publication follows the [release guide](../../docs/DESKTOP_RELEASE.md) and its existing GitHub Actions workflow.

- `v2.mjs` launches or builds the V2 web, local-engine and desktop profiles.
- `v2_version.mjs`, `v2_release_resources.mjs`, `v2_release_check.mjs`, `v2_portable.mjs` and `v2_neural_release.mjs` maintain desktop versioning, resources and release assets.
- `neural_*` and `illustration*` include the optional module launchers, model tooling and their checks. Optional models and runtimes are separate from the procedural application.
- Asset packers, fixture generators and offline replay tools remain beside their callers and tests. Check each script's arguments and required inputs before running it.

The V2 dev server supplies the local catalogue at `/decors/`. Use `export_decors.mjs`
to create it, `capture_roads.mjs` to collect native replay inputs, and
`generate_surface_source.mjs` to run the fresh neural surface proof. Catalogue and
display tools take `V2_BASE` or their documented URL option for a different server.

The v7 review sheet drivers and their input tables live in [`scripts/sheets/`](sheets/REGEN-README.md). From `web/`, run `node scripts/sheets/run.mjs village medina` for a town or `node scripts/sheets/megapoles.mjs european-organic` for a megacity. From the repository root, `node web/scripts/sheets/regen.mjs --plan-only` writes the full regeneration plan under `web/out/v7regen/` without launching a browser. Direct captures go to `web/out/planches-styles-v7/` by default.

The render board identifies each shot by style ID and zoom. Use `--compare-to <label>` to link matching shots from a previous board.

## Checks and display measurements

| When                     | Command / script                                                                                            | Checks and requirements                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before a commit          | `npm run format:check`, `npm run typecheck`, `node node_modules/vitest/vitest.mjs run tests/canvas.test.ts` | Formatting (280 columns), types, generated-world canvas/label regression. No server or GPU. Run other unit files for the code changed.                                                                                                                                                                                                                                                |
| Before publication       | `npm run check:display -- --origin http://127.0.0.1:5174`                                                   | Default map; satellite/parchment × wheel-in, wheel-out, pan, slow wheel. Every display decision compositor active/no reason; all ground/overlay/city/text layers live together ≥95%; compositor CPU p95 <4 ms; no long task >100 ms, slow unit or page error. Missing telemetry fails. Needs the app server, native engine on `:8791`, **RTX 4090 and Chrome**; no server is started. |
| Display work             | `node scripts/nav_fps_probe.mjs <label> --origin <server> --modes compositor,fallback`                      | Full navigation, rest/capture and moving screenshots, CPU/GPU samples. Same native/GPU requirements; `--profile web` uses browser generation. `--scenario short` skips screenshots and extra gestures. `--towns N` pins N town-class settlements and zero other classes/isolated sites.                                                                                               |
| Read measurements        | `node scripts/nav_fps_table.mjs <label>`                                                                    | Reads `out/nav-fps/<label>/{compositor,fallback}.json`; no browser/server/GPU. Uncapped rAF throughput is not monitor scan-out FPS; GPU timers are separate.                                                                                                                                                                                                                          |
| UI changes / publication | `npm run test:v2:browser`                                                                                   | Real controls, per-town edits, SVG/PNG/crop/heightmap exports, project/recipe imports, disk cache, mobile layout. Existing server (`MAGNA_V2_URL`, default `:5174`), Chrome/Edge (`MAGNA_BROWSER_CHANNEL`); local profile exposes TypeScript engine choices. Native engine not used for generation; no specific GPU required. Updated by source review only in this round.            |
| Publication packaging    | `v2_static_check.mjs`, `v2_release_check.mjs`                                                               | Built-site/subpath smoke; desktop resources/installers respectively. Need built artifacts; static smoke starts its own server/browser. Read script arguments before running. These do not replace the display gate.                                                                                                                                                                   |

Policy URLs: compositor adds nothing; fallback adds `?display=fallback`. An older build may ignore that parameter: inspect the recorded policy before comparing modes; the publication gate requires complete current telemetry. All probe waits are bounded, Chrome closes in `finally`, and forced cleanup targets only newly started Chrome children of this Node process. Do not wrap browser scripts in shell timeouts or kill unrelated browsers.

Known stale selectors (quick source audit, 2026-11-18; **not fixed or browser-validated**):

| Scripts                                                                                                                                 | Broken assumption                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `v2_compose_browser_check.mjs`, `v2_feature_check.mjs`, `v2_locale_check.mjs`, `v2_rust_browser_check.mjs`, `v2_render_modes_check.mjs` | Removed `#tab-terrain` / `#tab-settlements`, removed `#town-count`, or hidden staged controls.                                   |
| `v2_platform_check.mjs`, `v2_progress_check.mjs`                                                                                        | Wait/click hidden `#terrain-only`.                                                                                               |
| `v2_contours_check.mjs`, `v2_editing_check.mjs`, `v2_move_check.mjs`, `v2_route_check.mjs`                                              | Wait for removed `#map-name`; contours also selects removed `#export-style`.                                                     |
| `v2_region_quick_check.mjs`, `v2_terrain_controls_check.mjs`                                                                            | Removed `#terrain-extent-auto`; obsolete `#expert-open` ancestor-details / `.control-scroll` assumptions.                        |
| `v2_region_stages_check.mjs`, `v2_sections_check.mjs`                                                                                   | Relief stage rows moved into `#relief-advanced` themes; old `#row-relief-*`, `#map-subtitle` or three-family layout assumptions. |
| `v2_render_export_check.mjs`                                                                                                           | Scope fields under `#render-settings` after the controls were rehomed into stages/popovers.                                      |
| `v2_relief_paint_check.mjs`                                                                                                             | Removed `#relief-draw-open` (current button: `#relief-symbolic-open`).                                                           |
| `v2_city_seeds_check.mjs`                                                                                                               | Clicks hidden `#cities-select-none`.                                                                                             |
| `v2_workbench_layout_check.mjs`                                                                                                         | Removed `.settlement-counts` / `[data-setting-path="placement.counts.village"]`; demographics owns counts.                       |
| `v2_workbench_check.mjs`                                                                                                                | Selects `rust` in web-profile `#exec-engine`, whose options are auto/CPU/GPU.                                                    |

Other `v2_*_check.mjs` scripts were skimmed for selectors, not certified current. Historical display/renderer assertions may also need revision after the display cleanup; a passing unit suite does not validate browser scripts.

## Keeping scripts maintainable

Keep a script here when it serves a current command, a reproducible fixture or asset pipeline, or a reusable diagnostic. Document its inputs and environment requirements; accept explicit paths for external data rather than relying on a developer's checkout or an old `out/` campaign.

One-off investigations tied to private captures, a single user URL, or frozen local executables belong in ignored working directories. Completed campaign scripts can be recovered from Git history when needed; they do not need permanent entry points or compatibility wrappers. Preserve maintained regression fixtures, shared audit helpers, scientific sources and asset/license provenance when retiring a campaign.
