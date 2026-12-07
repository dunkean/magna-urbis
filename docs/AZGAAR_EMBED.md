# City iframe preview

The V2 build includes `embed.html`. The fitted 2D map uses real streets, walls and
building footprints from the V2 Rust generator. Resizing redraws that geometry at
a uniform scale. The preview offers two views: the instant **colored plan** (land,
water, blocks, buildings, walls and roads, on a background that follows the town's
climate and biome) and the detailed **Painted map**, which shows the Satellite ground
(at Light quality for speed) with the Painted map town on top, including full-detail
roofs. Painted map replaces the former fast and painted satellite views. The current
plan stays visible while the Painted map is being prepared. Detailed architecture is not
generated in the iframe; it stays in the full editor. The **Open in Magna Urbis** link
opens the studio in the full Satellite look at high display quality.

The preview defaults to wide, 70 percent of the width of a full import for a typical burg. The colored plan skips land use. The detailed view adds fields, orchards, forests and natural cover. The map has a visible frame, with FMG roads in ochre and dashed trails.

The public endpoint is `https://magna-urbis.org/embed.html` after publication.
For an internal native performance run, start the existing V2 engine and open
`http://127.0.0.1:5174/embed.html?profile=local&preview=1&name=Brackenford&population=2500&seed=12340007&walls=1`.
The explicit local profile is accepted on loopback only. The ordinary web preview
uses browser WASM. A cross-origin-isolated preview can use WASM threads. Add
`threads=off` to test a single thread. Ordinary FMG frames use the single-thread
runtime. Reopening the same browser preview reuses its packed vector geometry when
storage is available, so it can redraw at any size without rerunning the engine.

The standalone test page hosts a small cross-origin iframe with external population and randomization controls. Switch between the colored plan and the Painted map. At 20,000 inhabitants the first plan shows city blocks instead of buildings. The camera is saved automatically after navigation settles.

### Locale and floating preview

Pass the host document's language in the preview URL, including regional tags such as `pt-BR` or `zh-TW`. Without a host preference the preview uses the browser's preferred supported language. The full-editor link carries the selected language.

The optional host adapter enables the maximize icon inside the frame. It floats the existing iframe above the host and docks it on an outside click, Escape or a second click of the icon. Keep the adapter alongside the host's scripts and call its cleanup function when removing the burg dialog.

```js
import { mountCityEmbedOverlay } from './city-embed-host.js';

const url = new URL(preview);
url.searchParams.set('lang', document.documentElement.lang);
iframe.src = url.href;
const disposeOverlay = mountCityEmbedOverlay(iframe);
```

### Burg options

The rail's options button (gear) opens a small panel:

- **Culture**: "Automatic (culture name)", the importer's own pick from the FMG name base, culture type, biome and relief, then the Magna Urbis cultures in three groups: Fantasy (Underdark cultures included), Medieval and ancient, Modern and futuristic. The toponym language stays the source's.

A culture change regenerates the preview and shows the colored plan first. The Open in Magna Urbis link keeps the same town and extent. The frame resolves its options from, strongest first:

