# Web tests: three tiers

The whole web suite (`web/tests`, Vitest) takes about 4.4 h on the main workstation, and the culture invariant suites alone about 1.5 h. Run the tier that matches the change; keep the full run for releases.

All commands run from `web/`.

| Tier | Command | When | Duration |
| --- | --- | --- | --- |
| smoke | `npm run test:smoke` | After every fix or batch, before a commit | about 7.5 min (12 workers) |
| changed | `npm run test:changed` | Before a commit that touches tested code, in addition to smoke | from seconds to hours (depends on the files) |
| full | `npm run test:full` | Before a desktop release or a large refactor only | about 4.5 h |

## smoke

`npm run test:smoke` runs `vitest.smoke.ts`:

- the `fast` project (every test file except the `slow` list in `vitest.workspace.ts` and `tests/timing`);
- the four culture invariant suites (`tests/urban.cultures.{hamlet,village,town,city}.test.ts`) reduced to a fixed sample: seed 1 of two cases per size, one for cities (`SMOKE_SAMPLE` in `tests/cultureCases.ts`).

It runs with 12 workers (`--maxWorkers=12`; the other tiers keep the 2 workers of `vitest.config.ts`); avoid running it while a Rust build holds the cores. Most of its time is the per-file module load of about 630 fast files (about 3.5 s per file and worker), then the city case (about 100 to 140 s on one worker).

The sample catches a crash or a broken §6 invariant in the town generator. It does not certify every culture: a culture-specific change needs its own cases (see below).

The sample is selected by the environment variable `MU_TEST_TIER=smoke`, which the smoke project sets. Change the sample in `SMOKE_SAMPLE`; keep it small.

## changed

`npm run test:changed` runs `vitest run --changed origin/main`: test files changed since the merge base with `origin/main`, plus staged, modified and untracked files, plus every test that imports a changed source file (through the module graph). Fetch first (`git fetch`) so `origin/main` is current.

It does not see Rust-only changes: `rust/crates` lies outside the vitest module graph, and the WASM build it would import (`rust/pkg`) is git-ignored. After a Rust change, run `npm run prepare:v2` from `web/` to build `rust/pkg/wasm`, `rust/pkg/interiors`, `rust/pkg/wasm-threads` and the split preview package. Use `npm run prepare:v2 -- --no-threads` for desktop. Then run `npm run test:smoke`.

A change in a shared module (for example `src/gen/pipeline.ts` or `src/gen/urban/*`) is imported by most generation tests, so the related set can approach the full suite. In that case, restrict it:

```sh
npm run test:changed -- --project fast                 # related tests of the fast project only
npx vitest run tests/urban.walls.test.ts               # one file
npx vitest run tests/urban.cultures.city.test.ts -t "necropolis seed 1"   # one culture case
npx vitest run tests/urban.cultures -t "medina"        # one culture at every size and seed
```

Culture case names are `<label> seed <n>` (labels in `CULTURE_CASES`, `tests/cultureCases.ts`). Without `MU_TEST_TIER`, `-t` filters the complete case list.

## full

`npm run test:full` runs every project of `vitest.workspace.ts` (`fast` and `slow`), then the `timing` workspace on its own. Run it before a desktop release only, or overnight after a large refactor.

The partial scripts remain: `npm run test:fast`, `npm run test:slow`, `npm run test:timing`.

## Journeys

`node scripts/journeys.mjs --angle=d3d11` uses the new interface as a person does, in a real Chrome on the graphics card: it presses, draws, chooses, undoes, and looks at what a person would notice. Run it on the local page (Vite on 5180, engine on 8791) before a publication, and with `--url https://magna-urbis.org` after it.

Use `--web` for the WASM engine on a local URL. Add `--single-thread` to disable the WASM worker pool on a quiet run. For a separate local Rust service, set `MAGNA_JOURNEY_PORT` to its loopback port and omit `--web`. The large town, wall and zoom journeys have longer limits for their generation and inspection steps.

| Journey | What it does |
| --- | --- |
| `first` | From the empty page: relief, places, a road by hand, a smaller land, places again, towns |
| `culture` | The culture chosen under Generate reaches the towns when they are built again |
| `landscape` | With touch input and a 360 px high screen, Undo clears the open side panel at three phone widths |
| `large` | Build a bastide of 60,000 on 8 km, check the requested terrain backend, report stage times, tilt into 3D and check Atlas, Cadastre and Painted Map |
| `redrawWall` | Drag a curtain in a Khmer town of 1,200 on a 3 km map. Check that the edit stays pending until regeneration, then inspect the wall, gates and houses |
| `zoom` | Build a town of 900 on a 20 km map. Compare the eight ground, forest and road frames on the way in with the same frames after a two-second pause on the way out |
| `card:<level>` | Use the controls of a house, lot, block, quarter, town, wall, street, road, river, field and ground. The grid must change exactly one quarter. One undo must reverse both the town plan and the roads |
| `tool:<id>`, `tool3d:<id>` | Every control of a tool with a gesture on the map, flat, then in 3D for the brushes |
| `workshop` | Add a floor to a house in the workshop and apply it. The drawing stays in the settings and on the map after undo and redo, the edit of another house, and a save opened again. The code of the map is marked as not enough |
| `square` | Change a square outside programme reservations to housing, check for a building inside the old perimeter, then undo |
| `chain:<seed>` | Use seeded actions, check the selected entity in both views and wait for the workshop to load before returning to the map. After undoing the initial town build, redo it and compare the restored map |

A step fails on an error or a refusal, a control without effect, a tool that leaves the hand, an undo that does not give the map back, a progress shown twice, a map that stays in its fallback, or a wait of more than 12 s. A journey stops at 150 s. `--only first,card:House,chain:4` runs a few; pictures of the failures and `summary.json` go to `out/journeys`. One run at a time: it takes the graphics card.

When a defect is found by hand, add the step that would have shown it (`scripts/journeys/journeys.mjs`).

A long card resumes at its next control on a new visit to the same test town. Each visit keeps the 150 s limit. The runner writes `summary.json` after each journey. The shore brush chooses “Keep roads as they are” when water reaches a road. A rejected source crossing an existing channel must leave the map unchanged. The second click tries a different location.

To compare the two terrain backends on the large town, run `node scripts/v2_large_merge.mjs --web --single-thread --angle=d3d11 --url http://127.0.0.1:5180`. It drives the same journey twice, rejects unexpected fallbacks and records the worker's house merge separately. See the [rendering audit](design/AUDIT_PERFORMANCE_AFFICHAGE_FR.md) for the click and neural orbit measurements.

## Fast and slow projects

A test file that generates real worlds or towns (several seconds per test) belongs in the `slow` list of `vitest.workspace.ts`. The `fast` project should stay under a few minutes, because smoke runs it whole. To find slow files, add a JSON report to a run:

```sh
npm run test:smoke -- --reporter=dot --reporter=json --outputFile.json=out/smoke.json
```
