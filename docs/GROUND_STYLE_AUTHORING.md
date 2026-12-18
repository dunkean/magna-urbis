# Author a V2 ground style

Start at the [style specifications](../web/src/render/style/README.md) to find the preset, concrete ground variant and inherited palette. Use the [ground baker guide](../web/src/render/ground/README.md) to find the family's passes and [V2 display](../web/src/v2/display/README.md) to follow the revision to its first presented frame. The pass model follows the [decisions after review](GROUND_STYLE_COMPOSITION_DESIGN.md#7-decisions-after-review).

## Follow an edit to the tile

[spec.ts](../web/src/render/style/spec.ts) defines `PresetSpec`, `GroundSpec`, the resolved stack and `MaterialRecipe`. [The style registry](../web/src/render/style/index.ts) maps a preset such as `satellite` to its starting variant `render-v2` and registers that variant's ground spec. Preset choices may supply a different variant, for example `satellite/render3d`. Keep the public `satellite` identifiers in recipes, test fixtures and URLs.

[resolve.ts](../web/src/render/style/resolve.ts) applies palette inheritance, ambience and appearance overrides to produce the stack. `prepareMaterialRecipe` binds it to the retained terrain's seed, climate, water and other world inputs. [registry.ts](../web/src/render/ground/registry.ts) takes the first matching family in descending priority order. Plain Physical has priority 1, Physical Looks takes other non-cavern Physical recipes, and Cavern claims Underdark. Add a routing case to the [family test](../web/tests/groundFamilies.test.ts) if the predicate changes.

The final pass writes three [RGBA8 planes](../web/src/render/ground/glsl/planes.glsl). Here is what to inspect when a change reaches the tile.

| Plane | Channels |
|---|---|
| 0 | Albedo RGB and canopy |
| 1 | Normal XY and 16-bit height packed in blue and alpha |
| 2 | Liquid, ice, snow and roughness |

### Change only the Atlas relief palette

