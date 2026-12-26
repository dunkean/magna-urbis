/*! polygon-clipping 0.15.7
The MIT License (MIT)

Copyright (c) 2018 Mike Fogel <mike@fogel.ca> - covers everything not specially attributed to others below.

Copyright (c) 2016 Alexander Milevski <info@w8r.name> - covers all portions originally part of github:w8r/martinez, from which this project was forked on Febuary 2, 2018.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

*/const y="magna-urbis-locale",x=["fr","en","zh","es","pt"];function b(t){const i=t?.toLowerCase().split(/[-_]/)[0];return x.find(s=>s===i)??"fr"}function k(){try{return b(localStorage.getItem(y)||navigator.language)}catch{return b(navigator.language)}}const T=""+new URL("compact-terrain-phasor-Dh1wE90h.webp",import.meta.url).href,R=""+new URL("compact-terrain-summits-DkuIqMiB.webp",import.meta.url).href,A=""+new URL("procedural-custom-mask-CpE95Gvy.webp",import.meta.url).href,C=""+new URL("procedural-generation-stages-BNS67fFx.webp",import.meta.url).href,S=""+new URL("render3d-ground-close-D2JJJPdd.webp",import.meta.url).href,D=""+new URL("render3d-ground-overview-DCbhia7G.webp",import.meta.url).href,E=`# Inspectable procedural terrain generation\r
\r
Terrainbench and Rustbench → Terrain expose an integrated procedural stage panel for the\r
unified procedural pipeline. Classic and compact are presets; Phasor is an\r
independent optional stage on either preset. The ordinary Generate All button and the step controls use the same terrain\r
worker, settings, engine cache and final application path. Explicit stepping\r
introduces intermediate previews; Generate All records stage progress without\r
these preview copies. Intermediate reliefs appear on the main map.\r
\r
The source menu now has one Procedural entry in V2 and both benches. The\r
compact preset retains its grid/cycle budget, smooth mountain coverage and\r
positive reconstruction defaults. Classic retains its original defaults.\r
\`procedural-phasor\` remains a compatible saved-source alias; new UI recipes use\r
\`source: procedural\` plus \`procedural.preset: compact\`. The old compact module\r
is a compatibility wrapper, not a second scheduler.\r
\r
![Procedural stages in the main Rustbench interface](images/procedural-generation-stages.webp)\r
\r
Figure: the stage panel and the main map share one generation. CPU and GPU\r
use their selected solvers; stage previews are diagnostic views, not pure GPU\r
kernel timings.\r
\r
## Ordered operations\r
\r
The comparison's sixteen explanatory rows included infrastructure as well as\r
terrain operations. The inspector has twenty rows: nineteen computation stages\r
and the interactive Custom mask input before the grids and initial noise.\r
\r
| Order | Stage | Controls / dependency |\r
| --- | --- | --- |\r
| 1 | Backend preparation | Source, seed, map width, landform scale, relief, climate, master erosion dose, compute backend |\r
| 2 | Custom mask | Interactive input: transparent overlay on the main map; zone brushes, eraser, falloff, history and zone/heightmap import/export |\r
| 3 | Grids and buffers | Regional and surface dimensions; compact quality; output fixed at 1024² |\r
| 4 | Initial noise and uplift | Regional noise scale, structural crest strength, relief family and mountain mixture |\r
| 5 | Coast formation | Movable land/sea deformation; after initial noise by default |\r
| 6 | Regional evolution | Cycle count, uplift multiplier, incision, onset slope, basin fill, sill carving, talus, thermal rate and diffusion |\r
| 7 | Final regional relaxation | Final sill carving, thermal relaxation and drainage |\r
| 8 | Reconstruction | Engine default, bounded bicubic or positive B-spline; domain warp multiplier |\r
| 9 | Amplitude calibration | Optional p99 rescaling; off retains the evolved physical amplitude |\r
| 10 | Classical ridged detail | Optional amplitude; before surface erosion |\r
| 11 | Surface erosion | Optional cycles, incision, routed/strict flow, sill carving, thermal rate and diffusion |\r
| 12 | Datum normalization | Optional p1 shift to 1 m; the positive land-input floor of 0.3 m remains required |\r
| 13 | Phasor and output | Optional detail on either preset; GPU output is read and validated, CPU retains its physical field |\r
| 14 | Posterior fluvial conditioning | Optional existing CPU conditioner: erosion, breaching or both; strength, maximum breach depth and length |\r
| 15 | Aeolian transport | Optional GPU (CPU reference for CPU generation): iterations, direction, maximum transported metres per pass |\r
| 16 | Retained source | Rust surface/pyramid construction after posterior operators; required |\r
| 17 | Coasts | Optional marine mask; separate coastal cycles, incision, thermal and diffusion multipliers |\r
| 18 | Overview sampling | Required; the inspector reports the engine's height bound and output resolution |\r
| 19 | Hydrology | Optional existing water pipeline, conditioning and riverbed cuts; its existing controls are moved into this row |\r
| 20 | Display | Normal map renderer; the completed pipeline becomes the applied terrain automatically |\r
\r
The regional cycle remains a dependent sequence: uplift → basin drainage and\r
sill handling → accumulation → implicit incision → thermal relaxation →\r
diffusion. Thermal relaxation and diffusion can be suppressed separately.\r
Removing drainage while retaining incision would read invalid flow data, so\r
those operations are not presented as independent interchangeable filters.\r
\r
## Interaction and state\r
\r
Terrain is the first stage inside the inline pipeline, not a separate panel.\r
It stays open and exposes the square map size in metres, a kilometre readout\r
and 5, 10, 25 and 50 km presets, all using the existing width setting.\r
The main Generate All action sits in the pipeline toolbar.\r
Each stage header exposes its enable checkbox and a play button even when\r
collapsed, with its elapsed time on the same line. Long titles are truncated\r
with the full name on hover. Required stages have a checked, locked checkbox.\r
The Terrain settings play button generates the complete current map, including\r
a changed width; computation-stage play buttons execute their dependencies and\r
pause before the next stage. A real pause hides the loading overlay and shows\r
Next / Run all instructions. Input edits invalidate the old run while typing,\r
so committing a field cannot shift or cancel the next play-button click.\r
New bench maps default to a 10,000 m landform scale; explicit saved scales stay\r
unchanged. A shortcut at the top\r
opens the coast parameters in stage 16; empty legacy coast and hydrology cards\r
are hidden while their controls are in the pipeline. The marine directions\r
and conditional island selector remain together when controls are restored.\r
Next executes the next enabled stage. Until here starts a new generation and\r
executes its dependencies. Run all completes the current session. GPU buffers or the Rust CPU state remain alive while waiting. Cancel releases\r
the session after the current operation; hiding the panel resumes the run. A parameter edit invalidates it and disables Keep until a new\r
preview exists. No full history of GPU buffers is retained.\r
\r
Custom mask is an interactive input, not an additional GPU kernel. Its play\r
button starts drawing directly on the main map without opening the controls.\r
Its checkbox switches the existing editor between automatic and manual input,\r
retaining painted zones and imported heightmaps in the editor history. The\r
editor stays accessible as its own card with neural terrain or when the detailed\r
procedural stack is hidden. Painted zones use the existing grouped Rust zone\r
generator with either procedural preset; automatic terrain retains its CPU/GPU\r
stage scheduler. Transparent areas reveal the underlying map, and wheel zoom\r
keeps the painting overlay aligned with the physical extent.\r
\r
![Custom mask painted transparently over the main terrain map](images/procedural-custom-mask.webp)\r
\r
Keep imports the latest preview as a surface heightmap and disables hydrology\r
recalculation to retain its altitudes. Water can be enabled again afterwards.\r
\r
The panel moves existing controls into their execution stage and restores them\r
when hidden. There is no separate inspector worker or private canvas.\r
The controls retain a single parameter model. The staged CPU solver reuses the\r
Rust flood, basin, thermal, reconstruction and surface helpers. The normal recipe, share URL and decor\r
metadata retain the settings. The optional \`procedural\` recipe stores stage\r
switches, grid overrides, biome influence and posterior operators.\r
\r
GPU intermediate readouts use a separate output buffer and do not modify evolving\r
height, flow or percentile state. Grouped and stepped generation are checked\r
for exact equality on the tested adapter. Measured stage durations include\r
readback and are not isolated GPU-kernel timings. Ordinary grouped execution\r
does not issue these intermediate submissions/readbacks.\r
\r
The GPU amplitude preview evaluates the calibrated height into the readout buffer;\r
the simulation still applies that scale in the subsequent detail kernel, so\r
its unscaled slope inputs remain unchanged.\r
\r
The step panel covers automatic regional reliefs: hills, valley, mountains,\r
mixed, high mountains and canyon, with Rust/WASM CPU, GPU erosion, hybrid GPU\r
noise + CPU erosion, and Rust native generation. The native service exposes\r
\`/terrain/stage\` and retains the same Rust stage state between requests.\r
A service built before this API must be rebuilt. Neural, finite geological\r
shapes and painted-zone generation retain their ordinary path.\r
\r
Regional CPU recipes use \`TerrainPipeline\` for both grouped and stepped runs.\r
Their parameter block matches the shared policy; their drainage solver is CPU\r
priority flood, so CPU/GPU topologies need not be identical. The historical\r
monolithic CPU path remains available to old low-level calls without a recipe.\r
The recipe cache version changes when the staged CPU path is introduced.\r
\r
## Biome erosion presets\r
\r
These are explicit artistic erosion regimes, not calibrated climatic landscape\r
evolution or sedimentology. Mean rainfall edits modulate hydraulic strength and\r
wind mobility around the selected climate's reference rainfall.\r
\r
| Climate | Water incision × | Thermal × | Default posterior fluvial strength | Wind passes | Wind transport cap m/pass |\r
| --- | --- | --- | --- | --- | --- |\r
| Temperate | 1 | 1 | 0 | 0 | 0.2 |\r
| Oceanic | 1.35 | 1.25 | 1 | 0 | 0.2 |\r
| Mediterranean | 1.05 | 0.85 | 0.7 | 2 | 0.12 |\r
| Arid | 0.35 | 0.65 | 0 | 13 | 0.8 |\r
| Cold | 0.65 | 1.6 | 0 | 3 | 0.15 |\r
| Tropical | 1.8 | 1.15 | 1.5 | 0 | 0.1 |\r
\r
Water and thermal multipliers affect the actual regional/surface coefficients.\r
The compact engine's older climate coefficients are replaced, not multiplied\r
twice. Tropical terrain also receives fluvial conditioning after detail;\r
arid terrain receives actual directional erosion/deposition. The cold preset\r
does not simulate ice flow or glaciers. Presets can be disabled, operations\r
switched off and posterior parameters overridden independently.\r
\r
In Terrainbench, new procedural recipes enable biome influence. An absent\r
\`procedural\` block preserves the historical low-level generator behavior;\r
V2's default recipe is not changed by this bench interface. Old frozen decors\r
retain their raster. Regenerating under the new bench defaults may change it.\r
\r
## Aeolian stencil and units\r
\r
The custom wind operator is a conservative surface-shaping approximation for\r
mobile material. It is not a full saltation, atmospheric or bedrock abrasion\r
model. Each pass first computes an outgoing thickness limited by available\r
positive land height, directional exposure and a deterministic mobility wave.\r
It then deposits that thickness into the two downwind axial neighbours,\r
weighted by the absolute wind-vector components. Boundaries do not emit flux.\r
\r
\`\`\`text\r
outgoing[i] = min(available[i], transportCap × exposure[i] × mobility[i])\r
height'[i] = height[i] − outgoing[i] + weighted incoming fluxes\r
\`\`\`\r
\r
The two dispatches separate flux construction from height updates; there are no\r
cross-invocation height-write races. Thickness sums are conserved to floating\r
point tolerance on the closed grid. The direction is the direction of travel\r
in map coordinates (east 0°, south 90°). The CPU reference uses the same\r
stencil, with possible floating-point differences. Disabling wind or setting\r
zero iterations is an identity operation.\r
\r
Posterior fluvial conditioning reuses \`reliefConditioning.ts\`: erosion runs on\r
at most 512² and its delta is interpolated; breaching runs on the source grid.\r
It therefore costs CPU time even for GPU-generated terrain. Hydrology still\r
handles remaining depressions; these operators do not guarantee drainage.\r
\r
## Retained outputs and coastal placement (V2)\r
\r
The procedural pipeline retains one active recipe's internal checkpoints in\r
WASM/native memory or device buffers. A request restores its unchanged prefix\r
and computes only the missing suffix up to the requested output. Changing a\r
surface parameter does not replay regional erosion; changing the seed expires\r
the whole prefix. Display buffers are copies and cannot accumulate erosion.\r
Checkpoints are session-local and disappear when the worker/device is released.\r
\r
\`procedural.coastAfter\` inserts \`coastCut\` after \`initialize\` (default),\r
\`regionalFinish\`, \`amplitude\`, \`ridged\`, \`surface\` or \`normalize\`. This operation\r
deforms the physical field independently of the final coastal erosion. Later\r
positive-floor operations are allowed to change that deformation. Final coastal\r
finishing reapplies the chosen geographic cut so a sea/coast remains present.\r
\r
The LED shows disabled (grey), valid output (green), or missing/outdated output\r
(orange); only the executing stage pulses. Validity uses computational parameter\r
signatures, including the input identity, rather than a history of control clicks.\r
\r
## Reproduction\r
\r
From \`web/\`, under PowerShell:\r
\r
\`\`\`powershell\r
$env:MAGNA_BROWSER_CHANNEL='chrome'\r
node scripts/check_procedural_stages.mjs\r
node scripts/check_procedural_inspector_ui.mjs\r
node scripts/check_v2_relief_checkpoints.mjs\r
node scripts/check_v2_relief_ui.mjs\r
node node_modules/vitest/vitest.mjs run tests/proceduralStages.test.ts\r
\`\`\`\r
\r
The GPU check compares stepped/grouped fields, checks finite intermediate\r
previews and the full bridge, and measures wind conservation and directional\r
response. It also exercises the original engine with Phasor, the compact engine\r
with ridged detail and surface erosion, alternative reconstruction kernels,\r
disabled operations, climate-dependent erosion, and the CPU wind/Phasor paths, CPU grouped/stepped equality and operation without a\r
WebGPU API. Both existing water chains are also exercised after\r
posterior terrain treatment.\r
The browser check exercises pauses, edits, replay, the main map, automatic\r
application, Generate All and backend preservation in the Rustbench frame. Raw captures stay in \`web/out/procedural-stages/\`.\r
`,P=`# Compact regional erosion and Phasor terrain\r
\r
The compact preset of the unified procedural pipeline combines the existing noise and erosion\r
kernels with a smaller regional simulation and a fused Phasor detail pass. It\r
requires no neural checkpoint or Python server. Select **Procedural → Compact** and enable **Phasor detail** in Magna Urbis V2. Classic and the neural sources remain available.\r
The old \`procedural-phasor\` source name is kept as a saved-recipe alias.\r
\r
## Inputs and physical scale\r
\r
The square map width and landform scale are in metres; heights are metres above\r
sea level. The seed, relief family, erosion dose, climate preset, quality and\r
Phasor intensity determine the result. Supported automatic families are plains,\r
hills, valleys, canyons, mountains, mixed terrain and high mountains. Painted\r
zones and finite geological shapes use the original sources.\r
\r
The retained physical field is always 1024². A 5 km map therefore has 4.88 m\r
samples, a 10 km map 9.77 m samples, and a 50 km map 48.83 m samples. Increasing\r
the map width does not increase output resolution. This is not metre-scale\r
terrain over a 50 km region.\r
\r
## Regional simulation\r
\r
The new scheduler reuses \`terrainErosion.wgsl\` without changing that shared\r
file. The original scheduler is also unchanged. It retains uplift, basin\r
routing, incision, thermal relaxation, diffusion, graph convergence checks and\r
retries. It does **not** replace these with a fixed number of unchecked graph\r
relaxations.\r
\r
Quality selects a target regional cell width and an evolution budget:\r
\r
| Quality | Target cell width over padded domain | Evolution cycles |\r
| --- | --- | --- |\r
| Fast | 100 m | 8 |\r
| Balanced | 65 m | 12 |\r
| Detailed | 40 m | 20 |\r
\r
The simulated domain spans 1.44 times the map width. Its grid side is rounded\r
up to a multiple of 16 and clamped to 64–384 cells. Balanced quality therefore\r
uses 112² cells at 5 km and 224² at 10 km. At larger extents the cap makes the\r
regional cell width exceed the target in the table.\r
\r
The plan adjusts the per-cycle uplift to preserve the original cumulative\r
uplift dose and scales incision for the changed physical cell width. These\r
adjustments preserve useful units; they do not make coarse and original\r
erosion numerically equivalent. A positive cubic B-spline reconstructs the\r
regional heights without interpolation overshoot. Canyon trunk carving uses\r
the reduced surface grid. The legacy fine ridged noise, post-routing domain\r
warp and ordinary full-resolution surface erosion are disabled by default in this preset; the bench inspector can enable them.\r
Coasts use the existing marine mask and a compact surface erosion pass.\r
\r
### Mountain summits (version 2)\r
\r
The original compact version retained a clamped regional mountain mask and\r
omitted the structural ridge skeleton for ordinary mountains. Together with\r
coarse reconstruction and slope-gated detail, this produced broad smooth tops\r
that looked like tables. The tested default cases did not share a clipped\r
maximum altitude; the defect was in the shape of the underlying uplift.\r
\r
The compact GPU initializer now uses a continuous regional weight for mountain\r
regimes, with \`x = (distribution + 1.4 × (mountainMix − 0.5)) / 0.28\`:\r
\r
\`\`\`text\r
mountainWeight = 0.5 + 0.5 x / sqrt(1 + x²)\r
uplift *= 1 + crestStrength × mountainWeight × (0.24 + 1.8 ridge² − 1)\r
\`\`\`\r
\r
The weight has no clamped upper band. Ordinary mountains use crest strength\r
0.55, mixed terrain uses \`0.55 × sqrt(mountainMix)\`, and high mountains retain\r
their existing strength. The ridge skeleton changes the uplift **before\r
erosion**, so it participates in drainage instead of masking smooth summits\r
with an unrelated final texture. Hills and plains keep their former profile.\r
The independent CPU reference still uses the original Rust regional generator.\r
\r
![Compact mountains before and after the summit correction](images/compact-terrain-summits.webp)\r
\r
Same seeds, widths and landform scales; shading of the physical 1024² field,\r
without hydrology. The first two columns use a 6 km map and 10 km landform\r
scale, including V2's default seed. The third uses a 5 km map and 3 km scale.\r
The change preserves the remaining limits of coarse erosion and Phasor detail;\r
it is not a validation against real elevation data. V2 cache keys include the\r
compact algorithm version so regeneration cannot reuse a version 1 heightfield.\r
\r
## Phasor detail\r
\r
This is a new GPU-oriented adaptation of Grenier, *Terrain Amplification using\r
Multi-scale Phasor Noise* (2024), not an exact port of the Neural Earth Python\r
implementation. It uses complex Gabor convolution and a bounded triangle-like\r
profile. It omits a full hierarchical feature construction and a physically\r
evolved small-scale drainage network.\r
\r
Each octave sums jittered, globally anchored impulses within two wavelengths.\r
Their carrier directions follow the contour tangent of the regional surface,\r
with seeded angular variation. The direction is evaluated at each immutable\r
impulse, avoiding a discontinuous query-dependent rotation.\r
\r
\`\`\`text\r
z(x) = sum_j w_j(x) exp(i phase_j(x))\r
pattern(x) = (2 / pi) asin(Re(z) / sqrt(|z|² + 0.015 (sum_j w_j)² + epsilon))\r
height'(x) = max(0.3, height(x) + sum_octaves amplitude(x) pattern(x))\r
\`\`\`\r
\r
There are at most three octaves, with a wavelength ratio of three. The base\r
wavelength is \`clamp(landformScale / 24, 48, 160)\` metres, multiplied by the\r
climate factor. Amplitude is limited by both wavelength and regional slope:\r
\`min(0.025 × wavelength, 0.12 × slope × wavelength)\`, multiplied by intensity,\r
smooth terrain masks and a parent-octave gate. Detail fades on flat ground,\r
concave valley bottoms and near sea level. Wavelengths below four output cells\r
are suppressed, with a smooth transition to seven cells. At 50 km most small\r
octaves are consequently absent.\r
\r
The Phasor evaluation is fused into the final output packing dispatch. It\r
needs no full-size intermediate detail texture. Working simulation buffers are\r
destroyed after every generation; compiled pipelines remain cached. Reported\r
allocation counts refer to buffers owned by this scheduler, excluding the\r
driver, rendering, WASM heap, sampling and hydrology.\r
\r
![Same regional terrain with Phasor intensity zero and one](images/compact-terrain-phasor.webp)\r
\r
Same seed, 5 km extent, balanced quality; lower row is a 1.22 km crop. Identical\r
lighting and vertical exaggeration ×2. Detail changes the physical heightfield.\r
The regional channels still reveal the limitations of the coarse erosion grid.\r
\r
## Climate presets\r
\r
These are artistic morphology presets, not biome or geological simulations.\r
They are global for one map. The existing climate selector also continues to\r
control water and vegetation.\r
\r
| Preset | Incision factor | Thermal factor | Phasor amplitude | Wavelength |\r
| --- | --- | --- | --- | --- |\r
| Temperate | 1 | 1 | 1 | 1 |\r
| Oceanic | 1.2 | 1.3 | 0.7 | 1.15 |\r
| Mediterranean | 0.95 | 0.85 | 1.15 | 0.9 |\r
| Arid | 0.65 | 0.65 | 1.3 | 0.85 |\r
| Cold | 0.7 | 1.5 | 0.5 | 1.2 |\r
| Tropical | 1.4 | 1.25 | 0.85 | 0.9 |\r
\r
Cold terrain does not simulate glaciers; arid terrain does not model sediment\r
stratigraphy. Custom temperature and precipitation values affect hydrology,\r
not these morphology coefficients.\r
\r
## Determinism, CPU and hydrology\r
\r
GPU generation is deterministic for the tested adapter and implementation.\r
Floating-point differences across adapters can alter routing; bitwise\r
cross-device identity is not promised. The scalar TypeScript Phasor reference\r
uses the same equations. The CPU generation option runs the existing Rust\r
regional generator plus that scalar reference. Its erosion topology and grid\r
are independent of the compact GPU path, and it is considerably slower.\r
The five-second target concerns WebGPU generation.\r
\r
The retained field feeds the existing hydrology models, including conditioning,\r
depression handling and lake/river extraction. Phasor adds geometry, **not a\r
guarantee of drainage consistency**. It can introduce local depressions. The\r
benchmark records hydrological adjustment magnitude as well as finite output\r
and river/lake counts; those smoke checks are not a validation of geomorphic\r
realism or watershed quality. Use intensity zero to compare the same regional\r
erosion without Phasor, or Detailed quality to inspect regional artifacts.\r
\r
## Reproduction and evidence\r
\r
From \`web/\`, with Chrome installed:\r
\r
\`\`\`text\r
MAGNA_BROWSER_CHANNEL=chrome node scripts/benchmark_compact_terrain.mjs --water --extra\r
node scripts/check_compact_terrain_ui.mjs\r
npx vitest run tests/terrainPhasor.test.ts\r
\`\`\`\r
\r
In PowerShell set \`$env:MAGNA_BROWSER_CHANNEL='chrome'\` before the commands.\r
The GPU benchmark generates new seeds rather than replaying retained terrain.\r
It records 5/10 km timings, actual backend, allocation and GPU timestamps,\r
before/after detail, repeated-generation agreement, scalar/GPU samples, CPU,\r
valley/canyon/flat/coastal cases, and optional hydrology. Large float rasters go\r
to \`web/out/compact-terrain/\`; compact evidence is kept under\r
\`docs/evidence/compact-terrain-2026-10-29/\`.\r
\r
## Primary references\r
\r
- Grenier, 2024, [Terrain Amplification using Multi-scale Phasor Noise](https://doi.org/10.1111/cgf.14992).\r
- Lagae et al., 2009, [Procedural Noise using Sparse Gabor Convolution](https://doi.org/10.1145/1531326.1531360).\r
- The existing Magna Urbis erosion implementation remains the source of the\r
  hydraulic and thermal kernels. This method changes their scheduling and\r
  spatial budget, not their physical claims.\r
`,I="# Render v2: procedural satellite environment\r\n\r\nFor current satellite rendering, open V2 and select the satellite appearance. The Terrain Bench descriptions and results below document the original prototype. [V2 launch guide](../../rust/desktop-v2/README.md)\r\n\r\nRender v2 evaluates deterministic local environmental appearance from world metres, physical slopes and annual climate. It does not modify the DEM, drainage, inference or generation settings. Its season slider is independent of the legacy materials. Changing the date updates uniforms in the map and perspective, without regenerating terrain, forest fields or projected textures.\r\n\r\nThe Terrain Bench exposes one **Render v2** entry in Style. Its **Diagnostic** selector beside Season switches between the satellite appearance, substrate, moisture, vegetation, and snow/ice views. Existing `style=render-v2-*` links still restore the corresponding diagnostic; the season and camera remain unchanged.\r\n\r\nShared equations with Neural Earth separate mineral substrate, ground cover and canopy. The substrate diagnostic includes correlated dark, brown, limestone and ferric red provinces at 180 km and 690 km. Terrain position and bounded kilometre scale variation refine humidity. In the satellite view, the existing Render3D open ground and canopy anchor the material mean at every footprint. Zoom reveals filtered normals, albedo residuals and roughness rather than switching the ground palette between 6 and 1.5 m/pixel. Map, perspective and raster evaluate the legacy material once, retain open ground and leaf-on canopy before snow, and apply the V2 calendar afterwards. The canopy's seasonal colour is the ratio between V2's current snow-free canopy and its leaf-on reference, applied to the retained canopy mean; snow is then added once. Fine analytic bands are footprint filtered without variance renormalization. Herbaceous sward has a small amplitude; it does not use miniaturized crowns.\r\n\r\nThe satellite ground also receives the shared bounded mineral-province tint. The ratio of its mineral colour to the neutral mineral province is clamped to [0.6, 1.4] and mixed with unit RGB at weight `0.35 * (rock + (1-rock)*(1-grass)*(1-organic)*0.35) * (1-snow)`. Thus exposed rock changes by at most 14% per display channel, bare non-organic soil by at most 4.9%, and grass, organic matter and snow attenuate the correction. This is a fixed-mean material correction across close zooms; the existing province appearance contrast fades only between 600 and 2400 m/pixel. Sediment flats, beach and snow are applied after the tint, and canopy uses its separate retained mean. The source open-ground guide is captured before sediment for this purpose; legacy Render/Render3D composition remains unchanged.\r\n\r\nThe regional annual climate is adapted to northern summer/winter by an amplitude of 6 + 0.5 max(0, 10 - annual Celsius), following the existing continental growing-season proxy. This is an appearance calendar, not planetary meteorology. Potential stands remain fixed while deciduous opacity and shadows respond to leaf fraction. Existing riparian envelopes, physical water and applied occupation/buildings constrain vegetation. No agriculture is generated.\r\n\r\nSnow cover is the maximum of seasonal cover and an annual retention floor. The floor is `smoothstep(2.5, -2.5, warmest + exposure) * smoothstep(0.12, 0.7, supply) * (1 - smoothstep(0.45, 1.25, slope))`, with exposure in Celsius, dimensionless annual precipitation supply, and physical slope magnitude. Here `smoothstep` accepts either endpoint order. The annual floor uses the warmest local season after the same lapse and exposure adjustment as seasonal snow; the unfiltered climate/slope calculation excludes stand noise and river-bank moisture. Thus perennial-cold, supplied, gentle terrain retains a mantle in summer, while dry sites and steep slopes can remain exposed. This is an appearance retention proxy, not an observed glacier mask, accumulated snow mass or glacier dynamics. The generated shared GLSL applies the same equation to map, perspective and raster output.\r\n\r\nThe compositor applies the existing filtered ground signal after mixing open ground and forest litter. Individual crowns retain their own texture and use the macro terrain normal rather than inheriting mineral micro-slopes. Snow-covered litter returns to the seasonal snow surface. Natural stands use the population-weighted three-state response described below; occupation and narrow bank galleries retain the existing macro guide. The retained beach mask is converted back from the legacy 0.8 colour-blend weight to physical coverage: it excludes grass, gallery stands and forest reveal even when snow covers the sediment. The separate legacy low-flat sediment mask also survives the close-ground reveal, without removing trees from those flats. Potential herbaceous cover reduces exposed low-flat sediment in V2; the physical beach remains a separate later overlay. Perspective evaluates coastal openness from the same retained terrain so that this mask is also available there.\r\n\r\nMap and perspective use the same BRDF and exposure as Render3D. City Generator evaluates relief lighting directly and has no separately baked macro-light factor: an additional normalization against a flat surface incorrectly darkened its composed forest material and has been removed. Terrain slope, crown normals, cast shadow, occlusion and roughness variance remain in the material response. Legacy low-flat sediment is applied after the unresolved canopy, while resolved crowns stand above that sediment. Centimetre ground bands remain filtered at metre footprints.\r\n\r\nThe unresolved V2 canopy additionally uses the shared intrinsic-crown BRDF integral. Its 19-altitude table integrates the existing broadleaf/conifer normal distributions, roughness 0.9 and crown occlusion, storing diffuse/specular responses and ambient means. The ratio to the flat BRDF uses the same two actual light directions and lighting strength; strength zero returns unity. Only the unresolved canopy mean receives this ratio, weighted by `1-snow`, before canopy snow. The guide for actual resolved crowns is unchanged. Map, perspective and retained raster pass both applied light directions and strength; the raster's optional defaults match the existing default lighting. This intrinsic preintegration is separate from ecological coverage; the three-state compositor supplies that coverage for natural stands.\r\n\r\nResolved floor modulation first bounds the normalized continuous form to [-1, 1], then applies an amplitude of 0.04 for soil, up to 0.06 for exposed rock and 0.006 for snow. Herbaceous modulation similarly bounds its unit form before multiplying by 0.025. Clamping directly to these small amplitudes incorrectly converted much of the continuous form into two plateaus. V2 display conversion keeps positive values above one until its final land-lighting shoulder, before water composition; Render3D retains its original conversion. For display RGB peak `p > 0.8`, the shared shoulder maps the peak to `0.8 + 0.2 * (1-exp(-(p-0.8)/0.2))` and scales all RGB channels by the same ratio. Peaks at or below 0.8 are unchanged. This is a small approximation for the hybrid display/BRDF path, not ACES or a full scene-linear colour pipeline.\r\n\r\nWater is composed last. A substrate/depth response varies with coverage. Freshwater, moving river and seawater freeze thresholds differ. Inland depth inferred from coverage is an appearance proxy, not measured bathymetry. Compact pack uses weakly warped 1.2 km adjoining opaque plates and thin leads. Marginal pack selects detached opaque plates from 2.6 km parent cells, with 470 m subdivisions in selected parents and independent 215 m XYZ displacement. A concentration blend from 0.68 to 0.90 keeps the dense pack rigid. Shapes use the distance gap F2-F1 of 27 jittered 3D lattice candidates, adapting [Worley's cellular basis (1996)](https://doi.org/10.1145/237170.237267), rather than its full Poisson sampling. Temperature and shallow-water depth influence concentration; depth is a coastal appearance proxy, not a geometric coast-distance query. Footprint-dependent edge widths filter the plates; coverage, brightness and edge tint converge to a calibrated area mean from 140 to 450 m/pixel. This mean is approximate, not an exact per-cell integral. Icebergs require nearby cold coastal land sources, grouped once from retained terrain into at most eight spatial bins with bounded 80 km influence. Their eroded, lobed cellular silhouettes have varied sizes up to several hundred metres, white plateaus, darker facets, cyan submerged edges and directional cast shadows from the same cell. Source strength selects density rather than making the ice translucent; depth attenuates the source without excluding deep fjords. From 115 to 290 m/pixel these blocks converge to an approximate mean coverage. They have no simulated calving or currents. [NSIDC stages and structure](https://nsidc.org/learn/parts-cryosphere/sea-ice/science-sea-ice) and [NASA's IceBridge atlas](https://svs.gsfc.nasa.gov/11143) are appearance references, not implemented dynamical models. Regional maps lack monthly discharge: no river is guessed dry from local aridity.\r\n\r\nThe marginal correction selects whole opaque fragments with binary eligibility and confines cyan edges to visible ice, avoiding translucent whole plates and cyan networks in open water. Antialiasing remains on physical fragment edges and unresolved coverage. The compact pack retains its adjoining plates and narrow boundary leads; closed noise-isocontours were removed from its interior because they read as artificial contour drawings at 5 m/pixel. Iceberg shapes are independent of these corrections.\r\n\r\nThe actual GLSL is reused by map, perspective and raster paths. Diagnostics use the same evaluator, including the actual composed pack/iceberg coverage. Dry land returns before cellular water shading. Raster exports evaluate the same canopy material at their own resolution; they do not promise identical individual crown pixels at different camera footprints. The full coastal export keeps the computed sea and ice pixels: land-colour extension and land-only clipping are bypassed for v2. The initial perspective placeholder is transparent for v2, until the actual water/ink texture arrives.\r\n\r\nValidation from `web/` (polar material revision 2026-10-23):\r\n\r\n- Neural Earth `python -m unittest discover -s tests/python -p 'test_terrain_render_v2*.py'`: 22 tests passed, including six polar material contracts. `node tools/verification/verify_render_v2_polar.cjs` matched actual WGSL/CPU water and ice in 96 cases × 7 fields within 0.000002; it captures ocean-only scenes at 0.5, 5, 50 and 500 m/pixel and a close view centered on an existing iceberg. On NVIDIA Ampere, a dedicated GPU timestamp measured 0.637 ms for its 2,359,296 pixel synthetic atlas; this is not a production frame rate.\r\n\r\n- The prototype passed TypeScript checks and its web build.\r\n- `npx vitest run tests/terrain3dStitch.test.ts tests/terrain3dPicking.test.ts tests/render.forest-clearings.test.ts tests/render.ground-appearance.test.ts`: 29 focused regressions passed.\r\n- In the prototype raster check, actual GLSL matched the shared nine-case, eighteen-field CPU/WGSL fixture to maximum absolute error 0.000003. Raster summer/winter mean difference was 22.247/255. Coastal exported pixels matched the material raster exactly, with no land clip and ocean RGB [6, 31, 54]. Captures and JSON are written under `web/out/render-v2/`.\r\n- The real generated Terrain Bench map and perspective were captured in summer and winter on ANGLE Vulkan / NVIDIA RTX 3090, with no console error. On this machine ANGLE D3D compilation hit a 60 s watchdog in both the current constructor and a legacy constructor probe; that backend's compilation time and frame rate are not validated. SwiftShader checks establish shader correctness, not hardware performance.\r\n\r\nLimitations: annual-preset seasons are approximate; source terrain position and canonical forest rasters retain their finite resolution. Perspective inland water without a separate class is conservatively treated as flowing water. Source geological identity is procedural rather than measured. Live Neural Earth validation also reproduced the user's shared decoder and refinement sites at 30 and 15 m sample spacing; synthetic probes additionally check snow, lighting, polar texture metrics, vegetation between 30/240 m DEMs and exclusion of riparian crowns in EF climates. These checks do not establish photorealism. Full validation and capture paths are recorded in `infinite_map/docs/design/render-v2-implementation.fr.md`.\r\n\r\nCity Generator compositor verification (2026-10-23) passed TypeScript checks, both prototype builds and 25 forest, water and perspective tests. The material-raster GLSL compiled and retained exact coastal export pixels. A real native Rust terrain, seed 42, 8 km map, 5 km mountainous landform, southern coast and temperate climate was captured at 10, 3 and 1 m/pixel plus a 3 m/pixel coastal view. Its perspective capture waited for all 63 requested tiles (0 pending, 0.977 m/texel, 7.813 m/vertex). ANGLE Vulkan reported an NVIDIA RTX 3090; no page error was reported. Captures and exact settings are in ignored `web/out/render-v2/live-floor/`. The broad stand camouflage disappeared at 10 m/pixel after restoring the unresolved Render canopy reference, while resolved crowns remained at 3 and 1 m/pixel. A second real terrain with the same settings and plain relief compared the coastal view with Render and Render3D; it identified the lost low-flat sediment and was recaptured after its restoration in `web/out/render-v2/live-floor-flat/`, including a stable 62-tile perspective. The final shared polar-source synchronization also passed actual GLSL/CPU snippet parity with maximum error 0.000003. The metre-scale open ground still lacks a dedicated 2–8 m material band; these captures do not establish photorealism or validate all climates. The older full SwiftShader capture script timed out while taking its perspective screenshot; its raster-only correctness pass succeeded.\r\n\r\nReferences: [PBRT procedural noise](https://pbr-book.org/3ed-2018/Texture/Noise), [Filament material/BRDF](https://google.github.io/filament/main/filament.html), [NSIDC sea ice](https://nsidc.org/learn/parts-cryosphere/sea-ice). The implementation adapts appearance principles, not those sources' full physical models.\r\n\r\nThe subsequent tropical-canopy audit used a real native plain with the same seed/extent/coast, tropical climate (26 °C, 2300 mm/year), and fixed world centre (4000 m, 4000 m). Cropped screenshot luminance on the same display scale, V2 versus Render3D, was 102.74/102.83 at 10 m/pixel, 67.79/67.72 at 3 m/pixel, 64.71/64.47 at 1 m/pixel and 59.56/59.47 at 0.25 m/pixel after retaining the canopy mean and Render3D exposure. Before correction, V2 was 54.95, 53.60, 51.78 and 46.55 respectively. Instrumented captures of this same actual terrain separated albedo, unnormalized BRDF and canopy-mean changes; no synthetic height fixture was used for these comparisons. Exact captures/settings and intermediate stages are under ignored `web/out/render-v2/af-audit/` and `af-audit-stages/`. The recaptured temperate coast still retains its sediment flats and beach, with no browser error. This establishes exposure parity on these scenes, not a claim of improved photorealism or exhaustive biome validation.\r\n\r\nThe mineral tint was then verified on a real native arid mountainous terrain (23 °C, 150 mm/year), with the same extent, seed and camera centre. Compared with captures of the same renderer with only the tint call disabled, mean absolute RGB differences were 3.52, 3.53, 3.73 and 3.46 levels out of 255 at 10, 3, 1 and 0.25 m/pixel; the 99th-percentile channel difference was 5–7 levels. The tropical forest remained pixel-identical in the measured crop at 3, 1 and 0.25 m/pixel, with only a one-level rounding difference at 10 m/pixel. Both actual perspective views compiled and rendered without page errors on Vulkan/RTX 3090. Captures and the pixel comparison are in ignored `web/out/render-v2/arid-audit/`, `arid-audit-no-tint/`, and `mineral-tint-real-report.json`. The final material-raster GLSL retained exact coastal export pixels and seasonal mean difference 16.42/255. This tint introduces bounded mineral colour variation; it does not add a missing metre-scale texture band.\r\n\r\nThe continuous-form and display-shoulder correction was also recaptured on actual native terrains. Arid high-pass luminance RMS (Gaussian radius 3 display pixels) changed from 3.304 to 2.630 at 1 m/pixel, compared with Render3D's 2.536; at 0.25 m/pixel it changed from 4.388 to 2.354, compared with Render3D's 2.346. On the cold preset in winter, disabling only the display shoulder produced 2.72%, 4.33%, 4.94% and 0.16% of cropped pixels with at least one clipped channel at 10, 3, 1 and 0.25 m/pixel. Enabling it reduced each to zero; terrain luminance standard deviation remained 18.99/255 at 3 m/pixel. Tropical mean luminance was unchanged at 10 and 3 m/pixel and differed by -0.098 and -0.025 at 1 and 0.25 m/pixel through the corrected clearing-floor modulation. Actual map/perspective captures, the shoulder-disabled comparison and metrics are in ignored `web/out/render-v2/snow-audit/`, `snow-audit-no-shoulder/`, and `shoulder-floor-real-report.json`. The material-raster compilation and exact coastal export check passed again. These local RMS and clipping measurements do not establish photorealism.\r\n\r\nThe subsequent canopy preintegration audit measures one identical central 256 m square at all four footprints, not the mean of differently sized world extents. A 1700×1250 browser viewport ensures that the 0.25 m/pixel capture covers this whole square; labels and contour ink are hidden. The square is centred at (4000 m, 4000 m) on the same real native 8 km plain, seed 42. On the tropical preset, V2 luminance at 10/3/1/0.25 m/pixel changes from 67.827/62.227/61.349/61.230 before preintegration to 62.983/62.001/61.349/61.230 afterwards. The distant-to-close difference drops from 9.72% to 2.78%, while the fully resolved views are unchanged. Actual shader field captures measure legacy woods coverage 1.0, raw canonical cover approximately 0.911 and resolved crown coverage 0.919 in the close view; mip 4 measures approximately 0.860 because it averages a larger neighbourhood. That mip experiment was not adopted.\r\n\r\nThe same-square oceanic preset audit exposes a remaining coverage limitation: the legacy macro woods fraction is 1.0, raw canonical cover is approximately 0.420 and resolved close crowns cover approximately 0.407. Canopy preintegration changes its distant luminance from 74.737 to 68.895, while close luminance remains 80.709/80.693 at 1/0.25 m/pixel. Thus intrinsic-crown preintegration alone does not establish cross-zoom coherence for this open stand; the ecological coverage mismatch still dominates there. No clipping or new drawing artifact appeared, and Render3D's pixels remained unchanged. Real captures, counterfactual shader captures with only the LUT call disabled, and weighted pixel/field measurements are in ignored `web/out/render-v2/af-common-square/`, `af-common-square-before-lut/`, `af-common-fields/`, `cfb-common-square/`, `cfb-common-square-no-lut/`, `cfb-common-fields/`, `canopy-mean-common-square-report.json` and `cfb-mean-fields-report.json`. Final typecheck, bench builds and the material-raster GLSL/coastal export checks passed; the latter retained exact coastal pixels and seasonal mean difference 17.65/255.\r\n\r\nThe following three-state compositor addresses that coverage mismatch. For natural stands without an occupation raster or a narrow bank gallery, the canonical forest field supplies canopy cover `c`, height, needleleaf fraction and stand tone. The existing within-stand density model gives `d=forestDensity(c,kappa)` and stand share `s=c/max(d,0.001)`. With available land fraction `a=(1-beach)*(1-water)` and leaf fraction `l`, weights are `1-a*s` for open ground, `a*s-a*c*l` for exposed litter and `a*c*l` for crowns. Each state is lit separately, then its response is converted back to the existing linear BRDF working space and area-weighted. Open ground keeps its existing material occlusion; litter multiplies it by 0.72, as in the resolved compositor; crown roughness is 0.9 and occlusion is already included by the intrinsic-crown integral. Stand tone passes through the same `forestCrownColor` function as actual crowns before preintegration. Averaging albedo and occlusion separately would lose their covariance and incorrectly darken exposed ground.\r\n\r\nThe original crown-resolution reveal blends this statistical response into the existing resolved response; it is not forced to one in the displayed result. The resolved-material calculation exposes its original reveal to the final shader, and resolved crown coverage retains that same factor for water/raster alpha. The mean never evaluates the near stand-threshold pattern. No new tree projection stage, texture noise or exposure gain is introduced. The final population sample uses only the physical LOD `max(log2(footprint/cell),0)`. An experiment added the existing bounded stand-boundary prefilter `2*(1-forestReveal(footprint))`; it was removed after the progressive clearing-profile comparison below to avoid extra softening. Box mips preserve the population channel's mean; reconstructing nonlinear density and stand share from the filtered channels is an approximation. Occupation/building exclusions and narrow gallery contracts remain on their existing compositor path.\r\n\r\nOn the same real central 256 m squares, the initial three-state response changed tropical luminance to 63.917/61.813/61.349/61.230 at 10/3/1/0.25 m/pixel, and oceanic luminance to 82.329/81.055/80.709/80.693. The oceanic distant-to-close gap dropped from about 17% with intrinsic integration alone to about 2%; fully resolved RGB and all Render3D pixels were unchanged. This numeric improvement did not pass the distant oceanic visual review: the population field contains thresholded 100–400 m clearings that appeared as an obvious camouflage pattern. Diagnostic captures also identified legacy low-flat sediment across wet low plains as the source of beige clearing floors. Reducing that exposed sediment by `1-e.grass` restores potential herbaceous cover consistently at every zoom, while leaving the later physical beach overlay intact. This changes clearing floors at close range as well; it is not a palette switch during reveal.\r\n\r\nWith that low-flat correction and the existing bounded stand prefilter, tropical luminance is 63.858/61.807/61.342/61.223 and oceanic luminance is 82.101/81.044/80.696/80.680 on the same squares. The remaining oceanic gap is approximately 1.76%, but the distant clearing shapes remain visibly blotchy. Therefore these measurements establish a substantially closer statistical mean, not acceptance of the distant appearance or completion of visual validation. The field's thresholded clearing model and the lack of a dedicated metre-scale floor material remain limitations. Candidate captures and counterfactuals are under ignored `web/out/render-v2/*common-square*`, with reports `three-state-common-square-report.json` and `herb-flat-prefilter-common-square-report.json`. Final native Rust arid, cold-winter and coastal scenes also compiled in map and perspective without page errors; the material-raster parity/coastal export check retained maximum shared-equation error 0.000003 and exact coastal RGB. These checks do not establish photorealism.\r\n\r\nThe earlier V2 opening experiment replaced the historical disturbance response `smoothstep(threshold-0.25,threshold+0.25,score)` by `1/(1+exp(clamp(-4*(score-1.07*threshold),-20,20)))`; zero clearing fraction still returned exactly zero. The final bounded-thinning policy below supersedes this opening response. The existing score, noise, seed, climate inputs, density control and rock/snow/treeline eligibility were unchanged. The natural-forest target fraction is described below; the first profile audit held that target constant. The coefficient 1.07 approximately compensated the logistic response's added variance for the existing score standard deviation 1.15; it did not guarantee equal opening area on every finite terrain. Gaussian quadrature found mean differences below 0.0005 for the tested zero-bias distribution. The maximum response derivative fell from 3 to 1, but real images still exposed unwanted stand holes.\r\n\r\nThe CPU forest builder accepts this as an explicit V2 display profile. The historical default remains byte-identical; the base terrain/climate/eligibility cache is shared, while the completed field and UI LRU keys include the profile. Changing style selects or builds only the display field in the existing worker. The map, perspective, raster and vegetation diagnostic receive that selected field; season and camera changes do not rebuild it. A real browser Render3D → V2 → Render3D roundtrip returned identical PNG bytes, built only the two distinct profiles, reused the cached historical field on return and reported no page errors (`web/out/render-v2/profile-roundtrip/report.json`).\r\n\r\nOn the real native 8 km terrains, the oceanic field's mean cover changes from 0.605609 to 0.613815 and the cover removed relative to its zero-clearing potential changes from 0.297481 to 0.287962. Among cells with potential cover above 0.196, the nearly empty fraction (cover below 3/255) falls from 0.226317 to 0.047184. The tropical field changes mean cover from 0.899723 to 0.900417, potential removal from 0.032275 to 0.031529, and nearly empty fraction from 0.017423 to 0.0000745. Rebuilding the historical field after the progressive profile changes zero bytes. These are whole-field measurements from the actual applied worker inputs, not synthetic-height visual fixtures; exact inputs and measurements are recorded in ignored `web/out/render-v2/real-clearing-profiles-report.json`.\r\n\r\nThe progressive CFB profile was compared once with and without the additional two-mip stand prefilter. The final variant keeps the physical mip alone: stand edges retain more definition, and the already gradual population transition needs no second softening. The broad forest/meadow mosaic remains an explicit appearance limitation. This corrects the former binary clearing floors and statistical mean; it does not establish satellite photorealism, remove all stand mosaics, or add the missing dedicated metre-scale floor material band. The previous paragraphs' four-zoom values describe intermediate profiles and are retained as reproducible audit history, not final-image acceptance criteria.\r\n\r\nCoastal sediment is retained separately from inland recolonization. All three paths retain the existing material's shore-distance proxy and openness: twelve radial terrain probes plus the height/slope estimate, with source-grid rounding in the raster path. A single V2 helper evaluates `coastal=(1-smoothstep(160,400,shore))*smoothstep(0,0.15,openness)` and exposed-flat fraction `1-grass*(1-coastal)`. Thus low coastal bars and small sea-surrounded islets keep the historical sediment, while humid inland flats progressively recover their herbaceous floor. The openness factor prevents a low interior slope from being mistaken for a coast solely by the height/slope estimate. This is a retained terrain proxy, not an exact signed-distance transform or measured coastal ecology. The later physical beach overlay is unchanged. Real coastal recaptures compare the same view against Render and Render3D; the four previously green islets again retain beige sediment. The identical central CFB square remains pixel-luminance unchanged at all four footprints after this coastal correction.\r\n\r\nFor the final progressive profile with the physical mip alone, same-square tropical luminance is 63.346/61.005/60.420/60.272 and oceanic luminance is 81.146/78.836/78.323/78.286 at 10/3/1/0.25 m/pixel. No measured square pixel has a clipped channel. The extra two-mip experiment differs only at the unresolved footprint (tropical 63.451, oceanic 81.029); it adds softening without resolving a separate problem, so it is not retained. Final actual arid and cold-winter captures at all four footprints also have zero clipped channels in the central image region. Their 3D captures finish with zero pending tiles; these are visual and assembly checks, not performance or photorealism claims. Reports and raw captures are under ignored `web/out/render-v2/final-progressive-common-square-report.json`, `final-coastal-retention-report.json`, `final-arid-snow-report.json`, `live-floor-flat/`, `arid-audit/` and `snow-audit/`.\r\n\r\nThe current natural-forest variant additionally reduces the disturbance target in humid, productive environments. V2 uses `clearedFraction=clearings*mix(0.4,0.08,smoothstep(0.8,1.8,humid))*(1-0.85*tropicality)` before the same progressive response. City Generator adapts this to its regional annual climate with `humid=P/max(20*T+280,120)` and `tropicality=smoothstep(13,19,T-6)`. Neural Earth's local-climate adaptation is distinct. At the default clearing control 0.45, a wet non-tropical forest therefore targets 0.036 before the score's terrain bias; the historical coefficient targeted 0.18. The coefficient 0.08 is an explicit bounded appearance policy for natural stands without agriculture, not a measured universal disturbance fraction. Physical openings caused by rock, bog, drought and the treeline retain their existing potential-cover and eligibility models. Only V2 selects this variant; the completed field and UI cache keys include `progressive-natural2`, and historical Render3D retains the original fraction, threshold response and bytes.\r\n\r\nActual native 8 km whole-field measurements for this final target give oceanic mean cover 0.818900, removal relative to zero-clearing potential 0.050059 and nearly empty eligible fraction 0.000485. Tropical mean cover is 0.928598, potential removal 0.001217 and nearly empty eligible fraction zero. Historical reconstruction after the V2 build still changes zero bytes. The coverage increase is intentional: this variant no longer attempts to preserve the historical clearing rate. Same central 256 m square luminance at 10/3/1/0.25 m/pixel is now 61.524/59.396/58.958/58.838 for tropical and 70.310/65.689/65.016/64.943 for oceanic, with no clipped square pixels. Broad hard clearing shapes are substantially rarer in the real distant image; the oceanic distant-to-close luminance residual is approximately 7.6% of the distant value. The three-state model still approximates the joint floor-shadow and crown response and does not guarantee exact cross-zoom equality. No colour gain was applied to conceal this residual. Current captures and measurements are `*common-square/`, `real-clearing-profiles-report.json` and `final-natural-clearing-common-square-report.json`; the immediately previous profile is archived as `*before-natural-clearing`.\r\n\r\nThe final V2 field therefore uses bounded thinning rather than a threshold-shaped opening. With the same natural target `c` and unchanged 100–400 m disturbance score, `thinning=min(0.55,2*c/(1+exp(clamp(-score/1.15,-20,20))))`, and potential cover is multiplied by `1-thinning`. Symmetric, zero-bias scores preserve mean loss `c` before the cap; finite terrain bias and the cap make this an approximation. The disturbance itself retains at least 45% of potential cover before the separate user density control, so a disturbed cell does not turn into a new full clearing. Rock, bog, drought, treeline and sea exclusions can still produce genuine open ground through their existing independent models. Small canopy gaps remain in the resolved crown population. This changes stand density consistently at all footprints; it is neither a distant image blur nor a colour/exposure gain. The direct CPU adapter uses `c`; the canonical shader helper can recover that target from the inherited quantile parameter. Render3D keeps its historical threshold and field bytes. V2 completed-field and UI cache keys are versioned `bounded-thinning3`.\r\n\r\nCompact marine pack retains the same 27 feature-site candidates and now uses `(d2²-d1²)/(2*length(B-A))`, the distance to the two nearest sites' bisector plane, instead of F2-F1 as lead width. Narrow nominal leads are integrated over the pixel footprint; subdued refrozen seams and filtered compression relief avoid a second dark network. This is a procedural cellular adaptation, not ice dynamics or geometric pressure ridges. Marginal pack, bergs and inland ice keep their previous field. The Euclidean bisector normalization is our derivation; it is not claimed as an equation from [Worley's cellular-texture paper (1996)](https://itn-web.it.liu.se/~stegu76/TNM084-2019/worley-originalpaper.pdf). Neural Earth's CPU 4096-point comparisons preserve those unaffected fields' four output channels exactly; nine actual decoder-30 m views at 40 km, 10 km and 5 m/pixel passed capture gates. These independent polar checks are documented in its `docs/design/render-v2-polar-review.fr.md` and do not establish ice dynamics or photorealism.\r\n\r\nThe final City Generator integration check keeps the existing real native 8 km terrain, seed 42, 5 km motif and camera centre (4000 m, 4000 m). It captures genuine 8 km and 640 m squares for tropical and oceanic climates; the distant view is labelled 8 km, not 10 km, so no out-of-map background is presented as terrain. Canvas crops are recentered after each style change because the V2 toolbar changes its height. A separate coastal square is 5130 m wide at exactly 5 m/pixel, with its camera shifted so the whole square stays inside the retained terrain. Render3D → V2 → Render3D returns identical PNG bytes for both climate cases, using the cache on return. No page errors occurred.\r\n\r\nArea-weighted luminance on the identical central 640 m square changes from 70.424 at the distant oceanic footprint to 65.681 in the 640 m view; the Render3D reference is 82.948 to 76.683. Tropical V2 changes from 63.671 to 60.543, versus Render3D's 74.588 to 63.889. All four V2 measurements have zero clipped square pixels. The former disturbance-cell holes are absent from the distant field, while near crown gaps, occlusion and physical coastal sediment remain visible. Remaining cross-zoom mean differences are recorded rather than hidden by exposure gains. Actual captures, replay settings and measurements are in ignored `web/out/render-v2/final-bounded-integration/`.\r\n\r\nFinal checks include TypeScript typecheck, app/bench builds and 28 focused forest/perspective regressions. The added bounded-thinning property exercises maximum clearing control and verifies that disturbance retains at least 45% of potential cover at default density, within byte quantization; disabled clearings and sea exclusions remain exact, and historical field bytes survive reconstruction. Actual GLSL shared-equation parity remains within 0.000003. The coastal material raster and exported image still match exactly after the marine depth correction, with no land clip and sampled ocean RGB [12, 41, 69]. These tests are contract and integration checks; the real captures above provide the visual evidence, not synthetic-height fixtures. They do not establish photorealism or replace the separately planned Neural Earth corpus.\r\n\r\nThe V2 stand mosaic now also modulates optical density instead of multiplying an already saturated coverage fraction. The CPU counterpart of shared `v2StandCoverage` evaluates `density=exp(0.22*(1-0.75*trop)*stand+0.05*stand*(1-cover))*(1-0.3*disturbed*(1-0.7*trop))`, then returns `1-max(1-cover,0.001)^density`. This uses the gap-probability form already present in the user density control; it is not a measured leaf-area model. The same seed, stand score, disturbance score, height, tone and physical eligibility remain in place. It avoids turning low-frequency variations of dense stands into large new holes or exposed snow networks. The separate bounded 100–400 m thinning remains afterwards.\r\n\r\nCity Generator caches the optical potential in one additional Float32 channel alongside the historical five-channel base. Either style may populate this shared terrain cache first; V2 reads the optical channel, while Render3D reads exactly its historical cover. The completed-field and UI cache version is `optical-thinning4`. Existing snow-covered litter already restores the seasonal ground in the compositor and is unchanged by this port. Legacy default and zero-clearing field fingerprints, recorded before the change, remain byte-identical afterwards. The focused suite now has 29 tests, including dense-stand continuity, zero-potential preservation, bounded thinning and the historical fingerprints. This controls the stand response; it does not change terrain, add a noise spectrum, improve the finite DEM resolution or remove the previously documented floor-detail limitation.\r\n\r\nThe optical-field final integration reruns the same native 8 km and 640 m views and coastal 5 m/pixel square. Oceanic same-square luminance is 70.026 to 65.472, tropical 63.881 to 60.410; no measured pixel clips. Both Render3D roundtrips remain byte-identical, with no browser errors. The continuous distant forest, resolved crown gaps, coastal sand rim and sediment islets remain visible; faceted crown detail and the finite ground-detail spectrum are still limitations. Typecheck, both app/bench builds and 29 focused tests pass. Shared-equation raster error remains below 0.000003; coastal parity is exact with no land clipping. Final ignored evidence is `web/out/render-v2/final-optical-integration/`.\r\n\r\nCoastal crowns are now excluded at their fixed world root, rather than faded by the beach under the current fragment. Each V2 candidate compares its independent `hash(cell, level*2+37)` draw with the root beach coverage. The same source-terrain cubic reconstruction, twelve radial coastal probes, seeded beach-width formula and fixed 30 m filtering reference are used in the map, perspective and raster adapters. Low coastal roots alone evaluate the coastal noise; high ground exits before those probes. Root selection is independent of camera, viewport and current pixel footprint. Unresolved stand/floor and shadow means keep the pixel beach availability; explicit surviving crowns retain full material opacity. Flats alone are not excluded. V2 retains the physical beach width at close views instead of the historical `20*pixelFootprint` cap; edge antialiasing still follows the current footprint. Render3D keeps the original cap and all historical forest behavior. This is a procedural root-selection model, not measured coastal vegetation or shoreline dynamics.\r\n\r\nThe root-exclusion integration captures the actual native coastal terrain at160 m, 2.56 km and 5 m/pixel, plus its perspective. No page errors occur and the near Render3D style roundtrip is byte-identical. A separate identical 5 m/pixel coast view compared to the pre-correction Render3D capture differs in zero pixels. The corrected V2 closest image has opaque surviving crowns and a continuous sand strip; crown faceting, finite source DEM resolution and water-edge clipping of overhanging foliage remain separate limitations. Actual evidence is in ignored `web/out/render-v2/final-beach-root-integration/` and `final-beach-root-legacy-check/`. Shared-equation raster parity remains below0.000003, coastal export parity is exact with no land clipping, and the marine sample is RGB[21,50,71] after the shared depth response update. Typecheck, app/bench builds and29 focused regressions pass.\r\n\r\nThe annual snow check uses 12 shared scalar cases, including supplied annual-cold summer, exposed slope and a warm annual boundary. GLSL versus NumPy maximum absolute error is 0.000002997 across the 18 environmental fields; coastal raster export remains exact. Typecheck, app/testbench builds, the five bench builds and 31 focused existing regressions pass. Native visual evidence is in ignored `web/out/render-v2/final-annual-snow-polar/`, with the complete retained 1024² Rust surface, request headers and source hashes. This is the actual seed 42, 8 km mountain/coast terrain: its retained surface peaks at 638.67 m; the native header's separate global maximum of 1386.59 m is not the retained coastal DEM maximum. The explicit annual climate is -18 Celsius and 550 mm rain, giving a +2 Celsius sea-level summer proxy. The selected gentle site is at 583.03 m and has a warmest-season temperature of -1.79 Celsius before the local exposure adjustment. No height or gradient is replaced for this check.\r\n\r\nA separate browser-only ablation returns zero from the annual floor while retaining the same production files, climate and byte-identical native DEM. Its evidence is `final-annual-snow-polar-no-floor/` and `annual-snow-ablation-comparison.json` alongside it. Summer snow becomes a more continuous pale mantle in map and perspective, with terrain shadows retained. Summer map mean luminance rises from 121.33 to 151.63 at 2.56 km, and from 168.65 to 217.59 in the 160 m square. Winter, quarter-year and Render3D captures differ in zero pixels between the ablation and production. No page errors occur and both Render3D roundtrips are byte-identical. The ordinary cold preset on this low mountain surface has no annual snow floor in summer; its separate seasonal captures are not evidence of perennial retention. The 160 m snow surface remains smooth at this footprint, and the regional seasonal proxy does not establish measured snow mass, glacier extent or a general quality advantage over Render3D.\r\n",q=`# Neural Earth detail on a retained Magna terrain\r
\r
The terrain bench can compare Classic, Phasor, Hybrid and MSE on the same retained surface. These modes currently use the local Python service (\`npm run neural:python\`). They are experiments for detail below the regional source spacing; they do not replace the initial terrain generator or recompute Magna's regional hydrology.\r
\r
## Inputs and composition\r
\r
The service receives the retained square height/control grid in metres, its width in metres, a seed, and the selected method. A neural decoder is used only when the original neural world's token and latents remain available. Procedural and imported sources work without neural weights; their decoder octave is explicitly zero.\r
\r
The adapter imports the sibling Neural Earth implementations without copying their algorithms:\r
\r
| Mode | Actual implementation |\r
| --- | --- |\r
| Classic | \`terrain_refinement.sample_refined\`, decoder-v12 |\r
| Phasor | \`terrain_phasor.sample_phasor\`, phasor-v3, slope-guided ravines |\r
| Hybrid | \`terrain_hybrid.sample_hybrid\`, drainage-guided Phasor heights |\r
| MSE | \`terrain_amplification.sample_amplified\`, mse-v5, windowed multiscale erosion |\r
\r
The reference is sampled on its 30 m native lattice. At finer levels its signed-square-root coastal base is subtracted from its metre heights. Only the resulting residual is added to the retained Magna spline. A continuous gain near zero elevation preserves the source's land/sea sign. Tile coordinates are global, with inverse-spline filtering and a halo. Method, intensity and source implementation hashes contribute to source/cache identity. Level zero returns the retained spline.\r
\r
The exposed service levels use \`cell = 30 * displayScale / 2^level\`, for levels 1 through 6. Sampling more densely interpolates that finest residual. This adapter does not import Neural Earth's newer LOD -12 interpolation module. The four flow/deposit/scree/rock guide channels computed upstream are not transmitted to Magna's materials in this integration.\r
\r
## Scope and evidence\r
\r
\`benchmark_neural_amplification.py\` compares a real 50 km Magna terrain at 7.5 m and 1.875 m spacing, without neural weights. The recorded run uses a 512² source and a 128² local output. All eight cases were finite, deterministic and identical under a four-quadrant split. Phasor had the largest displacement, Hybrid was more conservative, and the current windowed MSE stayed close to Classic. These results cover one rugged window, not all biomes or a full fine-resolution region. The retained-source benchmark has not exercised the decoder-backed branch.\r
\r
The matching Rust probe runs Magna's real hydrology on the local outputs. It is a compatibility check, not proof of globally correct catchments: independent local windows cannot supply their own upstream discharge.\r
\r
## References\r
\r
- Grenier, Guérin, Galin and Sauvage, [Real-time Terrain Enhancement with Controlled Procedural Patterns](https://doi.org/10.1111/cgf.14992), CGF 43(1), 2024 (first online 2023). Structured procedural detail, not a globally coherent river generator.\r
- Schott et al., [Terrain Amplification using Multi-scale Erosion](https://research.adobe.com/publication/terrain-amplification-using-multi-scale-erosion/), TOG, 2024; [MIT reference code](https://github.com/H-Schott/MultiScaleErosion). Neural Earth's short-window adaptation differs from whole-landscape runs in the paper.\r
- [Neural Earth](https://github.com/dunkean/neural-earth), local inspected revision \`44681b358990fd00e0c8a978dbc586167400a938\`, especially its amplification documentation and three sampler modules.\r
`,G=`# Render3D: multiscale ground, material and mesh\r
\r
Render3D evaluates a procedural ground material in the perspective fragment\r
shader. A shared CPU/GLSL height field supplies small physical displacements;\r
its filtered gradients and unresolved slope variance supply the surface response.\r
The original Render style retains its cartographic material and surface.\r
\r
## Coordinates and pipeline\r
\r
Coordinates are physical metres: **X east, Up, Z south**. Noise uses the fixed\r
reference plane \`(X, 0, Z)\`, so displaced height never feeds its own phase.\r
Vertical exaggeration changes presentation geometry, not material coordinates.\r
The seed, climate and physical scales remain fixed when the camera moves.\r
\r
1. Retain the generated terrain and hydrology.\r
2. Read the global source grid with cubic B-splines to classify rock, soil,\r
   vegetation and snow independently of the current mesh resolution.\r
3. Evaluate the shared centimetre-scale ground residual for mesh vertices.\r
4. Evaluate a filtered material and physical normal per fragment; shade it in 3D.\r
5. Composite projected water and ink using explicit alpha, then apply fog.\r
\r
Render3D supports up to **128 CSS pixels per metre** in 2D and 3D; other styles\r
retain their 8-pixel limit. These are view limits, not guarantees that every\r
physical grain is represented by triangles.\r
\r
![Render3D overview of the synthetic coast, lake and ridge.](images/render3d-ground-overview.webp)\r
\r
The overview retains the source terrain and its water boundaries. The procedural\r
ground becomes visible only as the physical footprint becomes small enough.\r
\r
## Shared displacement\r
\r
For retained terrain height \`H\`, the local ground is\r
\r
\`\`\`text\r
H_ground(x,z) = H(x,z) + g(H, ||∇H||, T, P) · q(x,z)\r
\`\`\`\r
\r
The gain \`g\` depends smoothly on slope, height, temperature \`T\` in Celsius and\r
annual precipitation \`P\` in millimetres. Flat plains and ground below sea level\r
get zero displacement. Lake water retains its separate hydraulic surface.\r
Rock permits the strongest residual, bounded by approximately\r
**−10.1 to +5.6 cm**; soil, vegetation and snow use smaller fractions.\r
\r
The field \`q\` combines four oriented bands with analytic gradients. Their\r
characteristic wavelengths are **8 m, 2.2 m, 0.32 m and 0.055 m**. Anisotropic\r
gradient noise supplies broad undulations, grooves and fine granulation.\r
The 0.32 m band instead places compact elliptical clasts on a seeded lattice.\r
Each centre jitters across its full cell; only **5/8 of cells** are occupied.\r
Elliptical radii span approximately **2.7–12.8 cm**, with seeded cap weights\r
between 0.6 and 2.4. Each clast has a C1 cap; a saturating sum joins overlaps\r
without a hard maximum:\r
\r
\`\`\`text\r
q_clasts = 1 − exp(−Σ_i w_i · max(1 − r_i², 0)²)\r
\`\`\`\r
\r
Here \`r_i\` is the normalized elliptical radius and \`w_i\` the seeded cap weight.\r
These are characteristic scales, not strict Fourier cutoffs: nonlinear shaping\r
also produces higher frequencies.\r
\r
CPU and GLSL constants come from the same band table. The underlying field is\r
canonical. A mesh may filter the residual at its own sampling footprint and\r
morph between approximations; it does not regenerate the source terrain.\r
Gradients of the noise and shaping functions are analytic. Derivatives of the\r
slow slope/climate envelope are approximated at macro scale.\r
\r
## Filtering and reflectance\r
\r
The perspective pixel footprint \`f\`, in metres, is estimated from derivatives of\r
the physical position. Each band uses a conservative effective filter scale\r
\`λ_eff = λ_b a_b c_b\`: the shortest anisotropic axis, with a further factor of\r
0.5 for the sharpened groove and clast bands. A smooth visibility weight \`v_b\` falls from\r
one to zero between \`0.18 λ_eff\` and \`0.42 λ_eff\`. Remaining bands are not\r
renormalized, so zoom does not amplify their contrast.\r
\r
Filtered-out slope energy is retained as an approximate variance:\r
\r
\`\`\`text\r
σ²(f) = Σ_b C_b · (A_b / λ_b)² · (1 + 1 / a_b²) · (1 − v_b(f)²)\r
\`\`\`\r
\r
where \`A_b\` is the height amplitude, \`a_b\` the anisotropic aspect and \`C_b\` an\r
empirical variance factor. For perceptual roughness \`r\`, GGX uses \`α = r²\`;\r
the material broadens \`α²\` by \`g² σ²\` before recovering roughness.\r
\r
The BRDF uses a GGX distribution, Smith visibility, Schlick Fresnel and a diffuse\r
term, evaluated with linear albedo. Directional lights and a simple ambient\r
approximation illuminate it. Local cavity darkening is an approximation, not\r
traced grain shadows or global illumination.\r
\r
The shading normal follows the global physical field and filtered detail,\r
\`normalize(−∂H/∂X, 1, −∂H/∂Z)\`. It does not use the changing triangulation as\r
the material classifier. This avoids coarse/fine boundaries changing material\r
coverage or normal appearance. Filtering is approximate; sharp nonlinear\r
features and grazing views remain demanding cases.\r
Here the macro normal comes from the retained global source grid: additional\r
terrain-noise or Neural Earth residual slopes are not yet included in that\r
normal. Their refined elevations still contribute to the mesh. This deliberate\r
approximation keeps material normals stable across asynchronous tile LODs.\r
The scalar footprint filter is isotropic and conservative: it removes a band's\r
finer compressed structures before they shimmer. It does not integrate a full\r
orientation-dependent anisotropic pixel filter.\r
\r
![Close view of the physical ground bands on the synthetic ridge flank.](images/render3d-ground-close.webp)\r
\r
This is the same seeded field at about 118 CSS pixels per metre, with the tile\r
boundary overlay disabled. The image illustrates the material, not a scan of\r
real soil or a trained geological model.\r
\r
## Tile boundaries, water and layers\r
\r
Geometry keeps a parent visible while child data and meshes become ready.\r
Parent/child morphs and shared boundary constraints join the displayed triangle\r
surfaces. Material evaluation stays in the same world reference throughout.\r
The optional **Tuiles** overlay displays patch boundaries without moving vertices.\r
\r
Water and diagnostic overlays enter the ground's RGBA texture. Alpha is their\r
explicit coverage; RGB never identifies water. Real neighbour samples form a\r
two-texel gutter around each fine colour tile. Resolved forest crowns occlude\r
the projected water; procedural contour ink is applied after those crowns.\r
Texture upload and composition use premultiplied alpha, avoiding dark fringes\r
at partially covered shores.\r
\r
To classify crown centres outside a near material patch, tiles up to 2048 m\r
wide also retain an R8 water mask on a globally aligned 1 m grid, with a 64 m\r
halo. Neighbour masks sample the same world positions, so the bank decision\r
does not stop at a colour-tile edge. These masks share the texture cache and\r
its memory accounting. Coarser patches use their projected water coverage;\r
individual crowns are normally unresolved at those distances. The bank colour\r
keeps the fine tile resolution independently of this centre-classification mask.\r
Sea and lake geometry retains its hydraulic surface elevations.\r
\r
## Neural Earth boundary\r
\r
Ground material synthesis is local presentation code, not neural inference.\r
The optional Neural Earth refinement service separately adds residuals to the\r
retained terrain. With a retained Python world, its first sub-native band reuses\r
the decoder; finer bands use the upstream sparse-convolution refiner. Sources\r
without those neural latents explicitly use native-roughness procedural detail.\r
The local ground field does not replace that decoder or change hydrology.\r
\r
## References and implementation scope\r
\r
- [Guehl et al., *Multi-Dimensional Procedural Wave Noise*, SIGGRAPH 2025](https://pascalguehl.github.io/siggraph2025-wave-noise/):\r
  spectral design and oriented procedural structures. This implementation uses\r
  its own analytic noise and clast bands; it does **not** implement the paper's\r
  precomputed complex wave profiles or complete synthesis algorithm.\r
- [Wronski, *GPU-Friendly Laplacian Texture Blending*, JCGT 2025](https://jcgt.org/published/0014/01/02/):\r
  motivates treating detail scales separately when blending. The local band and\r
  cover composition is not the paper's complete mipmap/Laplacian texture method.\r
- [Dupuy et al., *LEADR Mapping*, SIGGRAPH Asia 2013](https://perso.liris.cnrs.fr/victor.ostromoukhov/publications/pdf/SAsia2013-LEADR.pdf):\r
  motivates carrying unresolved geometry into reflectance. The scalar variance\r
  heuristic here is not the complete LEADR moment representation or BRDF.\r
- [Filament shading reference](https://google.github.io/filament/main/filament.html):\r
  microfacet shading terms and linear-colour conventions.\r
\r
The surface remains a heightfield: no overhangs, per-grain silhouettes, hydraulic\r
erosion simulation or traced micro-occlusion are introduced by this material.\r
\r
## Focused validation\r
\r
An isolated synthetic fixture covers coast, lake, plains, slopes and a ridge.\r
The GPU float probe compares 32 CPU/GLSL samples, including coordinates near\r
±40 km and several footprints. On an RTX 3090 through Chromium ANGLE/D3D11,\r
its maximum raw height difference was **0.385 mm**,\r
gradient difference **0.00709**, and CPU analytic-gradient finite-difference error\r
**1.3 × 10⁻⁸**. Flat-ground displacement was exactly zero. The sloped displacement\r
wrapper differed by at most **2.52 μm** in height in this fixture. Large world\r
coordinates expose expected FP32 phase error at the finest bands.\r
\r
Original Render pixels matched the pre-3D reference exactly in overview and\r
close view on the same graphics backend. Three settled frames in each of three\r
perspective views were byte-identical, with no JavaScript or WebGL errors.\r
After a zoom/morph cycle, 118 shared edges differed by at most **1.5 × 10⁻⁹ m**;\r
canonical sampled heights were unchanged. Returning to the same camera can\r
retain a different LOD approximation through hysteresis, so identical pixels\r
across a zoom round trip are not guaranteed.\r
\r
The focused 640 × 480 probe measured about **19–36 ms** per explicit draw plus\r
GPU completion wait on this machine. This is a small validation fixture, not an\r
isolated GPU benchmark or a general performance guarantee.\r
`,_=`# Fantasy brushes guided by territory occupation\r
\r
## Objective and inputs\r
\r
Optionally illustrate the retained land-use polygons with watercolor or ink\r
brushes, without changing terrain, occupation, water or urban geometry.\r
Inputs are the seed, map extent and coordinates in metres, altitude in metres,\r
slope as a rise/run ratio, temperature in degrees Celsius, annual precipitation\r
in millimetres, and the generated occupation polygons with their holes.\r
\r
## Implemented method\r
\r
The existing world-anchored jittered grids and seeded hashes own the candidate\r
positions. A 64-by-64 uniform spatial index selects polygon candidates, then\r
the existing \`pointInRing\` crossing test classifies the exact position. Polygon\r
holes are tested separately and excluded. This uses the even-odd principle\r
described by [W. Randolph Franklin, PNPOLY](https://wrfranklin.org/Research/Short_Notes/pnpoly.html);\r
it reuses the repository's implementation rather than importing Franklin's code.\r
\r
With \`brush_landuse=1\`, forest anchors accept individual tree brushes; fields\r
and gardens accept crops; orchards accept orchard motifs; marshes accept\r
wetland motifs; meadow, pasture and commons accept sparse grasses. Unclassified\r
positions receive no occupation brushes. Climatic tree families remain selected\r
from temperature and rain. Mountains and hills continue to follow relief.\r
With the option off, the existing climate-based suitability rules apply.\r
\r
Tree anchors are rejected where the mountain suitability exceeds 0.16. In\r
addition, summit stamps populate a spatial index of conservative silhouette\r
rectangles. A candidate tree is rejected if its conservative rectangle overlaps\r
a summit rectangle, including when its anchor is on neighbouring low terrain.\r
These rectangles are a project-specific visual rule, not a physical vegetation\r
or ecological model. They do not implement pixel-perfect alpha-mask collisions.\r
\r
All motif widths are multiplied by 0.55, a 45 percent reduction relative to\r
the previous scale. Candidate spacing and density remain independent. The\r
additional size control ranges from 0.1 to 2.0.\r
\r
## Determinism, display and scale\r
\r
Changing visibility, opacity, or the per-kind display filters does not alter\r
the occupation sampler. Hidden forests can therefore still guide fantasy trees.\r
Regenerating or disabling occupation invalidates the retained painting context.\r
The option and display controls are serialized with the displayed map settings.\r
The same planned stamps feed SVG and Canvas, including the flyover texture.\r
Camera changes retain the whole-map scene; this change adds no zoom-dependent\r
randomness. Existing candidate and stamp budgets still apply.\r
\r
The global occupation opacity includes its fills, vegetation, field marks,\r
hedges, agricultural paths and farm objects. Per-kind visibility filters the\r
display copy only. Forest, orchard, field, garden, meadow, pasture, marsh and\r
commons are independently selectable; farm objects have a separate toggle.\r
\r
## Limits and reproducible validation\r
\r
Enable occupation generation in Settlements before enabling its guidance.\r
If no occupation is available, guidance draws relief only, rather than inventing\r
forest. Polygon classification constrains anchors; brush edges may overhang\r
occupation boundaries. Mountain exclusion is conservative and may leave small\r
clearings. This does not regenerate occupation or model treelines physically.\r
\r
From \`web/\`, run:\r
\r
\`\`\`sh\r
npx vitest run --project fast tests/fantasyPainting.test.ts tests/fantasyUrban.test.ts\r
\`\`\`\r
\r
On 2026-10-21, all 11 focused tests passed. Fixtures include seed \`fantasy-42\`,\r
150 m pitch, forest/field/orchard strips, missing occupation, a 2,000 m ridge\r
beside low forest, a concave polygon with a hole, overlapping crop replay,\r
water/quarter exclusion, and terrain-input preservation.\r
\r
The historical Terrain Bench Chrome check also passed on an isolated working copy with the retained\r
\`d001-hills-inland-hamlet\` decor: hiding occupation preserves the brush scene,\r
display filters do not regenerate occupation, settings survive a reload, SVG\r
embeds the displayed occupation canvas and opacity, and the bundled method\r
help opens without JavaScript errors. Screenshots are in \`web/out/fantasy/\`.\r
`,M=`# Render3D: forest field, crowns and applied occupation\r
\r
Render3D draws its forest from one canonical, deterministic control field. The\r
top-down map, the perspective view and the raster export all sample it in world\r
metres, so they show the same stands. The original Render material stays the\r
reference: where the forest is unresolved, Render3D shows exactly Render's\r
colour, macro woods included, on its own ground. As the pixel footprint\r
shrinks, the field is revealed progressively:\r
\r
- a muted, low-pass stand and clearing guide at mid range;\r
- stand patches, explicit crowns, forest floor and shadows near the ground.\r
\r
Crown and open-ground colours are residuals of Render's own canopy and open\r
colours (see [Render-guided level of detail](#render-guided-level-of-detail)).\r
The field also carries Render's tree eligibility (rock, slope, perennial snow,\r
treeline), so its rock-coloured slopes stay almost treeless at every zoom\r
(see [Render tree eligibility](#render-tree-eligibility)).\r
\r
The forest is display-only: it never changes relief, hydrology or settlements.\r
With **Canopée détaillée** (\`forestEnabled\`) off, Render3D keeps its previous\r
ground material, including its coarse macro forest tint. Water and contour\r
composition still follow the corrected layer order described below.\r
The original Render style is unchanged: its material code path is textually\r
identical outside a \`RENDER3D_FOREST\` compile-time guard, and its images are\r
byte-identical (see [Render-guided validation](#render-guided-validation)).\r
\r
## Inputs, controls and units\r
\r
| Input | Unit / range | Source |\r
|---|---|---|\r
| Height grid | metres, square \`{x, y, width, n}\` | Retained terrain (the grid the renderers show) |\r
| Water codes | 0 land, 1 sea, 2 lake, 3 river | Retained decor raster or \`settlementRaster\` (lake interiors and a fallback only) |\r
| River segments | metres, nine floats per segment | Displayed vector/grid rivers or retained bank paths (\`riverSegments\`) |\r
| Climate | sea-level annual mean °C, annual precipitation mm | Terrain climate preset or custom values |\r
| Seed | uint32, \`seedHash(seed)\` | Same seed as the ground material |\r
| Occupation | signed-distance RGBA8 in the metres frame | Applied rural plan (Settlements stage only) |\r
\r
| Control | Id | Range | Effect |\r
|---|---|---|---|\r
| Canopée détaillée | \`forestEnabled\` | on/off | Off: exact legacy Render3D |\r
| Densité | \`forestDensity\` | 0–200 % → 0–2 | \`c ← 1 − (1 − c)^density\`, including bank vegetation |\r
| Clairières | \`forestClearings\` | 0–100 % → 0–1 | Target opened share \`0.4·clearings\`, reduced by 85 % in wet tropical climates |\r
\r
Links store \`forest=0|1\`. They store \`forestDensity\` and \`forestClearings\` only\r
when these differ from the defaults (1 and 0.45). These values are not part of\r
\`TerrainSettings\`, so changing them never regenerates terrain or reloads 3D\r
tiles. The field is normally built in a worker. If workers are unavailable or\r
fail, the same builder runs on the UI thread; the control tooltip identifies\r
that fallback. In the tested \`file://\` offline bundle it took about 0.31 s.\r
\r
## Canonical control field\r
\r
\`buildForestField\` (\`rust/bridge/terrainForest.ts\`) builds an RGBA8 raster on\r
the height layer's square.\r
\r
- **Resolution:** about 16 m per texel, \`n = ⌈width/16⌉\`, capped at 1024. That\r
  is 39 m per texel over 40 km.\r
- **Channels:** R canopy cover (0–1); G potential canopy height (0–50 m);\r
  B needleleaf fraction; A stand tone (age or disturbance, 0.5 neutral).\r
  R and G include Render's eligibility \`E\`: \`R = c·E\` (after the density\r
  control) and \`G = h·smoothstep(0, 0.4, E)\`. Inside the riparian envelope\r
  G carries the gallery stature instead (below).\r
- **Bank raster:** a second RGBA8 raster on the same texels (\`field.bank\`),\r
  described in [Riparian gallery envelope](#riparian-gallery-envelope).\r
  Its geometry is independent of the density control. The resolved gallery\r
  target uses the same coverage curve \`c_D = 1 − (1 − c)^D\`; its area channel\r
  is scaled by \`c_D/c\` before upload, while a scalar \`bankDensity\` supplies D\r
  to the shared candidate shader. D = 0 removes the gallery texture entirely.\r
  Editing density copies the cached bank raster, so returning to a prior value\r
  restores the same bytes. Clearings do not break the gallery into stand holes.\r
- **Passes:** terrain and climate terms are evaluated on a half-resolution base\r
  grid; \`E\` and the bank raster at full resolution. All are cached by terrain\r
  key. Clearings use full resolution, so slider edits rebuild only that last pass.\r
\r
### Visible water boundaries\r
\r
Freshwater routing labels neither cut the canopy nor define banks. The\r
settlement routing raster deliberately expands every narrow river to at least\r
\`1.2 · cellWidth\` (46.875 m for a 40 km / 1024 grid). This is a conservative\r
routing obstacle, rather than a bank position. Using its nearest cell labels\r
as a forest exclusion created broad stepped clearings and sliced individual\r
crowns along straight cell boundaries.\r
\r
The forest retains its potential cover beneath inland water. Tree centres\r
are rejected using actual displayed water coverage, not the routing buffer.\r
Their crowns may overhang the bank. Resolved crown alpha is exposed separately:\r
water contributes \`waterAlpha * (1 - crownAlpha)\`, with contour lines composed\r
last. This order is **water, trees, contour lines**. The unresolved distant\r
forest mean contributes no occlusion alpha, so narrow rivers remain readable.\r
\r
The 2D GPU material samples a water prepass; perspective uses its projected\r
water tiles. Retained water paths are transformed into the rebased map frame,\r
including nested crops, and rasterized for the displayed viewport. The raster\r
shader returns RGB and resolved crown alpha; SVG uses the inverse alpha as a\r
mask on the water-only group, leaving diagnostics and contour ink above it.\r
Crop water masks have a 64 m gutter so neighbouring crown-centre decisions\r
agree. Signed terrain heights at or below sea level still receive zero canopy.\r
Near perspective tiles also carry a separate globally aligned 1 m R8 water\r
mask with a 64 m halo. Its crown-centre queries stay coherent across adjacent\r
tiles without enlarging their fine colour textures; mask memory is included\r
in the existing texture-cache budget.\r
\r
This repairs a presentation mismatch; it does not change drainage, channel\r
geometry, routing obstacles or the physical hydrology. In particular, a\r
grid-aligned bend already present in a generated river remains a river bend.\r
The potential forest raster alone should not be interpreted as an observed\r
land-cover product over lakes or rivers.\r
\r
Reproduction: shared seed \`1dno3ne\`, 40 km, Mediterranean, \`coarse4\` /\r
\`original\` / \`decoder64\`, Rust hydrology, Render3D. Pins 1–2 are at\r
\`(21154.9,31707.3)\` and \`(21233.9,31634.9)\` m; pins 3–6 lie near\r
\`(9530,17375)\` and \`(8196,17040)\` m. The focused regression\r
\`tests/terrainForest.water-boundaries.test.ts\` verifies that routing river and\r
lake labels retain canopy for composition, while sea-level and disabled\r
forest exclusions remain intact. A third seeded regression uses the straight\r
arid river described below: natural cover stays near zero, the gallery lives\r
only in a narrow envelope beside both banks, and repeated builds remain\r
byte-identical. At resolved crown scales, river pixels deliberately change where\r
overhanging crowns cover them; unchanged water-pixel counts are not a valid\r
test of this layering order.\r
\r
### Climate\r
\r
The field follows the existing ground material, except for the growing season:\r
\r
\`\`\`text\r
t      = T − 0.0065 · max(h, 0)                (°C, 6.5 °C/km lapse rate)\r
grow   = t + 6 + 0.5 · max(0, 10 − T)          (growing-season proxy)\r
cold   = t − 6                                 (winter proxy)\r
humid  = P / max(20·t + 280, 120)              (Köppen-like aridity ratio, mm)\r
\`\`\`\r
\r
The annual mean plus 6 °C is a poor summer proxy in cold, continental climates.\r
The CHMv2 boreal sites (Hyytiälä, annual mean ≈ 3.5 °C; BOREAS NSA, ≈ −3 °C)\r
carry 6–13 m closed forest with July means of about 15–16 °C. Their seasonal\r
amplitude grows with coldness, so the proxy adds \`0.5·(10 − T)\` below a\r
sea-level annual mean of 10 °C. Warmer climates are unchanged. This compact\r
calibration is not a climate model: the earth material keeps \`T + 6\` for its own\r
colours, and the bench has no explicit seasonality.\r
\r
### Relief\r
\r
- **Valleys and ridges.** Two topographic position indices are computed,\r
  \`(h − blur150)/150\` and \`(h − blur600)/600\`, with triangle blurs of radius\r
  150 m and 600 m. They define \`valley\` and \`ridge\` weights. Valleys gain\r
  humidity and height; ridges lose humidity, height and cover.\r
- **Riparian vegetation.** Rivers add no humidity to the field itself: the\r
  former broad term (an exponential chamfer distance of about 55–275 m to\r
  routing labels, then thresholded into stands) produced fat green islands\r
  along desert rivers. Gallery vegetation is a separate narrow envelope beside\r
  the displayed banks, see [Riparian gallery envelope](#riparian-gallery-envelope).\r
  At unresolved crown scales, sparse arid cover is smoothly tapered towards its\r
  square (\`mix(c, c², arid * (1-crownVisibility))\`), making the sparse fringe\r
  thinner at distance without changing near crowns.\r
- **Rock and steep slopes.** Render's eligibility below replaces the former\r
  slope-only gate (0.75–1.4 rise/run), which kept forest on Render's\r
  rock-coloured slopes.\r
- **Bogs.** Flat, wet, cold valleys open into bog.\r
\r
### Render tree eligibility\r
\r
**Objective.** Trees must follow Render's material semantics: almost none on\r
the slopes Render paints as rock, on perennial snow, or above its treeline.\r
The mask must be stable in world coordinates and must apply to crown\r
candidates at their fixed centres, so that it cannot cut crowns or change\r
geography on zoom. It must not be derived from RGB.\r
\r
**Implementation.** \`renderEligibility\` (\`rust/bridge/terrainForest.ts\`)\r
re-evaluates the semantic terms of Neural Earth's \`surfaceMaterial\`\r
(\`rust/bridge/terrainMaterial.ts\`) once per field texel. Its noise functions\r
(\`surfaceNoise\`, \`surfaceFbm\`, \`surfaceCover\`) are exact ports of the GLSL,\r
with the same unsigned hash, gradients, quintic fade and octave fade, seeded by\r
the same \`uMaterialSeed\`. With \`T\`, \`P\` the sea-level annual temperature (°C)\r
and precipitation (mm), height \`h\` (m), slope \`g = |∇h|\` (central differences\r
on the source grid) and \`tpi = (h − mean_{±r}) / 6r\` with\r
\`r = max(300 m, 2 source cells)\`, as in the 2D material:\r
\r
\`\`\`text\r
ts, tw   = T + 6 − 0.0065 h,  T − 6 − 0.0065 h               (°C)\r
tHot     = max(ts, tw) + 0.8·m2·(0.25 + 0.75·smoothstep(0.015, 0.12, |tpi|))\r
humid    = P / max(10·(ts + tw) + 280, 120) · exp(0.1·m1), valley/ridge adjusted\r
tanEff   = tan 40° · (0.55 + 0.45·smoothstep(0.3, 1.3, humid))\r
exposure = smoothstep(0.5 tanEff, 1.3 tanEff, g)\r
         + 0.45·alpine·smoothstep(0.15 tanEff, 0.7 tanEff, g)\r
         + 0.35·ridge·smoothstep(0.35, 0.9, g / tan 40°) − 0.3·valley\r
outcrop  = surfaceCover(exposure, 0.75·crag + 0.25·grove, 0.35)\r
rock     = smoothstep(0.3, 0.85, 1 − outcrop) · (1 − smoothstep(0.9 tan 40°, 1.6 tan 40°, g))\r
perennial = smoothstep(2.5, −2.5, max(ts, tw) + 0.35·m1) · supply(P, valley, ridge)\r
E        = rock · (1 − perennial) · smoothstep(5.5, 13.5, tHot + boost + 0.8·valley)\r
boost    = 0.5·max(0, 10 − T)\r
\`\`\`\r
\r
\`m1\`, \`m2\` and \`grove\` are Render's 64 km, 48 km and 4.8 km patterns; \`crag\`\r
is its 700 m rock pattern. The terms are those of Render's\r
\`trees·(1 − outcrop)\` and its snow, with three explicit adaptations:\r
\r
- **Rock sharpening.** Render's trees scale linearly with \`1 − outcrop\`. The\r
  field sharpens it so that rock-coloured ground (outcrop above about 0.6)\r
  carries almost no tree, while mild outcrops keep most of their stands.\r
- **Continentality.** The treeline ramp is Render's summer ramp (5.5–13.5 °C),\r
  shifted by the field's documented growing-season correction \`boost\`, which\r
  is zero for \`T ≥ 10 °C\`. Without it, Render's model would leave the cold\r
  preset almost treeless, contrary to the field's boreal calibration below.\r
- **Canonical footprint.** Render evaluates these terms at the display\r
  footprint. The guide uses fixed fine-scale values (full locality, no\r
  slope compensation) at the field texel. The crag pattern is sampled every\r
  second texel with Render's octave fade at that spacing; grove, regional\r
  patterns and the TPI mean use a ~140 m lattice. All are bilinear per texel.\r
\r
The field's own moisture and treeline model still sets the potential\r
cover \`c\`; \`E\` only removes trees. It also gates the riparian envelope (its\r
width by \`smoothstep(0, 0.4, E)\`, its area by \`E\`), so gallery shrubs and trees\r
obey the same rock and treeline limits. Applied after the density control, it cannot\r
be bypassed by it. Potential height keeps its full value down to \`E = 0.4\`,\r
then collapses: sparse marginal stands keep real trees, while ineligible\r
ground has no height. The shader gates the woods prior and open-land trees by\r
height (\`smoothstep(2, 6, h)\` m), so neither can reforest rock, snow or ground\r
above the treeline. Crowns read \`E\` through the centre sample that already\r
decides them, so the mask never slices a crown.\r
\r
**Cost.** One evaluation per terrain key, cached with the base pass. In Node\r
(\`tsx\`), on 1024² fields from a 256² source, the first build takes 1.3–1.6 s\r
instead of about 0.9 s; slider rebuilds are unchanged (about 1 s).\r
\r
### Treeline\r
\r
Cover fades between growing-season temperatures of 5 and 8.5 °C. 520 m noise\r
roughens the isotherm, and sheltered gullies raise it. This approximates the\r
≈ 6.4 °C growing-season isotherm of\r
[Körner & Paulsen 2004](https://doi.org/10.1111/j.1365-2699.2003.01043.x),\r
which puts the treeline near 2.7 km for the temperate preset. For a cold preset\r
(T = 1 °C) it lies near 0.8 km, so cold highlands still open above it.\r
\r
### Cover, height and needleleaf fraction\r
\r
Each term below is a smoothstep of the quantities above.\r
\r
\`\`\`text\r
cover   = thermal · moisture · coverMax · (1 − 0.6·bog) · stand mosaic · disturbance · E\r
height  = (3 + 31·humidity_term^0.8 · thermal_term) · stand · disturbance · valley/ridge · treeline   (m)\r
needle  = cold climate + conifer admixture noise + dryness − tropical\r
\`\`\`\r
\r
In wet tropical climates the stand mosaic modulates cover by ±0.055 instead of\r
±0.22 (×(1 − 0.75·wTrop)) and height by ±0.24 instead of ±0.16, so closed\r
rainforest varies in height and tone rather than opening holes. On a flat\r
40 km fixture (26 °C, 2300 mm, seed 428019) cover is 0.886 / 0.969 / 1.0 at\r
the 10th / 50th / 90th percentiles; canonical clearings are unchanged.\r
\r
\`height\` is a canopy **height**. Crown **diameter** follows the allometry in\r
[Mean preservation](#mean-preservation): about 15 m for a 27.7 m oceanic\r
broadleaf, 17 m for a 32 m tropical tree, 7 m for a 20 m pine and 3–4 m for\r
a 2 m shrub (before the ±20 % per-crown size jitter).\r
\r
### Noise and clearings\r
\r
- **Noise.** Gradient noise is domain-warped and carries five fields: stand\r
  mosaic (2.4 km), disturbance (1.1 km), conifer admixture (1.8 km), stand tone\r
  (1.3 km) and regional productivity (9 km). Every octave set is fixed and\r
  normalised to unit variance over its own octave count. None depends on\r
  footprint or resolution.\r
- **Clearings.** Clearings threshold noise at 400 m and 200 m, plus a\r
  zero-mean terrain bias: ridges and gentle ground open first, while steep\r
  slopes stay wooded.\r
- **Threshold.** The threshold is the logistic approximation of the normal\r
  upper quantile of the target opened share.\r
- **Default opened share.** About 18 % in temperate and boreal climates and\r
  about 2.7 % in wet tropical climates (15 % of the target). In wet tropical\r
  climates, disturbance also lowers and lightens the canopy (height, tone)\r
  rather than opening it. These are rendering choices. In the CHMv2 sample\r
  below, openings of 1 ha or more cover about 19 %, 10 % and 0 % of the area,\r
  but the tropical 0 % partly reflects the product's known smoothing of gaps,\r
  so the sample does not validate any particular tropical value.\r
\r
### Riparian gallery envelope\r
\r
**Objective.** Desert rivers carry a thin vegetation ribbon that follows both\r
banks, at every zoom. Noise may modulate its width, density and colour, but\r
must not break it into blobs. The routing labels are widened safety buffers\r
(often over 100 m) and cannot define that ribbon.\r
\r
**Inputs.** \`ForestFieldInput.riverSegments\`: nine floats per segment\r
(\`ax, ay, bx, by, widthA, widthB, r, g, b\`; metres), the geometry the water\r
renderer draws. Live vector water uses \`riverSegments\`, grid hydrology\r
\`hydrologySegments\` (both through \`forestRiverSegments\`, with the displayed\r
oxbow and lake-link options). Retained decors flatten their stored water paths\r
in the rebased map frame, nested crop transforms included\r
(\`forestRetainedRiverSegments\`): filled bank outlines become zero-width bank\r
edges, stroked channels keep their stroke width, and lake paths are excluded.\r
Without any geometry, routing river cells give a fallback whose envelope can\r
be up to about half a routing cell wider. The segments enter the terrain key,\r
the bench's field key and the worker copy.\r
\r
**Bounded closest-bank transform.** \`forestBankField\`\r
(\`rust/bridge/terrainForestRiparian.ts\`) splits each segment into pieces of at\r
most eight field texels. Each piece visits only texels within its half width\r
plus \`range = 48 m + 3·texel\`, and keeps, per texel, the capsule with the\r
smallest signed bank distance (for texels in the channel, their deepest\r
capsule): its closest centreline point and bank point \`centre + r·n\`. No step\r
evaluates all segments for all texels. On a 40 km, 1024² grid an exaggerated\r
80 000-segment, 4 000 km meandering network takes about 0.3 s in Node (0.17 s\r
for the distance pass).\r
\r
**Encoding (\`field.bank\`, RGBA8, same texels as the field).**\r
\r
\`\`\`text\r
RG  offset from the texel centre to its reference point: 128 + 127·offset/range\r
B   reach W from that point, 2 per metre:  margin = W − |offset|  (> 0 inside)\r
A   texel area of the land band [r, r + w] on each side × crown density, box-mipmapped\r
\`\`\`\r
\r
Channels narrower than 1.5 texels (\`2r < 1.5·texel\`) refer to their\r
centreline, with \`W = w + r\`; wider ones to their nearest bank point, with\r
\`W = w\`. Bilinear interpolation of an offset reconstructs a closest point\r
exactly wherever the closest-point map is affine: across a whole straight\r
narrow channel (projection onto its axis), or along one bank of a wide one.\r
Both banks of a stream narrower than one texel (a 6 m stream on 39 m texels)\r
therefore keep their own sub-texel edge; on bends the error is the chord\r
sagitta. Two simpler encodings failed the regressions: a scalar distance\r
raster loses the ribbon wherever two texel centres straddle the channel, and\r
nearest-bank offsets mix both banks of a narrow channel (up to 2r of error,\r
7 m at the apex of an 8 m meander on 39 m texels).\r
\r
**Width, density, stature.**\r
\r
\`\`\`text\r
w       = (7 + 19·smoothstep(−1.5, 1.5, 0.8·n400 + 0.35·n90) + min(10, 0.2·r))\r
          · (1 + 0.5·wet) · (1 + 0.18·shelter)                         (m, ≤ 48)\r
density = (0.55 + 0.35·smoothstep(8, 36, W)) · (1 − 0.6·smoothstep(0.35, 1, |offset|/W))   (crown cover)\r
stature = (shrub + (tree − shrub)·shelter·(0.6 + 0.4·wet)) · (1 − 0.4·d/w)   (m)\r
shrub   = 1.3 … 2.8 m (60 m noise),  tree = 7 + 9·wet + min(6, 0.12·r)\r
wet     = smoothstep(0.45, 1.6, humid),  shelter = 1.1 km noise + large rivers\r
\`\`\`\r
\r
\`n400\` and \`n90\` are seeded world-space value noises at 400 m and 90 m, \`r\` is\r
the channel half width and \`d\` the distance beyond the bank. The width has a\r
positive minimum, so noise varies the ribbon without breaking it. The outer\r
part thins (down to 40 % of the density at the edge), so the ribbon ends in\r
scattered shrubs rather than a hedge line; the area channel includes the\r
mean of that taper (0.805). Inside the\r
envelope, the stature replaces the field's height channel where natural cover\r
is sparse (weight \`1 − smoothstep(0.2, 0.6, c)\`), and the needleleaf fraction\r
drops by 70 %. Natural forest keeps its own height where it is closed.\r
\r
**Exclusions.** Sea (height ≤ 0) and lake interiors (a routing lake cell whose\r
eight neighbours are lake) have zero width; offsets stay valid there so the\r
ribbon tapers smoothly at a coast. Render's eligibility gates width and area.\r
Tree centres in displayed water are still rejected, and whole crowns may\r
overhang the bank.\r
\r
**Crowns.** A candidate whose fixed centre lies inside the envelope and whose\r
gallery density exceeds the natural cover takes that density with no stand\r
clumping (\`κ = 0\`, share 1). No 56 m stand threshold can then chop the ribbon\r
into islands. Its height is the field's at that centre. In applied open land\r
the gallery keeps half its density (none in built land). Fragments within\r
16 m of the envelope choose their crown lattice from the gallery density.\r
Gallery crowns are tinted greener than the dry palette, as a ratio\r
(\`palette(dry·0.45) / palette(dry)\`) over Render's canopy guide.\r
\r
**Level of detail.** While resolved, the expected gallery cover is the envelope\r
antialiased over the footprint times its (tapered) density; beyond two texels\r
per pixel it is the mipmapped area channel. Over the Render reference it is a\r
colour hint only (no normal tilt, no stand paint, no cast shadow): weak (50 %)\r
at ≥ 32 m/px, so a far view shows a thin tinted thread, rising with the\r
footprint reveal to the full expected fraction by 2 m/px. This hint is exempt\r
from the crown-legibility gate, so the ribbon does not jump when its small\r
shrubs become legible. In the revealed material, unresolved gallery crowns\r
add their full expected fraction (albedo and an 8 % occlusion); resolved\r
crowns replace it.\r
\r
**Diagnostic.** Straight 12 km arid river (23 °C, 150 mm, seed 728311, 12 m\r
wide, clearings 0): envelope widths beyond each bank 8–32 m (median 24 m);\r
stature 1.2 / 2.5 / 5.1 / 5.7 m (10th / 50th / 90th / max); about 80 % of the\r
centre heights select shrub brushes; natural cover stays below 0.05. The\r
seeded regressions \`tests/terrainForest.riparian.test.ts\` (continuity on both\r
banks, sub-texel streams, an 8 m meander with 120 m bends on 39 m texels,\r
bounds, sea, retained path transforms, shrub\r
thresholds) and \`tests/terrainForest.water-boundaries.test.ts\` cover these\r
claims.\r
\r
**Limitations.** Width, density and stature are procedural, not a water\r
balance, flood or groundwater model. Lake shores have no gallery envelope.\r
Retained round caps are approximated by their chords, and retained bank\r
outlines act as bank references even for narrow channels, so a narrow\r
retained stream can lose up to its own width of envelope on one side. At confluences and\r
tight inner bends the nearest-bank rule can widen the ribbon slightly. Real\r
curved rivers have not been visually checked by this implementation pass.\r
\r
## Per-fragment appearance and level of detail\r
\r
\`applyForest(m, world, footprint, light)\` runs after the Render3D ground\r
material is built and before it is shaded.\r
\r
- **Macro canopy.** Neural Earth's macro material keeps its canopy. Under the\r
  compile-time guard \`RENDER3D_FOREST\` it additionally exports a guide (below);\r
  its returned colour is unchanged.\r
- **Field sampling.** The field is sampled with explicit mip levels,\r
  \`lod = log2(footprint / field texel)\`. Box mipmaps preserve mean cover.\r
\r
### Render-guided level of detail\r
\r
The earlier version removed Render's macro canopy and painted independent dark\r
canopy and litter over the suddenly bare macro colour. Its far mean followed\r
the canonical clearings, so overviews looked like a dalmatian and contrasted\r
much more than Render. The current version keeps Render as the unresolved\r
appearance, in the spirit of the perceptual filtering used by global imagery\r
viewers: distant colour is coherent rather than a mean of independent detail.\r
\r
**Guide.** \`earthMaterial\` writes four globals for the same fragment:\r
Render's colour \`R\`, its macro woods coverage \`w\`, the same surface without\r
canopy \`O\` (every later Render step: sediment flats, beach, snow, valley\r
shade) and fully canopied \`C\` (snow and valley shade only, since crowns stand\r
above sediment). Away from flats and beaches, \`R = mix(O, C, w)\` exactly,\r
because every later Render step is affine with colour-independent weights.\r
The guide is display RGB and costs a few mixes; no material is re-evaluated.\r
\r
**Ground transfer.** \`applyForest\` receives the Render3D ground material built\r
from \`R\` (rock tint, clasts, strata). The ratio \`k = ground / R\`, clamped to\r
[0.25, 4], transfers that detail to the open guide, \`O_g = O·k\`. Crowns use\r
\`C\` directly: ground rock tint does not apply to foliage.\r
\r
**Colours.** Crown colour is \`C · canopy(crown) / palette(stand)\`, where the\r
forest's own climate palette and its tone, jitter, needleleaf/broadleaf and\r
tropical accents act only as ratios to the stand's mean palette. Litter and\r
moss mix towards fixed floor colours from \`O_g\`, as before. The field mean is\r
therefore anchored on Render's canopy colour; it does not introduce a second\r
palette.\r
\r
**Reveal.** With footprint \`fp\` in metres per pixel,\r
\r
\`\`\`text\r
reveal = (1 − smoothstep(1, 5, log2 fp))          (1 at ≤ 2 m/px, 0 at ≥ 32 m/px)\r
       · mix(0.06, 1, crownVisibility²)           (crown legibility)\r
material = mix(reference, forest, reveal)         (albedo, normal, occlusion, roughness)\r
\`\`\`\r
\r
\`crownVisibility\` is the footprint band in which crowns resolve (radius 0.9–2 px\r
analytic, 2–5 px Brush). Until crowns are legible only a 6 % residual of the\r
canonical stands shows. Root's QA found that a footprint-only reveal still\r
showed a dark/light spotted stand pattern at 4 m/px (and faintly at 12.5 m/px)\r
while Brush crowns were unreadable. The gate is smooth and acts on the\r
material only; crown geography and occupation decisions are unchanged, and\r
applied occupation still corrects the reference at every distance.\r
\r
The reference is the Render3D ground material from Render's colour. The forest\r
response is the previous far/near model with the colours above. The whole\r
material response is blended, not only RGB, so normal tilt, stand occlusion,\r
litter, grain and cast shadows vanish with the reveal. At \`reveal = 0\` the\r
function returns before any crown work, and the result equals Render3D with the\r
forest off, except for applied occupation (below). Resolved crown alpha for the\r
water compositor is \`cover · crownVisibility · reveal\`, so partly revealed\r
crowns occlude water only partly.\r
\r
**Mid range.** While \`reveal < 1\`, the stand statistics sample a coarser mip,\r
\`lod + 2·(1 − reveal)\`. Box mipmaps preserve the mean, so clearings first\r
appear as soft, low-contrast tonal variation. They sharpen to the canonical\r
edges as the reveal approaches 1. Crowns are unaffected: they always sample\r
their fixed centres at level 0.\r
\r
**Applied occupation at every distance.** Inside applied open land, the\r
reference woods coverage becomes the land's own tree share (orchard, hedge\r
and scattered trees); inside applied woods it receives the weak prior. The\r
reference albedo is corrected by \`(w_ref − w)·(C − O)·k\`, so fields near\r
settlements stay open even where Render had macro woods, and the overview\r
shows them at full contrast.\r
\r
**Where the field has no tree.** If the canonical field and its next mip have\r
no cover, the fragment moves from the reference towards \`O_g\` with the reveal:\r
Render's macro woods give way to its own open ground, without crown work.\r
\r
### Mean preservation\r
\r
**Stands.** A stand of cover \`c\` is a set of patches, each with crown density\r
\`d ≥ c\`:\r
\r
\`\`\`text\r
d = c + κ·(0.985 − c)      κ from humidity and height\r
patch share  s = c / d     so that s · d = c\r
\`\`\`\r
\r
Patches come from 56 m gradient noise. Its measured CDF maps it to a uniform\r
threshold, and its analytic gradient antialiases the patch edges. Wet tropical\r
canopies use a smaller κ (× 0.4), so their small deficit appears as gaps\r
between crowns rather than as stand holes.\r
\r
**Crowns.** Inside patches, crowns sit on jittered lattices of spacing\r
\`2·√2^L\` m (L = 0…6, i.e. 2–16 m). The level follows the crown radius, which\r
follows height. This adapts the global height–crown allometry of\r
[Jucker et al. 2017](https://doi.org/10.1111/gcb.13388) as a rendering-scale\r
rule:\r
\r
\`\`\`text\r
broadleaf  r = (0.24·h + 1)·(1 + 0.45·dry)\r
needleleaf r = 0.14·h + 0.9            (m)\r
\`\`\`\r
\r
Two adjacent levels are blended so that their union keeps \`d\`:\r
\r
\`\`\`text\r
d0 = 1 − (1 − d)^(1 − w),   d1 = 1 − (1 − d)^w   ⇒  1 − (1 − d0)(1 − d1) = d\r
\`\`\`\r
\r
For a target \`d\` per level, the occupancy and radius ratio come from a table\r
that inverts, by Monte Carlo, the union coverage of the jittered lattice\r
(±0.003). The logic is that of the Boolean model: the union coverage\r
\`1 − exp(−λπr²)\` sets the cover, not the occupancy alone.\r
\r
**Far field.** Beyond the crown band, the forest response is the analytic\r
expectation, then blended with the Render reference by \`reveal\`:\r
\r
\`\`\`text\r
albedo = mix(mix(O_g, litter, stand), C · tone residual, canopy)\r
normal = tilted away from the sun by the mean crown self-shading\r
\`\`\`\r
\r
One extra field fetch, offset sunwards by \`0.6·h·cot(sun elevation)\`, darkens\r
the ground beside stand edges.\r
\r
### Footprint bands\r
\r
| Feature | Visible when |\r
|---|---|\r
| Canonical forest vs. Render reference | \`reveal\`: none at ≥ 32 m/px, half at 8 m/px, full at ≤ 2 m/px, times \`mix(0.06, 1, crownVisibility²)\` |\r
| Riparian gallery hint | 50 % over the reference at ≥ 32 m/px, full expected cover by 2 m/px (not legibility-gated); area-filtered beyond two field texels per pixel |\r
| Low-pass stand guide | stand mip raised by \`2·(1 − reveal)\` levels |\r
| Explicit crowns | analytic radius grows from 0.9 to 2 px; Brush uses 2 to 5 px to resolve its illustrated trunks and alpha holes |\r
| Patch structure | fades out between 6 and 14 m per pixel; contrast drops to 18 % as crowns become unresolved (\`smoothstep(0.6, 2.5, r/footprint)\`), with a broader threshold feather |\r
| Sub-crown grain | between the crown band and the mean: crown-scale noise (wavelength 1.6·r) whose amplitude fades with \`smoothstep(0.35, 1.2, r/footprint)\` |\r
| Fine leaf clusters | from 8 to 20 px of crown radius |\r
| Crown edges | antialiased over 0.75 px |\r
\r
Both the patch-contrast blend and the grain are mean-preserving: they mix the\r
binary mask with its expectation, or add zero-mean noise. Short stands therefore\r
go from crowns to a fine grain and then to the mean, instead of leaving hard,\r
flat patch silhouettes once their crowns vanish.\r
\r
Each crown samples its canonical field at its centre. Cover, height, needleleaf\r
choice, lattice weight, occupancy and radius follow that centre sample; applied\r
occupation and true-water exclusion are also evaluated there. Neighbouring\r
fragments therefore agree on the entire motif. Fragment-dependent occupancy\r
previously sliced some crowns, sometimes leaving only a stippled sliver of\r
their base. Interpolating the final colour cannot repair that selection error.\r
\r
### Near view\r
\r
- **Crown shapes.** Broadleaf crowns are paraboloids and needleleaf crowns are\r
  cones, both with analytic slopes for the normals.\r
- **Crown detail.** Rim and trough occlusion; per-crown outline harmonics;\r
  leaf-clump normals and brightness once a crown spans several pixels, plus a\r
  finer rotated octave from 8 px of radius; straight radial branch ridges on\r
  conifers; per-crown colour jitter; in tropical canopies, crowns that are\r
  flushing or flowering.\r
- **Shaded crowns** keep their sky light: cast shadows tilt the crown normal\r
  only partly, and crown occlusion stays at 0.5 or above.\r
- **Shadows.** The 3×3 crowns around the sunward point cast shadows onto the\r
  local crown or ground height, with a soft penumbra and reduced strength.\r
  The Brush variant uses its artwork's contact shading and a shallow normal;\r
  it does not project a second copy of the oblique illustration onto the ground.\r
- **Stand margins** are denser and darker, following the edge-structure findings\r
  of [Harper et al. 2005](https://doi.org/10.1111/j.1523-1739.2005.00045.x).\r
- **Stand tone (A)** is independent of cover and height, so closed tropical\r
  canopies still vary.\r
- **Forest floor.** Under stands, a litter colour replaces part of Render's open\r
  ground \`O_g\`. Snow comes from Render's canopied guide \`C\`.\r
\r
## Applied occupation\r
\r
**Objective.** Fields, pastures and settlements of an *applied* rural plan must\r
open the forest. The plan's own woods must stay wooded, yet keep the natural\r
density variation and clearings. Edges must stay sharp at any zoom.\r
\r
**Input.** The retained land-use scene of the Settlements stage\r
(\`web/src/ui/urbanLanduse.ts\`). Its polygons are in metres, in the frame of the\r
retained decor raster (\`mapSize = raster.width\`).\r
\r
### Algorithm\r
\r
The algorithm lives in \`web/src/ui/forestOccupation.ts\`.\r
\r
1. **Select polygons.** Open land is \`field\`, \`meadow\`, \`pasture\`, \`orchard\`,\r
   \`garden\` and \`commons\` (classes 1–6), plus urban reserves (class 7, built).\r
   Forest is \`forest\`. \`marsh\` is ignored; the material handles wet ground\r
   itself.\r
2. **Size the raster.** It covers the bounding square of those polygons plus\r
   8 texels, with n ≤ 1536 and a cell of at least 2 m. The origin is aligned to\r
   the cell.\r
3. **Fill.** An even-odd scanline fills texel centres and respects holes. Built\r
   reserves are drawn last.\r
4. **Signed distance.** An exact Euclidean distance transform\r
   ([Felzenszwalb & Huttenlocher 2012](https://doi.org/10.4086/toc.2012.v008a019))\r
   runs to the boundary texels of each mask, i.e. those with a 4-neighbour on\r
   the other side.\r
5. **Encode.** The result is stored as a signed-distance texture\r
   ([Green 2007](https://steamcdn-a.akamaihd.net/apps/valve/2007/SIGGRAPH2007_AlphaTestedMagnification.pdf)).\r
\r
The signed distance (step 4) is positive inside, and the texture (step 5)\r
encodes it as follows:\r
\r
\`\`\`text\r
d = ±(distance_to_boundary_texel + 1/2)        [texels]\r
\r
R = clamp(128 + 16·d_open,   0, 255)\r
G = clamp(128 + 16·d_forest, 0, 255)\r
B = class id (0 none or wood, 1 field … 6 commons, 7 built)\r
A = 255 inside any applied polygon, else 0\r
\`\`\`\r
\r
Bilinear filtering of R and G keeps the zero iso-line within a fraction of a\r
texel of the polygon edge, up to ±8 texels.\r
\r
### Use in the shader\r
\r
The signed distances become metres, antialiased over \`max(footprint, texel/2)\`.\r
\r
- **Open land** removes natural cover but keeps a share of scattered trees that\r
  depends on the class (table below).\r
- **Hedgerows.** A 5 m band inside field, meadow and pasture edges carries\r
  hedgerows, in non-arid climates where trees exceed about 3–8 m.\r
- **Applied woods** are a weak prior, not a forced closed canopy: inside them\r
  the cover is \`max(c, 0.25·smoothstep(2, 6, h))\`, with natural cover \`c\` and\r
  potential height \`h\` in metres. Since \`h\` carries Render's eligibility, the\r
  prior vanishes on rock, perennial snow and above the treeline; the shares\r
  kept in open classes (table below) are gated by the same height factor. Above that floor the natural field keeps its\r
  sparse-to-dense variation and clearings, and the climatic treeline still\r
  holds. Near crowns apply the same floor to the locally extrapolated natural\r
  cover, only for crown centres inside the woods, before the stand share\r
  \`c/d\` is computed. Open land keeps priority over woods.\r
\r
| Open class | Share of trees kept |\r
|---|---|\r
| orchard | 45 % |\r
| garden | 22 % |\r
| commons | 12 % |\r
| pasture | 5 % |\r
| built | 3 % |\r
| meadow | 2 % |\r
\r
### Rules\r
\r
- **Natural cover never constrains the material.** The city-less path\r
  (\`generateNaturalCover\`) draws coarse default forest polygons. They are never\r
  rasterised: the callback receives \`undefined\`, and the climate/relief field\r
  stays authoritative.\r
- **Frame.** \`cropTerrain\` rebases a retained crop to its cell-aligned origin.\r
  \`terrainFromDecor\` and the GL surface then use \`x = y = 0\` and\r
  \`width = raster.width\`. The occupation is published only when \`scene.mapSize\`\r
  equals the displayed terrain width.\r
- **Canvas.** While the Render3D forest is shown, the Canvas land-use overlay\r
  drops its \`forest\` areas: fill, canopy and tree symbols. Fields, furrows,\r
  hedges, orchards, gardens and farms stay drawn. Every other style keeps the\r
  full drawing.\r
- **Scope boundary.** Perspective exists only in the Terrain stage, which has no\r
  applied occupation. Agricultural cut-outs are therefore visible in the 2D\r
  Render3D map of the Settlements stage, and in rasters given the same\r
  occupation, but not in perspective. Enabling perspective there is a separate\r
  request.\r
\r
### Cost\r
\r
Measured with \`npx tsx\` on a synthetic 12 km plan of 561 polygons:\r
\r
- **Build time:** about 0.3 s at 1536², once per applied scene, then cached.\r
- **Sign errors:** 0.5 % of 200 000 random points disagree with an exact\r
  point-in-polygon test, all within one texel of an edge.\r
\r
## Determinism\r
\r
- **No \`Math.random\`.** Every random choice derives from \`seedHash(seed)\`\r
  through integer hashes.\r
- **Field key.** It covers the seed, climate, layer rectangle, a hash of the\r
  height and water bytes, a hash of the river segments' positions and widths,\r
  the settings and the occupation key.\r
- **Occupation key.** It is a content hash: identical inputs give identical\r
  bytes. Rebuilding the same scene twice gave the same key.\r
- **No view dependence.** Field and crown decisions depend on world position\r
  only, never on camera, mesh level of detail or tile.\r
\r
## Empirical calibration (CHMv2)\r
\r
This is a bounded measurement that grounds the procedural parameters. It is\r
**not** a learned model, and nothing from it runs in the application.\r
\r
### Data\r
\r
- **Product:** Meta/WRI global canopy height map v2\r
  (\`dinov3_global_chm_v2_ml3\`), licence CC BY 4.0, listed in the\r
  [CHMv2 AWS registry](https://registry.opendata.aws/dataforgood-fb-forestsv2/).\r
  The v2 method is [Brandt et al. 2026, *CHMv2: Improvements in Global Canopy\r
  Height Mapping using DINOv3*](https://arxiv.org/abs/2603.06382). See also the\r
  [Meta announcement](https://ai.meta.com/blog/world-resources-institute-dino-canopy-height-maps-v2).\r
  The earlier v1 method is described in\r
  [Tolan et al. 2024](https://doi.org/10.1016/j.rse.2023.113888).\r
- **Values:** uint8 metres, estimated by a model from Maxar RGB imagery. They\r
  are **pseudo-label estimates**, not lidar.\r
- **Resolution:** 1.194 m Mercator pixels, i.e. 0.56–1.19 m on the ground.\r
- **Image dates:** 2010–2020.\r
\r
### Sample\r
\r
- **Windows:** 16 windows of 1024 m × 1024 m, in 4 biomes with 2 sites each.\r
- **Download:** read by HTTP range requests, about 5 MB in total.\r
- **Provenance:** the full report records, per window, the URL, ETag, pixel\r
  window, bounding box, image dates and the SHA-256 of the array.\r
- **Files:** the script, its README and the compact per-biome reference are in\r
  \`rust/experiments/forest-chm/\`.\r
\r
| Biome (sites) | Cover ≥ 2 m | Height p50 / p90 (m) | Tops/ha | Top spacing (m) | Gaps < 1 ha | Openings ≥ 1 ha |\r
|---|---|---|---|---|---|---|\r
| Temperate (Fontainebleau, Hainich) | 0.77 (0.72–1.0) | 22.5 / 26.5 | 40 | 16 | 1.8 % | 19 % |\r
| Boreal (Hyytiälä, BOREAS NSA) | 0.84 (0.60–0.87) | 8.5 / 16.5 | 77 | 11 | 5.2 % | 10 % |\r
| Tropical (Manaus K34, Danum) | 1.00 | 23.5 / 41.5 | 31 | 19 | ≈ 0 (smoothing) | 0 % |\r
| Mediterranean savanna (Majadas, Tonzi) | 0.22 (0.19–0.51) | 5.5 / 8.5 | 15 | 26 | (open matrix) | 77 % |\r
\r
### Definitions\r
\r
- **Tree tops:** connected plateaus of local maxima of the CHM, smoothed at\r
  1 m, in a 5 m window, above 5 m.\r
- **Gaps:** 4-connected regions below 2 m.\r
- **Gap-size exponent:** 1.6–1.9 above 10 m², estimated by maximum likelihood\r
  ([Clauset et al. 2009](https://doi.org/10.1137/070710111)).\r
\r
### Use\r
\r
The measurements informed four choices:\r
\r
- the reduction of clearings in tropical climates;\r
- the default share of clearings;\r
- the height ranges of closed stands;\r
- a broadleaf crown radius of about 0.3–0.45·h.\r
\r
### Comparing a field with the reference\r
\r
Compare canopy heights with the 1-Wasserstein distance between 1 m histograms:\r
\r
\`\`\`text\r
W1 = Σ_h |F_field(h) − F_ref(h)| · 1 m\r
\`\`\`\r
\r
\`chm_reference.json\` stores the pooled histograms (\`pooledCanopyHist1m_2to61\`).\r
\r
### Caveats\r
\r
- **Smoothing.** CHMv2 merges narrow crowns and fills small gaps; the tropical\r
  windows contain no gap below 2 m. Tops per hectare are therefore lower bounds\r
  and crown radii upper bounds, especially for conifers. For that reason, the\r
  needleleaf allometry does not follow CHMv2.\r
- **Mosaics.** Seams and changes of image date occur inside some windows.\r
- **Sample size.** Sixteen windows give orders of magnitude between biomes, not\r
  regional ecological accuracy.\r
\r
## Learned refinement: deferred\r
\r
This version offers no learned source: no model was trained, and procedural\r
rendering was chosen for now. Training is planned later on a separate machine\r
with an RTX 5090 (32 GB) and an RTX 4090 (24 GB).\r
\r
CHMv2 can supervise **canopy structure**, not foliage RGB appearance. Learning\r
colours and photographic texture would need separately licensed, co-registered\r
RGB orthophotos, with acquisition dates and lighting checked against the CHM.\r
The open height maps do not grant access or reuse rights to their source\r
satellite imagery: CHMv2 is not an RGB training dataset, and its CC BY 4.0\r
licence does not cover Maxar images. Learned foliage colours would need\r
licensed paired RGB + CHM data, or open orthophotos (for example national\r
aerial programmes whose licence permits training) co-registered with lidar or\r
CHM heights. That appearance experiment is a later step; the height\r
refiner below does not by itself produce a satellite-like colour material.\r
\r
**Planned protocol**\r
\r
1. **Data.** About 2 000 CHMv2 COG windows of 1 km, sampled by biome and\r
   Köppen class. Validation holds out whole sites, not tiles. Image dates and\r
   seam masks are kept to reject mosaic artefacts.\r
2. **Model.** A small conditional U-Net or GAN refiner of at most 2 MB. Input:\r
   CHM at 32 m, a biome/climate code and noise. Output: a 1 m canopy height\r
   patch. Training is self-supervised: the low-resolution input is derived from\r
   the target.\r
3. **Heterogeneous GPUs.** One data-parallel process runs per GPU. Each per-GPU\r
   batch fits that card's memory; gradient accumulation keeps the effective\r
   global batch constant, and the gradient average is weighted by each GPU's\r
   sample count. Both cards use bf16 autocast. Simpler alternative: train on\r
   the 5090 alone, and evaluate or bake on the 4090.\r
4. **Baking.** Offline, the model produces an exemplar atlas of micro-height\r
   patches, at most 1 MB. At runtime, histogram-preserving tiling\r
   ([Heitz & Neyret 2018](https://doi.org/10.1145/3233304)) would sample it\r
   under the same field contract. If a model ever runs per tile instead, tiles\r
   must stay deterministic: fixed weights hash in the field key, a seed derived\r
   from the world tile index, and overlapping tiles (for example a 64 m margin)\r
   blended across seams.\r
5. **Go criteria.** A \`source\` option appears only if the atlas beats the\r
   procedural field on held-out sites, on the metrics above (W1, gap-size\r
   distribution, autocorrelation), wins a blind side-by-side comparison, and\r
   stays within the size budgets.\r
\r
## Measurements (prototype evidence)\r
\r
These are the only measurements made; none is a validation against ground truth.\r
\r
- **Field build, 1024² at 40 km:** 0.30–0.42 s in the bench worker (msedge,\r
  RTX 3090 machine), about 0.2 s after a density or clearing change, which\r
  reuses the cached base pass. 0.9–1.5 s in Node (\`tsx\`) for the probe below.\r
- **Root's field probe** (256² synthetic rolling relief near 80 m, 40 km,\r
  default settings). Cover is a region mean, not a forest-plot mean:\r
\r
  | Climate (T °C / P mm) | Cover before → after | Cover-weighted potential height | Share of texels with cover < 0.05 |\r
  |---|---|---|---|\r
  | Temperate 18 / 1000 | 0.53 → 0.59 | 20.6 → 19.8 m | 0.26 → 0.18 |\r
  | Cold 1 / 550 | 0.15 → 0.64 | 3.3 → 14.4 m | 0.42 → 0.18 |\r
  | Tropical 26 / 2300 | 0.62 → 0.88 | 32.5 → 32.6 m | 0.26 → 0.013 |\r
  | Mediterranean 16 / 600 | 0.32 → 0.36 | 10.9 → 10.4 m | 0.18 (after) |\r
\r
  "Before" is an earlier build of the same day. The potential height is the\r
  top height; crowns vary by ×0.82–1.18, and CHMv2 medians include crown flanks.\r
- **GPU** (final TerrainGl top-down fixture, 1024×768, RTX 3090 through\r
  ANGLE/D3D11, median of seven timer queries): 2.2–3.4 ms for forest overviews,\r
  5.5–10.3 ms for resolved forest views; the arid fixture without trees takes\r
  1.9–2.1 ms. These are machine-specific measurements, not a frame-rate guarantee.\r
- **Cold compilation:** constructing the final TerrainGl renderer took 39.5 s\r
  in a fresh headless browser. The raster shader's compile/link/first draw took\r
  24.5 s in an earlier final-review probe. This is separate from field building\r
  and steady rendering, and can block the UI during first use. Parallel shader\r
  compilation and a smaller crown shader remain future performance work.\r
- **Final regressions:** all six original Render images are pixel-identical to\r
  baseline. With canopy off, ten of twelve Render3D images are pixel-identical;\r
  across the other two, 17 pixels differ by one 8-bit level in one channel\r
  (about 9.4 million pixels checked in total).\r
- **Determinism and crops:** two builds give identical RGBA bytes; overlapping\r
  128 m raster crops at 1 m/pixel give identical RGB bytes. An applied test field\r
  changes the forest inside its bounds and changes no pixels beyond the tested\r
  margin. The actual rural UI case has 424 zones around four places, and its\r
  native occupation reaches the canonical field without browser errors.\r
- **Retained export:** changing density to 170 % and clearings to 20 % after\r
  reloading a retained artifact preserves those values in the next \`.decor\`.\r
  Height bytes and the original regeneration query remain unchanged.\r
\r
### Render-guided validation\r
\r
Measurements of the Render-guided level of detail and eligibility\r
(2026-10-21; RTX 3090 through Edge ANGLE/D3D11, headless). The probes, kept in\r
the ignored \`web/scratch/forest-guidance/\`, render the same TerrainGl fixtures\r
with the HEAD and the working shaders: the Render3DBrush paired fixture\r
(40 km, 256² source, seed 428019, temperate 18 °C / 1000 mm) and a 3 km\r
massif. Views are 1024×768 at 0.025, 0.1, 0.3 and 4 px/m, plus two rock-edge\r
views.\r
\r
- **Render unchanged.** All eight \`style=render\` images are byte-identical\r
  between HEAD and the working tree.\r
- **Overview.** At 40 m/px Render3D and Render3DBrush follow Render's pattern\r
  (no canonical clearing mottle); the remaining offset is Render3D's own ground\r
  lighting. Luminance standard deviation at 10 m/px fell from 6.6 to 2.2\r
  (Render: 2.0).\r
- **Mountains.** Render's rock-coloured slopes carry no crown; crowns end\r
  intact at the rock margin in both styles, in 2D and perspective.\r
- **Exports.** The existing water/forest raster probe passes all its\r
  invariants: zero RGB and crown-alpha differences between overlapping crops\r
  (analytic and Brush), crown overhang, contour ink last, no crown alpha\r
  without a field.\r
- **Regressions.** \`tests/terrainForest.eligibility.test.ts\`: a 45° slope\r
  keeps no cover or height (the previous builder kept full cover there), a\r
  0.4 slope stays wooded, and a 3.5 km plateau has zero potential height, so\r
  no woods prior. The HEAD builder fails the first and last cases.\r
\r
The earlier field probe table above predates \`E\`; on steep or high terrain\r
its cover is now lower.\r
\r
## Implementation scope and limitations\r
\r
**Scope.** This is an original, compact procedural model. The cited works\r
contribute concepts and parameter ranges, not code:\r
\r
- the treeline isotherm;\r
- crown allometry;\r
- edge structure;\r
- Boolean coverage;\r
- signed-distance textures;\r
- the exact distance transform.\r
\r
None of them is ported in full, and nothing is taken from GPL vegetation\r
simulators. The eligibility guide re-evaluates terms and noise of the Neural\r
Earth material already ported in \`terrainMaterial.ts\` (GPL-3.0); it adds no\r
other third-party code.\r
\r
**Limitations**\r
\r
- **Ecology.** No succession, competition, species composition, understorey or\r
  seasonal phenology.\r
- **Moisture.** Moisture is a proxy derived from terrain position, not a water\r
  balance. There is no topographic wetness index.\r
- **Crown geometry.** Crowns are material only: no mesh displacement and no\r
  silhouettes. No relief shadow falls on the forest beyond the ground\r
  material's own shading.\r
- **Field resolution.** The field resolves 16–39 m. Smaller natural structure\r
  comes from the per-fragment patches and crowns.\r
- **Occupation.** It exists only for applied rural plans and is not visible in\r
  perspective. Raster exports forward the canonical field and occupation through\r
  \`renderRustTerrain\` and \`renderMaterialPixels\`.\r
- **Calibration.** It rests on sixteen windows of model-estimated heights.\r
- **Riparian vegetation.** The gallery envelope is procedural (see its own\r
  limitations); lake shores have no envelope.\r
- **Render guide.** The reveal thresholds (2 and 32 m/px) and the 6 %\r
  legibility residual are perceptual choices, not measurements. Between them,\r
  Render's macro woods and the canonical stands are both partly visible, and\r
  they need not coincide. Where\r
  Render shows few woods (cold or dry presets), resolving the forest darkens\r
  the mean. Eligibility uses Render's terms at a fixed footprint and the 2D\r
  TPI; perspective evaluates Render with zero TPI and refined relief may add\r
  exposure, so near rock edges can differ by a few texels from the colour.\r
- **Marginal stands.** Short trees near the eligibility limit stay unresolved\r
  longer. Brush shows them as soft dark tone until their 2–5 px crowns\r
  resolve, and the existing 56 m stand-patch contrast remains visible on\r
  sparse treeline stands at a few metres per pixel.\r
- **Startup and GPU cost.** The shader is expensive to compile cold, and dense\r
  resolved canopies cost several milliseconds per frame even on the measured\r
  RTX 3090. Worker-based field construction does not remove shader compilation.\r
  A new graphics context can incur this cost again; changing forest settings\r
  within an existing renderer does not recompile its shader.\r
\r
## Reproduction in V2\r
\r
1. Start V2 and generate a region with a fixed seed and climate. Choose the satellite appearance.\r
2. Compare overhead and tilted views at the same world point. Keep the recipe and camera fixed when comparing forest cover or land use.\r
3. For calibration, run the commands in [the forest CHM experiment](../../rust/experiments/forest-chm/README.md). The raw windows go to \`web/out/render3d-forest/chm/\`.\r
`,B=`# Render3DBrush: biome brushes in the forest material\r
\r
Render3DBrush (\`style=render3d-brush\`) replaces the analytic crown silhouettes\r
with painted watercolor sprites: overhead tree crowns and low shrubs. It\r
retains Render3D's ground, water palette, forest control field, clearing\r
controls, applied occupation, world-space crown candidates and distance\r
filtering. It changes display only.\r
\r
## Artwork and tint\r
\r
\`web/scripts/pack_forest_brushes.mjs\` packs 48 layers, eight variants per\r
family: pines (0), broadleaf (1), tropical (2) and dry-climate trees (3) from\r
\`families/canopy-overhead.png\`, a dedicated atlas of crowns seen from almost\r
directly above; temperate shrubs (4) and dry scrub (5) from\r
\`families/shrubs.png\`, wide low bushes without trunks. Both sources and their\r
generation prompts (\`*.prompt.md\`) are stored beside them. The packer trims\r
each cell's transparent margin before normalising the sprite to 128 by 128\r
texels, so the source gutter cannot shrink a crown's world diameter. The RG8\r
channels contain alpha coverage and luminance centred on that sprite's\r
alpha-weighted mean. Source hues are discarded: the material multiplies its\r
climate/stand/crown colour by this luminance, retaining the Render3D palette.\r
The original Fantasy side-view sheets remain intact for the Fantasy styles.\r
\r
| Family | Mean alpha of the frame | Alpha extent | Area-equivalent diameter |\r
|---|---|---|---|\r
| pines | 0.524 | 0.93 | 0.82 |\r
| broadleaf | 0.579 | 0.94 | 0.86 |\r
| tropical | 0.589 | 0.93 | 0.87 |\r
| dry trees | 0.543 | 0.94 | 0.83 |\r
| shrubs | 0.410 | 0.94 | 0.72 |\r
| dry shrubs | 0.388 | 0.93 | 0.70 |\r
\r
The packed asset is compressed once, bundled locally and decoded synchronously\r
on first use. It needs no network fetch, image decoder, DOM images or worker\r
messages. The texture array occupies about 2.0 MiB including mipmaps, once per\r
rendering context; the compressed source is about 751 KiB (1001 KiB base64).\r
Regenerate with:\r
\r
\`\`\`sh\r
cd web\r
node scripts/pack_forest_brushes.mjs\r
\`\`\`\r
\r
## Selection, placement and LOD\r
\r
The canonical forest field supplies cover, potential height, needleleaf fraction\r
and stand tone in metres. The same seeded crown hash selects a motif and a\r
horizontal mirror. Needleleaf probability selects pines, other temperate trees\r
use broadleaf motifs, warm wet stands use tropical motifs, and warm dry stands\r
mix in dry-climate trees. These are illustrative families, not species\r
predictions. Motifs are mirrored but not rotated, so their painted light stays\r
consistent. Their square support is bounded by the same 3 by 3 crown\r
neighbourhood.\r
\r
**Stature: shrubs and trees.** A crown's family also follows its physical\r
height \`h\` (m), sampled at its fixed centre with its per-crown jitter\r
(×0.82–1.18), never its size on screen:\r
\r
\`\`\`text\r
shrub share = 1 − smoothstep(3, 5.5, h)            (an independent crown hash < share → shrub)\r
dry share   = smoothstep(0.2, 0.7, dry) · (0.3 on river banks, else 1)\r
\`\`\`\r
\r
Low canopies therefore draw genuine bush sprites instead of miniaturised tree\r
icons, on every map: desert scrub, riparian galleries, short marginal stands.\r
Trees take over smoothly by 5.5 m. Dry scrub dominates arid ground; riverbank\r
shrubs are mostly the greener temperate family. A zoom never changes the\r
choice, because neither input depends on the footprint.\r
\r
**Crown sizes.** Height and crown diameter are distinct. The crown radius \`r\`\r
follows the allometry in the vegetation note; a sprite frame spans\r
\`2·min(1.22 r, 1.12 s)\` for lattice spacing \`s\` (about \`2.2–2.4 r\`). Its\r
painted alpha extent is about 93 % of the frame and its area-equivalent\r
diameter 86 % (broadleaf), that is about \`2.1 r\`. A sprite therefore covers\r
about the area of its physical crown disc, which is what the Boolean coverage\r
table assumes; no extra perceptual enlargement is applied. Typical physical\r
crown diameters and sprite frames are 15 and 18.6 m for a 27.7 m oceanic\r
broadleaf, 17 and 21 m for a 32 m tropical tree, 7 and 9 m for a 20 m pine,\r
and 3–4 m and about 5 m for a 2 m shrub. The small sizes seen with the earlier\r
side-view artwork came from its small foliage inside the frame.\r
\r
**Closure.** Overlapping translucent sprites combine as a union,\r
\`cover = 1 − (1 − cover)·(1 − alpha)\`, rather than the former maximum, which\r
under-represented painted overlap. Before this union change, root measured mean crown alpha 0.986 (covered\r
fraction 0.994) on a dense tropical window and 0.982 on an oceanic one with\r
the overhead art. Wet tropical cover also fluctuates less (see the\r
vegetation note), so closed rainforest stays closed at high zoom. Density is\r
not raised globally.\r
\r
The two world-anchored crown lattice levels are retained. A texture-array\r
lookup replaces the analytic outline; centred brush luminance replaces the\r
trigonometric leaf-cluster detail. Crown selection, scale and height are fixed\r
from the field sample at each crown centre. This avoids fragment-dependent\r
cuts and isolated slivers when occupancy changes across an illustration.\r
\r
Brush motifs already contain oblique contact shading. Projecting a second copy\r
of their silhouette created detached, repeated tree shadows; that extra shadow\r
probe is disabled for Brush. A shallow (25 %) analytic normal retains volume\r
and the source luminance provides its fine painted detail. The circular litter\r
halo is also disabled for Brush. Analytic Render3D keeps softened cast shadows.\r
Explicit texture LOD follows pixel footprint / motif size. Each array layer\r
owns its complete mip chain, avoiding neighbouring motif bleed. Unresolved\r
crowns blend into the same stand/forest mean as Render3D, so distant views do\r
not stamp thousands of unreadable tiny icons. Brush crown visibility grows\r
between 2 and 5 pixels of radius (analytic crowns use 0.9 to 2): painted\r
alpha holes need more pixels than an analytic shape. Until crowns are legible\r
the whole material stays within 6 % of the Render reference (vegetation note). Patch contrast\r
follows the same visibility, avoiding a tiny regular dot pattern at mid range.\r
The map, perspective material\r
and raster export use the same shader and packed artwork.\r
\r
The texture-array and mipmap operations follow the\r
[Khronos WebGL 2.0 specification](https://registry.khronos.org/webgl/specs/2.0.0/).\r
This is an adaptation of ordinary filtered texture sampling to the existing\r
forest material, not a neural texture synthesis method or a billboard mesh.\r
The forest field and analytic distant mean are described in the bundled\r
Render3D vegetation note.\r
\r
## Distant clearing contrast\r
\r
Both Render3D styles keep the original Render colour, macro woods included,\r
as the unresolved reference. The canonical forest is revealed between 32 and\r
2 m per pixel (half at 8 m/px). While partly revealed, stands use a coarser\r
mean-preserving mip, so clearings start as a soft, muted guide. Crown colours\r
are residuals of Render's canopy colour, and the open ground is Render's\r
own colour without canopy. Render's rock-coloured slopes, perennial snow and\r
ground above its treeline carry almost no candidate tree. The Render3D\r
vegetation note describes this guide and its validation.\r
\r
Both Render3D styles also soften the 56 m procedural stand threshold when crowns\r
become unresolved: minimum patch contrast is 0.18 instead of 0.45, and threshold\r
feathering grows to 0.16 in the normalized coverage domain. At resolved crown\r
scales it returns to a narrow 0.015 feather. Applied fields and settlement\r
boundaries retain their independent signed-distance mask. These display\r
changes do not fill the canonical clearings or change their geographical\r
location.\r
\r
Riverbank vegetation is a narrow envelope beside the displayed banks (8–32 m\r
on the arid probe, smoothly varied), not a broad moisture halo; at distance it\r
is a weak, area-filtered tint over the Render reference, and near the ground\r
low shrubs and occasional gallery trees without stand clearings. Gallery\r
density follows the same density control as trees, without widening the\r
banks; 0 % removes both resolved gallery crowns and the distant hint.\r
Unresolved sparse arid cover tapers continuously towards its square, so its outer fringe\r
is finer at distance. Near-view cover is retained. Both styles allow resolved crowns to overhang actual water while\r
rejecting tree centres in it; contour lines are composed last. The distant\r
analytic forest mean never masks the river. Raster exports carry the same\r
resolved crown alpha as an inverse mask on the water-only group.\r
\r
## Limits and validation\r
\r
Short trees near Render's rock or treeline limit stay unresolved longer; Brush\r
shows them as a soft dark tone until their crowns span 2 to 5 pixels.\r
These are flat, near-overhead illustrations sampled on the terrain, not\r
upright 3D trees. Their silhouettes and holes differ from the circular\r
coverage model used to calibrate Render3D's density lookup; local visible\r
coverage can therefore differ, particularly for sparse twiggy shrubs (alpha\r
about 0.4 of the frame). They share\r
the same far mean. Baked artwork detail does not relight like scanned canopy\r
geometry. The tint preserves the palette, not exact per-pixel brightness.\r
\r
Performance must be compared on the same terrain, field, camera and GPU.\r
The implementation retains one forest material pass and the same candidate\r
neighbourhoods, with one canonical centre sample per candidate and fewer shadow\r
probes for Brush. Actual water is prepared before the forest material. This\r
alone is not proof of equal frame time. Cold driver shader\r
compilation and atlas upload are separate from steady-state draw time.\r
\r
Measured on RTX 3090 / Edge ANGLE-D3D11, 1024 by 768, synthetic 40 km terrain,\r
source 256 squared, forest 1024 squared, seed 428019; 1.2 s warmup per view and\r
median of seven \`EXT_disjoint_timer_query_webgl2\` samples:\r
\r
| Climate (annual Celsius / mm) | Brush, 4 px/m | Render3D, 4 px/m |\r
|---|---|---|\r
| Temperate (18 / 1000) | 1.38 ms | 1.96 ms |\r
| Boreal (3 / 650) | 1.40 ms | 1.84 ms |\r
| Mediterranean (16 / 500) | 1.35 ms | 2.04 ms |\r
\r
These are material fixtures, not whole-application performance guarantees.\r
A separate 12 km straight-river desert fixture (23 C / 150 mm, seed 728311)\r
measured Brush at roughly 2.1–4.9 ms versus analytic 2.5–10.4 ms across three\r
views while other validation was running; those absolute timings are load\r
dependent. In both comparisons Brush stayed within the analytic renderer's\r
draw budget. Cold program compilation in fresh browser contexts took about\r
60–93 s and remains a substantial startup limitation.\r
\r
Validation also covered the actual six-pin shared map, retained SVG water,\r
perspective, the offline bundle and both raster styles. Overlapping raster\r
crops have zero RGB or crown-alpha differences; a browser SVG fixture confirms\r
that only water pixels change under the crown mask and contour ink remains\r
above both. Seeded CPU regressions check water-buffer independence,\r
sea/disabled exclusions, the narrow arid bank envelope and the shrub height\r
thresholds. Those earlier GPU timings and visual checks predate the overhead\r
atlas, the shrub families and the bank envelope.\r
`,F=`# Continuous cadastral contacts and four parcel families\r
\r
## Objective and inputs\r
\r
Produce deterministic, inspectable cadastral land inside retained urban blocks,\r
without changing streets, holes or programme reserves. Coordinates, frontage,\r
depth and witness dimensions are metres; areas are square metres. Inputs are\r
the applied layout, cultural/phase recipe, parcel overrides and seed.\r
\r
### Tissue context and occupation (21 October follow-up)\r
\r
Cultural land defaults do not require the same complete architectural compound\r
on every parcel. The existing \`medina/core\` recipe describes souk frontage\r
(4.6–6 m modules, 380–1100 m² core blocks), whereas native \`AF-MAG-B02\` is a\r
complete courtyard with a 29.62 × 30.67 m minimum domain before clearance.\r
Applying that court to every souk shop is an incompatible domain choice, not\r
evidence that the city needs larger gardens. Souk frontage now selects existing\r
\`AF-MAG-B01\` earth houses; explicitly requested courtyard land retains B02.\r
Ksar frontage can select existing B05 towers. The B10 tent is never substituted\r
for permanent urban housing. European dense frontage uses native B02 rows or\r
B05 mixed houses, while rural/inherited and explicit court contexts keep their\r
own sources. Period support, native minima and the 0.6 m domain clearance remain\r
unchanged. Allocation and architectural requests reuse the same contextual rule.\r
\r
Network pressure also modulates the applied phase rather than replacing it:\r
\`p_core = 0.65 + 0.35 p\`, \`p_middle = 0.35 + 0.65 p\`; peripheral and village\r
pressure retain their previous values. These are artistic prototype weights,\r
not measured historical density laws. They prevent the 600 m network scale cap\r
from turning most of a metropolitan core into peripheral morphology. Streets,\r
water boundaries and programme reservations remain fixed. Core/edge visual\r
comparison and actual built capacity must still assess the resulting density.\r
\r
Architectural requests carry a separate occupation *wish*: mean catalogue\r
coverage, building depth and frontage in metres for the applied zone. Native\r
placement may only pursue it within the source recipe's bounds and exact\r
containment/access rules. Coverage is not a promise of accepted or occupied\r
area. Actual discrete levels use the tissue's existing \`arch.storeys\` interval,\r
clamped to the selected native recipe; floor area never invents household IDs.\r
The existing exact geometry and refusals remain authoritative.\r
\r
For a complete settlement with an **automatic population budget**, the gross\r
density is capped by cadastral cadence before growth. Each existing growth\r
epoch has its original equal area share (population is subsequently assigned\r
proportionally to those areas). For each epoch/zone, take mean catalogue\r
frontage times mean plot depth, bounded below by the actual native module and\r
minimum domain. Let \`A\` be their share-weighted mean in m²/household. Then\r
\`density_auto = min(density_catalogue, 4.5 * 10000 * 0.65 / (1.15 * A))\`.\r
The 0.65 residential land share and 1.15 shape/repair margin are explicit\r
prototype planning assumptions. They do not certify household capacity.\r
Only the existing positive numerical density guard remains; there is no\r
universal urban density floor. Manual positive gross density, radius budgets,\r
existing/imported geometry and parcel-only recalculation retain their inputs.\r
The native warning states the assumptions and resulting density.\r
\r
Urban facilities may reserve several existing accessible blocks, using the\r
applied catalogue block module instead of requiring one block proportional to\r
the total metropolitan demand. Existing market places are preferred. Explicit\r
isolated farms and roadside temples instead retain exactly one reserved domain:\r
one domestic household for a farm, one collective intention and no imposed\r
housing/common/market demand for a temple. Its source envelope and site's\r
useful-area intention determine suitability. Surface shortfalls remain deficits;\r
additional temples are not invented to fill them. Rear land remains within the\r
retained property, and this programme step never changes streets.\r
\r
A built facility (warehouse, collective, workshop) reserves only land it can use,\r
since what it leaves stays bare among the houses. A block whose inscribed square\r
is under 30% of its area (a crescent, a strip) holds houses along its street, not\r
a compound. An ordinary facility also refuses a block over twice or under half\r
its land, and falls to a plot of the tissue; only a landmark holds a larger\r
precinct. These are artistic prototype bounds. A fortress never keeps its massing\r
cut by the lot: it stands whole in the squarest precinct of the lot (at most half\r
as long again), keep and full circuit. Open uses (market, common, cemetery) are\r
unaffected: they are empty on purpose and declared by the programme.\r
\r
Open commons use this same pre-subdivision reservation mechanism after markets\r
and constrained built facilities. Several remaining, actually public/collective\r
street-accessible blocks may supply the existing programme's 0.5 m²/person\r
intention (2 m²/person in agricultural/communal contexts). These are prototype\r
programme assumptions, not historical space standards. No architectural witness\r
is required for open land: capacity is its exact retained area, with holes\r
excluded, and becomes realised open capacity only from the returned open-space\r
surfaces. Existing market domains, private or attached gardens, unserved land,\r
wet blocks and unsuitable slopes are excluded. A seeded 50,000-person regression\r
reserves several blocks for the 25,000 m² common intention, preserves an existing\r
market and a private garden, rejects a disconnected reserve, and reconciles the\r
open result without reporting any built capacity. This is a land/admission\r
regression; full native 50,000-person visual validation remains separate.\r
\r
Reproduce with \`node scripts/urban_occupation_native_check.mjs EXE --placements\`\r
from \`web/\` (retained medina streets/blocks), or \`--population 50000\` for the\r
complete native population-budgeted settlement. The script records timing,\r
reason areas, requested/land/built capacities and native recipe IDs separately\r
under ignored \`web/out/urban-occupation/\`. A larger population is not a capped\r
or implied building-count validation. Targeted Rust regressions cover source\r
selection, explicit courts, existing market places and private garden exclusion.\r
\r
First native follow-up measurement, before cadence-budget recalibration:\r
the retained medina reference has 74 blocks, 72 streets and 58,409.55 m² of land.\r
The contextual source correction changes 4 accepted buildings / 1 refusal to\r
148 / 13, including 38 in the core and 36 in the middle zone (previously zero).\r
Footprint coverage rises from 2.17% to 10.60%; core coverage is still only 15.9%,\r
so this is not a claim that dense souk occupation has been reproduced.\r
The first complete 50,000-person case took 3.12 s for quarters, 14.36 s for\r
parcels and 4.64 s for placement requests on the native review machine. It had\r
6,188 parcels but only 5,336 indicative household slots against 11,111 requested.\r
This contradiction motivated the automatic cadence budget above; these figures\r
must not be presented as a successful 50,000-person built-city validation.\r
A one-million-person quarters-only call exceeded the probe's 240 s limit;\r
its private process was stopped, and no metropolitan performance result is\r
claimed. Exact inputs/reports and before/after illustrations are retained in\r
\`web/out/urban-occupation/\`; the native executable must be rebuilt to measure\r
subsequent source changes. The current focused urban Rust suite passes 93 tests.\r
\r
The second native candidate still had 17.97% core footprint coverage. Among its\r
43 core plots, median area/frontage/depth were 138.6 m² / 8.53 m / 13.78 m;\r
32 plots exceeded the B01 source's 12 m maximum body depth. Of 37 accepted core\r
bodies, 33 were the canonical 5 × 7 m plan and four were 9 × 12 m, with no\r
intermediate body. Parcel cadence and native dimension search therefore both\r
need attention; increasing a source beyond its bounds is not a remedy.\r
\r
For unforced \`medina-souk\` core/middle land only, keep the local catalogue depth\r
instead of interpolating it toward peripheral 35–65 m depths, with the native\r
minimum still authoritative. A repaired plot of at least two native minimum\r
domains gets one attempt with the existing oriented-cut operator and native\r
domain module. Retain the attempt only if it produces 2–8 admissible children,\r
each with a real access and exact contained witness, and their union and holes\r
match the parent without overlap. Otherwise retain the parent. Explicit\r
gardens, residuals, reservations and other families are untouched. Child IDs\r
retain the canonical repaired parent and a \`native-domain-repartition\`\r
provenance record. The retained three-block fixture\r
\`parcels/fixtures/medina-repaired-core.json\` verifies increased valid-lot cadence,\r
exact union/containment, access and deterministic replay. A fresh native build\r
is required to judge the resulting whole-core coverage visually.\r
\r
This implementation adapts frontage-constrained partitioning and oriented cuts\r
discussed by [Vanegas et al. (2012)](https://twak.org/project/parcels/).\r
It does **not** implement their complete hybrid straight-skeleton algorithm or\r
interactive identity matching. The existing competing frontage planes are an\r
oriented-distance partition, not a straight skeleton.\r
\r
## Contact contract\r
\r
For each oriented block edge \`a + t(b-a)\`, project onto candidate street\r
segments. Street half-width is interpolated linearly on the segment. Clip the\r
parameter interval to the segment's projection range and to an outward contact\r
band of \`max(0.8 m, 0.3 * halfWidth)\`. The centreline must lie outside the land;\r
contacts farther than 14 m or differing in direction by more than 20 degrees\r
are rejected. All constraints are affine: clip their exact intervals, union\r
over consecutive street segments, then merge redundant collinear boundary\r
pieces. Rank and street index resolve overlapping candidates deterministically.\r
\r
Parcel contacts are intersections of these continuous intervals with **both**\r
parcel and block boundaries. Either boundary may have redundant vertices.\r
Useful length, primary qualified frontage and access derive from this same\r
contact list. Contact length is the union length, never the sum of duplicated\r
street segments. Curved contacts retain their exact individual segments. For admission, a local\r
support joins only endpoints within 1e-5 m, on the same street/rank/access class,\r
and directions within 20 degrees of the candidate tangent. Its projected span\r
supports a straight building set back inside the curved boundary; disjoint fronts\r
and corners do not add. Candidate supports are ranked by useful span before\r
limiting the search to twelve. Every rectangle still passes exact polygon\r
containment, including holes. This corrects two replayed halfling village lots\r
(1005 and 2048 m²) whose street curves were sampled in roughly 5 m pieces.\r
\r
The absolute/proportional bands are tolerances for the existing street ribbons,\r
not statutory setbacks. Clipping retains street endpoints rather than extending\r
their centreline indefinitely. A true bend or a width-profile change can change\r
the cadastre; adding a collinear point with interpolated width cannot.\r
\r
## Four operators\r
\r
- **Frontage series:** retain the existing inward bands and maximum cultural\r
  depth. One recipe midpoint module with ±6% front variation sets the dominant\r
  rhythm; a bounded correlated recurrence\r
  \`r(i+1) = 0.75 r(i) + 0.25 U(0.85, 1.15)\` sets neighbouring widths.\r
  There is no independent lottery for oversized properties. Coverage smoothly\r
  interpolates depth pressure; the previous abrupt 0.68 switch is removed.\r
  A squared closure blend over the final 7 m avoids a second abrupt rear-seam\r
  switch when the opposite boundary is almost reached.\r
- **Compact oriented lots:** recursive exact cuts follow the retained block\r
  frame, trying a bounded set of balanced positions. Components must retain\r
  useful access; impossible rear cuts stay explicit land.\r
- **Courts/enclosures:** when shared access is culturally permitted or explicitly\r
  selected, reserve one connected passage and court as cadastral \`court\` land.\r
  The court must contact an actual street. Its reverse boundary supplies\r
  collective contacts to adjacent lots; all retain the originating street ID.\r
  Clipping must leave one connected component, and its entire minimum-width\r
  access spine must fit inside retained land including holes. No street is silently added.\r
  Small domains or rejected corridors retain the existing enclosure subdivision.\r
- **Inherited land:** cut wider ancestral frontage domains, retain domains\r
  according to local occupation pressure, subdivide the others and occasionally consolidate an adjacent pair.\r
  Operations preserve ancestral structural boundaries and record parent IDs;\r
  they do not perturb every vertex. This is a stylized deterministic history,\r
  inspired by the continuity/change documented by\r
  [Scrase (1989)](https://www.sciencedirect.com/science/article/abs/pii/0305748889900017),\r
  not a reconstruction of Wells or a universal historical law.\r
\r
The cooperative access objective is related to\r
[Chen, Song and Ortner (2024)](https://sutd-cgl.github.io/supp/Publication/projects/2024-EG-UrbanModeling/index.html).\r
Their hierarchical street co-generation/global optimization is not implemented:\r
the parcel stage keeps the retained network immutable.\r
\r
## Smooth urban/rural pressure\r
\r
One [Dijkstra shortest-path pass (1959)](https://doi.org/10.1007/BF01386390)\r
on the retained pedestrian street graph measures access\r
from the layout's actual nucleus and subcentres. Sources are projected onto\r
segments; their direct along-street distance is retained so inserting a\r
collinear street vertex cannot shorten the measured journey. Existing native\r
junction vertices define connectivity; the parcel stage does not invent\r
crossings or bridge gaps. Major/minor path length has unit weight, narrow\r
rank-3+ paths weight 1.15. With \`R = clamp(sqrt(blockArea / pi), 60 m, 600 m)\`,\r
pressure is \`0.12 + 0.88 exp(-networkDistance / R)\` for reachable land and zero\r
otherwise. The programme stage attenuates it by \`1 / (1 + 3 * slope)\` and makes\r
wet land zero. This is an explicit artistic accessibility model, not calibrated\r
pedestrian traffic or a historical population model.\r
\r
Pressure interpolates frontage scale from 1.35 at the edge to 0.88 at a centre,\r
depth from 1.0 to 0.9, house-area target from 1.25 to 0.95 and coverage from\r
0.62 to 1.03. Cultural building-envelope minima bound dimensions before cuts.\r
Planned grids apply only 22% of these variations, preserving their regular\r
cadence; walls, river boundaries and reserved land remain exact constraints.\r
For unplanned urban zones, core/edge recipe ranges are interpolated by pressure\r
before these scales, so merely changing a core/middle/edge label does not create\r
a cadastral step. Village recipes and explicitly planned zones retain their\r
separate cultural scale.\r
Lower pressure leaves larger properties and more rear garden; inherited land\r
has a deterministic division probability \`0.2 + 0.75 * pressure\`, retaining\r
more ancestral domains at the edge. The same pressure is exported to allocation\r
and inspection; this calculation never adds a street during parcel replay.\r
\r
## Admission, repair and identity\r
\r
The culture mapping supplies minimum frontage, area and depth, and shared-access\r
rights. There is no universal building rectangle. A proposed \`plot\` must contain\r
a rectangle of that profile's frontage by depth, placed from an allowed contact.\r
Public frontage uses the cultural frontage module; private/collective entry\r
uses a separate \`minAccessWidth\` derived from the recipe's gate dimensions.\r
A gate is not the building's width: behind an adequate gate, an additional bounded\r
interior search checks the complete cultural body rectangle. Public contacts\r
retain frontage alignment. The search tries at most 12 contacts, five longitudinal\r
positions and four setbacks, plus 25 interior stations for private/collective gates. Polygon difference, including holes, must be below\r
\`max(1e-5 m², witnessArea * 1e-8)\`. The accepted witness is exported as\r
\`envelope\`. This is a minimal insertion witness; the architecture stage still\r
checks its actual recipe, terrain, circulation and neighbour constraints.\r
\r
At most two repair passes try the eight strongest adjacent plot boundaries.\r
Only a connected union containing a valid witness is accepted; depth limits\r
remain in force outside enclosure families. Reserves, intentional gardens and\r
shared courts cannot be consumed. Existing boolean holes stay holes.\r
\r
Every parcel carries a stable geometry ID, \`parentIds\` (legacy \`parent_ids\`\r
accepted by the boundary), operation provenance, family and result reason.\r
IDs ignore ring start, winding and redundant collinear vertices; only ID hashing\r
rounds coordinates to 0.1 mm. Geometry is not rounded. These IDs persist for\r
equivalent segmentation and reordered blocks. Layout-key and canonical block\r
geometry namespace parcel IDs and RNG; the array index remains a lookup only.\r
Editing a block's geometry changes its identity and descendants deliberately.\r
Historical ancestors may no longer be emitted as active parcels.\r
\r
### Lot shape (solidity floor)\r
\r
Solidity is lot area over convex-hull area. The floor is catalogue data\r
(\`lotSolidity\`): by culture, then by tissue (court and compound lots are meant to\r
be irregular), then 0.8. These are artistic prototype values, not measured laws.\r
\r
- **Runs.** For block cuts, one street is one frontage across its ribbon's\r
  corner jogs: a gap under 1.5 m within 20 degrees and specks under 5 cm do not\r
  end a run. A run broken every 12 m drew its own depth and lateral bound, so rear\r
  lines stepped and the land between the steps wrapped around the lots behind.\r
  House frames still read a lot's straight sides (\`runs\`). Depth counts from the\r
  street's mean line, so an oblique run does not deepen all its lots to its\r
  farthest point. Merchant lots scale with pressure squared: on whole runs a\r
  village street would otherwise draw them, and they were never meant for it.\r
- **Constrained ground.** \`bisect\` (the compact and court operator) judges every\r
  child before drawing it; a frontage cut used to be judged only afterwards, by\r
  \`qualify\`, and repaired by merges. \`strips\` now judges each lot as it is cut,\r
  with the same witness (\`_witness\`, the lenient admission tier): a cut leaving an\r
  unsound lot gives way to one square to the street or parallel to the previous\r
  cut, no lot falls under the frontage its house needs, and two rows back to back\r
  each keep a house's depth (shallower ground is one row of through lots). A\r
  stretch still unsound (area, width, corner, solidity, street, witness, or 1.5x\r
  the area drawn) is cut again by \`bisect\`, kept only with as many lots, fewer\r
  unsound.\r
- **Territories.** A run does not claim a long thin arm it reaches only through\r
  its own end; the arm stays available for the next run or as rear land.\r
- **Merges.** Sliver merges, repairs, absorption, shares, redraws, tip and wedge\r
  transfers refuse a union under the floor that is clearly less solid than its\r
  parts. An admitted lot takes the next neighbour; two leftovers may still pool,\r
  since the union can admit a house, so no built lot is lost.\r
- **Final pass (\`tidy::cut_arms\`).** What remains under the floor is cut at a\r
  neck or along the prolongation of one of its sides, anywhere on the opposite\r
  side, off the witness; the part kept must still answer the lot's tier (surface\r
  and one continuous entry), or the lot stays whole. The arm is sliced along the\r
  prolongation of the neighbours' party walls; each slice joins the neighbour it\r
  faces if that lot stays solid and within its depth bound, else it becomes an\r
  attached garden. A garden's arm stays rear land: it is sliced, or joins another\r
  garden, never a built lot. Wider arms are real L lots and stay. Organic tissue\r
  and camps are exempt, in the cut as in the plan's score. Every outline change\r
  rebuilds front, rank, street, access and contacts with \`qualify\`'s own rule. The\r
  search is bounded per ring and per block; past the budget lots stay as they are.\r
\r
Reasons distinguish intentional gardens, retained back land, rear land attached\r
to an accessible property's ID, unserved blocks and failed envelopes. An\r
attachment is ownership metadata, not a fabricated street facade. A failed\r
building candidate remains \`residual\` with a reason, never a silent garden.\r
\r
## Replay and validation\r
\r
Run from \`rust/\`:\r
\r
\`\`\`sh\r
cargo test -p magna-urbis-core urban::parcels --lib\r
\`\`\`\r
\r
The versioned 100 × 40 m fixture uses seed \`segmentation-regression\`, an\r
8–12 m frontage range, 20–30 m depth, 130–400 m² house-area range and 0.4–0.6\r
coverage. It compares no extra vertex, a street-only vertex, a block-only vertex\r
and both. The frontage, compact, shared-court and inherited operators compare\r
active parcel IDs, parentage, uses/reasons, access and frontage length. Matched\r
shapes must have symmetric difference below \`max(0.01 m², area * 1e-6)\`.\r
Other targeted cases cover rank ties, holes, deep concave territories, connected\r
collective courts, intentional gardens and explained refusals.\r
\r
Native spot checks on 2026-10-21, seed \`urban-refonte-v1\`, release build:\r
\r
| Reference | Population | Active parcels | Quarter stage | Parcel stage | Replay |\r
| --- | ---: | ---: | ---: | ---: | --- |\r
| Linear village / curved road | 200 | 34 | 58.8 ms | 10.2 ms | identical |\r
| Rectangle town / flat | 2,500 | 714 | 84.8 ms | 236.1 ms | identical |\r
\r
These are single native observations, not medians, p95 or WASM results; other\r
concurrent build/browser work was running. Both have no parcel warnings. The\r
rectangle has 0.00596 m² coverage discrepancy and 0.00190 m² overlap over about\r
325,308 m² of cadastral land. Regenerate the reports and complete geometry with:\r
\r
\`\`\`sh\r
cargo run --release -p magna-urbis-core --example urban_refonte -- --case rectangle --population 2500 --repeat --out out/urban-cadastre-final-city.json --geometry out/urban-cadastre-final-city-geometry.json\r
cargo run --release -p magna-urbis-core --example urban_refonte -- --case linear --population 200 --repeat --out out/urban-cadastre-final-village.json --geometry out/urban-cadastre-final-village-geometry.json\r
\`\`\`\r
\r
## Scale and limitations\r
\r
All operations execute on cadastral geometry, independently of camera, style\r
and display LOD. Searches and repairs are bounded, but adjacency remains local\r
linear scanning; very large blocks need profiling before adding an index.\r
There is no measured WASM timing guarantee in this note. Geometric admission\r
does not certify economic capacity, historic authenticity, circulation through\r
a detailed house or terrain compatibility. Arbitrarily curved boundaries can\r
fail the straight witness even when another architectural plan could fit; the\r
refusal is deliberately explicit and preserves the exact land.\r
\r
\r
The versioned UI references use \`urban-refonte-v1\`: village population 200,\r
\`halfling/village\`, radius 120 m, three quarters, hill 8%; town population 2500,\r
\`bastide/core\`, radius 330 m, six rectangular quarters. Cultural phase recipes\r
(core/village/etc.) retain the mapped land family. Explicit parcel operators,\r
presets and \`plotOp\` parameter overrides keep priority. Before the curved-support\r
and phase-family fixes, the browser exports held respectively 6 buildings / 0\r
refusals and 236 buildings / 16 refusals; their capacity deficits were explicit.\r
These are regression observations, not claims of adequate population capacity.\r
\r
The applied programme period selects the native admission profile before any\r
cuts. A known culture without a recipe for that period keeps the entire block\r
as \`residual / unsupported-period-profile\`; it never receives the neutral\r
fixture profile. Reserved land remains reserved independently of this decision.\r
`,N=`# Contextual urban programme and bounded allocation\r
\r
Implemented 21 October 2026. This is an artistic procedural prototype, not a historical economic simulation or a demographic reconstruction.\r
\r
## Objective and inputs\r
\r
Keep functional demand, land capacity and accepted building capacity separate. Inputs are the applied population, explicit role, known resources, culture by phase/quarter, period, architectural compatibility mode and lore. Coordinates and frontage are metres; areas are square metres. Unknown resources remain unknown. Surface water alone never establishes navigability: warehouse demand requires an explicit port role or navigable access; admissible waterfront land additionally requires physical water proximity and an explicit navigability declaration.\r
\r
Explicit cultural functional profiles (\`town\`, \`communal\`, \`institutional\`) also affect common/exchange/institutional demand; communal profiles do not automatically acquire a civic market, while an explicit trade role can request one. These are declared artistic intentions, not universal historical rules.\r
\r
The programme context accepts roles \`auto\`, \`agricultural\`, \`crossroads\`, \`artisan\`, \`riverine\`, \`port\`, \`capital\`; known resources such as \`grain\`, \`timber\`, \`stone\`, \`ore\`, \`clay\`, \`fish\`; and lore such as \`temple\`, \`palace\`, \`necropolis\`, \`magic\`. Resource names without a current effect remain retained inputs rather than acquiring invented economic properties. The period accepts \`A\`, \`M\` or \`any\` (an empty value means \`any\`). It selects a supported native recipe before cuts and is retained by houses admission; unavailable pack/era pairs remain explicit residual land and deficits.\r
\r
## Demand and reservations\r
\r
An explicit prototype assumption uses 4.5 people per domestic unit. Domestic and mixed demands share that total; their split responds to role. Commons are open land, with larger requests for agricultural places. Crossroads ask for larger markets. Artisan role or known timber/stone/ore/clay raises workshop demand. Capital role or declared institutional lore requests collective land. Each request records its unit, target area/frontage, provenance, prerequisites and reasons for failure.\r
\r
Before cadastral subdivision, the algorithm chooses whole existing accessible blocks for demanding market, collective and warehouse functions, plus workshops tied to a known resource. Artisan activity without a declared resource remains a diffuse allocation. It preserves the block polygon, its holes and all streets. A reservation candidate must have the same continuous street-edge contacts as cadastral qualification, sufficiently flat dry land, and an area between 0.35 and 4 times its target. Ranking combines logarithmic area mismatch and distance to the centre. Infeasible reservations remain deficits. A parcel-only recalculation never silently changes the street network.\r
\r
Whole-block reservations are deliberately conservative. This prototype does not carve a new quay, simulate shipping, or create a large institution by cutting through existing streets. The coarse block terrain test is an early filter; architectural placement performs the final geometric and terrain admission.\r
\r
## Allocation and reconciliation\r
\r
A spatial grid generates candidate neighbouring parcels, followed by positive collinear shared-edge overlap in metres; centroids alone do not create adjacency. Allocation ranks demands by scarcity of admissible parcels, then tries candidates using true neighbour coherence, frontage, centrality and excess capacity. It performs two passes. The second pass can reclaim excess domestic or mixed capacity only if the displaced demand remains covered. This is a local greedy heuristic designed here, not an implementation of a global optimisation paper. It never adds alleys, changes parcel boundaries or claims globally optimal allocation.\r
\r
Ordinary built functions require an authorised access and a contained metric envelope, including exact polygon-difference checks against holes wholly inside the witness. A public frontage follows the cultural module; a private or collective gate instead follows its separate access width, derived from the selected recipe's enclosure gate dimensions with the houses solver's 0.8 m admission floor. A body may stand inside its domain behind a narrower gate; its geometry is never shrunk to that gate width. Cultural profiles distinguish frontage, compact, courtyard, compound and inherited land patterns. The cadastral witness envelope is retained when available and forwarded as an optional native placement hint. It is advisory: final physical geometry, access connection and containment still require validation. The houses engine remains the authority for an actual recipe and returns explicit placement refusals. Market and common allocations stay open spaces.\r
\r
Domestic land capacity is one domestic unit per eligible parcel, matching the current native one-building placement path. Large parcels do not silently imply several households. Other enclosed uses estimate \`parcelArea x 0.55\`, in square metres; open uses keep land area. These assumptions estimate land suitability only. \`parcelCapacity\`, \`builtCapacity\` and \`requested\` are distinct fields. Accepted open surfaces have their own \`openCapacity\`, never built housing. The true outstanding demand is \`max(0, requested - builtCapacity - openCapacity)\`; land shortfall is separately \`max(0, requested - parcelCapacity)\`. A retained scene must update the built budget from accepted buildings; refusals do not consume housing demand.\r
\r
## Culture and architectural boundary\r
\r
Every UI culture has an explicit entry below. Sharing a geographical catalogue pack is declared as \`shared-pack\`; an invented or broad artistic culture has \`declared-borrowing\`. Strict mode refuses declared borrowing. Inspired and fantasy modes carry that declaration to architectural placement. No name similarity selects a pack. These are declared routes through the current geometric catalogue, not evidence that every recipe is usable in every parcel or period.\r
\r
Land family controls subdivision. Architecture family independently selects a native building layout: Sahel shared compound land contains individual houses, and stilt land contains native supported platforms.\r
\r
| Urban culture | Land family | Architecture family | Functional profile | Houses pack | Declared borrowing |\r
| --- | --- | --- | --- | --- | --- |\r
| european-organic | frontage | frontage | town | EUR-MED | no; shared pack |\r
| bastide | compact | compact | town | EUR-MED | no; shared pack |\r
| medina | courtyard | courtyard | town | AF-MAG | no; shared pack |\r
| chinese | courtyard | courtyard | town | AS-CHI | no; shared pack |\r
| japanese-jokamachi | compact | compact | town | AS-JAP | no; shared pack |\r
| indian-temple | courtyard | courtyard | institutional | AS-IND | no; shared pack |\r
| roman-core | courtyard | courtyard | town | MED-ANT | no; shared pack |\r
| elven | inherited | inherited | communal | EUR-NOR | yes |\r
| dwarven | compact | compact | town | EUR-EAST | yes |\r
| necropolis | compound | compound | institutional | AF-NILE | yes |\r
| russian-kremlin | compound | compound | town | EUR-EAST | no; shared pack |\r
| aztec | courtyard | courtyard | town | AM-MESO | no; shared pack |\r
| inca | compound | compound | town | AM-AND | no; shared pack |\r
| byzantine-greek | courtyard | courtyard | town | EUR-EAST | no; shared pack |\r
| venetian-lagoon | frontage | frontage | town | EUR-MED | no; shared pack |\r
| persian | courtyard | courtyard | town | AS-MIDE | no; shared pack |\r
| ottoman | courtyard | courtyard | town | AS-MIDE | no; shared pack |\r
| sahel | compound | common | town | AF-SAHEL | no; shared pack |\r
| hanseatic | frontage | frontage | town | EUR-MED | no; shared pack |\r
| korean | courtyard | courtyard | town | AS-KOR | no; shared pack |\r
| wizard-city | compound | compound | institutional | EUR-MED | yes |\r
| gnomish | compact | compact | town | EUR-MED | yes |\r
| stilt-town | compound | platform | town | AS-ISL | yes |\r
| barbarian | inherited | inherited | communal | ATL-CEL | yes |\r
| barbarian-celtic | compound | compound | communal | ATL-CEL | no; shared pack |\r
| barbarian-norse | inherited | inherited | communal | EUR-NOR | no; shared pack |\r
| norse-ringfort | compound | compound | communal | EUR-NOR | no; shared pack |\r
| maya | compound | compound | town | AM-MESO | no; shared pack |\r
| khmer | compound | compound | town | AS-SEA | no; shared pack |\r
| celtic-oppidum | inherited | inherited | communal | ATL-CEL | no; shared pack |\r
| orcish | compound | compound | communal | ATL-CEL | yes |\r
| halfling | inherited | inherited | communal | EUR-MED | yes |\r
| kraal | compound | compound | communal | AF-SOUTH | no; shared pack |\r
| native-iroquoian | compound | compound | communal | AM-WOODS | no; shared pack |\r
| native-pueblo | compact | compact | town | AM-PUEB | no; shared pack |\r
| native-plains | inherited | inherited | communal | AM-WOODS | no; shared pack |\r
| nomad-camp | compound | compound | communal | AS-STEP | yes |\r
| swahili-stone-town | courtyard | courtyard | town | AF-EAST | no; shared pack |\r
| drow-enclave | courtyard | courtyard | town | AS-MIDE | yes |\r
| duergar-hold | compact | compact | town | EUR-EAST | yes |\r
| myconid-colony | compound | compound | communal | AM-TROP | yes |\r
| egyptian-planned | compact | compact | town | AF-NILE | no; shared pack |\r
| nubian-fortified | compound | compound | town | AF-NILE | no; shared pack |\r
| mesopotamian | courtyard | courtyard | town | AS-MIDE | no; shared pack |\r
| levantine-tell | courtyard | courtyard | town | AS-MIDE | no; shared pack |\r
| oasis-caravan | courtyard | courtyard | town | AS-STEP | no; shared pack |\r
| ksar-oasis | courtyard | courtyard | town | AF-MAG | no; shared pack |\r
| yoruba | compound | compound | town | AF-WEST | no; shared pack |\r
| himalayan-terraces | compact | compact | town | AS-HIM | no; shared pack |\r
| newar | courtyard | courtyard | town | AS-HIM | no; shared pack |\r
| indus-planned | compact | compact | town | AS-IND | no; shared pack |\r
| javanese-courts | compound | compound | institutional | AS-ISL | no; shared pack |\r
| mississippian | compound | compound | town | AM-MISS | no; shared pack |\r
\r
The core produces neutral placement intents with cadastral/buildable polygons and holes, actual street contacts, cultural pack/mode/period, stable IDs and sampled physical ground altitude/gradient. They are passed to houses in a coarse call. Terrain and building metres are independent of camera, style and vertical exaggeration. Actual neighbouring building geometry is not invented before buildings exist; the first batch has no occupied-neighbour footprints.\r
\r
## Rural continuity\r
\r
The existing TypeScript countryside generator remains in use. Its adapter preserves applied site archetype/offers, culture and known programme resources/profile metadata. Rural cover currently uses site geography and culture, not an invented resource economy. Explicitly agricultural profiles can generate the existing TypeScript farmsteads along real rural access; their lots remain outside the retained urban footprint. Other profiles retain cover without adding those farm buildings. Open fringe reserves may receive rural cover; programme reservations remain protected. Modern \`structure.allocated\` and legacy quarter footprints both observe this distinction.\r
\r
## Determinism, scale and limitations\r
\r
Allocation uses no random global state. Ranking tie breaks use stable parcel IDs and demand IDs; graph candidates use deterministic ordered sets. Geometry is full-resolution, independent of view LOD. The spatial grid avoids a global all-pairs neighbour scan but very large overlapping bounding boxes can still increase candidate work. No performance budget is claimed before a measured browser replay.\r
\r
Cultural admission dimensions in the urban core come from a versioned table generated by the houses engine from resolved minimal native plans, with the placement path's 0.3 m clearance on both sides. The physical envelope bounds bodies, courts, circulation, enclosures, supports and roofs. A recipe whose minimal skeleton or access is refused is excluded from urban selection. The core includes this small table rather than the architectural catalogue or house-generation code. The table also carries source eras and floor ranges. Era A/M/any filters the supported native sources before reservation and cadastral cuts; a missing route leaves an explicit residual and deficit. Selection prefers native sources whose minimum is at most two levels. Native placement requests choose one level for communal/village housing and workshops/warehouses, two for dense town housing and collective functions, clamped within the actual recipe range. Explicit UI floor choices remain native recipe overrides and undergo its admission. The selected recipe ID is pinned in placement requests, so the same resolved source envelope guides subdivision and building generation. The table records its recipe-source SHA-256 and deterministic construction seed; the native houses drift regression regenerates and compares the table. It describes minimal default bundles, not every possible random variant or imposed floor/typology override, which still undergo final admission. These catalogue ranges remain prototype descriptions, not historical measurements. The separate houses admissibility API exposes every recipe range. Final houses placement can refuse a theoretically allocated parcel, leaving a real built-capacity deficit. This delivery does not establish universal historical density, production chains, transport capacity or household occupancy.\r
\r
## Reproduction and validation\r
\r
From \`rust/\`: \`cargo test -p magna-urbis-core --lib urban::programme\`, and \`cargo test -p magna-urbis-core --lib urban::culture\`.\r
\r
The compact \`programme-case\` fixture is flat, with three 20 x 30 m blocks on a 10 m street at y=105 m, centre (150,130), population 600 and culture \`european-organic\`. Roles agricultural/crossroads/riverine/artisan produce distinct requests; the artisan case knows \`ore\`; a port with no explicit navigability retains a warehouse deficit. Tests also check reservation-before-cuts, unchanged parcel geometry, two-pass replay, strict borrowing refusal, real boundary adjacency, short-street segmentation, interior holes, inaccessible slivers, stale cultural witnesses, narrow private gates and separate real built/open capacity. Duplicate or contradictory outcomes and open surfaces outside their parcel are refused. These are executable method examples, not historical calibration.\r
\r
Native API replay from \`web/\`: \`node scripts/urban_native_api_check.mjs path/to/magna-urbis-local.exe\`. The script starts its own process on a free port, verifies retained-raster quarters/parcels/programme/buildingSites/placement/builtCapacity/enrich and contextual era/mode/lore behaviour, then stops only that process. Reports go to ignored \`out/urban-native/\`.\r
\r
Primary implementation sources: [programme and allocation](../../rust/crates/core/src/urban/programme.rs), [explicit culture map](../../rust/crates/core/src/urban/culture.rs), [placement intents](../../rust/crates/core/src/urban/building_sites.rs), [resolved admission table](../../rust/crates/houses/data/urban-admission.json), [architectural catalogue](../../rust/crates/houses/data/recipes.json), and [houses placement](../../rust/crates/houses/src/placement.rs). The method is an original bounded adaptation of existing project geometry and catalogue data; it does not claim to reproduce a published land-use model.\r
\r
## Applied snapshot transfer\r
\r
Urban crops and returns translate world-space cadastral contacts, reservations, building footprints, roof footprints, levels, foundations, meshes, structural features and cameras. They preserve physical z, vectors, normals, materials and opaque local \`resolved\` architecture. A portable Urban snapshot removes a procedural CASE selector so replay opens the applied payload. Ordinary procedural URLs retain their CASE. The return replaces only the selected city, retaining other cities' parcels and buildings even when the returned city has quarters only. An isolated fixture cannot overwrite an applied city. URLs and option synchronisation carry settings and seeds; \`.decor\` and portable Urban or Settlements recipes retain the applied scene. Settlements capture takes the current applied sites, routes and urban snapshot, including the camera, rather than an earlier terrain import. When such a city exists, its exact raster and scene are embedded even if the terrain has a procedural regeneration recipe. A Settlements state without an applied city keeps the existing procedural replay. Tests: \`npx vitest run --project fast tests/urban.snapshot.test.ts tests/urban.landuse.test.ts\` from \`web/\`.\r
`,j=`# Recipe architecture in an external cadastral domain\r
\r
## Objective and inputs\r
\r
The urban workshop supplies existing cadastral land and a separate buildable\r
surface, both in metres with explicit polygon holes. Reserves remain unbuilt.\r
An optional roof-rights surface is distinct from the wall/upper-floor domain;\r
otherwise roofs remain within cadastral land. Authorized frontage segments,\r
neighbors, party boundaries, a declared cultural pack, a functional programme\r
and a UTF-8 seed complete the request. Ground is an explicit physical raster\r
patch when supplied, with row-major samples and bilinear interpolation. Its\r
origin is the centre of the first sample. A compatibility fallback is the plane\r
\`z(x,y) = z0 + gx (x-x0) + gy (y-y0)\`, separate from optional water elevation.\r
The terrain adapter owns the raster provenance and fallback approximation.\r
\r
## Implemented algorithm\r
\r
The existing Rust house engine resolves a catalogue recipe, its variant,\r
parameters and its existing architectural \`LayoutPlan\`. This retained plan is\r
shared by the volume path and detailed enrichment. The volume path constructs\r
native structural body/level records and calls the existing native roof builder;\r
it skips room subdivision, detailed wall/opening booleans and ornament. Native\r
supports and an access skeleton are produced by shared native methods. Structural\r
walk domains are passed to the existing access builder without subdividing rooms;\r
its exterior portal certificate is retained and imposed on compatible detailed\r
enrichment. It is not a second box generator. Native roof vertices/faces are\r
retained so renderers need not reproduce architectural roof algorithms.\r
The volumetric mesh retains the exact native facets but stores only referenced\r
vertices and face indices, normals, kind, material and roof group, together with\r
native roof edges/groups and per-level materials. Repeated per-face IDs are\r
owned by the containing volume and resolved recipe, avoiding a detailed-house\r
metadata copy on every dome facet. This is lossless mesh compaction, not LOD or\r
geometric simplification.\r
\r
Walkable RF-FLAT/RF-STEP roofs consume the same exposed structural RoofSlab\r
constructor as the detailed native body path. The roof builder clips to that\r
physical slab, so the lightweight path does not invent overhangs that disappear\r
during enrichment. Roof-surface identity remains strict; no larger tolerance\r
substitutes for a shared construction rule.\r
\r
Up to three recipes of the requested pack are considered. Automatic urban sites\r
use two seeded residential choices from the contextual land family, followed by\r
the original cadastral admission recipe if different. Exact Houses models keep\r
their own recipe and draw. An automatic drawn/occupation\r
plan is tried first, followed by one native intermediate width/depth target\r
halfway between that clamped target and the same variant's source minima, then\r
an explicit source-minimum fallback. The intermediate plan uses the same native\r
recipe draw and layout rules; it never scales completed footprint geometry. The fallback uses the same canonical layout\r
seed as the native admission table; source minima alone do not fix seed-dependent\r
layout spacings. The source-minimum fallback selects the default bundle unless\r
a variant is explicitly supplied; the earlier attempts retain normal variation. Each accepted plan\r
is then immutable. For each plan, up to four authorized contacts are considered.\r
Three positions and three setbacks are bounded by 36 transforms per plan and a\r
maximum of 108 transforms per recipe, at most 324 per parcel. A retained plan\r
is transformed rigidly for each candidate; no geometry is clipped to conceal a\r
failed fit. Width/depth draws are deterministically fitted within the selected\r
recipe/variant's declared ranges to the frontage and oriented site span before\r
the layout is built. The explicit inspired/fantasy lot-fitting control allows\r
simple native plans up to twice the source maximum dimensions. Declared minima\r
are never reduced. An exact Houses model bypasses automatic recipe alternatives\r
and lot fitting.\r
Optional occupation wishes provide coverage, frontage and depth. The target\r
area is coverage times buildable area; frontage/depth supplies its preferred\r
aspect. The resulting width/depth are clamped to the selected dimension policy\r
and available site span, before\r
the single retained layout is built. They are objectives, not permission to\r
change a native plan's internal court/corridor proportions or exceed a source\r
maximum. The minimum fallback remains available when the larger plan fails.\r
For example, the native strip plan reserves a 1.25 m side passage and a quarter\r
of its depth as rear open land; a 6 × 18 m declared envelope builds only\r
4.75 × 13.5 m. A deep parcel cannot be filled by enlarging that recipe beyond\r
its source range.\r
Before the four-contact bound, legal contacts are ranked by useful actual portal\r
width and the entry position that centres the native body, accounting for the\r
actual portal's offset. A curved frontage split into many short\r
segments therefore retains central entrance candidates; no artificial chord\r
replaces the authorized segments.\r
An optional exact native cadastral witness also supplies four orientations,\r
centred on the full physical plan, connected to nearby real authorized segments.\r
This is a search hint: stale witnesses, holes, reserves and neighbors retain all\r
their normal checks. A connector cannot cross its own body away from the native\r
portal. Where the recipe declares party walls, bounded candidates aligned\r
with supplied side boundaries precede centred and witness candidates. Exact\r
containment and roof rights still decide whether they are legal; no shared-wall\r
fusion is claimed. The source-minimum fallback is recorded in the retained plan diagnostics.\r
\r
Whole upper-level domains must fit the buildable surface minus reserves. Courts\r
must remain in cadastral land. Native projected roofs must fit their separate\r
rights surface. A straight entrance connection must remain in cadastral land\r
and avoid reserves and previously accepted bodies. Authored circulation is\r
checked as well as the external connection. Neighbor intersections are\r
rejected. A deterministic 64 m broad-phase grid indexes accepted local surfaces,\r
including structures, courts and circulation. Each request unions only entries\r
whose bounding boxes meet its cadastral envelope; all final intersection tests\r
remain exact polygon operations with holes. Very large envelopes use a bounded\r
index overflow list rather than allocating arbitrarily many grid cells. There\r
is no population or parcel-count rejection in this placement function; transport\r
and presentation budgets belong to their callers. The small area tolerance is \`max(0.0001 m², 1e-8 × tested area)\`.\r
\r
A horizontal foundation uses the maximum physical ground under the bodies\r
and their authored structural surfaces, including enclosures, supports and\r
circulation structures. The terrain slope and foundation-step tests inspect\r
this complete bearing domain. Each structural surface has an explicit plinth\r
from the checked minimum minus 0.15 m to that common ground plane; elevated\r
galleries are not filled up to their upper floor. This conservative solver\r
refuses an enclosure whose terrain range exceeds the declared foundation limit\r
rather than floating it above the valley or intersecting an uphill slope.\r
For raster terrain, the complete footprint is intersected with each covered grid\r
cell. Bilinear extrema occur on the clipped boundary; along each boundary segment\r
the interpolant is quadratic, so its endpoints and any internal critical point\r
are evaluated. This also finds interior peaks absent from the footprint corners.\r
Slope is evaluated from the bilinear gradient at clipped polygon vertices.\r
A continuous\r
plinth extends from the minimum sample minus 0.15 m to that foundation. Slopes\r
over 12 degrees or a foundation height difference over the request's explicit\r
limit are refused. Water is never substituted for ground; unsupported submerged\r
foundations are refused. These limits describe this implementation, not\r
historical construction rules.\r
\r
## Programme, culture and enrichment\r
\r
Domestic and mixed programmes use the pack's own admitted domestic recipes.\r
An optional \`settings.house_config\` reuses a real Houses configuration for\r
domestic/mixed uses. A cultural model requires the same architectural pack;\r
a contradictory explicit storey control produces a refusal. Other functions keep\r
their programme configuration and report that the template was outside its\r
scope. Placement owns parcel identity, count, seed and rigid transform. The\r
existing autonomous resolver runs exactly once for an explicit model: parameters,\r
variant and plan are retained without occupation fitting, intermediate targets,\r
source-minimum fallback or an implicit default-bundle/recipe pin. A model which\r
does not fit is refused. This reuses configuration, not a copied detailed unit.\r
A free native workshop preset uses the existing \`house_config.workshop\`\r
discriminant and is accepted only when BOTH source configuration and urban site\r
explicitly select Fantasy. Its native \`atelier\` pack, preset ID, dimensions,\r
materials and supports pass unchanged through the same resolver; site culture\r
remains site context rather than a claim of cultural provenance. No atlas recipe\r
or cultural mapping is fabricated. The same exact volume/physical/access and\r
enrichment checks apply; a valid standalone model can still be refused by a\r
particular parcel or unsupported detailed enrichment.\r
Workshop, warehouse and collective requests are explicitly labelled simplified\r
non-domestic programme volumes adapted before layout construction: open-span\r
single-storey workshops, taller single-storey warehouses, and collective halls\r
using the source's declared level capacity. Domestic annex programmes are\r
removed; materials, roof system and supports retain the cultural recipe.\r
Strict mode preserves source storey heights and refuses an undeclared compound\r
reorganization. These are simplified functional envelopes and contribute no\r
domestic units. They do not claim a detailed interior recipe.\r
Open-space requests remain empty. Declared borrowing is rejected in\r
strict historical mode. Cultural correspondences are provided by urban programme\r
data, never inferred from a similar name in this module.\r
\r
The retained resolved plan is carried with the placed building. Enrichment\r
constructs detail without rerolling recipe, variant, parameters or layout and\r
checks body/level and native physical roof-surface identity. Vertical gable infill\r
may be subdivided or cut by the detailed native openings, as facade walls are;\r
the structural roof pans retain identical vertices. An incompatible version, altered structural plan,\r
unsupported non-domestic interior, or incompatible entrance produces an explicit\r
refusal while preserving the city placement. The autonomous house API remains\r
available independently.\r
\r
Before enrichment, the stored city roof meshes are also compared to the\r
lightweight native reconstruction in world coordinates, including physical\r
ground elevation, rigid transform, face kind, material and vertices. The same\r
micrometre representation used by the existing native identity check removes\r
only JSON roundtrip noise. An older imported overhang or edited stored vertex is\r
refused even when its opaque resolved plan is unchanged.\r
\r
## Determinism, scale and limitations\r
\r
IDs and seed define architecture; request order defines deterministic collision\r
priority. Style, camera and LOD are presentation inputs and do not enter this\r
algorithm. Coordinates, elevations and heights remain physical metres. Detailed\r
enrichment is on demand; city volumes include native roofs but no room mesh.\r
\r
A public connector and a body entrance are distinct native access interfaces.\r
For a perimeter enclosure, the connector terminates at the declared gate actually\r
cut by the existing enclosure/access operators. The gate must join the native\r
exterior walk component from which the retained body portal is reachable; no\r
interior paving or new wall opening is synthesized. Placement additionally tests\r
the connector against native wall sections at walking elevation. A blocked gate\r
or absent native connection produces an explicit refusal. The body portal is\r
retained separately so on-demand interior enrichment preserves its original cut.\r
\r
\r
The profile endpoint exposes recipe parameter ranges and native minimum-domain\r
envelopes, access widths and refusals without interior generation. Some compound recipes enlarge their envelope during the existing\r
layout calculation. The versioned \`houses/data/urban-admission.json\` table is\r
generated by the native \`admission\` example from minimum native default-bundle\r
plans, roofs, enclosures, supports, galleries and the access skeleton. Its\r
metre envelope bounds all those physical parts, without the solver's additional\r
0.3 m clearance on each side. Entries explicitly record a supported minimum or\r
a refusal; the table hashes the source catalogue and has a native drift check.\r
Source floor ranges and declared eras accompany each profile, so coarse cultural\r
selection can choose a source-compatible height and period before cutting land.\r
For example, a courtyard whose raw width minimum is 16 m can require a whole\r
envelope about 30 m wide after circulation and wing constraints. Urban cutting\r
uses the complete witness rather than the raw dimension. Only final resolved\r
placement proves admissibility for a drawn variant. The local\r
minimum witness certifies the source-minimum storey count, not every higher\r
storey option. A real AF-MAG-B02 two-storey request required a 29.62 × 36.84 m\r
access envelope where the one-storey minimum needed 29.62 × 30.67 m. The same\r
parcel accepts one storey and explicitly refuses that two-storey entrance;\r
no requested level is silently removed.\r
The local\r
plane fallback is not a terrain raster. Retaining terraces, party\r
wall fusion and optimized negotiation between adjoining buildings remain\r
unsupported. Supplied party boundaries are retained as context and diagnosed;\r
the current solver does not claim exact shared-wall construction. Simple\r
non-domestic envelopes do not reconstruct workshops or institutions internally.\r
\r
This is a bounded engineering search over the project's existing recipes, not a\r
port of a published urban synthesis method. The architectural source inventory\r
and recipe provenance remain in \`rust/crates/houses/data/recipes.json\`.\r
\r
## Reproduction and validation\r
\r
Native regression seed: \`urban-placement-regression\`, cultural pack \`EUR-MED\`,\r
80 × 60 m cadastral land, public southern frontage, physical ground 143 m.\r
The focused \`placement::tests\` cases check exact retained levels/height,\r
deterministic replay, native roofs, a concave domain with a hole and a reserve,\r
explicit tiny-lot/access/slope/water refusals, and non-domestic/open-space roles.\r
They also retain two real Elven parcel cases that exposed sequential floating\r
roof-projection overlays. Roof faces are now united in one explicit nonzero\r
native operation before world rotation; the mesh itself is unchanged.\r
Run \`cargo test -p magna-urbis-houses placement::tests\` from \`rust/\`.\r
These contract checks do not establish historical fidelity or whole-city visual\r
quality; those require inspection in the urban workshop.\r
# Dense frontage ranges (22 October 2026)\r
\r
In inspired/fantasy automatic urban placement, a simple native strip can receive\r
seeded side and rear ranges when applied occupation is at least 0.66 / 0.84.\r
This is a bounded adaptation of the existing TypeScript burgage operator in\r
\`web/src/gen/urban/buildings.ts\`, not a historical reconstruction. Its inputs are\r
metric native house width/depth, applied coverage and the stable parcel seed.\r
The primary conceptual town-plan reference is M. R. G. Conzen (1960),\r
[Alnwick, Northumberland: A Study in Town-Plan Analysis](https://doi.org/10.2307/621094),\r
*Transactions and Papers, Institute of British Geographers*, 27. The numerical\r
thresholds below are artistic implementation choices, not values calibrated from\r
that study; no historical parcel lifecycle or economic process is simulated.\r
The 1.25 m side corridor is retained. Arcaded recipes keep their existing\r
structural programme instead of receiving these extra ranges. A side range requires 2.2 m of built width\r
and at least 1.8 m of remaining court width. A rear range leaves at least 1.8 m\r
between front and rear. Ranges stay inside the selected native plan dimensions and\r
are separate native bodies with their own roofs. The retained courts/paths are\r
their Boolean differences; no renderer-side deformation is used. The exact plan\r
is enriched later without regeneration. Canonical minimum admission, strict\r
historical recipes and explicit Houses models retain their original plans.\r
\r
The rule has no zoom dependency. Small lots may keep a single body; it does not\r
fill arbitrary cadastral corners or reproduce the full TypeScript perimeter\r
operator. The optional lot-fitting control can extend the native dimensional\r
ranges as described in \`urban-settlement-styles.md\`; without it the original\r
source ranges remain binding. Native regression \`dense_native_rows_keep_side_ranges_courts_and_exact_replay\`\r
checks ranges, retained courts, detailed enrichment and seeded identity.\r
\r
For automatic lot fitting, let \`A = cadastral area × requested coverage\`,\r
\`r = preferred frontage / preferred depth\`, and \`e\` be the frontage-aligned site\r
spans with a 0.6 m lateral / 0.9 m longitudinal total clearance allowance around\r
an admitted rectangle (0.9 m on both axes for a bounding-box fallback). The initial \`sqrt(A r)\` width is\r
limited by \`e.x\`; depth becomes \`min(A / width, e.y)\`, then width is recomputed\r
as \`min(A / depth, e.x)\`. The existing source-range limits still apply. This\r
redistributes area into the available depth of a narrow lot rather than leaving\r
the cultural ratio as a permanent vacant backyard. The clearance is a fitting\r
heuristic; only the final physical geometry checks establish admission.\r
Where a rectangular cadastral admission witness is supplied, its real front\r
edge and orientation seed a conservative usable rectangle. Twelve bisection\r
steps expand depth, then the left and right sides, testing full polygon\r
containment at each step. This avoids treating a small side protrusion as usable\r
width throughout a concave lot. It is bounded coordinate-wise expansion, not a\r
global maximum-rectangle solver. The minimum fallback retains the original\r
admission witness.\r
World cadastral edges and unit directions remain unsnapped during this search;\r
the architectural millimetre grid is not reapplied to a retained street edge.\r
Both rectangle orientations are ranked by area after the recipe's dimensional\r
limits. This prevents a long side-street certificate from truncating a deep\r
house to the recipe's maximum width; authorized access is still checked after\r
rotation.\r
\r
Up to four additional transforms align the entire native physical envelope to\r
the street plane and centre it across the projected lot. Their public connector\r
uses the actual off-centre portal. They share the existing bounded candidate\r
budget and the same roof, reserve, passage, foundation and neighbor tests.\r
Regression \`narrow_dense_frontage_uses_the_lot_instead_of_a_minimum_house\`\r
requires over 50% built occupation on a 7 × 32 m Chinese frontage lot with a\r
5 × 2 m side protrusion, valid\r
roof rights and exact native enrichment.\r
`,z=`# Applied urban buildings in 2D and perspective\r
\r
## Objective and inputs\r
\r
Draw one accepted native architectural scene as SVG, Canvas and WebGL2. The\r
inputs are stable building/parcel IDs, metric footprints with holes, native\r
level elevations and heights, native roof faces, foundations, structural\r
features, and neutral material references. No camera, style or visibility\r
setting chooses a recipe or changes a placement.\r
\r
## Coordinates and display geometry\r
\r
Plan coordinates \`(x,y)\` and absolute physical altitude \`z\` become GL\r
\`(x,z,y)\`. A 256 m sector origin is removed before uploading horizontal\r
coordinates. Camera-relative offsets are supplied per draw. Display vertical\r
exaggeration multiplies both ground and building altitude; exported metres\r
remain unscaled.\r
\r
Walls join the exact boundaries of each native level between \`z_m\` and\r
\`z_m + height_m\`. Open envelopes retain their native supports instead of\r
receiving artificial solid walls. Roof vertices and faces are copied from the\r
native roof builder. Foundations and support features are part of that scene.\r
Courtyards remain holes. Flat display caps use horizontal trapezoids split at\r
boundary vertex ordinates, paired by the even-odd rule; this is a small display\r
triangulation, not a parcel or architectural generator.\r
\r
Housebench and the city call the same exterior SVG renderer and catalogue\r
material/pattern resolver. Native roof facets, ridges, roof groups and structural\r
features are preserved. Pattern definitions are shared once per scene. Previous\r
\`geometric\`/\`cartographic\` settings remain readable, but no longer introduce an\r
independent invented palette. Usage, entrance/refusal and physical-height\r
diagnostics remain independent choices.\r
\r
## Picking, scale and resources\r
\r
Picking intersects the same physical triangles using the double-sided\r
Moller-Trumbore barycentric test, then rejects hits occluded by displayed\r
terrain. A ray hit solves \`O+tD=A+u(B-A)+v(C-A)\` with \`u,v>=0\` and \`u+v<=1\`.\r
Display exaggeration is removed from the ray before testing metric triangles.\r
\r
The pass indexes the retained instances into 256 m sectors and rejects sector\r
bounding spheres outside the camera clip planes before traversing native roof\r
faces or allocating GPU geometry. Buffers are prepared lazily, grouped by\r
catalogue paint and sector. Preparation yields between sectors after an 8 ms\r
budget; one sector can exceed that budget. Existing geometry stays visible\r
while a different LOD is prepared. Non-visible buffers are evicted by least\r
recent use above a 96 MiB target; visible geometry can exceed this soft target.\r
\r
Let \`w\` be the sector's mean building width in metres, \`f\` the focal length in\r
CSS pixels, \`d\` the clip-space depth in metres, and \`r\` the bounding-sphere\r
radius. The approximate projected width is \`p = w*f/max(1,d-r)\`. Below 7 pixels,\r
native curved/faceted roofs use a coarse display cap on each native body\r
outline; above 10 pixels the native roof returns. The intervening hysteresis\r
avoids repeated switches. These are initial display thresholds, not a claimed\r
geometric error bound. The coarse cap retains holes and the exact maximum\r
physical height of each volume; it omits eave overhang and roof profile detail.\r
Foundations, levels and native structural features remain. It is a rendering\r
proxy, never a replacement architectural plan or an interior generator.\r
\r
Picking first rejects sector and instance boxes, then intersects the same\r
native or overview triangles that were drawn. Scene identity, count, resolved\r
plans and physical heights do not change with camera or LOD. Buffer and vertex\r
array objects are released on eviction, scene replacement, context restoration\r
and disposal. This adapts spatial working sets and projected-detail selection\r
from Clark's hierarchical visibility work, without implementing its full\r
recursive hierarchy or general scene engine.\r
\r
## Assumptions and limitations\r
\r
This first pass uses simple diffuse shading and does not implement cast\r
building shadows, facade textures or a general scene engine. Native roof\r
faces are already triangulated or convex. Sparse high-detail terrain is a\r
presentation surface, never the source for architectural foundations. The\r
urban workshop retains the original physical terrain grid and delegates mesh\r
LOD to the terrain viewer; it no longer resamples the grid to 256 cells before\r
display. Terrain exclusions cover body and structural foundations. Large-city\r
transport uses deterministic bounded native batches and exact previous-batch\r
neighbours; capacity reconciliation sends only the capacity fields it reads.\r
The complete retained per-instance plans still consume memory. Neither these\r
changes nor a population field establish that a million-inhabitant scene is\r
validated; generation, transfer, rendering and navigation need measured stages.\r
\r
An offline collection of roof, wall, timber and other envelope PBR textures is\r
documented in [Building texture library](../BUILDING_TEXTURE_LIBRARY.md). It\r
records sources, map conventions, physical scales and qualified material/pack\r
coverage for future integration; this rendering pass does not load that library.\r
\r
## Reproduction and validation\r
\r
In Urban, generate streets and parcels, then **Implanter les bâtiments**.\r
Inspect a building, toggle the independent diagnostics and **3D**, orbit the\r
same scene and return to 2D. Exported scene JSON retains physical metres.\r
\`npx vitest run --project fast tests/urbanBuildingGeometry.test.ts\` checks a\r
concave footprint with a courtyard, both ring windings, physical ray heights,\r
overview roof height/courtyard picking, structure ground exclusions and the\r
appearance/data boundary. \`tests/architectureBatch.test.ts\` checks transport\r
past the old 10,000-request cap, exact previous-batch neighbours and superseded\r
work cancellation. The integrated browser check records the\r
actual generated cases and console errors in ignored \`web/out/\`.\r
\r
## Primary references and scope\r
\r
- James H. Clark, *Hierarchical geometric models for visible surface\r
  algorithms*, Communications of the ACM 19(10), 1976, pp. 547–554,\r
  [original article](https://doi.org/10.1145/360349.360354). The sector working\r
  set and projected-detail selection above are a limited adaptation, not a\r
  reproduction of the paper's full geometric hierarchy.\r
\r
- [SVG 2, fill-rule](https://www.w3.org/TR/SVG2/painting.html#WindingRule):\r
  even-odd interior semantics shared by the 2D paths and flat display caps.\r
- Tomas Moller and Ben Trumbore, *Fast, Minimum Storage Ray-Triangle\r
  Intersection*, Journal of Graphics Tools 2(1), 1997,\r
  [paper](https://my.eng.utah.edu/~cs6965/papers/MT97.pdf). The local adaptation\r
  is double-sided and uses the already generated native triangle soup.\r
- [Khronos WebGL 2 specification](https://registry.khronos.org/webgl/specs/2.0/):\r
  vertex arrays, depth testing and context/resource ownership. This viewer is\r
  temporary presentation code, independent of native generation decisions.\r
\r
\r
## Browser transfer and persistence\r
\r
The in-memory Terrain to Settlements capture returns retained decor data directly.\r
It no longer compresses the entire city and immediately decodes it just to pass\r
the same data to history. Portable files retain the existing version-1 format,\r
GZIP level 6 and deterministic timestamp 0. UI history and downloads use fflate's\r
local asynchronous compressor; only the newly allocated file buffer is consumed,\r
never the retained raster buffers. The synchronous codec remains available for\r
existing batch tools. A regression compares both encoders byte for byte and\r
checks exact applied urban metadata and raster preservation after decoding.\r
\r
JSON metadata is still serialized and parsed as one retained scene, so these\r
changes do not establish a bounded-memory representation for a million-person\r
city. History listing visits one stored record at a time and keeps only its\r
display metadata. A replaced scene worker is terminated before it can dispatch\r
another placement chunk; an already submitted native chunk may still finish.\r
\r
Ground material SVG is prepared once per texture epoch and reused for all tiles.\r
Building subtrees are omitted before cloning, because native house geometry is\r
drawn by the separate physical 3D pass. This avoids cloning and discarding all\r
roofs for each material tile; it does not change either the ground or the houses.\r
\r
## Accepted construction and canopy exclusion\r
\r
The applied scene, independently of building visibility, supplies its physical\r
footprints, authorized circulation and structural-feature surfaces. These exact\r
polygons and their holes update the shared occupation raster. Class 7 remains a\r
general built reserve, where scattered trees are intentional; class 8 denotes\r
occupied construction and permits no tree or gallery. No bounding box replaces\r
a courtyard, enclosure or support footprint.\r
\r
Interior texel centres use the even-odd fill. A two-dimensional grid traversal\r
also marks every boundary cell, including corner touches, so walls narrower\r
than one texel cannot disappear. This adapts the cell-stepping idea of\r
[Amanatides and Woo, 1987](https://doi.org/10.2312/egtp.19871000) to polygon-edge\r
coverage; it does not add a ray tracer. Cell width is\r
\`max(0.5 m, occupiedSpan / (1536 - 16))\`, with an eight-cell border. Boundary\r
coverage is conservative: it may clear up to one cell per coordinate outside\r
the surface. Courtyard interiors retain their original occupation except for\r
this boundary rim; features below the raster resolution cannot retain arbitrary\r
sub-texel detail. The cache key includes source, position, extent and mask bytes.\r
\r
The shared forest shader rejects crown centres on class 8, including riparian\r
births. At an occupied fragment it returns the open-ground material before\r
nearby crowns, gallery paint or canopy shadows are evaluated. Thus crowns born\r
outside a construction cannot overhang it in the top-down material, perspective\r
or enhanced raster export. Class lookup is nearest-texel; camera and LOD never\r
change the applied scene or the mask. Detailed forest disabled still means no\r
resolved canopy; it does not change the accepted buildings.\r
\r
Local browser validation used \`urban-exclusion-v1\`, a 128 m flat tile at 20 m\r
altitude, a dense canonical forest, a 40 by 64 m footprint with a 16 by 30 m\r
courtyard, a 20 by 6 m passage and an external 0.15 m wall. Of 9269 occupied\r
raster pixels, zero retained canopy alpha, versus 96.64% mean coverage before\r
exclusion. The retained courtyard still had 77.55% coverage; 129 wall pixels\r
were protected. The shared GLSL compiled and rendered without page errors using\r
Chrome SwiftShader. The versioned replay script is\r
\`web/scripts/urban_forest_exclusion_ui_check.mjs\`; its paired image is ignored\r
output at \`web/out/urban-forest-exclusion/local.png\`. This is a focused geometry/material\r
check, not a hardware-performance benchmark or a full city vegetation survey.\r
`,L=`# Settlement styles and independent generation stages\r
\r
## Objective and inputs\r
\r
A cultural choice initializes a coherent settlement. Spatial composition, cadastral\r
fabric and building culture remain independently editable afterwards. Inputs are\r
the retained terrain in metres, planning population, seeded urban configurations\r
and optional architectural overrides. Population is a planning budget, not proof\r
of built capacity.\r
\r
## Applied settings\r
\r
The style controls select existing native methods; they introduce no new growth\r
simulation. A dense core uses one nucleus, one epoch, core recipes throughout,\r
density multiplier 2, contiguous frontage strips, a planning budget of 300 inhabitants/ha,\r
5–8 m requested frontages, 14–24 m requested plot depths, coverage 0.92–0.97,\r
2,400–3,600 m² target blocks, 60 m grid lanes and 120 m grid streets,\r
8,000 m² wards, 350 m² minimum blocks and a 12 m minimum cut width,\r
continuous growth and no satellites. Native architectural minima can increase\r
the requested parcel dimensions. A wall is an explicit\r
independent choice. A growing town retains the cultural age gradient; a village\r
uses village recipes throughout. Selecting a culture or cultural defaults clears\r
previous presets and parameter overrides across the three stages. Selecting an\r
individual architectural culture changes only placement requests.\r
\r
Layouts retain their applied layout configuration, and partitions retain their\r
applied parcel configuration. Building occupation is resolved from these retained\r
inputs, including density, zone, recipe and explicit parameter overrides. It is\r
not reconstructed with an implicit density of one. Old snapshots without retained\r
configurations use the former cultural fallback.\r
\r
The automatic building palette is seeded per stable parcel identity. It considers\r
residential recipes in the selected pack and land family, or the explicitly chosen\r
typology, and respects era and late-tradition restrictions. It tries at most two\r
seeded recipes plus the original cadastral admission recipe. Variants are drawn\r
normally; the canonical default remains the final minimum-envelope fallback.\r
Every candidate still undergoes the native containment, access, terrain and roof\r
checks. Exact Houses replays keep their recipe, dimensions and native plan.\r
\r
**Fit dimensions to the lot** is independently editable. In inspired/fantasy\r
mode, automatic single, strip and simple court layouts can fit the occupation\r
target up to twice the source maximum width/depth. Source minima, requested\r
levels, culture, materials, roof rules and final geometric admission remain\r
binding. This is an explicit artistic urban adaptation; strict historical mode\r
and exact Houses models do not use it. Turning it off retains the catalogue's\r
dimension ranges. It does not scale already generated geometry: the native plan\r
is constructed at the selected dimensions and retained for enrichment.\r
When one site span limits the preferred cultural width/depth ratio, the remaining\r
requested area is redistributed along the other axis. Placement aligns the full\r
physical envelope (including roofs, courts and passages) with the lot and street;\r
an off-centre door no longer forces an otherwise fitting row house back to its\r
canonical minimum. Concave land and every access/containment check remain binding.\r
\r
## Determinism, scale and limitations\r
\r
The same inputs and seeds reproduce the same configuration and placement. Display\r
style, zoom and 2D/3D projection never reroll it. No LOD-specific generation rule\r
is added. A manually chosen building can fail to fit an independently chosen\r
parcel: selecting Chinese architecture does not enlarge an existing small lot to\r
hold a complete siheyuan. Chinese frontage parcels can use native shop houses;\r
court parcels retain their complete court recipe. Refusals remain visible.\r
\r
The TypeScript reference also supports the burgage cycle, corner conformity and\r
perimeter-block infill. The style selector alone does not claim full geometric\r
parity with those operators. Dense native frontage infill is described with the\r
architecture placement method when enabled.\r
\r
## Implementation sources and validation\r
\r
Primary implementation references are \`web/src/gen/urban/morphology.ts\`,\r
\`web/src/gen/urban/buildings.ts\`, \`rust/crates/core/src/urban/composition.rs\`,\r
\`rust/crates/core/src/urban/culture.rs\`, and\r
\`rust/crates/houses/src/placement.rs\`. Presets are artistic procedural settings,\r
not measured historical reconstructions.\r
For the conceptual town-plan context of frontage infill, see M. R. G. Conzen,\r
[Alnwick, Northumberland: A Study in Town-Plan Analysis (1960)](https://doi.org/10.2307/621094).\r
The preset numbers and bounded native rules are our artistic adaptations;\r
the publication is not a source for these numerical settings.\r
\r
Reproduce the dense case with Chinese culture, 3,000 inhabitants, seed\r
\`42\`, the dense walled style, and flat dry terrain. Reproduce\r
independence with a tentacular form, no suburbs, dense frontage parcels and\r
Chinese building culture. Validation records are generated under ignored\r
\`web/out/buildings-parity/\`.\r
\r
Validated on 22 October 2026: 96 native urban tests, 20 placement tests, the\r
native range/partition integration regression, and 35 focused web tests passed.\r
Native Clippy with warnings denied, targeted rustfmt checks and TypeScript\r
typecheck passed. The standalone application and bench builds passed. Both\r
WASM and Local/Rust completed the dense Chinese and independent tentacular\r
cases without JavaScript errors. Local/Rust also completed a 200-person Chinese\r
village. To preview these inputs today, use **Cities** in the [V2 preview](../../rust/desktop-v2/README.md).\r
\r
The native API check also verified retained terrain, programme allocation,\r
placement, exact chunk-size invariance and detailed enrichment. All 53 declared\r
cultures have core/village presets and native mappings; this is contract coverage,\r
not an exhaustive visual review of every culture, population and override.\r
`,U=["fr","en","zh","es","pt"];function u(t){return t[U.indexOf(typeof window>"u"?"fr":k())]}const O=Object.assign({"../../../docs/methods/images/compact-terrain-phasor.webp":T,"../../../docs/methods/images/compact-terrain-summits.webp":R,"../../../docs/methods/images/procedural-custom-mask.webp":A,"../../../docs/methods/images/procedural-generation-stages.webp":C,"../../../docs/methods/images/render3d-ground-close.webp":S,"../../../docs/methods/images/render3d-ground-overview.webp":D}),h=Object.fromEntries(Object.entries(O).map(([t,i])=>[t.slice(t.indexOf("images/")),i])),W={"procedural-generation-stages":{title:"Inspectable procedural terrain generation",markdown:E,images:h},"compact-terrain-phasor":{title:"Compact regional erosion and Phasor terrain",markdown:P,images:h},"neural-earth-amplification":{title:"Neural Earth amplification on retained terrain",markdown:q,images:{}},"render-v2":{title:"Render v2: procedural satellite environment",markdown:I,images:{}},"urban-settlement-styles":{title:"Settlement styles and independent stages",markdown:L,images:{}},"urban-buildings-rendering":{title:"Applied urban buildings in 2D and perspective",markdown:z,images:{}},"urban-parcels":{title:"Continuous frontage and cultural parcels",markdown:F,images:{}},"urban-programme-allocation":{title:"Urban programme and bounded allocation",markdown:N,images:{}},"urban-architecture-placement":{title:"External architectural placement",markdown:j,images:{}},"render3d-brush":{title:"Render3DBrush: biome brushes in the forest material",markdown:B,images:{}},"fantasy-landuse":{title:"Fantasy brushes and territory occupation",markdown:_,images:{}},"render3d-vegetation":{title:"Render3D forest field, crowns and occupation",markdown:M,images:h},"render3d-ground":{title:"Multiscale terrain and ground material",markdown:G,images:h}},v=t=>t.replace(/[&<>"']/g,i=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[i]);function H(t,i){const s=e=>v(e).replace(/!\[([^\]]*)\]\(([^)]+)\)/g,(o,d,p)=>i[p]?`<img alt="${d}" src="${i[p]}" loading="lazy">`:d).replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g,'<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>').replace(/`([^`]+)`/g,"<code>$1</code>").replace(/\*\*([^*]+)\*\*/g,"<strong>$1</strong>").replace(/\*([^*]+)\*/g,"<em>$1</em>"),r=t.replace(/\r/g,"").split(`
`),n=[];for(let e=0;e<r.length;){const o=r[e];if(!o.trim()){e++;continue}if(o.startsWith("```")||o.trim()==="$$"){const c=o.startsWith("```")?"```":"$$",l=[];for(e++;e<r.length&&!r[e].startsWith(c);)l.push(r[e++]);e++,n.push(`<pre><code>${v(l.join(`
`))}</code></pre>`);continue}const d=/^(#{1,6}) (.*)$/.exec(o);if(d){n.push(`<h${d[1].length}>${s(d[2])}</h${d[1].length}>`),e++;continue}if(o.startsWith("|")&&/^\|?[ :|-]+\|?$/.test(r[e+1]??"")){const c=l=>l.replace(/^\||\|$/g,"").split("|").map(w=>w.trim());for(n.push('<div class="method-table"><table><thead><tr>'+c(o).map(l=>`<th>${s(l)}</th>`).join("")+"</tr></thead><tbody>"),e+=2;e<r.length&&r[e].startsWith("|");)n.push("<tr>"+c(r[e++]).map(l=>`<td>${s(l)}</td>`).join("")+"</tr>");n.push("</tbody></table></div>");continue}if(/^(?:[-*] |\d+\. )/.test(o)){const c=/^\d/.test(o)?"ol":"ul";for(n.push(`<${c}>`);e<r.length&&/^(?:[-*] |\d+\. )/.test(r[e]);){const l=[r[e++].replace(/^(?:[-*] |\d+\. )/,"")];for(;e<r.length&&/^\s{2,}\S/.test(r[e]);)l.push(r[e++].trim());n.push(`<li>${s(l.join(" "))}</li>`),!r[e]?.trim()&&/^(?:[-*] |\d+\. )/.test(r[e+1]??"")&&e++}n.push(`</${c}>`);continue}const f=[o];for(e++;e<r.length&&r[e].trim()&&!/^(?:#|```|\$\$|\||[-*] |\d+\. )/.test(r[e]);)f.push(r[e++]);n.push(`<p>${s(f.join(" "))}</p>`)}return n.join(`
`)}let a,g;const V={"procedural-generation-stages":["Étapes procédurales et érosion par biome","Procedural stages and biome erosion","程序步骤与生物群落侵蚀","Etapas procedurales y erosión por bioma","Etapas procedurais e erosão por bioma"],"compact-terrain-phasor":["Relief compact : érosion et Phasor","Compact terrain: erosion and Phasor","紧凑地形：侵蚀与 Phasor","Relieve compacto: erosión y Phasor","Relevo compacto: erosão e Phasor"],"neural-earth-amplification":["Amplification Neural Earth du relief conservé","Neural Earth amplification on retained terrain","Neural Earth 保留地形细化","Amplificación Neural Earth del relieve conservado","Amplificação Neural Earth do relevo mantido"],"render-v2":["Render v2 : paysage satellite procédural","Render v2: procedural satellite environment","Render v2：程序化卫星景观","Render v2: paisaje satelital procedural","Render v2: paisagem de satélite procedural"],"urban-settlement-styles":["Styles d’implantation et étapes indépendantes","Settlement styles and independent stages","聚落风格与独立阶段","Estilos de asentamiento y etapas independientes","Estilos de assentamento e etapas independentes"],"urban-buildings-rendering":["Bâtiments urbains appliqués en 2D et perspective","Applied urban buildings in 2D and perspective","二维及透视视图中的已应用城市建筑","Edificios urbanos aplicados en 2D y perspectiva","Edifícios urbanos aplicados em 2D e perspectiva"],"urban-parcels":["Façades continues et parcelles culturelles","Continuous frontage and cultural parcels","连续临街面与文化地块","Fachadas continuas y parcelas culturales","Testadas contínuas e lotes culturais"],"urban-programme-allocation":["Programme urbain et allocation bornée","Urban programme and bounded allocation","城市规划方案与有界分配","Programa urbano y asignación acotada","Programa urbano e alocação limitada"],"urban-architecture-placement":["Implantation architecturale extérieure","External architectural placement","建筑外部布置","Implantación arquitectónica exterior","Implantação arquitetônica externa"],"render3d-brush":["Render3DBrush : motifs de biome dans la matière forestière","Render3DBrush: biome brushes in the forest material","Render3DBrush：森林材质中的生物群落画笔","Render3DBrush: pinceles de bioma en el material forestal","Render3DBrush: pincéis de bioma no material florestal"],"fantasy-landuse":["Motifs Fantasy et occupation du territoire","Fantasy brushes and territory occupation","幻想画笔与土地利用","Pinceles Fantasy y ocupación del territorio","Pincéis Fantasy e ocupação do território"],"render3d-vegetation":["Render3D : forêt, couronnes et occupation","Render3D forest field, crowns and occupation","Render3D 森林场、树冠与土地利用","Render3D: bosque, copas y ocupación","Render3D: floresta, copas e ocupação"],"render3d-ground":["Terrain multiscalaire et matière de sol","Multiscale terrain and ground material","多尺度地形与地面材质","Terreno multiescala y material de suelo","Terreno multiescala e material do solo"]};function m(){!a||!g||(a.querySelector("strong").textContent=u(V[g]),a.querySelector("[data-download]").textContent=u(["Télécharger le Markdown","Download Markdown","下载 Markdown","Descargar Markdown","Baixar Markdown"]),a.querySelector(".method-note-bar button").setAttribute("aria-label",u(["Fermer la note","Close note","关闭说明","Cerrar nota","Fechar nota"])))}function $(t){const i=W[t];g=t,a||(a=document.createElement("dialog"),a.className="method-note",a.setAttribute("aria-labelledby","methodNoteTitle"),a.innerHTML='<form method="dialog" class="method-note-bar"><strong id="methodNoteTitle"></strong><button aria-label="Fermer la note">×</button></form><article lang="en" tabindex="0"></article><footer><button type="button" data-download>Download Markdown</button></footer>',document.body.append(a),window.addEventListener("magna-locale-change",m),window.addEventListener("storage",r=>{r.key===y&&m()}),a.addEventListener("click",r=>{if(r.target===a){const n=a.getBoundingClientRect(),e=r;(e.clientX<n.left||e.clientX>n.right||e.clientY<n.top||e.clientY>n.bottom)&&a.close()}})),m();const s=a.querySelector("article");s.innerHTML=H(i.markdown,i.images),s.scrollTop=0,a.querySelector("[data-download]").onclick=()=>{const r=URL.createObjectURL(new Blob([i.markdown],{type:"text/markdown;charset=utf-8"})),n=document.createElement("a");n.href=r,n.download=`${t}.md`,n.click(),setTimeout(()=>URL.revokeObjectURL(r),1e3)},a.open||a.showModal(),s.focus(),a.scrollTop=0}export{$ as openMethodNote};
