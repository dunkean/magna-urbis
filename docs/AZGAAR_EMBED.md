# City iframe preview

`embed.html?preview=1` displays a lightweight atlas plan over biome-colored ground. Line widths follow the size the town
takes in a small frame, so walls and main streets stay readable there (`cityEmbedCompact.ts`, `planWidths`).
The frame shows land, water and regional roads first. The first street and block drawing sets `data-state="ready"`.
Villages can also show this draft. The engine may still adjust a district or wall as it checks access and capacity.
The completed map sets `data-detail="ready"`. Only this final geometry is cached.
It stops there, without textured terrain, trees, fields, orchards or detailed roof materials.
Wheel zoom and drag panning work inside the map.
There are no buttons, options, floating overlays or host messages. The host uses its standard preview behavior
and opens the separate city link in the studio. The standalone demo retains population and random
city controls outside its own iframe.

The preview uses the same physical terrain, seed and plan recipe as the console burg import.
Its default wide extent is the full import extent. Imported FMG roads are routed over the local
terrain while retaining their map entries; rivers retain their entry/exit and confluence guides.
Plains receive a deterministic physical layer of gentle undulations and low knolls, fading out
around the measured coast. The same seed and options reproduce the same results.

The first display uses the generated plan vectors, cached when browser storage is available.
Reserve blocks stay open in the lightweight display.
Reopening, zooming and panning reuse those live vectors without repeating generation or requesting
a detailed world. Towns from 20,000 inhabitants show their first block plan; the studio resumes
buildings on those same blocks. Physical terrain resolution, erosion and layout inputs are unchanged.

The region retains the FMG town and its population, with ordinary rural destinations (farms, mills, inns and other isolated establishments where terrain permits). When the payload tells the ways of the burg, they are the only regional roads: no exit is added, nor a track to a farm or a quarry. Empty `roads` and `trails` say that no way leaves the burg, which then keeps one lane. Preview and studio use the same seed and destinations, keeping the town approaches and plan consistent. The studio adds land use, farms and any small farm groups; the lightweight preview does not draw them. Reopening the same inputs with the same engine version reproduces the region even without a cache.

## Keep the frame between towns

The engine takes seconds to load the first time. Two habits of the host avoid it, and need no message:

- Keep one iframe and only change its fragment: `frame.src = 'https://magna-urbis.org/embed.html?preview=1#burg=…'`. The page is not
  reloaded, and the next town starts on the engine and shaders already loaded. It stays ready for two minutes after a town.
  A burg may be chosen while another is being made: the former stops at the end of its current stage and the engine stays loaded.
  Only a stage that still runs 1.5 seconds later is cut short, and the engine then starts again. A burg made recently comes from
  the browser's storage and replaces the drawing at once.
- Open the frame early on `embed.html?preview=1`, without a burg: it loads the engine and waits for the first fragment.

A new iframe for each town works too, and starts the engine again. Desktop Chrome and Edge from 137 run the engine on several
threads (see Runtime).

## Standard integration

The active tuning file is [`fmgCultureMapping.json`](../web/src/v2/externalCity/fmgCultureMapping.json).
`profiles` directly defines each family's primary cultures, rare variants and conditions. `selection.rareChance` caps the total rare probability at 10% by default; Naval does not make Venetian a dominant choice.
The [tuning guide with JSON examples](FMG_CULTURE_MAPPING.md) explains weights, fantasy profiles, conditions, missing data and applying changes.
`cultureNames` and `baseAliases` identify families; `biomes` supports climate conversion; `density` separately controls density.
Explicit MU choices override automatic conversion. Rebuild after editing the JSON; its rules apply to script imports and previews together.

```html
<iframe title="City map" src="https://magna-urbis.org/embed.html?preview=1&amp;name=Brackenford&amp;population=2500&amp;seed=12340007&amp;coast=0&amp;river=0&amp;walls=1" sandbox="allow-scripts allow-same-origin" style="width:440px;height:320px;border:0"></iframe>
```

