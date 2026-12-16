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

## Saved projects and recipes

Each settlement key connects the project to its generation settings. The following fragment belongs inside a complete recipe.

```json
{
  "urban": { "local": { "main": { "growth": { "from": 200, "target": 20000, "at": 15000 } } } },
  "local": { "main": { "population": 15000 } }
}
```

- [setTownGrowth](../web/src/v2/townGrowth.ts) synchronizes the two population values. It accepts a missing `at` at the destination. For a sequence of transitions, `from` starts the most recent leg. The project keeps earlier drawings.
- [Regional placement](../web/src/v2/regionSettings.ts) uses the population assigned to the site in the list. [Urban generation](../web/src/v2/townNeighbours.ts) uses the requested stage and updates the reach of neighboring claims.
- The [generator](../web/src/v2/rustUrban.ts) stores the source plan, key, digest and retained milestones in the town's `growthSource`. The [timeline](../web/src/v2/townTimeline.ts) selects a saved plan or the closest earlier drawing. A binary project also contains the active town and its edits. Each town has an 8 MiB allowance for earlier plans and 4 MiB for a lightweight destination drawing.
- Links, JSON recipes and short codes omit the built world. Short codes also omit the bounds. A fresh request for 15,000 generates the origin and the town at 15,000. Opening the timeline requests the missing destination layout once and keeps a compact drawing in memory. This skips parcel and building generation at 20,000. While the plan loads, or if it exceeds the size limit, the preview identifies the nearest available drawing. Applying a stage still runs the ordinary generation path.
- Opening a new FMG link reconstructs a project. Reopen the saved `.muproj` to retain manual edits. **Future synchronization** should map a permanent FMG map ID and burg ID to a settlement key in an existing project. Load the project, stage all requested changes on a copy of the recipe, send one batch and validate every protection before publishing the result.

## Proposed dated edits

### Founding a church at 15,000 inhabitants

Changing a building type in the [inspector](../web/src/v2/page/houseInspector.ts) currently forces the use of a **parcel**. Several buildings may share that parcel. Movement and protection are [building edits](../web/src/v2/edits.ts). Both kinds of edit currently persist across time. The engine rejects transitions when existing identifiers cannot be matched reliably. Protecting a house cannot set the founding date of a church.

For a history from 200 to 20,000, applying a conversion at 15,000 would create a “Church from 15,000” event by default. A slider marker would allow inspection and removal. An “Entire history” option would support permanent corrections. Existing projects would keep their current behavior.

| Active population | Expected result |
| --- | --- |
| 14,999 | Normal allocation. The future church reserves no land, displaces no houses and creates no protection. |
| 15,000 | The selected parcel receives the church. The starting threshold is inclusive. |
| 20,000 | Reserve the site and access before densification. Count the existing church in the service program. |
| Revisit 200, then 15,000 | The event becomes inactive and then active again. Repeating the visit never creates a duplicate church. |

### Building a wall at a selected stage

**Current behavior.** A large expansion can retain the original wall and adopt a larger circuit from the destination plan if it surrounds the old one and preserves the town and its access. This automatic decision does not record a founding date. A wall edit on the current map has no date either.

**Proposed interaction.** At 15,000, draw a wall, place its gates and choose **Build from this stage**. Show the affected streets and plots before confirmation. At 14,999 the map must have no trace of the new wall, including the reserved strip, displaced streets, approaches, towers or moat. At 15,000 the wall and its crossings become constraints. At 20,000 the town may grow through the gates or add another enclosing circuit. Moving back in time keeps the event in the project.

A wall changes land allocation. Store the event ID, effective stage, world-space path, wall specification, passage anchors and stable references to the roads on both sides. Resolve terrain, existing protected properties and regional access before subdivision. Treat the first valid layout with this wall as a mandatory milestone. A direct jump from 700 to 40,000 must pass through that milestone once, even when the user has never viewed it. Reuse its quarter plan for later requests without building every intermediate population.

Editing the path, moving its date or removing the wall invalidates affected plans, sketches, access routes, parcels and buildings from the earliest changed stage onward. Rebuild lazily from the latest valid earlier milestone. Recheck neighboring claims only when their shared boundary changes. Validate connected gates and a route to each inhabited district on the merged street graph. Commit the new event and map together. If validation fails, keep the previous state and identify the conflicting gate, road or property. Never save a reserved strip for a refused event.

### Implementation sequence

1. **Store intent in the project.** Keep versioned events per settlement and history, independent of snapshots and the 8 MiB cache. Record event ID, branch, inclusive start, optional exclusive end and requested operation. Attach later church edits to the event ID. Browsing creates no events.
2. **Anchor the site at foundation.** Keep block and parcel ancestry, reference boundary, interior point, frontage, access and source building identity. Preserve the accepted church footprint and seed when the author wants the same building. A role alone allows a different design.
3. **Select events before generation.** Resolve active events even on a direct jump. Start from a neutral earlier plan or a milestone with matching events. Earlier dates must show no vacancy, road or structure caused by a future event. In the lightweight preview, start by marking the founding site.
4. **Reserve and allocate.** Reserve the site before subdivision. Resolve ancestry first, then overlap, frontage and access. Allow subdivision only if the site remains available in full. Translate the event into a use for the resulting parcel. Check usable area, access, role compatibility and service counts. On ambiguity, retain the previous map and offer to reattach or suspend the event. Never silently pick the nearest house.
5. **Save and invalidate locally.** Include a digest of active constraints in the affected stage keys. Restart at parcel division or layout when the footprint changes, otherwise at the program stage. Invalidate affected previews. Keep a neutral baseline and apply each event once, skipping intermediate city builds.
6. **Allow for decline.** A threshold works during monotonic growth. Future decline needs a leg identifier and direction. Viewing a town before the church was founded differs from seeing it shrink to 14,999 after foundation. In the latter case the church survives until abandonment, destruction or explicit conversion.

### Acceptance checks

Compare direct opening, round trips and saves at 14,999, 15,000 and 20,000. Check for one church on the correct site and no trace of it before foundation. Cover parcel splits, a new road, an unavailable site, successive events on one site and two towns at different stages. Count engine calls. Inactive events must neither displace a neighboring town nor trigger a second full build.
