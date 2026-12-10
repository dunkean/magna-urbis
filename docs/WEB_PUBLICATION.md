# Web publication

Sources for both editions live in `dunkean/magna-urbis`. See the [detailed French runbook](WEB_PUBLICATION_FR.md) for all deployment options.

| Target | Public address | Distribution |
| --- | --- | --- |
| V2 | https://magna-urbis.org/ | GitHub Pages from `dunkean/magna-urbis`, branch `gh-pages` |
| V1 | https://v1.magna-urbis.org/ | `dunkean/magna-urbis-v1`, GitHub Pages |
| Experimental V2, when published | https://magna-urbis.org/next/ | `gh-pages`, `next/` |
| Test V2, when published | https://magna-urbis.org/test/ | `gh-pages`, `test/` |

`www.magna-urbis.org` redirects to the main hostname. The assets-only Cloudflare preview has its own manual workflow and test address. [Cloudflare preview guide](../cloudflare/README.md)

## Build and publish

Commit the source changes first. From `web/`:

```sh
node scripts/deploy_site.mjs v2
node scripts/deploy_site.mjs next
node scripts/deploy_site.mjs test
node scripts/deploy_site.mjs v1
```

Each target builds the committed `HEAD` in its persistent publication worktree. Uncommitted work in the main checkout is preserved and excluded. V2 root publication removes old `next/` and `test/` previews and preserves the `scientific/` reader. Each preview target replaces its own directory. These V2 targets share an origin, model cache and local storage. Publish changes to the illustrated atlas and catalogue separately using the [scientific documentation guide](scientific/README.md).

Before a compilation, coordinate the shared build window through the local `BUILD_COORDINATION.md` register, as required by the local project instructions. Reuse compatible WASM packages. The publication worktree retains dependencies, Cargo artifacts and WASM packages between builds; `--fresh` requests a full rebuild. Never publish `wasm-dev` packages.

`prepare:v2` builds the ordinary and multithreaded procedural WASM packages and houses. The public web build includes both procedural engines. A cross-origin-isolated browser uses the threaded package, with `coi-serviceworker.js` supplying isolation for the studio on GitHub Pages. Desktop preparation may omit it with `--no-threads`. Verify the public application and the Azgaar iframe after publication.

The V2 static check (`npm run test:v2:static`) must pass on the built distribution. Use only the adapter and launch settings allowed by the shared build register for local GPU checks. Update [the release notes](DESKTOP_RELEASE_NOTES.md) before publication and check the four latest changelog sections in the built app.

The V2 deployment publishes the current bundle. A tab still running a previous build may need to reload after publication. The V2 download menu lists the three latest desktop releases from GitHub Releases.

## Neural resources and offline behavior

Prepare the browser neural runtime and manifest in the main checkout with `npm run prepare:v2 -- --neural` when needed. This preparation requires the adjacent `../infinite_map` sources. Deployment reuses `rust/pkg/neural-web` and publishes the models in same-origin chunks with their sizes and hashes. The browser verifies the downloads and caches valid weights. See the French runbook for recovery and integrity checks.

Python/CUDA terrain and illustration services remain optional local modules, separate from static hosting. Desktop packages and native model assets are released through the [desktop GitHub Actions workflow](DESKTOP_RELEASE.md).

## Verify publication

Check the deployed source identity, public links and asset hashes, HTTPS redirects, threading and iframe isolation. GPU rendering and inference require separate hardware qualification.