Pass the host locale explicitly with `lang=fr`, `lang=pt-BR`, etc. Without it, the supported browser
locale is used. Without `preview=1`, the endpoint redirects to the full studio and carries the
same burg payload. Culture and editing controls belong to that studio.

Flat parameters accept the existing Watabou fields: `name`, `population` (people), `size`, `seed`,
`river`, `coast`, `walls`, `citadel`, `urban_castle`, `plaza`, `temple`, `shantytown`, `farms`, `hub`
and `sea`. Optional FMG context includes `capital`, `port`, `elevation` (metres), `temperature`
(°C), `precipitation` (mm/year), `culture`, `cultureBase`, `cultureType`, `biomeId` and `biome`.
Boolean values accept `0`/`1` and `false`/`true`. These flags describe constraints; use the payload
below to carry measured geographic context.

## Open a town at a growth stage

See [Opening a town at a selected growth stage](FMG_HISTORY_AND_DATED_EDITS.md) for examples, project persistence and the proposed handling of dated edits.

Set `populationFrom` in the query string or at the root of a `fmg-burg-v1` object to grow the original settlement to `population`. To request multiple dates on the same terrain, keep `populationTarget`, the seed, the geography and the remaining options fixed. Only change `population`.

```text
embed.html?seed=12340007&name=Brackenford&cultureBase=English&coast=0&river=0&populationFrom=200&populationTarget=20000&population=15000
```

This opens the studio at 15,000 people with a slider spanning 200 to 20,000. Add `preview=1` for the iframe. The values are whole numbers of people, the current population must fall inside the range and the endpoints must be distinct. Without an explicit target, the current population sets the upper bound. Reopen a saved project to retain manual edits. A fresh link regenerates the town.

For regional imports, supply the optional bounds on each burg. Both bounds are in people. Raw `.map` population still uses FMG points and the source map’s population scale and urbanization rate.

## Reopen an edited town

The studio keeps a town opened from an Azgaar link once the user edits it: the whole project is saved in IndexedDB
(`linkedTowns.ts`), under the link's seed, about 1.5 s after each edit. The same link then opens the edited town.
If the link's data changed since (population, walls, name...), the studio asks which version to open: an edited one, or a new one
made from Azgaar's data. Edited versions stay until the user deletes them; there is no automatic eviction.

The iframe preview always shows the unedited town: browsers give a third-party frame its own storage, so it cannot read
what the studio saved. Edited towns do not follow the user to another browser or device; use the project file for that.

## Geographic payload

Send the console export's `fmg-burg-v1` JSON in the URL fragment. Coordinates in `network.rivers`
and `network.landRoutes` are kilometres east/south of the burg. Their optional `local` samples
retain the near-town directions when the world map is coarse. Rivers support `town`, `joins`,
`source`, widths and names. The shoreline carries a sea bearing, samples and distance/scale.
The existing [import guide](archive/studies/AZGAAR_IMPORT_FR.md) describes the source format.

```js
function magnaUrbisLinks(data) {
  const link = new URL('https://magna-urbis.org/embed.html');
  link.searchParams.set('lang', document.documentElement.lang);
  link.hash = new URLSearchParams({ burg: JSON.stringify(data) }).toString();
  const preview = new URL(link);
  preview.searchParams.set('preview', '1');
  return { link: link.href, preview: preview.href };
}
```

A flat link such as the one above is enough: no console prompt, clipboard, full-map export, cross-origin DOM access or
host controller is required. The payload adds the real course of rivers, roads and shore.

The decoded payload is limited to 65,536 characters. The provider sends burg/cell metadata without
the survey if it exceeds that bound. An optional `magnaUrbis` object can specify `culture`, `form`
or `size` programmatically. The frame uses this explicit payload, with no hidden browser preference
overriding it. Invalid payloads display an error.

The optional `group` field selects a specialised plan for `fort`, `monastery`, `caravanserai` and
`trading_post`. The same plans can be selected in the studio under **Settlement form**. Both the
preview and the studio use the same group, population and terrain inputs.

