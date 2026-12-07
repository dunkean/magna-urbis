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

To show the town quickly, the iframe generates a relief cropped tightly around it
(the map is 40 % of the width of a regular single-town import, with a minimum of
1 km). The preview cannot be panned or zoomed out beyond the generated map. By default
the iframe does not compute land use (see **Fields and orchards**): opening the town in Magna Urbis from the
**Open in Magna Urbis** link computes its full land use, including fields, forests
and natural cover.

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
- **Settlement form**: "Automatic (village, spread town, town or city)", the FMG band of the burg's population (see [AZGAAR_IMPORT.md](AZGAAR_IMPORT.md)), or a forced `village`, `spread-town` or `town` (below 20,000 inhabitants only; a stored choice is ignored for a city).
- **Map size**: the space generated around the town, `normal` (default), `wide` or `large`. The FMG shore and road network are traced for that extent, so a town near the sea may become coastal at `large`.
- **Fields and orchards** (off by default): the detailed view computes the town's land use on demand (fields, orchards, natural cover and woods) and lays the Painted map trees from it. Off, the preview stays on its fast path without land use.

A change regenerates the preview (culture, form and size change its caches; the colored plan comes first) and is carried by the "Open in Magna Urbis" link, so the studio opens the same town at the same extent. The frame resolves the options from, strongest first:

1. the choice just made in the frame (`muOptions=<JSON object>` in the frame's own fragment, `{}` for the defaults);
2. the payload field `magnaUrbis`, which FMG stores in its `.map`: `{ "format": "fmg-burg-v1", "i": 12, …, "magnaUrbis": { "culture": "hanseatic", "form": "spread-town", "size": "wide", "landuse": true } }`;
3. the frame's local storage, keyed by the burg's seed (FMG map seed and burg id); partitioned or blocked storage is tolerated;
4. the defaults.

Default values are omitted everywhere (`size: 'normal'`, `landuse: false`, the automatic culture and form), and unknown values are ignored. Once the host has identified itself (the `magna-urbis:frame-state` handshake), a change is also posted to it:

| Direction | Message |
| --- | --- |
| frame → host | `{ type: 'magna-urbis:burg-options', burg: <payload i>, options: { culture?, form?, size?, landuse? } \| null }` (`null`: every option back to its default) |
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

FMG integration points (upstream checked at `74136292b8012abe0d57a11ac7780ddc43d9433d`):

- `src/model/political/burgs-generator.ts`: add a `magna-urbis` provider to `getPreview` and a
  method returning the `{link, preview}` pair above.
- `src/controllers/political/burgs/burg-group-editor.ts`: add the provider to the preview selector.
- `src/controllers/political/burgs/burg-editor.ts` already embeds `preview` and opens `link`
  externally. For the Magna Urbis provider, let the iframe handle pointer and wheel
  navigation and add `allow-popups allow-popups-to-escape-sandbox` to the existing sandbox
  permissions so its editor link can open the full studio. Keep the FMG editor's own
  open action as another way to reach the studio. Custom burg links retain priority.

The fragment supports at most 65,536 decoded characters. Invalid payloads display an error in
the iframe. No geometry import or terrain-constrained river tracing is added in this step.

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