1. In [Atlas](../web/src/render/style/styles/atlas.ts), find the `hypso` ramp passed to `derivePalette`. It inherits Parchment tokens and overrides the Atlas-specific values. Change the first stop's colour, for example from `#79b072` to `#81b879`. Keep the stop position at 0. [Paper ground](../web/src/render/ground/modules/paper/paperGround.glsl) supports eight stops.
2. Select Atlas on the retained surface board. The resolver sets the paper recipe's ramp. [paper.ts](../web/src/render/ground/modules/paper/paper.ts) binds its positions and RGB values, `paper-ground` paints the ramp and `paper-finish` encodes the planes. The family stays `paper`. The [style resolution test](../web/tests/styleResolution.test.ts) covers the resolver.
3. Use `--fixture surface --styles atlas` in the [bake pair](#bake-timing-and-plane-parity). Check plane 0 for the intended lowland shift and compare planes 1 and 2 byte for byte. The pass list and compiled shader sizes should agree.

### Change the Painted woods brush choice

1. In [Painted Map](../web/src/render/style/styles/painted-map.ts), add `groundParams: { paintedStamps: { brushSalt: 913 } }` to `ground`. The [parameter definition](../web/src/render/ground/modules/painted/painted.params.ts) defaults this unsigned hash salt to 912. `brushSalt` changes the brush selected for the tree cell. `woodsSalt`, `hedgeSalt` and `hedgeBreakSalt` govern different parts of its placement and hedges.
2. The resolver validates the override for `paintedMap` and the module binds `uPaintedStamps_brushSalt`. [paintedTrees.glsl](../web/src/render/ground/modules/painted/paintedTrees.glsl) uses it at `paintPick`. Follow [painted-map.ts](../web/src/render/ground/families/painted-map.ts) from `painted-trees` to `water0/1` and then to `painted-compose`. Compare the `painted-map` fixture at town scale and close up, including the canopy channel and adjacent water. Use [groundParams.test.ts](../web/tests/groundParams.test.ts) for the override and [groundPainted.test.ts](../web/tests/groundPainted.test.ts) for brush selection.
3. To edit the artwork, find the family ranges in [atlas.json](../web/src/render/assets/painted-trees/runtime/atlas.json) and the corresponding [32 px](../web/src/render/assets/painted-trees/runtime/trees-32.png) and [64 px](../web/src/render/assets/painted-trees/runtime/trees-64.png) source cells. [paintedAtlas.ts](../web/src/render/ground/modules/painted/paintedAtlas.ts) checks both dimensions and builds the 4, 8 and 16 px levels with coverage-weighted shading. It uploads one stacked atlas and a flora selection table. Keep the 16-column, 10-row grid and its mip offsets in agreement with [paintedCommon.glsl](../web/src/render/ground/modules/painted/paintedCommon.glsl). Recheck the first and last rows at every mip when changing the layout.

### Add an Autumn Watercolour look

1. Create `style/styles/autumn-watercolour.ts` with a `GroundSpec` that inherits the Painted Map ground. Give the definition and labels their own ID and name. Set `fixedSeason: 0.72` and `groundParams: { paintedWash: { broadWavelength: 430 } }` on the new spec. Keep the `paintedMap` paint definition so `prepareMaterialRecipe` continues to emit `paintedMap`. The default wash wavelength is 380 m and the same shader already binds it as a uniform.
2. Add `autumn-watercolour` to [TerrainStyle](../web/src/render/terrainStyle.ts) and register the exported ground in `GROUND_STYLES` in [style/index.ts](../web/src/render/style/index.ts). For a top-level selector entry, export a `PresetSpec` based on the Painted Map preset, give it the new label and `variants: ['autumn-watercolour']`, then add it to `presets` in the same registry. `StyleId` and the selectors derive from this registry.
3. Check that the preset resolves to the new variant and still selects the `painted-map` family. Add the expected variant, recipe and family to the [surface bench matrix](../web/scripts/ground-compare/fixtures/bench.json) to capture the new look. Use the existing `painted-map` fixture as a control for unchanged Painted output. Capture the new look in its own run and review it alongside the control at the same camera. `--compare` expects the same selections in both manifests.

## Parameters, modules and passes

[params.ts](../web/src/render/ground/params.ts) pairs a validated type and default with each plain GLSL uniform. The [parameter registry](../web/src/render/ground/paramRegistry.ts) currently permits seven groups.

| Recipe kind | Groups |
|---|---|
| `paintedMap` | `paintedPigment`, `paintedWash`, `paintedStrokes`, `paintedRock`, `paintedStamps` |
| `paper` | `paperMarks`, `paperScallops`, `paperRock` |

A new colour, wavelength or salt belongs in a plain uniform if the existing shader can use it. If you need new shader code, export a named [GroundModule](../web/src/render/ground/module.ts) from `ground/modules/`. The eager [module registry](../web/src/render/ground/moduleRegistry.ts) rejects duplicate names. Declare the calls into other modules in `requires`, the shared grids in `inputs` and the values in `uniforms(context)`. Use `textures(context)` when the module owns data such as a brush atlas or river capsules. The baker waits for required textures and owns the upload for the active revision. The assembler also includes dependencies implied by GLSL grid accessors. Use the [assembly tests](../web/tests/groundAssemble.test.ts) to check the full sampler set.

Add a pass when a stage needs its own intermediate or separating heavy code is necessary for the driver's compile budget. For example, a brush overlay on Paper needs the finished paper colour and a place to write the brush contribution before encoding. Express the ordering in the family's pass list. Declare the producer's output and the later pass's `reads` with their actual names and formats. Keep a skip's readers guarded by the same condition. The last pass encodes the three final planes. The shared land/water canvas is `water0/1`, and the world fields used by Physical are currently `world0` (`rgba32ui`) and `world1` (`rg32ui`). Their codecs and manual interpolation preserve values across pass boundaries. Preserve the explicit pass graph and family module substitutions described in the [design decisions](GROUND_STYLE_COMPOSITION_DESIGN.md#7-decisions-after-review).

The Rust [Illustration stamp placement](../rust/crates/terrain/src/material/brushes/placement.rs) and [clearance](../rust/crates/terrain/src/material/brushes/clearance.rs) still run through the [stamp worker](../web/src/v2/display/stampPlan.worker.ts). The GPU `illustration-wash` pass makes the ground planes. The former Rust per-pixel ground kernel was removed. Its file names in GLSL comments identify parity sources, and the previous pass comparisons are recorded under `web/out/gpu-bake` in the audit workspace.

### Shader costs and comments

FXC on ANGLE D3D11 can spend far more time on shader structure than on a similarly sized source. In the B land experiment, dynamic indexing in `occPaint` took 10,987 ms cold. Flattening the crown loop brought the crown pass from 1,335 ms to 734 ms. In the C water experiment, a rolled monolith still took 18,912 ms. The separated river, fresh, surface, ice and compose measurements were 199, 212, 426, 235 and 222 ms. These are historical examples from `web/out/gpu-bake/B-fxc.md` and `C-fxc.md`. Use a uniform-bounded rolled loop where appropriate, avoid dynamic indexing of local arrays and inspect repeated inlining of heavy calls. Requalify both backends. Target roughly 500 ms per D3D11 pass and investigate passes around or above 1 s using a same-session baseline.

Use the repository's [280-column Prettier configuration](../.prettierrc.json). Comments should explain the reason for a packed format, the match between a skip and its readers, or the measurements that justify a pass split. Keep palette changes in the style file and the lifetime of those values at the binding site.

## Qualification runbook

### Default iteration gate

Use the [quick gate](../web/scripts/quick_check.mjs) for everyday renderer and style changes. Run it from the repository root with a fresh production V2 bundle for the revision you are checking. Use the full paired qualification below before a release.

```powershell
$env:MAGNA_BUILD_REGISTER = 'D:/workspace/self/magna-urbis/BUILD_COORDINATION.md'
node web/scripts/quick_check.mjs --dist web/dist-v2
```

Pass `--tree <tree>` when the production bundle needs another checkout's Vite configuration and installed dependencies. The gate starts its own production preview in the registered GPU window. It uses ANGLE D3D11 on the RTX 4090, one page at a time. It generates one surface world in Minimal, checks all seven families for current visible completion and GL or link errors, and reports Satellite zoom, pan and zoom-out settle times. Topographic covers Flat. Cavern uses a separate, smaller Underdark region.

The last step opens a fresh Chrome profile with the shader disk cache disabled, sets Satellite before generation and reports the time for Region, Settlements and Cities. It records when the first ground warm-up draw starts relative to the Cities stage returning. An active look can warm while the stages are still running, so the offset describes overlap. Each step prints one result line, and any failure returns a nonzero exit. The target for the entire gate, including preview startup, is under ten minutes.

### Interaction performance gate

Run the [felt gate](../web/scripts/felt_check.mjs) against a production V2 build before qualifying renderer performance. The runner captures the candidate in a fresh, headed Chrome session on the RTX 4090 with ANGLE D3D11 and compares it with the stored production reference in `web/out/perf-reference`. That reference was captured once with the same fixture and UI actions. See the [navigation performance protocol](NAVIGATION_PERF_PROTOCOL.md) for when to recapture it. With no `--dist`, the runner expects the candidate to be serving at the given localhost URL already.

```powershell
$env:MAGNA_BUILD_REGISTER = 'D:/workspace/self/magna-urbis/BUILD_COORDINATION.md'
node web/scripts/felt_check.mjs --url http://127.0.0.1:5328/ --dist web/dist-v2
node web/scripts/felt_check.mjs --url http://127.0.0.1:5328/ --dist web/dist-v2 --resolution 1440p --gpu-throttle
```

The default viewport is 1920×1080 at DPR 1.5. `--resolution` also accepts `1440p` and `4k`. `--gpu-throttle` adds 2× CDP CPU throttling, compared against a reference captured with the same profile. The extra pixels and slower CPU stress fill and submission budgets on the same physical GPU. Use that result as a stress check for lower-powered machines, including laptops and the RTX 3090.

After generating and framing the town, the gate sends trusted CDP wheel and mouse events on a fixed clock. The map receives fast wheel bursts at varying intervals and drags that decelerate toward release. The pointer stays inside the viewport. The wide flings use three consecutive strokes with the mouse repositioned between strokes, like lifting it at the edge of a pad.

| Gesture | Input |
|---|---|
| Zoom-out and sweep | 11 notches in 350 ms, then a two-stroke sweep of about 1.5 map widths starting 8 ms after the last notch |
| Fling west, east and diagonal | Three separate 300 ms flings of 2.3–2.4 map widths, each in a different direction |
| Cursor zoom zigzags | Four alternating 9-notch bursts at different cursor anchors, 300 ms per burst |
| Whole map and corner dive | A 13-notch burst toward map fit, followed by a 13-notch dive at an upper-right anchor |
| Tilt orbit and zoom | Three fast right-button orbits interleaved with 10- and 12-notch bursts at different anchors |

The script returns to the town for the existing style, season and tree checks. It records planned event timing, trusted wheel and drag delivery on both targets, and camera ranges and first-observed baked tile coordinates on the local build. The traces show whether input travelled as intended and reached new ground.

Time to sharp for a gesture runs from the last input dispatch to the last meaningful change in CDP screencast pixels. A change must exceed 12 levels in an RGB channel across at least 0.15% of sampled map pixels. The script confirms 1.8 s of visual quiet and observes at least 2 s after release. It counts animation-frame intervals over 33 ms during input and in that first 2 s, and records the longest gap through visual quiet.

For each fast gesture, the candidate must become sharp within 1.2× production plus 200 ms, capped at 1.8 s after release. The combined slow-frame count must stay within the ceiling of 1.2× production plus two.

| Candidate frame share | During input | First 2 s after release |
|---|---:|---:|
| Blank ground | 5% | 0% |
| Stand-in or blurry ground in the top view | 90% | 40% |
| Missing vectors | 25% | 5% |

Coverage shares come from the candidate's frame-state hook. A coarser tile counts as both a stand-in and blurry. A held look or fallback presenter can count as a stand-in without being blurry. Public production supplies timing and input delivery. All candidate rows require composed coverage with no blank, held or missing-vector frames in the final 500 ms. The longest allowed frame gap remains 100 ms outside generation.

The style and setup checks retain the input-to-settle limit of 1.2× production plus 100 ms and a slow-frame allowance of the ceiling of 1.2× production plus one. Their top-down stand-in and missing-vector limits are 55% and 10%. When Painted map is absent from public production, its candidate limits are 2 s and three slow frames. The gate exits with a nonzero status on failure. Allow up to six minutes per capture plus waits for shared hardware.

The candidate capture and the verdict JSON are written under `web/out/fb2`. A missing settle sample fails the corresponding interaction, apart from the Painted map case above. Use `--capture-reference` to capture production into a new dated reference file. Run `--gl-audit` on a local sourcemapped production build to record GL call sites, transfer bytes and layer rebuilds without applying the timing gate. Append `?debug=gl` to that local URL only when investigating GL error flags.

Run `--flicker` on a local production build to trace the same replay without the timing gate. It matches CDP screenshot regions that visibly change and return within one second with per-frame presenter and layer changes. The trace also records trusted input targets, pointer capture, and the viewer and presented camera positions. View the ranked sources and raw events together when several layers change on the same frame.

### Prepare the shared inputs

These are Windows PowerShell examples. Invoke the tools **from the repository root**. Use the [tracked board recipe](../web/scripts/ground-compare/fixtures/recipe.json), [camera file](../web/scripts/ground-compare/fixtures/cameras.json) and [bench expectations](../web/scripts/ground-compare/fixtures/bench.json) on both sides. The surface board is a 6 km estuary with one 20,000-resident town. The Underdark board uses a 3.2 km world with a 1,200-resident Drow town and tiles near the cavern floor. Illustration uses the real V2 JSON recipe editor to choose `fantasy-color` under a custom Parchment look. The bench requires an `illustration` recipe with a colour wash and a `cavern` family with a Physical cavern recipe, respectively.

Install the lockfile dependencies with `npm ci` in `web/` and have desktop Chrome available for Playwright's `chrome` channel. Reuse prepared WASM packages for the exact Rust sources, profiles and features, with their JS loaders in `rust/pkg/`. The source-budget tests use the shared Vitest setup. For an end-to-end comparison, obtain the exact production V2 `dist` for each revision, including `v2.html`, assets and the build manifest. Check the build register's available artifacts first. If artifacts are absent, enter the request in its build queue. The supervisor prepares them in one batch using `npm run prepare:v2` and, for the production bundle, `npm run build:v2` from `web/`. See the [V2 preparation guide](../rust/desktop-v2/README.md).

Use the shared `BUILD_COORDINATION.md` in the main checkout. These tools default to the register at the harness checkout's root. Set the path explicitly for worktrees. Reserve an RTX 4090 (device `0x2684`) window after builds finish. The tools use `%TEMP%\magna-glsl-check.lock` and the shared Cargo mutex, verify the ANGLE renderer and pin Node and Chrome to cores 9–23 for the GPU window. Keep the GPU window free of builds and other captures and let each runner close its own browser and release its lock. Keep artifacts under `web/out`.

Run this setup from each checkout that will run a qualification command. Choose a fresh child directory per bake run, including the second base run.

```powershell
$env:MAGNA_BUILD_REGISTER = 'D:/workspace/self/magna-urbis/BUILD_COORDINATION.md'
New-Item -ItemType Directory -Force ./web/out/gpu-bake/qual | Out-Null
```

### Source budget and real driver compile

```powershell
(Get-Process -Id $PID).ProcessorAffinity = 0x1FF
node web/scripts/ground_compile_all.mjs --backend both --out web/out/gpu-bake/qual/compile.json
```

[ground_compile_all.mjs](../web/scripts/ground_compile_all.mjs) collects source budgets and fresh GLSL dumps in `web/out/gpu-bake/assembled/`. It links all 56 bake pairs and nine live pairs in one headless page per backend. With `KHR_parallel_shader_compile` it submits the batch, then polls for completion. ANGLE Vulkan can omit the extension, in which case each pair finishes on the same page before the next submission. An observable branch with a different random literal in each pair makes both shader stages cold. The JSON report includes the collection exit status, both verdicts, batch wall time, stripped bytes, declared samplers, the renderer and cold link latency from submission to observed completion. In parallel mode that latency includes contention with other programs. The bake tool measures first draw separately.

Any missing, partial or failed result leaves the gate unqualified. An assertion can fail after valid GLSL is collected, so read both verdicts. For a focused shader investigation use `--only live-world-terrain`, `--only cavern-` or another case-sensitive filename substring and `--backend d3d11` or `--backend vulkan`. Check the 500 ms D3D11 guidance with an isolated pass, for example `--only physical-land-cover --backend d3d11`. The two-backend batch target is under two minutes.

### Bake timing and plane parity

Use the same repaired runner, fixture and instrumentation on the base and candidate products. Keep the base source revision and test instrumentation patch recorded with its results. Before interpreting speed changes, run the base twice on the same machine and record the A/A spread and matching manifests.

For the audited `a2e7e3ec` base, the supervisor stages the benchmark in a separate baseline checkout. Copy `ground_bench.mjs`, `ground-compare/`, `ground/bench.ts` and the latter's GPU helper dependencies (`gpu/{allocation,context,targets,timerEpoch}.ts`). In the base baker, add the diagnostic callback from `ground/timing.ts` to the constructor. Call it for the same valid per-pass and accumulated per-tile samples where the base writes `ground-bake:pass` and `ground-bake:tile`. Use the shared timer epoch for the diagnostic queries, and keep the existing mark and scheduling path for ordinary display calls. This preserves the base live product and gives both benchmarks the same sample and verdict protocol. The end-to-end compare below takes the unmodified base dist directly.

```powershell
# Base checkout, with its qualification probe prepared
node web/scripts/ground_bench.mjs --out web/out/gpu-bake/qual/base-surface --backend both --fixture surface
node web/scripts/ground_bench.mjs --out web/out/gpu-bake/qual/base-underdark --backend both --fixture underdark --dump 6

# Candidate checkout
$base = 'D:/path/to/base/web/out/gpu-bake/qual'
node web/scripts/ground_bench.mjs --out web/out/gpu-bake/qual/candidate-surface --backend both --fixture surface --compare "$base/base-surface"
node web/scripts/ground_bench.mjs --out web/out/gpu-bake/qual/candidate-underdark --backend both --fixture underdark --dump 6 --compare "$base/base-underdark"

# Offline comparison of a single backend
node web/scripts/ground_bench.mjs --compare "$base/base-surface/d3d11/planes" --against web/out/gpu-bake/qual/candidate-surface/d3d11/planes
node web/scripts/ground_bench.mjs --compare "$base/base-underdark/d3d11/planes" --against web/out/gpu-bake/qual/candidate-underdark/d3d11/planes
```

Repeat the offline command with `vulkan`. For the Atlas example use `--styles atlas` on both runs and fresh sibling directories such as `atlas-base` and `atlas-candidate`. The [bench](../web/scripts/ground_bench.mjs) defaults to all seven surface styles, six timing addresses, 50 counted repeats, 5 warm-up repeats, 5 cold link/first-draw runs per pass, 10 world runs and the first 3 tile dumps. Its options are `--repeats`, `--warmup`, `--compile-runs`, `--world-runs`, `--dump`, `--port`, `--recipe`, `--cameras` and `--register`. A qualifying pair needs the same options and tracked inputs. `--out` names a fresh directory with an existing parent.

The run writes `summary.json`, one raw timing JSON per backend and style, and `<backend>/planes/manifest.json` beside `<style>/<level>-<x>-<y>-p<plane>.png`. The default surface run produces 7 JSON files and 63 PNGs per backend. The example Underdark run produces 1 JSON file and 18 PNGs per backend. The manifest includes the expected styles and families, tile addresses, dimensions, repeat counts, status and input hash. Each timing row has a counted repeat index. Pass and tile GPU times are distinct from the host wall time for cold link and the 1×1 first draw plus readback. A family without world passes has no world timings. Missing timers, disjoint or incomplete repeats, unstable planes, failed styles, missing files and either side exceeding the load limit leave the run unqualified. The generation gauge uses the second Minimal generation, with 25 s as the load cutoff.

PNG rows are in readback order. The comparison reports maximum and mean per-pixel channel difference (in byte units), the changed share and the share beyond 1%. It treats the packed height as one channel. The historical tolerance allows at most 1% of pixels in each plane beyond 1% difference. For a behaviour-preserving change require an exact maximum of zero on every plane. When changing a colour or fixing a render error, identify the intended difference and verify unaffected pixels and planes against the same fixture.

### End-to-end V2 comparison

Use one copy of the [tracked compare runner](../web/scripts/ground-compare/compare.mjs) to serve the prepared base and candidate dists through their respective worktrees' Vite preview. Pass absolute tree and dist paths, a free port, one ANGLE backend, the selected styles and the number of counted cold/warm pairs.

```powershell
$baseTree = 'D:/path/to/base'
$candidateTree = 'D:/path/to/candidate'
$styles = 'satellite,parchment,painted-map'
$env:COMPARE_CADENCE = 'default'
node web/scripts/ground-compare/compare.mjs BASE $baseTree "$baseTree/web/dist-v2" 5371 d3d11 $styles 3
node web/scripts/ground-compare/compare.mjs CANDIDATE $candidateTree "$candidateTree/web/dist-v2" 5371 d3d11 $styles 3
node web/scripts/ground-compare/compare.mjs BASE $baseTree "$baseTree/web/dist-v2" 5371 vulkan $styles 3
node web/scripts/ground-compare/compare.mjs CANDIDATE $candidateTree "$candidateTree/web/dist-v2" 5371 vulkan $styles 3
node web/scripts/ground-compare/table.mjs BASE CANDIDATE
```

The output is `web/out/gpu-bake/compare/runs/<label>/`, with raw cold, cache-prime and warm JSON, per-session Chrome logs and a manifest for each invocation. Three styles and three repeats produce 18 counted runs and 3 prime records per backend. Each cold run measures the ten navigation gestures. At least one cold run per style also supplies top, tilt and orbit samples with compositor timing. The table joins the latest manifest per label and backend at the chosen cadence and writes `web/out/gpu-bake/compare/BASE-CANDIDATE-default.md`. It reports loaded exclusions, sample counts, spread and deltas. A navigation-to-style-request time above 25 s marks that run loaded. A timeout, missing slot, wrong device, context loss or unavailable timing leaves qualification incomplete. Programs ready, first useful frame, V2 visible-complete and the independent three-frame exact check are separate timestamps. On older products the programs-ready mark could precede real link or warm-up. Keep that change of meaning in the comparison.

The runner covers Satellite, Parchment and Painted Map. Use the bake fixtures for Illustration and Cavern, and use the V2 [test hook](../web/src/v2/testHook.ts) for paired screenshots, context recovery and capture checks. Call `settled()` for the requested camera before each screenshot. Record cold and warm runs with identical Chrome/driver, viewport/DPR, inputs and cadence. Check common coverage, frame median and p90, pan settle and the first gesture after idle. Compare actual phone behaviour separately from the desktop runs.