Below 20,000 inhabitants, `fort` uses connected fortified courts with internal lanes and barracks.
The arrangement responds to the seed, site, population and culture. `monastery` reserves a central
monastic complex. `caravanserai` selects an isolated complex below 40 inhabitants and a caravan
village from 40. `trading_post` selects a landing hamlet for a port and a market village otherwise.
The studio also offers a settlement centred on a coaching inn and a garrison role for a city quarter.

## Runtime and validation

The WASM threads need a cross-origin-isolated document. GitHub Pages sends no such header, so the first frame registers
`embed-isolation.js`, a service worker for `embed.html` alone, which adds
[`Document-Isolation-Policy: isolate-and-credentialless`](https://wicg.github.io/document-isolation-policy/) to the frame's
document. That first frame then reloads itself once, before it loads the engine (`web/src/v2/embedIsolation.ts`): the host sees one
more `load` event, on a visitor's very first town only. The host page needs no header and no `allow` attribute. Firefox, Safari,
phones and browsers that block third-party storage keep the single thread. The assets-only Cloudflare preview workflow checks both isolated and ordinary hosts.
[Web publication and hosting](WEB_PUBLICATION.md)

The frame compiles the full threaded WASM module as it downloads and shares it with the worker pool.
For comparison, `engine=split` requests the older two-file package when available. It can block several
workers as each loads the second file on its first call to a deferred function.

On an isolated desktop with at least eight logical CPUs, an empty frame also makes a small internal hamlet,
so that every stage has run once. It draws and caches nothing. Selecting a burg abandons it at the end of its
stage. A frame opened with a burg goes straight to the requested town. Idle workers stop after two minutes.

A worker that dies is started once more without threads, for the same burg. Without WebGL, or when its
context breaks or stays lost for three seconds, the frame draws the simplified Canvas 2D plan.

For compact previews of at least 1,000 residents with six or more WASM threads, the engine can
start estimating housing capacity while it generates terrain. It simulates reference districts
at several densities. The site survey still runs and any changed probe key triggers a fresh
calculation. This preparation skips growth links.

For internal native profiling, the loopback-only `profile=local` parameter uses the existing
local V2 engine. `threads=off` explicitly selects single-thread WASM for browser checks.

```sh
cd web
npm run build:v2
node scripts/v2_embed_check.mjs
node scripts/v2_embed_check.mjs --town
node scripts/v2_embed_profile.mjs --site=dist-v2 --mbps=40 --runs=3
```

The check serves the built bundle under a subpath and a passive sandboxed iframe on a second
origin. It checks automatic lightweight rendering, absence of controls, cache reuse, resize,
worker shutdown, invalid input, the standard studio link and the four changelog versions.
Reports and captures are written to `web/out/city-embed/`. `MAGNA_TEST_GPU=0` selects software
rendering. The shared driver checks for an RTX 3090 or 4090.
`hostToTownMs` runs from the host setting the frame URL to its first visible town, including any isolation reload.
`firstStep` identifies that drawing. Land alone does not count. `completeMs` starts with the last document or burg change.

The default first village has 300 residents. Use `--town` for a fresh Chrome profile opening
Brackenford with walls and 2,500 residents. The report's `cold.streetsMs` measures work from
the regional map to the first street draft. `cold.layoutMs` includes that work and the rest of
the layout stage. `cold.capacitySubmittedMs` records when the worker submitted the reference
districts for simulation, measured from the start of request processing.

`v2_embed_profile.mjs` times what a person waits for: a first visit, the next burg, a burg already seen, a burg chosen while
another is made, a new frame, and frames opened in advance. `--site` takes a built folder or a published address, whose files
pass through a relay with the chosen speed (`--mbps`, `--latency`). It writes `web/out/city-embed/performance-<host>[-<query>].json`.
`v2_embed_cpu_profile.mjs` samples the worker during the street layout.
