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

It does not see Rust-only changes: `rust/crates` lies outside the vitest module graph, and the WASM build it would import (`rust/pkg`) is git-ignored. After a Rust change, rebuild the WASM (`node scripts/v2.mjs prepare` from `web/`), then run `npm run test:smoke`.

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

## Fast and slow projects

A test file that generates real worlds or towns (several seconds per test) belongs in the `slow` list of `vitest.workspace.ts`. The `fast` project should stay under a few minutes, because smoke runs it whole. To find slow files, add a JSON report to a run:

```sh
npm run test:smoke -- --reporter=dot --reporter=json --outputFile.json=out/smoke.json
```
