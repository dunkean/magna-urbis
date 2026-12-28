# Repository map

Start with [CONTRIBUTING.md](../CONTRIBUTING.md) for setup and checks. V2 is the supported application on the web and desktop. The studio at `web/src/ui/v2.html` is also the generation and rendering test surface. `web/src/ui/embed.html` is the lightweight city preview entry point used by Azgaar FMG.

## Runtime architecture

The V2 stage registry connects retained products from terrain and hydrology through regional settlement placement, roads and land use, then from town layout through parcels, programme and buildings. Browser workers call the Rust WASM bindings, with shared-memory threads when the page is cross-origin isolated. The Tauri desktop window uses the same V2 interface and calls the bundled Rust procedural service on a free loopback port. [Stage registry](stage-registry-contract.md) · [V2 setup](../rust/desktop-v2/README.md)

The display consumes the retained world. A WebGL2 compositor presents ground tiles and live map layers in overhead and tilted views. A simplified Canvas map uses retained geometry for the overhead fallback. Display changes reuse the existing generation products. [V2 display](../web/src/v2/display/README.md) · [Live compositor](../web/src/render/live/README.md)

Azgaar imports and iframe previews share the conversion from burg metadata and surveys to V2 terrain and urban settings. The preview presents a lightweight plan. The studio uses the same generation inputs to complete the town and its countryside. [Azgaar integration](AZGAAR_EMBED.md)

## Product and shared code

| Location | Responsibility |
| --- | --- |
| `web/src/v2/` | V2 application, editing, project storage and desktop integration |
| `web/src/gen/` | Shared world types, generation orchestration, names and remaining TypeScript generation |
| `web/src/render/` | Shared map and city rendering, including the live WebGL2 compositor |
| `web/src/ui/` | Studio and embed entry points, shared UI and rendering components, and the retained V1 entry point |
| `rust/crates/terrain/` | Terrain, erosion, hydrology and climate |
| `rust/crates/core/` | Resources, settlements, roads and urban generation; re-exports terrain |
| `rust/crates/random/` | Shared deterministic random generation |
| `rust/crates/interiors/` | Floor plans of a building: rooms, doors, windows, stairs and hearths from its outline |
| `rust/crates/core/src/urban/massing/` | Town and standalone building volumes |
| `rust/crates/wasm/`, `rust/crates/interiors-wasm/` | Browser bindings for the procedural engine, buildings and floor plans |
| `rust/bridge/` | TypeScript adapters to Rust/WASM and native services |
| `rust/crates/local/` | Native procedural engine service |
| `rust/desktop-v2/` | Released V2 Tauri application |

Run `npm run dev:v2` from `web/` after preparing its WASM packages. The V2 test hook exposes generation stages, display diagnostics and frame readiness through `?test=1`. [Rust crate guide](../rust/README.md) · [V2 test hook](../web/src/v2/testHook.ts)

## Optional modules

| Location | Responsibility |
| --- | --- |
| `rust/crates/neural/` | Neural terrain implementation and reference tooling |
| `rust/crates/neural-native/`, `rust/crates/neural-wasm/` | Native and browser adapters to the pinned Neural Earth runtime |
| `rust/models/neural-earth/` | Model inventories, profiles, configuration and attribution |
| `python_runtime/` | On-demand management of optional Python environments |
| `illustration/` | Optional local illustration service |

Procedural use requires only the bundled engine. Both Rust neural adapters use the pinned Neural Earth direct GPU runtime and its `coarse4-nf4-b75-t2-decoder` profile. The native executable is bundled with desktop releases. Model files are fetched on demand into the native cache or browser Cache Storage. The separate optional Python/CUDA module uses its own original and compatible experimental checkpoints. Building the neural adapters requires the Neural Earth checkout at `../infinite_map`. [Pinned desktop profile](../rust/models/neural-earth/desktop-profile.json) · [Desktop release guide](DESKTOP_RELEASE.md)

## Workshops and experiments

| Location | Status and entry point |
| --- | --- |
| `rust/desktop/` | Retired Tauri shell source for the former workshops |
| `web/src/surface/`, `surface/` | Surface interchange contracts, adapters and asset preparation for renderer experiments |
| `viewer-local/` | Experimental Godot/Terrain3D SurfaceWorld viewer; see its [README](../viewer-local/README.md) |
| `godot-render/` | Separate Godot rendering experiment, launched by `Test-Render.ps1` |
| `rust/experiments/` | Isolated research experiments |
| `tools/namebench/` | Import/export tooling for the embedded name data |

Keep these components until their callers, fixtures and maintained use have been checked. Deleting an experiment also requires updating its launchers, documentation and asset attribution. The V1 product is maintained in the [separate V1 repository](https://github.com/dunkean/magna-urbis-v1).

## Tests, documentation and assets

- `web/tests/` and the Rust crates' tests hold executable regressions and reproducible fixtures.
- `web/scripts/` contains development, build, release and validation commands; consult its [command guide](../web/scripts/README.md). Root `scripts/` contains asset, license and neural-release preparation tools.
- `docs/` holds current guides, interface specifications and scientific references. Dated studies state a historical scope; the [documentation index](README.md) identifies maintained entry points.
- `docs/scientific/` contains the illustrated atlas and architectural catalogue. Commit source changes together with the regenerated bilingual HTML. [Documentation build](scientific/README.md)
- `assets/`, renderer asset directories, `licenses/` and `THIRD_PARTY_NOTICES.md` retain source assets and their attribution. Check provenance and consumers before moving or deleting them.
- `rust/pkg/`, `rust/target/`, `web/dist*`, `web/out/` and other ignored output directories are generated locally. A clean clone must recreate required build products; do not commit caches or captures to make a test pass.

## Making a cleanup change

Keep each change reviewable: identify the current entry point, search imports and script callers, remove the obsolete implementation and update its references together. A missing static import alone is insufficient evidence for workers, dynamically loaded modules or tools launched by command. Preserve regression fixtures, model manifests and license records. Include the relevant check results in the pull request, and identify hardware-dependent checks that were not run.