1. the choice just made in the frame (`muOptions=<JSON object>` in the frame's own fragment, `{}` for the defaults);
2. an optional `magnaUrbis` field supplied by a host in the payload, for example `{ "culture": "hanseatic", "form": "spread-town", "size": "wide" }`;
3. the frame's local storage, keyed by the burg's seed (FMG map seed and burg id); partitioned or blocked storage is tolerated;
4. the defaults.

Settlement form follows burg population. Explicit saved sizes and forms still apply. The proposed FMG adapter uses the handshake for floating previews and leaves option persistence to Magna Urbis. Other hosts can receive an option change after the `magna-urbis:frame-state` handshake:

| Direction | Message |
| --- | --- |
| frame → host | `{ type: 'magna-urbis:burg-options', burg: <payload i>, options: { culture?, form?, size? } \| null }` (`null`: every option back to its default) |
| host → frame | `{ type: 'magna-urbis:burg-options-saved', burg, options }` once stored in the map |

The frame never waits for the acknowledgement and keeps its local copy after it. A host that stores the options writes them into the burg's next payload as `magnaUrbis` (or removes the field for `null`), unchanged: the frame sends only non-default values.

## Simple link

```html
<iframe title="City map" src="https://magna-urbis.org/embed.html?preview=1&amp;name=Brackenford&amp;population=2500&amp;seed=12340007&amp;coast=0&amp;river=0&amp;walls=1" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" style="width:440px;height:320px;border:0"></iframe>
```

`preview=1` displays the 2D town map and the **Open in Magna Urbis** link.
Without `preview=1`, the same endpoint opens V2 in the current tab. The iframe link
opens V2 in a new tab. Both hand the original burg constraints to the regular city
importer. The full terrain can change where streets and buildings are laid out.

Flat query parameters reuse the existing Watabou city importer:

- `name`, `population` (people), `size` (Watabou size, used only when population is missing), `seed`.
- `river`, `coast`, `walls`, `citadel`, `urban_castle`, `plaza`, `temple`, `shantytown`, `farms`, `hub`.
- `sea`: Watabou direction, 0 east, 0.5 north, 1 west, 1.5 south; mapped to the nearest coast side.
- Additional FMG context: `capital`, `port`, `elevation` (metres), `temperature` (annual mean °C at
  the burg), `precipitation` (mm/year), `culture`, `cultureBase`, `cultureType`, `biomeId`, `biome`.

Boolean parameters accept `0`/`1` or `false`/`true`. The shared importer determines which fields
affect generation: currently `plaza` and `farms` are parsed but do not force generation options,
`hub=1` requests four regional exits, and a coast angle is reduced to a cardinal side.
Missing parameters retain the importer's defaults. These links describe constraints, not an
exact terrain, coastline or river course.

## Recommended Azgaar PR: export payload in the fragment

Send the existing `fmg-burg-v1` object described in [AZGAAR_IMPORT.md](AZGAAR_IMPORT.md), directly
from FMG's burg/cell data. No console prompt, clipboard, full-map export, POST endpoint or
cross-origin DOM access is needed. A single city payload is small enough to use ordinary JSON;
the host adapter uses messaging only for the floating preview.

```js
function magnaUrbisLinks(data) {
  // data is the fmg-burg-v1 object, with population already scaled to people.
  const link = new URL('https://magna-urbis.org/embed.html');
  link.hash = new URLSearchParams({ burg: JSON.stringify(data) }).toString();
  const preview = new URL(link);
  preview.searchParams.set('preview', '1');
  return { link: link.href, preview: preview.href };
}
```

Example object:

```json
{
  "format": "fmg-burg-v1",
  "i": 12,
  "name": "Skarholm",
  "population": 5000,
  "mfcgSeed": "12340012",
  "capital": false,
  "port": true,
  "citadel": true,
  "walls": true,
  "plaza": true,
  "temple": false,
  "shanty": false,
  "type": "Naval",
  "elevation": 40,
  "temperature": 8,
  "precipitation": 900,
  "biome": { "id": 6, "name": "Temperate deciduous forest" },
  "river": false,
  "confluence": false,
  "coast": { "sea": 0.5, "water": "ocean" },
  "culture": { "name": "Norse", "base": "Nordic", "type": "Naval" }
}
```

Preserve the original seed as text: `burg.MFCG || mapSeed + String(burg.i).padStart(4, '0')`.
For inland burgs, send `coast: null` and `river: false` explicitly. An ocean `coast` may carry
`shore: { distance, points, km, unitKm }`: a sampled arc of the nearest ocean edge, `km` the
distance from the burg to it and `unitKm` the kilometres of one sample unit (FMG's distance scale
and unit). The shore is drawn at that real distance on the map actually generated; a burg that is
not a port and whose shore lies beyond that map is generated inland. Without `km`, only a port
(`port: true`) is coastal. An optional `network` carries the nearby FMG river, roads and trails
in the shore sample's local units (`river`, `roads`, `trails`). Newer exports add `unitKm` (the
kilometres of one local unit), `reachKm` and `rivers`: every FMG river within `reachKm` of the
burg (the largest map Magna Urbis imports for this population), clipped to that square, each
`{ id, name, type, widthKm, discharge, points, source, joins }` with `points` the course FMG draws
(its meandering, at most 64 points) in kilometres east and south of the burg, upstream to
downstream, `widthKm` FMG's drawn width near the burg (at the confluence for a tributary), and
`joins` the FMG id of the river it flows into at its last point, and `town: true` on the river of
the burg's cell. FMG positions are only as precise as its map pixel (`unitKm`), so Magna Urbis
uses them for topology and orientation: the town's river keeps FMG's course near the burg but runs
along the town's bank on FMG's side; a river joining it within about one FMG cell (or the river it
flows into) keeps FMG's angle and meets it beside the town. Other rivers are cropped at their
measured positions. Widths are
physical, from `discharge` (FMG's drawn width is cartographic), in FMG's ratios. Rivers are
labelled with their FMG name and type. Whenever the payload carries rivers, or says the burg has none, the terrain engine adds
no river, stream or lake of its own. `landRoutes` carries FMG's land roads and trails (including
those bypassing the burg) in the same kilometre coordinates. The preview clips these paths to its
selected extent and retains their bends and endpoints. For rich payloads, an optional
`mfcg` Watabou URL carries the existing size/road/farm hints. In a generator adapter inside
`Burgs`, obtain it from `createWatabouCityLinks`, **not** `getPreview`, which would recurse after
Magna Urbis becomes the selected provider. The fragment payload takes precedence over flat fields.

