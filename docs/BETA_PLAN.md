# Beta: one interface, direct editing, technical styles

Requested by the owner on 2026-12-24. Tag `before-beta-2026-12-24` (984d6008) is the state before this work.
**One commit per lot, never mixed**, so that any lot can be reverted alone (`git revert <hash>`); the hashes are listed at the end.

Mockups (approved): `web/out/mockups-beta/v2/*.png` and their `.html`; every setting and its place: `PARAMETERS.md`; code audit: `AUDIT.md`, same folder.

## Rules for every lot

- Nothing is lost: every current function, setting and window keeps a place. The full and simple interfaces stay reachable until the owner drops them.
- **An unedited map is generated exactly as before** (same towns, roads, land use) and every style other than the technical ones looks the same.
- Never slower: no per-frame upload, no work when nothing is selected. Compare frame times before and after.
- Direct: the shape follows the pointer at once. On release the cheapest correct update runs by itself. When only a heavier run would clean the result, keep the edit, say so, and offer the button (`web/src/v2/editFeedback.ts`).
- Every edit is one named undo step, is saved in the project, and makes the share code say "edited by hand" when the code cannot carry it.
- Works with a mouse and a finger. Texts are English in the source, registered, and translated at the end in one pass.

## Lots

| Lot | Content | Owns |
|---|---|---|
| A. Interface | New shell of the mockups (`?ui=beta`), light by default and dark as an option: tools, one card per object, breadcrumb, all settings with search and "changed" filter, every window inside, phone, named undo, automatic or pending update shown | `web/src/v2/beta/` (new), `page/entitySheet.ts`, `page/elements.ts`, `workbenchLayout.ts`, `simple/`, interface CSS |
| B. Town shapes | Handles on houses (move, turn, resize), lots (shared boundary moves both sides), blocks, quarters, walls; quick change of what a quarter becomes (housing, market, palace, cathedral, garden, nothing...); quarters and blocks left unbuilt by the generation can be selected and given a use | `shapeHandles.ts` (new), `contour*.ts`, `edits.ts`, `wallShape*.ts`, `page/house*`, `page/subdivisionInspector.ts`, `entityPick.ts`, `rust/crates/core/src/urban` |
| C. Land and places | Fields, orchards, paddies, forests, marshes as shapes: select, move points, change type, delete, add; isolated buildings placed on the map with the question "road or not"; a placed town gets roads to the other towns or off the map; construction layers (hydrology, soils, slope, climate, suitability...) shown one at a time over the map with an opacity | `landShapes.ts` (new), `constructionLayers.ts` (new), `zoneLayerTool.ts`, `page/standalonePlacement.ts`, `page/settlementAdd.ts`, `rust/crates/core/src/landuse`, `settlements/roads` |
| D. Technical styles | Cadastre, Atlas, Topographic, Minimal (and Blueprint, Engraving if worthwhile) made beautiful and useful for an amateur cartographer, at the same speed or faster | `web/src/render/style/`, `web/src/render/cartography/` |

## Shared pieces

- `web/src/v2/editFeedback.ts`: what is up to date after an edit, what waits, and the run that settles it. B and C report to it, A shows it.
- `web/src/v2/shapeHandles.ts` (lot B, first thing written): draws and drags handles for any ring or line. C uses it for land shapes.

## Commits

| Lot | Commit |
|---|---|
| Before the beta | 984d6008 (tag `before-beta-2026-12-24`) |
| "Double" fortifications use the engine's second wall | 559294a6 |
| Trees drawn twice in tilted views | 516b6c98 |
| A. New interface, first version (`?ui=beta`) | 0c963aef |
| D. Technical styles, first version | 4f307ae3 |
| C. Land shapes, roads of new places, construction layers (with the shape handles of lot B) | 04e55c46 |
| B. Town shapes and uses of quarters | 73723762 |
| A. Interface, second pass: cards, docked windows, land tools | 495c6b73 |
| C. Hand-set places kept through a generation, sharper layers | 2dc469b0 |
| B. Unbuilt ground and emptied quarters (engine and page) | ac008ede |
| D. Technical styles, second pass | 0f13021b |
| A. New interface, third pass | ec270a84 |
| Translations of the beta | 5e80ba7c |
| B. Quarter outlines at once, squares on open ground (engine and page) | be331ae8 |
| A. New interface, fourth pass: small trays, land picked on the map, missing controls, style pictures | 66eeac13 |
| Built pages start with the new interface | a7708af6 |
| Azgaar towns reopen with their edits; the preview inside Azgaar | c150979f |
| Fifth pass, repairs: finished maps after a reload, drawn rivers, imported buildings, moving towns | 13650bc6 |
| Fifth pass, tools: notes, export frame, film, tracing paper | 81ac86ea |
| Battlemaps ready to play, sheets to print | a59dd6b1 |
| Moved towns stay editable | 3234a86e |
| Large woods: local cuts, lighter handles and outlines | d19d6cb1 |
| Generation in steps beside the map, three colour themes, duplicate, walls picked on the map | f3977a95 |
| Editing by hand: roads, walls, inns, undo; battlemap units | 507f33b0 |
| Testers: towns kept after sculpting, half-finished drawings, undo of places and roads | f92713d7 |
| Testers: faster wooded battlemaps, illustration of the visible part | 7c24e440 |
| Testers: interface (covered bars, steps, export cancel, phone) | b5f1d2f6 |
| Bug hunter: persona and random walk | 38cd3bd2 |
| Hunters: shared undo, exact squares | fbfa7a8b |
| Hunters: waiting changes, recent maps, search, sheet title | 054e693b |
| Exports for Inkscape and Blender, closed doors, large maps, seed and people explained | 0f5d4851 |
| Painted lakes: only the lake painted | 6f2a568e |
| Renderer clean-up (revert alone if a style changed) | 348f15d3 |
| Cards: real causes of refused uses, waiting changes, phone road bar | 1b9685b2 |
| Style versions by season, relief and biome; explanations of the land and place settings | a21aa25a |

## Known defect, not changed

- A main street can end at the wall without a gate while a road waits outside the moat (map 40 km, seed `cmp-large`, 12,000 people, european-organic, hills; gate 746 near 33773, 4892: "no street crosses the curtain at the gate"). The 0.3.24 engine gives the same result for the same request: its other result came from the order of the towns. Replay: `port_case_replay web/out/beta/gate-case/case.json <out>` then `gates.py <out>`. A fix changes the gate rule of every walled town: separate lot, with before/after pictures.

## Fifth pass: three people at the table (2026-12-24)

Three people were played on the page: a game master drawing a campaign map, an amateur cartographer copying an old map, and someone importing their village to animate it in 3D. What stopped them was fixed first; then each got tools of their own.

| For | Tool | Code |
| --- | --- | --- |
| Game master | Notes with a sealed secret, session book, players' map with fog, screen for the players | `gameNotes.ts`, `beta/notes/` |
| Game master | Frame on the live map: battle tables, A4/A3 sheets, title, scale and north | `page/exportFrame.ts`, `beta/plate/` |
| Cartographer | Tracing paper to scale (ruler, two pins), blank sheet | `beta/tracing/` |
| Animator | Film strip, moving sun, video, Blender file; one named object per building | `beta/film/`, `meshFormats.ts`, `plainMassing.ts` |

Each tool is a folder mounted by a few lines of `beta/shell.ts`; without those lines the page works as before.

Left for later: an ink picker that turns the lines of an old map into rivers and roads; real-time recording of films (a frame-by-frame export would be steadier); the Engraving style fills wide rivers and lakes with ink.
