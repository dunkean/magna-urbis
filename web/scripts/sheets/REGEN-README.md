# Debug grid

The debug grid covers all 115 cultures in `cultures.json`. Its single driver, `regen.mjs`, uses the same plan for terrain export, V2 capture and the static gallery.

## Plan

From the repository root, run the planner offline.

```powershell
node web/scripts/sheets/regen.mjs --plan-only
```

It writes `web/out/debug-grid/debug-grid-plan.json` and `web/out/debug-grid/PLAN-SUMMARY.md`. Use `--out <path>` to select another directory. The plan records each population, map size, terrain seed, capture path, style and season. The summary includes the actual quotas, the 204-pair coverage matrix and the complete 250-person form and era mapping.

| Context per culture | Population | Map | Views |
| --- | ---: | ---: | --- |
| Inland village or tribe | 250 | 2.4 km | 2D and paired 3D |
| Inland town | 15,000 or 50,000 | 6 km | 2D far, 2D close and paired close 3D |
| Coast and river town | 15,000 | 6 km | 2D far, 2D close and paired far and close 3D |

- The village or tribe follows the culture's Rust catalogue profile and small-settlement rules. Inland towns in the V2 Modern and Futuristic groups use 50,000 inhabitants. The Futuristic group includes the alien biopunk culture.
- Every map has one planned settlement. The two inland contexts rotate through 12 biomes and all seven neural and ten procedural terrain families. The 12 biomes use the 11 V2 climate zones and the snowy custom profile in the decor exporter. Coast maps use neural plain, valley, mountains or mountains with a valley sketch. The coast forms include coasts, islands, archipelagos, peninsulas and combinations with offshore islands.
- Satellite, Painted satellite, Painted map, Parchment and Illustration take about 90% of the 575 2D views. Cadastre, Atlas, Topographic and Minimal share the rest, all on the inland 2D far view. Labels follow the V2 style selector. The V2 `illustration` preset is hidden (no selector entry, and a saved recipe falls back to Parchment), so Illustration uses the qualification's custom Parchment ground look with the fantasy watercolour or ink variant.
- Every view uses Full quality and the Extra building detail of the toolbar's Quality control (roof mode `crafted`). The driver sets it through `__v2Test.buildingDetail('crafted')` and checks the roof mode of every settled frame; the state report records it per shot as `roof`.
- The seeded 2D season draw targets 20% winter, 20% spring, 30% summer and 30% autumn and gives every style all four seasons. Each of the 460 extra 3D views shares its 2D view's terrain, settlement, style, season and Illustration variant.

## Capture after supervisor approval

Register the capture window in the shared `D:/workspace/self/magna-urbis/BUILD_COORDINATION.md` before using the GPU. Ports 8765 and 8791–8794 belong to another project's WSL servers on this machine: never use or stop them.

| Service | Default | Override |
| --- | --- | --- |
| V2 dev server (serves `/decors/` and the neural models at `/neural/`) | `http://127.0.0.1:5174` | `--v2 <url>` or `V2_BASE` |
| Native engine (`magna-urbis-local`) | `http://127.0.0.1:8798` | `--engine <url>` or `MAGNA_ENGINE` |
| Neural relief | `neural-wasm`: WebGPU in the export browser, pinned to the capture card | `--neural-source neural-wasm\|neural\|neural-python` or `MAGNA_NEURAL_SOURCE`, with `--neural <url>` or `MAGNA_NEURAL` for a service |

The default needs no Python or native neural service: the decor exporter runs the NF4 neural models of `rust/pkg/neural-web` in its own Chrome page on the capture card: the RTX 4090 or the RTX 3090, whichever the machine has (`web/scripts/capture_gpu.mjs`; `MAGNA_CAPTURE_GPU=4090` or `3090` forces one). A service source must run on that same card (`CUDA_VISIBLE_DEVICES` for Python) on a free port such as 8795; an RTX 5090 is never used.

Serve V2 from the main checkout's `web/` with the existing WASM packages, and start the engine from the supervisor's release build.

```powershell
npx vite --config vite.v2.config.ts --host 127.0.0.1 --port 5174 --strictPort
..\rust\target\release\magna-urbis-local.exe --port 8798
```

Run the driver from the repository root. The full grid uses four lanes on the 24-core RTX 4090 machine; use one lane where the card also drives the display.

```powershell
node web/scripts/sheets/regen.mjs --capture --gen <tag> --slots 4 --profile-worker grid
```

