# Open a town at a selected growth stage

V2 · December 16, 2026 · [Urban growth, E35](URBAN_GROWTH_V2.md)

## Choose a population

Open the **.muproj** file to continue work on a saved town. Under Cities, choose **Explore growth**. The lightweight plan responds to the slider without calling the engine. **Apply to town** calculates the selected stage and installs it on the map. Save the project to return to this stage later.

When opening a town from FMG, retain the burg identity, seed and geographic inputs. The following links open the same town on a local V2 server with a history from 200 to 20,000 inhabitants.

- [Brackenford at 2,000 inhabitants](http://127.0.0.1:5184/embed.html?lang=en&seed=12340007&name=Brackenford&cultureBase=English&coast=0&river=0&populationFrom=200&populationTarget=20000&population=2000)
- [Brackenford at 15,000 inhabitants](http://127.0.0.1:5184/embed.html?lang=en&seed=12340007&name=Brackenford&cultureBase=English&coast=0&river=0&populationFrom=200&populationTarget=20000&population=15000)

The `embed.html` link opens the studio. Add `preview=1` for the [iframe preview](AZGAAR_EMBED.md). The Azgaar FMG import dialog accepts the same fields in a burg JSON object. Hosts can also encode that object in the `#burg=` fragment with URLSearchParams.

```json
{
  "format": "fmg-burg-v1",
  "i": 7,
  "name": "Brackenford",
  "mfcgSeed": "12340007",
  "culture": { "base": "English" },
  "populationFrom": 200,
  "populationTarget": 20000,
  "population": 15000
}
```

| Field | Meaning |
| --- | --- |
| `population` | Population to display. Existing imports without history fields behave as before. |
| `populationFrom` | Population of the original settlement. When supplied alone with `population`, the town grows from this origin to the requested population. |
| `populationTarget` | Optional end of the range. Keep it fixed and change only `population` to visit different stages on the same site. The target drives map extent, relief, site selection and automatic choices of culture and settlement form. |

Use whole numbers of people from 1 to 5,000,000. The target must exceed the origin. The requested population may equal either endpoint. Changing the target can move the site. For reproducible comparisons, keep the same engine version, explicit seed, options, terrain, coastline, network and culture.

To check an import without a cached destination, point `V2_BASE` at a built preview and run [the FMG growth check](../web/scripts/v2_fmg_growth_check.mjs) from `web` with Node. The check previews 20,000 before applying 17,000, 6,000 and 2,000. It verifies the active population, the street counts, the source identity and the final bound.

## Regions with several burgs

The `.map` reader accepts the two additional fields on each entry in `pack.burgs`. Both bounds are **always in people**. Raw `burg.population` uses FMG points, converted with the file's population scale and urbanization rate. The `fmg-burg-v1` export converts the current population to people. The host must supply any historical bounds. Older maps contain no reliable indication of the original population.

Keep the crop and all bounds fixed. The largest destination gets the `main` key, with the burg ID breaking ties. Other burgs use `fmg:<id>`. These keys remain stable when active populations change rank. A burg without history contributes its current population to this ordering. Changing bounds or crop may change the placement. Neighboring claims can still affect extensions at each stage.

### Applying a later regional census

1. Import an Azgaar `.map` with a world ID and seed. Generate a crop and save the project. Its settings keep the source dimensions, crop, burg IDs, original marker positions and source culture and wall entries.
2. Open the saved project. Apply the last stage of each town you want to update. Select the later `.map` in the Azgaar importer. Review the matching towns and any skipped entries.
3. Choose **Update towns in the open region**. The update uses the original crop, terrain and regional roads. It preserves keys even when populations change rank. The normal **Generate selected region** action starts a fresh import.
4. Save the updated project. Use **Explore growth** on any updated town to inspect its earlier stages.

The [matcher](../web/src/v2/fmg/fmgRegionContinuation.ts) requires the same world ID, seed and coordinate frame. It accepts a displacement of at most 0.1 source pixels for rounding. A moved, missing or ambiguous burg needs manual review. Newly appearing burgs are reported separately. An old project without a source identity needs a fresh import of the original map. The importer never infers a match from a name.

A population change starts or appends a leg. An explicit source culture change takes effect at its start and an explicit wall change at its end. At unchanged population, a town needs a history already in place to receive events. An existing circuit satisfies a request for a first wall. If the layout lacks a usable identifier for a wall to remove, the importer reports the conflict and can still update the population. The batch is applied together after checking the retained plans and displaying the result.

Run [the regional census check](../web/scripts/v2_fmg_census_check.mjs) against the built V2 preview to test two changing populations, a culture change, reversed ranks, a different world, reopening and repeated imports.

## Saved projects and recipes

Each settlement key connects the project to its generation settings. The following fragment belongs inside a complete recipe.

```json
{
  "urban": { "local": { "main": { "growth": { "from": 200, "target": 20000, "at": 15000 } } } },
  "local": { "main": { "population": 15000 } }
}
```

- [setTownGrowth](../web/src/v2/townGrowth.ts) synchronizes the two population values. It accepts a missing `at` at the destination. The first endpoints stay fixed. Additional endpoints appear in `legs`. The current `leg` starts at zero.
- [Regional placement](../web/src/v2/regionSettings.ts) uses the population assigned to the site in the list. [Urban generation](../web/src/v2/townNeighbours.ts) uses the requested stage and updates the reach of neighboring claims.
- The [generator](../web/src/v2/rustUrban.ts) stores the source plan, key, digest and retained milestones in the town's `growthSource`. The [timeline](../web/src/v2/townTimeline.ts) selects a saved plan or the closest earlier drawing. A binary project also contains the active town and its edits. Each town has an 8 MiB allowance for earlier plans and 4 MiB for a lightweight destination drawing.
- Links, JSON recipes and short codes omit the built world. Short codes also omit the bounds. A fresh request for 15,000 generates the origin and the town at 15,000. Opening the timeline requests the missing destination layout once and keeps a compact drawing in memory. This skips parcel and building generation at 20,000. While the plan loads, or if it exceeds the size limit, the preview identifies the nearest available drawing. Applying a stage still runs the ordinary generation path.
- A fresh FMG link reconstructs a project. Reopen a saved `.muproj` to retain the selected stage, edits and terrain.

## Continuing a burg

In a single-burg project, apply the last stage, paste a new census into the Azgaar importer and choose **Continue the open burg**. The project seed must match the imported seed. Supply the same explicit `mfcgSeed` every time. The existing terrain, settlement location, local edits and regional roads remain in the project. A different incoming culture takes effect at the start of the new interval. The usual import button still opens a fresh project.

The continuation action targets the open main burg. A seed alone cannot distinguish multiple worlds that reuse the same burg seed. For a regional project use [the regional census action](#applying-a-later-regional-census).

## Chronological stages

Select **History and events** in **Explore growth**. **Append stage** adds an endpoint after the last stage. Pick an interval above the preview to revisit an earlier period. The current population reports what is installed. Move the slider, then use **Apply to town** before adding an event. The event controls use the installed stage. A failed operation leaves the preceding project and view available.

This example opens the recovery at 8,000 inhabitants after a decline from 20,000 to 2,000. The same population on leg zero has no weathering.

```json
{
  "from": 200,
  "target": 20000,
  "legs": [2000, 14000],
  "leg": 2,
  "at": 8000,
  "events": [
    { "leg": 1, "population": 2000, "kind": "weather", "exposure": 0.8 }
  ]
}
```

Events are inclusive. They take effect in travel order and insertion order within one date. Selecting an earlier stage leaves later events in the recipe. A stage can be removed from view without undoing any later changes. Remove an event with its cross in the event list. The event recipe is then replayed for the selected stage. A maximum of 256 extra intervals and 2,048 events applies per settlement.

### Founding a church at 15,000 inhabitants

Apply 15,000. Inspect a house whose parcel can take a church. Leave **From this stage onward** checked and choose the parish church in **Parcel content**. This changes the use of the parcel, including its other buildings. At 14,999 on the first ascent the church has no effect. During a later decline it remains in the programme and its lot is protected from weathering.

A use event records the role, native parcel ID and a point inside the original building. The cadastral pass verifies containment, including holes, before assigning a role. After subdivision the child containing that point can inherit the use. Missing lots and incompatible roles cause an error. The building geometry can change to fit a new lot. Preserving an exact custom footprint or a manually sculpted house through arbitrary subdivision remains future work.

### Culture and fortifications

**Change culture** updates the settlement immediately while keeping the existing streets and buildings at that date. Further expansion retains the old phase identities. New quarters use the new culture. Retained blocks keep their phase recipes. During later growth a broad street frontage can split into two lots. The older lot keeps its architectural tradition. The additional home can use the incoming culture if both lots pass access and building checks. A block can receive at most one extra lot per eight lots, rounded up, in this pass. Explicit architectural choices take precedence. The engine requests an intermediate drawing at each structural boundary, then computes parcels and buildings only for the selected town.

**Build a wall** requests a first automatic circuit at the applied stage. **Convert to boulevard** targets a particular existing circuit. Its dry, connected sections must fit clear of occupied blocks. A failed fit is reported. Further outer circuits are still chosen by the expansion planner.

**Draw a wall** opens the applied plan in the timeline. Click to place corners, drag a corner to move it, drag empty ground to pan and use the wheel to zoom. **Suggest outline** fits an editable envelope around the town. **Use this outline** requests an exact circuit. Enclose all existing blocks, the town centre and earlier circuits. Leave clearance for towers and room for a street to reach a gate. The engine rejects unsafe outlines. The draft stays available after a failed attempt.

One hand-drawn circuit can be added per date. Use **Edit outline** at that date to revise it. A later boulevard event refers to the founding date, so moving a corner preserves the association. Removing the construction also removes its dependent retirement. To add a further outer wall, advance to another date and draw again. The event stores an open list of 3 to 512 world-coordinate points in `path`. The engine closes the ring. It recomputes structural milestones as needed without building intervening house scenes. Run the event check with `--draw-wall` for the dated outline scenario.

### Decline and recovery

A falling population reduces occupancy and vacates lots on the peak plan. Use **Age vacant buildings** to add exposure to abandoned sites. Greater exposure leaves partial ruins, wall fragments and open lots. During recovery the town reuses serviceable houses before damaged properties. The active project includes the current map. A cold traversal reconstructs the built peak once from the recipe. The worker keeps a reusable peak while its source plan remains available. Chronology comes from the recipe, independently of the order in which the user visits stages.

Run [the chronological V2 check](../web/scripts/v2_town_events_check.mjs) with the same environment as the FMG growth check. It covers a new culture, first expansion, declining population, weathering, binary round trip, earlier date, recovery and return to peak.
