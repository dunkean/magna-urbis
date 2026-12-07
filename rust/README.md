# Magna Urbis - Rust / WASM engine

**Alpha.** This engine powers Magna Urbis V2: relief, erosion, coasts, hydrology, settlements, regional roads, towns, parcels, programmes and buildings, compiled to WebAssembly for [magna-urbis.org](https://magna-urbis.org/) and as a native local service for the desktop app (`desktop-v2/`). The older TypeScript generators remain in `web/` where they are still faster or not yet ported.

The [main README](../README.md) introduces the project. The long-term goal is integration into [Neural Earth](https://github.com/dunkean/neural-earth), developed in Infinite Map.

## Development

Install the toolchain pinned in `rust-toolchain.toml`, the `wasm32-unknown-unknown` target and `wasm-pack`, then install npm dependencies in `web/`.

From `web/`:

```sh
npm run wasm:terrain   # Compile the WebAssembly module
npm run check:terrain  # Check rustfmt, Clippy and WASM compilation
```

Generated modules are placed in `rust/pkg/wasm/`, which Git ignores. The TypeScript application keeps its own development and build commands without depending on Rust.

`npm run wasm:terrain:release` (also run by `build:terrain`) builds the optimised
browser packages: `pkg/wasm` (single thread, fat LTO) and `pkg/wasm-threads` (shared
memory, rayon pool through wasm-bindgen-rayon, thread-caching allocator, `panic=unwind`;
nightly flags on the pinned toolchain through `RUSTC_BOOTSTRAP=1` and `-Z build-std`,
which needs `rustup component add rust-src`). SIMD and `wasm-opt` showed no speed-up
(`MAGNA_WASM_OPT=1` still runs `wasm-opt -O3`, 9 % smaller).
Pages choose at runtime with `?threads=auto|on|off|pool`: threads when the page is
cross-origin isolated (Vite sends COOP/COEP; on github.io `coi-serviceworker.js`
does it), otherwise single thread; `pool` spreads independent urban work over
several single-thread workers. `window.magnaWasmThreads` shows the mode in use.
In the web studio, `?threads=on&threadCount=16` requests 16 Rayon threads for
generation. The override accepts 1–24, capped at the browser's reported logical core count.

Release builds omit the WebAssembly function names to reduce the first download.
Set `MAGNA_WASM_KEEP_NAMES=1` before building to retain named stacks in the browser profiler.

Two execution profiles are available. The web profile uses WASM and browser graphics. The local
profile connects V2 to the native Rust service. From `web/`, run `npm run dev:v2` for the browser
or `npm run dev:v2:local` for the local profile. The [V2 setup guide](desktop-v2/README.md) covers
the desktop commands and optional runtimes.

`crates/core/` contains the engine without browser dependencies; `crates/wasm/` exposes bindings; `bridge/` temporarily adapts output to the existing interface and renderer. The current renderer is provisional, and the TypeScript model is not imposed as the permanent Rust engine model.

Rust tools can enable the `street-topology` feature of `magna-urbis-core` and call
`urban::street_topology(&layout.streets, town_radius_metres)` to inspect a town's
junctions, street chains, widths and bridge landings. The snapshot uses the street
cleaner's noding rules and keeps handles local to that snapshot. The feature is
off by default, and generation never builds a snapshot automatically.

## Decor catalogue

The V2 dev server serves `web/decors/` as `/decors/`. From `web/`, run
`node scripts/export_decors.mjs --set city` to generate the city catalogue or
`node scripts/export_decors.mjs --set biome` for the climate-zone catalogue.
Use `--index` to rebuild only the index. Neural recipes require the configured neural service.
The catalogue uses the same Rust terrain, settlement and road bridge as the application.

The V2 automation entry is `v2.html?test=1`. See `web/src/v2/testHook.ts` for
generation, stage inspection and frame-readiness calls.

## Neural relief

World offers three sources in the Relief stage:

| Source | Execution | Network profile |
| --- | --- | --- |
| Procedural | Rust/WASM and selected WebGPU stages in the browser | Analytic relief and erosion |
| Neural WASM | Direct WebGPU runtime, through Rust/WASM, in a browser worker | coarse4, NF4 B75 two-step base, distilled decoder |
| Neural Python | PyTorch/CUDA on the local service, port 8793 | coarse4, original one-pass base, distilled decoder |

`npm run wasm:neural` builds the browser adapter and prepares about 162 MB of
external, SHA-256-checked model assets. It reuses the shared runtime and prepared
models from the sibling `../infinite_map` checkout (`wasm/dist/runtime/models`);
it does not use the old Burn browser convolution path. Run Neural Earth's
`npm run build:wasm` first if those prepared models are absent. Browser weights
are cached when storage permits, and only downloaded when that source is used.
The adapter is an optional standalone Cargo workspace: ordinary terrain/houses
builds do not depend on the sibling checkout. Ordinary TypeScript builds
require neither those assets nor Rust.

`npm run neural:python` starts the Python service with the sibling Neural Earth
virtual environment, source and checkpoints; `MAGNA_NEURAL_EARTH` selects another
checkout. Its conditioning is prepared with the same regional Rust sketch as
browser inference, including manual edits. Different base models and numerical
precisions mean the two neural modes are not numerically interchangeable;
the delivered metadata reports backend, profile, precision and stage timings.
Both deliver signed metre elevations over 40 km in a 1024-square raster.

Neuronal Python now offers independent **Coarse**, **Base** and **Décodeur**
choices in **Neural networks**. Nine complete checkpoints, each below 100 MB,
are retained with SHA-256 identities in [`models/neural-earth`](models/neural-earth/README.md).
They include coarse 1/2/4/8 variants, the experimental 18.28 MB residual base,
and the 13.35 MB / 0.86 MB decoders. The residual base uses its actual finite
Tile40 flow and requires Coarse2; incompatible combinations are disabled.
The original large base remains external. Browser inference retains its pinned
coarse4/NF4 B75/decoder profile; these Python choices do not relabel that runtime.

Start V2 from `web/` with `npm run dev:v2` and open `http://127.0.0.1:5174/v2.html`. Select the neural source in **Relief**. The [V2 launch guide](desktop-v2/README.md) covers the browser and Python/CUDA runtimes.

## Neural Earth display style

Select the satellite appearance in V2 to inspect procedural ground materials, water, vegetation and lighting. See the [shared rendering contract](../docs/RENDERING.md).

### Terrain flyover

See the [scientific method note](../docs/methods/render3d-ground.md) for equations,
units, the implemented approximations and their primary references.

In V2, click **3D** to tilt the map. See the [view controls](../docs/V2_ATELIER_FR.md) for navigation.

The former terrain workshop’s **3D** view projected the selected map style, water,
contours and Fantasy illustrations onto a perspective mesh of the retained
Rust/WASM elevations. Drag to move, right-drag or Shift-drag to rotate and
tilt, and use the wheel to approach the ground. Arrow keys move the view;
Shift-arrow keys orient it. **N ↑** faces north, **Fit** frames the map,
and **Relief ×** adjusts the vertical exaggeration without changing elevations.
The camera and 2D/3D mode travel with shared links and workshop sessions.

The view requires WebGL2. Sea and lake surfaces use their water elevations;
changing the style or moving the camera preserves generation. Editing zones,
placing pins, measuring and choosing a crop return to 2D. SVG/PNG exports keep
their cartographic view. The perspective mesh and material refine in quadtree
tiles around the camera, using retained world-space height and material grids.
Render3D reaches 128 CSS pixels per metre in both 2D and 3D; other styles
retain their limit of 8 CSS pixels per metre. Device pixel ratio is preserved
up to 2. Tile caches and background loading
keep memory bounded. Fantasy illustrations remain projected map brushwork.
The original 2D views and **Render** keep their existing surface and material.
The separate **Render3D · Multiscale** style extends Render with world-space
material detail and is also selectable in 2D. Its perspective ground material
evaluates albedo, surface normals and roughness from shared physical structures,
with lighting evaluated in the 3D view. A common CPU/GLSL displacement field
keeps the mesh and material coherent, preserves smooth plains and limits fine
height changes. Coordinates remain in metres before vertical exaggeration.
Compact seeded elliptical clasts supply gravel alongside the analytic noise bands.
The sampled surface is independent of the camera; continuous geometry morphs
and material filtering handle changes in scale. Unresolved slope variation
contributes to roughness instead of disappearing with the last visible octave.
Water, contours and other projected layers arrive as an explicit RGBA overlay,
with real two-texel gutters and premultiplied composition. **Tuiles** displays
tile boundaries without modifying the surface.

The local implementation draws on [Wave Noise (2025)](https://pascalguehl.github.io/siggraph2025-wave-noise/),
[Laplacian texture blending (2025)](https://jcgt.org/published/0014/01/02/) and
[LEADR (2013)](https://perso.liris.cnrs.fr/victor.ostromoukhov/publications/pdf/SAsia2013-LEADR.pdf).
Its bounded spectral detail, band-aware blending and slope-variance filtering
are practical approximations, not complete ports of those papers. It does not
simulate erosion, per-grain shadows or overhangs; geometry remains a heightfield.
The ground BRDF uses GGX, Smith visibility and Schlick Fresnel in linear colour,
with unresolved slope variance broadening its roughness; see
[Filament's shading reference](https://google.github.io/filament/main/filament.html).
This viewer is presentation code in `web/src/ui/terrain3d.ts`, independent of
the engine and the future permanent renderer.

**Raffinement** selects **Source**, **Noise multiscale** or **Neural Earth · CUDA**
for 3D and the explicit Render3D style, including Render3D in 2D. This selection
is saved in links as `refinement3d`. Source retains the original raster; Noise
uses a world-anchored derivative-conditioned surface. Neural Earth requires
the local Python service (`npm run neural:python`) and reuses the updated
upstream `decoder-v12-nyquist-notch` refiner directly: one decoder band at 15 m,
then sparse-convolution detail down to 0.46875 m in the native 40 km coordinate
system. Scaling the map scales these physical spacings. A generated Python
WorldPipeline retains its appearance latents for that decoder band. Procedural,
browser and finite residual-base sources use the same sparse-convolution
method with native terrain roughness, without claiming a second neural decode.
The status reports which path actually ran. Only fine residuals are added to
Magna's retained relief; water generation is preserved. The mesh and material
consume the same haloed, spline-prefiltered tile, and the parent stays visible
until both are ready. Ordinary 2D styles, including Render, keep their original
surface, palette and refinement behavior.

## Painted terrain operations

Generation masks describe semantic regions:
sea, plains, hills, mountains and high mountains. The brush stores operation
weights, not elevations. Brush radius and transition width shape the regions;
the eraser returns to the selected automatic background. **Exemple : côte et
massifs** provides an editable starting layout. Undo/redo and shared links retain
whole applied masks; ungenerated strokes remain drafts.

The procedural Rust simulation uses these weights in its initial noise,
regional uplift, mountain distribution, ridge skeleton and fine detail before
erosion. One shared physical pass joins the result. Sea masks apply a signed
coastal cut. Empty masks restore the ordinary seeded generator. Zoned generation
runs in CPU/WASM; retained sampling and display can use the GPU.

Neural WASM and Python use the same Rust regional profiles to generate mean
height conditioning and local relief constraints from the masks. Local relief
is applied before the base network, so a mountain region is not flattened by a
global plain preset. Both networks generate their own terrain details. The
marine operation also applies to the delivered surface, preserving the painted
sea. The network's coarse cells cover about 7.7 km of its native 40 km surface:
use broad regions. Entering zoned neural generation selects Scale so the whole
mask participates, including on smaller displayed maps; Crop remains selectable.

Zone JSON: `{ "version": 1, "resolution": 128, "weights": [...] }`, with five
interleaved bytes per cell in the order sea/plain/hills/mountains/high-mountains.
Cells are centred, origin north-west. The sum is at most 255; the remainder uses
the automatic background. Valid resolutions are 8–128. Zone exports and links
contain no user-painted height samples. The browser runtime's small local-relief
overlay is installed by `npm run wasm:neural` over generated sources, leaving
the shared upstream implementation unchanged.

Heightmap JSON and grayscale PNG 8/16-bit import, plus JSON/PNG 16-bit export,
remain in a separate expandable section, up to 1024². They exchange existing
rasters; they do not define the zone brushes. Old height sketches and shared
links remain readable. Restart the Python service after updating its code;
older running services are rejected for zoned conditioning.

## Settlement points and regional roads

In V2, **Settlements** places points on the completed map and **Roads** links them. They are separate Rust calls on one
`settlements::Terrain` handle (kept by the WASM worker as `SettlementTerrain`):
road options never move a settlement, and moving a settlement only reroutes.
Both stages reuse the current terrain and water.

**Settlements** (`crates/core/src/settlements/placement.rs`) ports the legacy
planner's suitability scores, central-place spacing and extent exclusions.
Automatic composition uses either a rank-size law (rank *r* holds main ÷ *r*^q
inhabitants, with a density, smallest place and log-normal spread) or the legacy
class bands; counts by class and an editable list remain. Geography weights
(flat ground, buildable land, fresh water, river, coast, flood avoidance,
defensible heights, elevation preference, seed variation), global site-type
multipliers on top of each culture's preferences, clustering towards larger
places and the border margin are exposed. Select a marker or list entry to see
its score terms and edit name, population, class, culture, site preference and
coordinates; markers can be dragged, returned to automatic placement or deleted.

**Roads** (`crates/core/src/settlements/roads/`) link a Delaunay graph's spanning
tree plus shortcuts (network density). Routes are searched most important first
on 24 directions, so switchbacks hold a per-class grade limit on raw ground
heights; long moves are graded along their whole line, and bridges cross at bank
level. Reuse is per road move and cells beside a road cost more, so routes share
trunks instead of running alongside. The search state carries the heading (eight
sectors) and each class has a sharpest turn per move (45° for roads), so a
hairpin is a rounded loop a few cells across and switchback legs never stack one
cell apart; turns cost the square of their angle, more on steep ground, and the
meander noise fades on slopes. Roads therefore follow contours and valleys with
few hairpins rather than zigzagging up steep faces. All routes then merge into
one planar graph (crossings become junctions, chains between junctions become
segments), whose class (highway, main, local, track, trail) comes from the most
important trip carried on the final network. The
development level (primitive, rural, developed, imperial) maps traffic to
classes and surfaces (dirt, gravel, paved, flagstone); a surface can be forced.
Road cultures (`roads/profile.rs`, auto from each link's larger place or forced)
set grades, straightness, meandering, bridge preference, causeways over shallow
lakes and surface bias. Exits run to the cheapest dry cell of the nearest borders.
The **Rendering** section of the Roads stage only redraws: style (by surface,
road atlas, topographic, ink on parchment, minimal), width, opacity, smooth
curves, casing and bridges. It is saved in the shared link.
Lakes, sea and cavern rock block roads except causeway cultures. The routing
raster is capped at 512², independently of camera zoom.

For browser validation, start V2 and use the V2 road review driver, `node scripts/terrain_roads_visual.mjs` from `web/`.

Native invariants (no doubled roads, junctions at every crossing, grades with
switchbacks, culture and level typing, causeways, rank-size law) run from `rust/`
with `cargo test --release -p magna-urbis-core --test settlements`. For a V2 map,
`DUMP=1 node scripts/terrain_roads_visual.mjs` (from `web/`) writes screenshots
and the adapted raster; `cargo run --release -p magna-urbis-core --example
roads_inspect -- <dump.json>` then reports grade bands, doubled length,
switchback shape (hairpins, leg length and spacing, hatched length) and the
steepest stretches.

## Urban stages

**6 · Quartiers et îlots** and **7 · Parcelles** extend the settlement and road
stages with independent native Rust generation calls. Select one settlement
(largest first), or **All**; cultural recipes, fine generation parameters,
separate seeds and display controls are available. Parcel edits retain streets.
See the [urban engine notes](crates/core/src/urban/README.md) and open **Cities** in V2 to inspect the stages.

## Houses

The [house engine](crates/houses/README.md) generates buildings and compounds from the architectural catalogue. Open the building window in V2 to generate or inspect a building. The [WASM crate guide](crates/houses-wasm/README.md) lists the available build and check commands.