The driver waits for Cargo, exports a decor with a context-specific terrain seed, then captures through the V2 test hook once each frame settles. It uses the cores from 9 up and the capture card. On Windows it defaults to D3D11. Use `--angle=vulkan` to choose Vulkan and `--fresh-profile` for a cold profile.

`--slots N` (1 by default, at most 6) runs N lanes. Each lane takes the next pending context of the plan and owns one Chrome with its own profile (`--profile-worker grid` gives `grid-0` to `grid-<N-1>`; a single lane uses the name as given) and one working page at a time. A lane's Chrome exports the decor and captures the views in the same browser, so the WebGPU adapter request (about 60 s on the RTX 4090 machine) is paid once per browser rather than once per export. The browser restarts after a failed context and after every 10 contexts to bound memory. V2 storage is cleared before each export and capture. Use another `--profile-worker` when a different capture uses the same Chrome profiles.

Use `--rows european-organic--village,european-organic--inland,european-organic--coast` for a subset. Run the same command again to resume, or pass `--redo` to reshoot selected contexts. A different `--gen <tag>` generates fresh decors and puts the new PNGs in their own directory. The default generation tag is `01`. Completion and camera reports live in `state/` beside the plan. Stop services by PID and mark the window released in the shared register.

The capture driver allows up to 60 minutes for a decor export, 25 minutes for a context capture and 8 minutes per view. A failure or timeout closes that lane's Chrome, records the error and any skipped views in the context's report and moves the lane on to the next context. Every context writes its own report atomically, with its lane and its launch, export, capture and total times. A resumed run retries failed contexts.

## Gallery

Build the gallery from the completed capture directory with Python and Pillow.

```powershell
python web/scripts/gallery.py
```

The builder writes `web/out/debug-grid/gallery/index.html` and local JPEGs. Use `--grid <path>` for another capture directory, `--preview` to inspect the plan and captions with placeholders for pending captures, and `--capture-date YYYY-MM-DD` to show the capture date in English. The static page groups the five 2D and four 3D views by culture and filters individual images by dimension, style, season, biome and culture.

The debug gallery stays in the capture output. It can be opened locally alongside its images. `--image-folder <name>` puts the images in `img/<name>/` instead of `img/<generation tag>/`.

### Review artifact and public gallery

Use one tag per review round, `v7-<YYYYMMDD>`, for both outputs: the artifact links each thumbnail to the full-size JPEG at `https://magna-urbis.org/gallery/v2/img/<tag>/<culture>/<view>.jpg`.

```powershell
python web/scripts/gallery.py --artifact web/out/debug-grid/artifact --round v7-20261219 --capture-date 2026-12-19
node web/scripts/sheets/publish_gallery.mjs --folder v7-20261219 --capture-date 2026-12-19
```

- `--artifact <dir> --round <tag>` writes `index.html` and one sprite sheet per culture (`sheets/<culture>.jpg`, its views on a 3 × 3 grid), about 116 files, ready for the supervisor to publish to the Debug grid artifact (slug `58c0b142-fab2-4087-a5b7-5afd97254610`, `db` declared) with `publish_files` in `replace` mode. Each view has a badge (« à vérifier », « OK », « à corriger »), the exclusive « OK » and « à corriger » boxes and a comment. The Review filter shows « à vérifier seulement », « à corriger » or « OK », with counts. Reviews live in the artifact db, collection `reviews`, doc `<round>__<culture>__<view>`, `{ round, culture, view, status: 'ok' | 'fix' | null, comment, at }`. A new round starts with every view « à vérifier »; earlier rounds stay in the db. Without the db (signed out) the page is read only. Filters and the culture at the top are kept in the URL hash, so a republish reload restores them.
- `node web/scripts/sheets/review_mock.mjs [artifact-dir]` checks the page in headless Chrome (GPU disabled) against a mock db with write latency and stale echoes while typing. Its expectations match the smoke artifact (`web/out/debug-grid-smoke/artifact`, round `v7-20261219`).
- `publish_gallery.mjs` builds the full gallery from `--grid` (default `web/out/debug-grid`), clones gh-pages sparsely, replaces `gallery/v2` only (older image folders leave with it), commits as dunkean and pushes with `D:/workspace/dunk_token`. Use `--dry-run` to stop before the push. A concurrent site deploy makes the push fail without force: run it again. `deploy_site.mjs` keeps `gallery/` on gh-pages.
