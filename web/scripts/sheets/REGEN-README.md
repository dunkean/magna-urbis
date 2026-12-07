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
- Satellite, Parchment, Illustration and Satellite Painted take about 90% of the 575 2D views. Cadastre, Atlas and Topographic share the rest, all on the inland 2D far view. Illustration uses the qualification's custom Parchment ground look with the fantasy watercolour or ink variant.
- The seeded 2D season draw targets 20% winter, 20% spring, 30% summer and 30% autumn and gives every style all four seasons. Each of the 460 extra 3D views shares its 2D view's terrain, settlement, style, season and Illustration variant.

## Capture after supervisor approval

Register the service PIDs and capture window in the shared `D:/workspace/self/magna-urbis/BUILD_COORDINATION.md` before using the GPU. Use the supervisor's native engine copy in `web/out/engine` on port 8791. Run the Python neural service on port 8793 with `CUDA_VISIBLE_DEVICES=0`. Verify with `nvidia-smi` that the service allocates on the RTX 4090 at PCI `01:00.0`.

Serve V2 from this worktree's `web/` with the existing WASM packages.

```powershell
npx vite --config vite.v2.config.ts --host 127.0.0.1 --port 5191 --strictPort
```

Run the driver from the repository root.

```powershell
node web/scripts/sheets/regen.mjs --capture
```

The driver waits for Cargo, exports a decor with a context-specific terrain seed, then captures through the V2 test hook once each frame settles. It uses one Chrome page at a time, cores 9–23 and the RTX 4090 (ANGLE device `0x2684`). On Windows it defaults to D3D11. Use `--angle=vulkan` to choose Vulkan and `--fresh-profile` for a cold profile. `V2_BASE` defaults to `http://127.0.0.1:5191`.

Use `--rows european-organic--village,european-organic--inland,european-organic--coast` for a subset. Run the same command again to resume, or pass `--redo` to reshoot selected contexts. A different `--gen <tag>` generates fresh decors and puts the new PNGs in their own directory. The default generation tag is `01`. Completion and camera reports live in `state/` beside the plan. Stop services by PID and mark the window released in the shared register.

The capture driver allows up to 25 minutes per browser context and 8 minutes per view. A timeout closes Chrome, records any skipped views in the row report and moves on to the next context. A resumed run retries failed contexts.

## Gallery

Build the gallery from the completed capture directory with Python and Pillow.

```powershell
python web/scripts/gallery.py
```

The builder writes `web/out/debug-grid/gallery/index.html` and local JPEGs. Use `--grid <path>` for another capture directory, `--preview` to inspect the plan and captions with placeholders for pending captures, and `--capture-date YYYY-MM-DD` to show the capture date in English. The static page groups the five 2D and four 3D views by culture and filters individual images by dimension, style, season, biome and culture.

The supervisor publishes the completed gallery using `web/scripts/deploy_gallery.sh`. The script checks that the gallery links only to its images, the app and public documentation.
