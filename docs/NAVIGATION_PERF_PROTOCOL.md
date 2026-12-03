# V2 navigation performance protocol

This protocol measures how V2 feels while navigating: panning, zooming, tilting and changing styles. Every batch compares the candidate against a **stored production reference**. It does not reload https://magna-urbis.org/ each time.

## Rule: capture production once

- Capture production once into `web/out/perf-reference/production-<date>.json` with `--capture-reference`. The capture writes a one-page summary beside it (`production-<date>.md`).
- The file records the production build id: the SHA-256 of the served index, its hashed asset names, and the `Last-Modified` and `ETag` headers. The capture fails if production changes while it runs.
- Candidate runs read the newest reference for their profile. Production is not loaded in a browser again.
- Recapture only when production itself changes, which happens after a web deployment. A candidate run fetches only the production index and warns when its hash no longer matches the reference. A recapture also follows a change to the fixture, gestures or metric definitions. In that case, the fixture hash or a missing interaction makes the comparison fail. A different Chrome version is reported as a warning, not a failure.
- Keep older reference files. A new capture adds a new dated file.

## Fixed setup

| Item | Value |
|---|---|
| Map | [`recipe.json`](../web/scripts/ground-compare/fixtures/recipe.json): seed `magna-urbis-v2`, 6 km extent, hilly temperate estuary, one walled 20,000-resident `european-organic` town, procedural generation. 3D trees on, tree distance 1,400 m |
| Cameras | [`cameras.json`](../web/scripts/ground-compare/fixtures/cameras.json) (`top-overview` frames the town) |
| Viewport | 1920×1080 CSS pixels at DPR 1.5, headed kiosk Chrome (`chrome` channel), language `en` |
| GPU | ANGLE D3D11 on the RTX 4090 (`0x2684`). The renderer string is checked before every run. Never use the RTX 5090 |
| Host | One browser page at a time, Node and Chrome pinned to cores 9–23, no Cargo build or other capture running |
| Register | The runner writes its `IN PROGRESS` and `RELEASED` GPU lines in `D:/workspace/self/magna-urbis/BUILD_COORDINATION.md` and waits for active builds |
| Stress profile | `--gpu-throttle` adds 2× CDP CPU throttling. `--resolution 1440p` or `4k` changes the viewport. Each profile has its own reference file, `production-<date>[-1440p][-throttled].json` |

Never wrap a browser run in a shell timeout. The runner closes Chrome in a `finally` block and releases its lock.

## Sequence

All input is trusted CDP mouse and wheel events dispatched on a fixed clock ([`felt_gestures.mjs`](../web/scripts/felt_gestures.mjs)).

| # | Interaction | What it does |
|---|---|---|
| 1 | Generate | Click Generate with the fixture applied in Satellite |
| 2 | Frame town | 12-notch wheel zoom onto the town, then a drag to centre it |
| 3 | Zoom-out + sweep | 11 notches out in 350 ms, then a two-stroke sweep of about 1.5 map widths |
| 4–6 | Fling west / east / diagonal | Three 300 ms fast flings of 2.3–2.4 map widths each, mouse lifted between strokes |
| 7 | Cursor zoom zigzags | Four alternating 9-notch wheel bursts at different cursor anchors |
| 8 | Whole map + corner dive | 13 notches out to the whole map, then 13 notches in at the upper right |
| 9 | Return to town | Fit the map, then frame the town again |
| 10–13 | Painted map, Topographic, Parchment, Cadastre | Style change in the top view |
| 14 | Satellite | Style change back to Satellite |
| 15 | Winter | Season change |
| 16 | Tilt | 2D → 3D through the 3D button |
| 17–18 | 3D trees off / on | Tree layer toggle in 3D |
| 19 | Tilt orbit + zoom | Three fast right-button orbits interleaved with wheel bursts |
| 20 | Back to 2D | 3D → 2D through the same button |

Production may lack a style, such as Painted map. Its row is then `unavailable`, and the candidate is held to the fixed budget of the gate.

## Metrics

| Metric | Definition | Production | Candidate |
|---|---|:-:|:-:|
| Frame time p50 / p95 / max | `requestAnimationFrame` intervals from the action to visual quiet (`rAF.p50Ms`, `p95Ms`, `longestMs`), plus `quietWindowLongestMs` | yes | yes |
| Slow frames | Intervals over 33 ms, during input plus the first 2 s for gestures | yes | yes |
| Time to settle | Action start to the last visible change. The screencast must change by more than 12 RGB levels on at least 0.15% of map pixels, followed by 1.8 s of quiet | yes | yes |
| Time to sharp | Gesture release (last input dispatched) to the last visible change | yes | yes |
| Blank, stand-in, blurry and missing-vector share | Share of presented frames from the frame-state hook (`?test=1`), during input and in the first 2 s | — | yes |
| Stale content after settle | Blank, held or missing-vector frames in the final 500 ms, or a presenter that is not `composed` | — | yes |
| Blank or flicker episodes | Screen regions that change and return within 1 s, matched to presenter and layer changes (`--flicker`) | — | yes |
| Per-layer GPU / CPU ms | GPU timer queries per compositor layer during fast flings (`?test=1&gpu=layers`) | — | yes |

Production does not expose the test hook. Its coverage, flicker and per-layer figures are therefore absent. The candidate is held to the absolute limits of [the felt gate](../web/scripts/felt_gate.mjs). Those limits, and the relative timing limits against production, are described in [Interaction performance gate](GROUND_STYLE_AUTHORING.md#interaction-performance-gate).

## Running it

From the repository root, with a production V2 bundle of the candidate in `web/dist-v2` (`npm run build:v2`):

```powershell
$env:MAGNA_BUILD_REGISTER = 'D:/workspace/self/magna-urbis/BUILD_COORDINATION.md'
# Candidate against the newest stored reference for this profile
node web/scripts/felt_check.mjs --url http://127.0.0.1:5328/ --dist web/dist-v2
# Against a specific reference
node web/scripts/felt_check.mjs --url http://127.0.0.1:5328/ --dist web/dist-v2 --reference web/out/perf-reference/production-2026-12-03.json
# Blank and flicker episodes (no timing gate)
node web/scripts/felt_check.mjs --url http://127.0.0.1:5328/ --dist web/dist-v2 --flicker
# Per-layer GPU ms during fast flings, our build only
node web/out/fb2/gpuframe/gpuframe.mjs <label> web/dist-v2 satellite,painted-map,topographic,parchment,cadastre
```

The candidate capture, its verdict and any flicker trace go to `web/out/fb2/felt-fast-<dist>-<profile>-*.json`. `gpuframe.mjs` writes `result-frame-layers.json` and rest screenshots under `web/out/fb2/gpuframe/<label>/`. It uses a headless page with the same viewport, DPR and GPU, plus one warm-up fling per style before the measured fling. Compare per-layer figures between two local builds only.

To recapture production after a deployment:

```powershell
node web/scripts/felt_check.mjs --capture-reference
```

This takes about two minutes on the GPU. Check the written `.md` summary: every row should be `quiet`, apart from styles that production lacks. Recapture if production reported page errors.
