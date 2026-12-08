# Web publication

Sources for both editions live in `dunkean/magna-urbis`. See the [detailed French runbook](WEB_PUBLICATION_FR.md) for all deployment options.

| Target | Public address | Distribution |
| --- | --- | --- |
| V2 | https://magna-urbis.org/ | `gh-pages` artifacts, published to Cloudflare Workers Static Assets and R2 |
| V1 | https://v1.magna-urbis.org/ | `dunkean/magna-urbis-v1`, GitHub Pages |
| Experimental V2 | https://magna-urbis.org/next/ | `gh-pages`, `next/` |
| Test V2 | https://magna-urbis.org/test/ | `gh-pages`, `test/` |

`www.magna-urbis.org` redirects to the main hostname. The **Publish web to Cloudflare** workflow deploys V2 artifacts from `gh-pages`; model weights, including their small chunks, are served from R2 on the same origin. File hashes remain those of the published manifest. V1 keeps its separate GitHub Pages hosting. Domain configuration, deployment checks, quotas and rollback are documented in [cloudflare/README.md](../cloudflare/README.md).

## Build and publish

Commit the source changes first. From `web/`:

```sh
node scripts/deploy_site.mjs v2
node scripts/deploy_site.mjs next
node scripts/deploy_site.mjs test
node scripts/deploy_site.mjs v1
```

Each target builds the committed `HEAD` in its persistent publication worktree. Uncommitted work in the main checkout is preserved and excluded. V2 root publication preserves `next/` and `test/`; those targets replace only their own directory. These V2 targets share an origin, model cache and local storage.

Before a compilation, coordinate the shared build window through the local `BUILD_COORDINATION.md` register, as required by the local project instructions. Reuse compatible WASM packages. The publication worktree retains dependencies, Cargo artifacts and WASM packages between builds; `--fresh` requests a full rebuild. Never publish `wasm-dev` packages.

`prepare:v2` builds the ordinary and multithreaded procedural WASM packages and houses. The public web build must contain both procedural engines; a cross-origin-isolated browser uses the threaded package. Desktop preparation may omit it with `--no-threads`. Serve the required isolation headers and verify both the public application and the Azgaar iframe after publication.

The V2 static check (`npm run test:v2:static`) must pass on the built distribution. Use only the adapter and launch settings allowed by the shared build register for local GPU checks. Update [the release notes](DESKTOP_RELEASE_NOTES.md) before publication and check the four latest changelog sections in the built app.

The deployment keeps removed hashed assets for three days so an already-open page can still load its build. `assets-retained.json` records those retirements.

## Neural resources and offline behavior

Prepare the browser neural runtime and manifest in the main checkout with `npm run prepare:v2 -- --neural` when needed. This preparation requires the adjacent `../infinite_map` sources. Deployment reuses `rust/pkg/neural-web` and publishes its identified model assets with their hashes. Browser model downloads are verified and cached; see the French runbook for recovery and integrity checks.

Python/CUDA terrain and illustration services remain optional local modules, separate from static hosting. Desktop packages and native model assets are released through the [desktop GitHub Actions workflow](DESKTOP_RELEASE.md).

## Verify publication

Check the deployed source identity, public links and asset hashes, HTTPS redirects, threading and iframe isolation. The Cloudflare workflow performs production health checks; deployment configuration and troubleshooting live in the [Cloudflare guide](../cloudflare/README.md). A successful build alone does not qualify GPU rendering or inference.
