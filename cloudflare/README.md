# Magna Urbis hosting

## Static preview while GitHub Pages serves production

Run **Verify the static Cloudflare preview** manually from `main`. It stages the
current `gh-pages` snapshot on `magna-urbis-static-preview.magna-urbis-dunkean.workers.dev`.
`wrangler-static-preview.toml` has no script entry point, R2 binding, or production
domain. `_headers` supplies COOP, COEP and CORP. Static redirects preserve published
download paths and send the browser to the separate public download bucket on
`assets.magna-urbis.org`. Objects use content-addressed keys and cacheable `.bin`
names, with the original content type set in R2. The public bucket contains only
downloads already distributed on GitHub Pages.

The workflow checks every redirect, CORS response and unique SHA-256, then tests
real city generation in Chromium for isolated and ordinary iframe hosts. It also
fetches samples from R2 inside the isolated iframe. Production cutover should use
this assets-only configuration and a zone-level redirect for `www`. The previous
**Publish web to Cloudflare** workflow stays disabled because it uses the old
routing that invokes Workers and can reattach the production domains.

## Previous Worker deployment

GitHub remains the source and build system. Cloudflare Workers Static Assets serves
the published V2 site; the private R2 Standard bucket `magna-urbis-web` holds every
distilled model weight (including chunks below 25 MiB) and every other file over
25 MiB. The Worker serves these files under their existing same-origin URLs.
`v1.magna-urbis.org` remains on its separate GitHub Pages site.

## Automatic publication

The **Publish web to Cloudflare** workflow runs on a push to `gh-pages` or by manual
dispatch from `main`. The existing `web/scripts/deploy_site.mjs` publication copies
the workflow into the root of `gh-pages`, including for `next` and `test`.
Push with the dunkean token: GitHub's built-in `GITHUB_TOKEN` cannot trigger a
second workflow; a publisher using that token must explicitly dispatch this one.
Repository Actions secrets are `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
The token needs Workers Scripts Write and Workers R2 Storage Write in the account.
Production custom domains are explicit in both Wrangler configurations, so later
deployments retain the site and `www` redirect bindings. The registrar's nameservers
are separate and never changed by the deployment workflow.

The workflow checks out the exact `gh-pages` push commit (or the current branch
head on manual dispatch), verifies the full reconstructed models, chunk hashes
and neural runtime hashes, uploads immutable content-addressed R2 objects, then
publishes the new Worker version. It checks all R2 paths and downloads representative
large WASM, small weight and large weight files to verify their SHA-256 after deploy.
Chromium then generates a real city in a cross-origin iframe: the isolated host
must report `crossOriginIsolated=true` and `data-wasm-mode=threads`; the ordinary
host must finish with the single-thread fallback. This check runs on the Linux
Actions runner without using a local GPU. HTTP checks cover the workers.dev address,
the production domain, the `www` redirect with path/query preservation, and V1.
Static assets get isolation headers through `_headers`, so ordinary static
requests do not invoke the Worker. Directory fallbacks and R2 responses are handled
in the Worker. All existing model paths and manifest hashes stay intact.

Do not delete R2 objects still referenced by retained Worker versions. Rollbacks
restore the old Worker and static assets; their R2 objects must remain available.
Current free quotas include unlimited static requests, 100,000 Worker requests/day,
10 GB-month R2 storage, 1 million Class A and 10 million Class B operations/month.
R2 egress has no data-transfer charge. This is not an unlimited request allowance.

## Local checks and deployment

```sh
cd cloudflare
npm ci
printf '{}\n' > large-assets.json
npm test
python3 stage.py /path/to/gh-pages-checkout --no-upload
# With CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in the environment:
python3 stage.py /path/to/gh-pages-checkout
npx --no-install wrangler deploy
python3 verify.py https://magna-urbis.magna-urbis-dunkean.workers.dev
```

Staging never modifies the source publication checkout. Generated deployment
manifests, assets, `.wrangler` state and node dependencies are ignored by Git.

## Domain migration and recovery

Production switched on 2026-12-08: the active Cloudflare zone uses
`elaine.ns.cloudflare.com` and `igor.ns.cloudflare.com`. The apex is attached to
`magna-urbis`, and `www` to `magna-urbis-www`. The zone uses Full (strict) TLS and
redirects HTTP to HTTPS. The registrar remains Namecheap; `v1` remains DNS-only
on its separate GitHub Pages site.

Before changing nameservers, save the existing Namecheap DNS records, check
DNSSEC/DS, and copy every record to the Cloudflare zone with web records initially
DNS-only. The registrar and renewal remain with Namecheap. Once the Cloudflare
zone is active and the workers.dev checks pass, attach `magna-urbis.org` and `www`
as a custom domain on the main Worker. Attach `www.magna-urbis.org` to the separate
`magna-urbis-www` redirect Worker (`wrangler-www.toml`), which preserves the path
and query. This uses the existing Workers permissions without requiring zone
redirect-rule permissions. Only `www` redirects invoke this small Worker; ordinary
apex static requests remain free and unlimited. Preserve `v1` as DNS-only to
`dunkean.github.io`.

Keep the GitHub Pages custom domain and HTTPS configuration during migration.
To roll back hosting, detach the Worker custom domains and restore the saved
GitHub A/CNAME records. The test/next preview folders remain part of the same
deployment and same origin as the root studio.

The parent FMG page must itself use COOP `same-origin` and COEP `require-corp`,
and delegate `cross-origin-isolated` to the cross-origin iframe. These response
headers allow isolation but cannot make an unisolated parent page isolated.