FMG integration points based on upstream `2f7c7742`:

- `src/model/political/burgs-generator.ts` selects the `magna-urbis` provider. Its adapter keeps local
  geographic sampling in `src/model/political/magna-urbis/`. The burg editor requests the local
  survey. Bulk operations, including CSV, use the lightweight link with burg and cell metadata.
- `src/controllers/political/burgs/burg-group-editor.ts`: add the provider to the preview selector.
- `src/controllers/political/burgs/burg-editor.ts` already embeds `preview` and opens `link`
  externally. For the Magna Urbis provider, let the iframe handle pointer and wheel
  navigation and add `allow-popups allow-popups-to-escape-sandbox` to the existing sandbox
  permissions so its editor link can open the full studio. The host can also open the studio
  from the burg editor. Custom burg links retain priority.

The fragment supports at most 65,536 decoded characters. The FMG adapter sends the compact payload
if the survey would exceed that limit. Invalid payloads display an error in the iframe.

## Threaded WASM

The public preview runs single-threaded on an ordinary FMG page. When the embed origin and host
both provide cross-origin isolation, the same URL can use Rayon automatically.

- Configure `Cross-Origin-Embedder-Policy: require-corp` on Magna Urbis's `/embed.html` and the
  same-origin worker scripts under `/assets/`, plus `Cross-Origin-Resource-Policy: cross-origin`
  on `/embed.html`. Use a header-capable HTTPS proxy or host. The current GitHub Pages origin
  serves the files but does not expose a custom response-header configuration.
- An isolated FMG page serves `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: require-corp`. The Magna Urbis iframe delegates
  `allow="cross-origin-isolated"`. If the host declares a permissions policy for this feature,
  it includes `Permissions-Policy: cross-origin-isolated=(self "https://magna-urbis.org")`.
- Qualify with a fresh browser session. Inside the frame, check `crossOriginIsolated === true`
  and `document.documentElement.dataset.wasmMode === 'threads'` after generation. Check the
  existing Watabou providers before changing the main FMG page's COEP. A site-wide policy can
  block providers that do not return compatible headers.

See the [browser isolation guide](https://web.dev/articles/coop-coep#isolation_in_iframes).

## Validation

```sh
cd web
npm run build:v2
node scripts/v2_embed_check.mjs
```

The check serves a compressed production build under a subpath, with an FMG-sized iframe
on a second origin. It records first-plan and detail timings and bytes, checks phase order,
repeatability, resize, worker shutdown, invalid input and studio navigation from the iframe.
It also checks the four bundled changelog sections. Set MAGNA_EMBED_TEST_PROFILE=local to test the loopback native engine.
The default exercises browser WASM. Reports and screenshots are written to
`web/out/city-embed/`. Set `MAGNA_EMBED_TEST_LATENCY_MS` to add an HTTP response delay.
These are local measurements. The archived WASM generation profiles are documented in
[the previous handoff](HANDOFF_AZGAAR_EMBED_2026-11-19.md).
