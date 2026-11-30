# Regenerate the v7 review sheets

The maintained drivers and their input tables are in `web/scripts/sheets/`. Towns and megacities use the V2 test hook to generate from saved decors, set each preset and camera, then wait for a complete frame before capture. Direct captures go to `web/out/planches-styles-v7/` by default. Use `OUTDIR` to redirect them to an absolute path or a path relative to the repository root.

## Plan and run

From the repository root, write a deterministic plan without starting a browser or contacting services.

```powershell
node web/scripts/sheets/regen.mjs --plan-only --out web/out/v7regen
```

For a capture run, serve V2 from `web/` with the existing WASM packages.

```powershell
npx vite --config vite.v2.config.ts --host 127.0.0.1 --port 5191 --strictPort
```

Run from the repository root with the native engine on port 8791 and the Python neural service on 8793 for neural decors. The browser driver selects ANGLE Vulkan with GPU device filter `0x2684` and checks for an RTX 4090 before capture. Verify that the Python service also uses the RTX 4090 before running neural rows. Coordinate the capture window in the shared build register.

The sheets, render board, season sheet and V2 probes reuse Chrome profiles under `web/out/chrome-profiles/`. On Windows, `--angle=d3d11` selects the D3D11 profile with the current RTX 4090 adapter LUID. WebGPU capture modes also verify Dawn's PCI device ID before loading V2. Use `--fresh-profile` for a temporary profile and a cold Chrome shader cache.

Each persistent profile is locked until its browser closes and its final origin manifest is written. For overlapping capture processes, set a distinct `--profile-worker=<name>` or `MAGNA_CAPTURE_PROFILE_WORKER` for each worker and reuse those names on later runs. Worker names use lowercase letters, digits, hyphens and underscores. If a process was forcibly stopped, remove its adjacent `.lock` directory only after checking that both the runner and Chrome using that profile have exited.

```powershell
node web/scripts/sheets/regen.mjs --out web/out/v7regen
```

- `V2_BASE` selects the V2 server. The default is `http://127.0.0.1:5191`.
- `--sections village,ville` and `--rows village--medina` limit the run. The three million-inhabitant cities are opt-in through `--sections mega1m`.
- `--gen <tag>` selects the decor ID and seed prefix. Use a new tag to generate fresh relief for every row.
- `--redo` reshoots selected rows. A normal resume skips completed rows and reuses decors already present under `web/decors/`.
- The scheduler runs one browser page at a time, waits while Cargo is active, and defaults to logical cores 9–23 and 14 GB free RAM. The controls are `--affinity`, `--min-free-gb`, and `--no-cargo-guard`.

The plan assigns one decor and one season per row, with a deterministic mix of procedural and neural relief and a rotation of V2 presets. Illustration is hidden. Most shots use Satellite or Satellite Painted. The remaining presets are Parchment, Topographic, Atlas and Cadastre. The plan shows the exact source and style for each row.

## Inputs and evidence

- `regen.mjs` writes `regen-plan.json`, exports missing decors using `../export_decors.mjs --set biome`, and runs each selected row through `run.mjs` or `megapoles.mjs`. Both runners read the row's inputs from `V7ROW` when `V7REGEN=1`.
- `v2drive.mjs` drives town captures. `shot-frame.mjs` hides overlays. The megacity driver uses the decor's seed and records the settled camera for each view.
- `cultures.json`, `environments.json`, `forms.json` and `utility.json` supply the sheet's row and placement data.
- The regeneration directory holds `status.json`, `regen.log`, per-row and decor logs under `logs/`, and completion markers under `state/`. Each scale directory holds images and a merged `report.json`.
- The direct runner and regeneration locks live under `web/out/planches-styles-v7/`. Generated captures, logs and earlier driver backups stay under `web/out/`.

The PNGs are inputs to the v7 review artifact. Existing image consumers still read the captures from `web/out/planches-styles-v7/`.
