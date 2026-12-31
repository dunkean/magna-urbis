# Magna Urbis: the manual

This manual describes the interface that opens by default. [Getting started](GETTING_STARTED.md) is the ten-minute tour, and the [FAQ](FAQ.md) answers questions about hardware, saving and the licence. The first half explains the tools. The second half lists every setting of the generation, grouped as in the app, with the sentence the app shows for it.

The menu opens from the name of the map, top left. It also holds **Full interface**. Both work on the same map and the same project.

## The screen

| Where | What |
| --- | --- |
| Top left | The name of the map; click it for the menu |
| Top middle | The search (`Ctrl K`) and **All settings** |
| Top right | **Undo** and **Redo**, **Illustrate**, **Export** |
| Bottom middle | The tools; the options of the tool in hand open above them |
| Bottom left | The scale; its compass opens the overview of the whole map |
| Bottom right | The view bar: look, layers, **3D**, **Roofs off**, zoom, fit, and the seasons and months |

**Moving.** Drag to move and use the wheel to zoom. On a touch screen one finger moves the map and two fingers move and zoom it. With a brush in hand, one finger paints and two fingers still move the map.

**Searching.** `Ctrl K` finds a setting, a tool, a town, a street, a river or a building by name. Press Enter to go there.

**Undoing.** The button of the last edit says what it undoes. Generating a whole new map cannot be undone that way, but the map it replaces stays among the recent maps in the Generate panel.

**Escape** closes the card or puts the tool down.

## Making a map: Generate (`C`)

A map is made in three steps, one on top of the other. **Generate everything** runs what is left. Each step also has its own button.

1. **Relief** makes the land: height, coast, rivers, lakes, climate. Choose a biome, a shape of the land, the sides that touch the sea and the width of the map. The dice draws another land.
2. **Places and roads** decides where people live, how many they are, and the roads between them.
3. **Towns** builds streets, quarters, lots and houses.

Changing a setting never changes the map at once. The step it belongs to waits until you run it, and the button says what the run replaces and what it keeps. A later step is always rebuilt on the result of the earlier one: a new relief replaces the places and the towns.

The **seed** is the number behind every draw. The same seed and the same settings give the same map. Change the seed to get another map with the same settings.

**Start from something else** opens a saved map, a code, a real place from OpenStreetMap, an Azgaar `.map` file, a heightmap picture, or a picture to trace over.

## The tools

| Tool | Key | What it does |
| --- | --- | --- |
| Navigate | `H` | Moves the map and selects nothing |
| Select | `V` | A click opens the card of what is there: house, lot, block, quarter, town, wall, road, river, field |
| Generate | `C` | The three steps above |
| Ground | `T` | Brushes that raise, lower, smooth, level or roughen the ground, or bring the original back |
| Water | `W` | Paints sea, lake or dry land; places the source of a river, which finds its own way down |
| Land use | `F` | Takes a field or a wood by its edge, or paints fields, meadows, forest, orchards, marsh |
| Road | `R` | **Edit roads** moves the points of a road or a street; **Draw a road** makes a new one |
| Town | `N` | Places a new town of the size and culture you choose |
| Wall | `G` | Opens the wall of a town: points, towers, gates, moat |
| Building | `B` | Places a building, or finds one by its use |
| Name | `L` | Renames and moves what is written on the map |
| More | | Measure, pins, tracing paper, crop, battlemaps, and other shortcuts |

**Ground, water and land use.** Set the radius, then paint. The result is computed when you release. Water, farms and towns keep their ground.

**Roads.** Click a road, then drag its points. Double-click the line to add a point, right-click a point to remove it. To draw, click the start and double-click the end: the road finds its way over the ground between them. **Finish** rebuilds the towns the road crosses, once.

### Place a town with its own settings

Choose **Town**, enter the population and culture, then open **Advanced**. Set density and fortifications first. Expand the sections below to change the mix of buildings or specify how many special buildings the new town should contain.

Choose **Apply** to keep these choices while you select the site. **Build** places the town. These settings apply to the new town alone. **Restore default settings** clears the draft before you build.

## The card of an object

With **Select**, a click opens a card. The line at its top goes from the smallest thing to the largest: house, lot, block, quarter, town. Click one of them to change level.

- **House:** its use, storeys and roof, its floor plans, **Protect**, **Reroll house**, **Duplicate**, **Delete house**. A protected house stays when its town is rebuilt.
- **Lot, block, quarter:** use, culture, density, enclosure, and new houses drawn by chance.
- **Town:** people, street pattern, culture, walls, **Move the town**, its history, and **Another plan**, which draws the whole town again. The names you gave to its blocks, lots and houses go with the old plan; the town keeps its own name. In **Derive a culture**, choose **Street surface** to use trodden earth or asphalt without changing the street pattern. Choose **From street culture** to restore the usual surface. Quarter and zone rules still take priority.
- **Road, river, wall, field:** what you can edit there, and the settings that made it.

The pencil renames, the pin adds a note for your game.

## Inside the houses

### Change a building on its plot

1. Select **House** and click a building. Choose **Edit in workshop**. Leave the map open while the plan loads in the workshop tab.
2. Check the floor selector before moving a wall or adding a door. Use the cutaway to check that the stairs reach the rooms above. The exterior view shows how the roof and openings fit together.
3. Choose **Apply to map** and wait for confirmation. If the proposed footprint crosses the available plot, reduce it or move it away from the neighbouring buildings and apply again.
4. Return to the map and save a project to keep the edited building. Closing the workshop without applying leaves the map unchanged.

### Copy a building with several wings

Select one wing and choose **Duplicate**. The outline follows the pointer. Leave room for the entire outline, including detached wings. Click to place the copy or press Escape to cancel. A collision on any wing can prevent placement.

In the full interface, use **Move east**, **Move north** and **Rotate (°)** to position the selected building as a whole. A negative distance moves west or south. Check the preview and apply the change. Undo reverses the whole operation in one step.

### Inspect the interior

Every building card offers **Exterior**, **Plan** and a cutaway view. Choose **Floor plans** to see the model and the plan side by side, including changes you are previewing. Houses open storey by storey. Open sites show their features, such as a landing, a well or a ring of trees. The plan can be saved as a picture or for a virtual tabletop.

**Roofs off** in the view bar takes the roofs off on the map itself: zoom in to see the rooms. Tabletop scenes framed in that state are exported open too.

## The look of the map

Changing the display biome redraws the forest on the current terrain. For example, switch from tropical to desert to compare the tree cover without moving towns or roads. The Arctic can show sea ice throughout the year. Nordic and Alpine seas freeze around midwinter. The custom calendar lets you override the seasonal ice values.

The button at the left of the view bar opens **Look**: the style (parchment, atlas, topographic, cadastre, satellite and others), the layers, the light, the hour and the texts. The look never changes the map itself.

**3D** tilts the map. There you can orbit, walk in the streets or fly.

## Saving and sharing

- **Save map** writes a `.muproj` file with everything, your edits included. Open it again with **Open**.
- **Copy the code of this map** gives a short text that makes the same map again from its seed and settings.
- **Export** writes pictures (PNG, SVG), scenes for virtual tabletops (Foundry VTT, Roll20, Owlbear Rodeo, Universal VTT), battlemaps to print at an inch a square (PDF), 3D models (glTF, OBJ, Godot, Unity), heightmaps and names. Exporting never generates anything again.
- **Illustrate** sends a capture of the view to an image service with your own key, or to a model on your computer. Nothing is sent before you press its button. The pictures stay in the history of this browser.

### Choose what to keep

For an editable copy, use **Save map** before changing the relief or trying another seed. A share code describes generation settings. Use the project file when another person needs the buildings, plans and other changes you made by hand.

Choose **Export → Names · JSON** to collect the names you typed. The file groups settlement names under `places` and other names under `labels`, keyed by their identifiers. Moving, styling or hiding an existing label alone does not add a name. Restore a generated name to remove its override from subsequent exports.

For an illustration of a flat map, pan and zoom until the area you want is visible. The capture excludes paper outside the map and the part hidden behind the docked window. A tilted camera keeps its full view.

## Reading the settings

**All settings** opens four tabs: **Land**, **Places**, **Town** and **Look**. The first three follow the three steps of the generation.

- **Changed** shows only what differs from a new map. The arrow beside a setting puts its default back.
- **Automatic** or an empty value means that the generator decides, from the culture, the climate or the seed.
- The figure on a step counts the changes that are not on the map yet.
- When in doubt, change one thing, run the step, look, and undo.

## Every setting of the generation

One line each, in the order of the app. Settings that work the same way share their line. The app says more when you point at a setting.

<!-- settings: written by web/scripts/manual_parameters.mjs -->

### Land

#### Main choices

- **General seed** — The number behind every draw: the same seed and settings give the same map.
- **Map width × height** — The size of the map on the ground.
- **Definition (m)** — Physical spacing of the retained terrain.
- **Climate zone** — Sets temperature and rain: they decide rivers, snow, woods and fields.
- **Procedural preset** — Classic runs every erosion step; Fast gives a simpler land sooner.
- **Relief type** — The general shape of the land, from a plain to a volcano.
- **Rivers** — More or fewer rivers: scales the catchment that starts a river.
- **Minimum river length (m)** — Courses shorter than this, up to a confluence, the sea or a lake, are not drawn.
- **Lakes** — Share of the natural basins kept as lakes instead of being breached or filled: 0 keeps none, 2 keeps every suitable basin.
- **Landform scale (km)** — Physical size of landforms, independent of map width.
- **Median smoothing width (m)** — Wider bands create gentler slopes toward the sea; narrower bands preserve relief closer to the shore.
- **Smoothing variability** — 0 keeps a constant width; higher values make it oscillate slowly along the coast, with smooth seeded stretches of irregular length.

#### Relief source

- **Underdark tunnels** — Natural tunnels through the rock of the Underdark: lava tubes between chambers that face each other across a rock mass, and river passages where a river crosses a rock barrier in a narrow slot.
- **Underdark cavern share** — Share of the map opened by the caverns of the Underdark (0.2 by default).
- **Mountain proportion** — Share of mountains when plains, hills and mountains are mixed.
- **Overall erosion** — How worn the land is.

#### Input climate

- **Climate zone** — Sets temperature and rain: they decide rivers, snow, woods and fields.
- **Mean temperature (°C)** — Mean annual temperature at sea level; lapse rate −6 °C/km.
- **Temperature seasonality (°C × 100)** — Gap between summer and winter.
- **Annual precipitation (mm)** — Rain and snow in a year.
- **Precipitation variation (%)** — How uneven the rain is over the year.

#### Grids and buffers

- **Overview grid resolution** — Overview pixels do not determine the physical source definition.
- **Regional grid (side)**, **Surface grid (without margin)** — A finer grid follows the land better and takes longer.

#### Initial noise and uplift

- **Regional noise scale ×** — Size of the first large shapes of the land.
- **Crest strength** — Sharpness of the ridges.

#### Coast formation

- **Coast formation after** — When the sea cuts the land.

#### Regional evolution

- **Biome-driven erosion** — The climate changes how the land wears: dunes in a desert, soft hills under rain.
- **Evolution steps** — Uplift and erosion steps on the coarse landscape.
- **Stream-power incision multiplier** — How hard running water digs its valleys.
- **Incision onset slope (m/m)** — Slope from which water starts to dig.
- **Depression sediment fill multiplier** — How much sediment settles in the hollows.
- **Sill carving fraction** — How far a hollow's rim is cut so that its water escapes.
- **Talus critical slope (m/m)** — Steepest slope the ground holds before it slides.
- **Thermal relaxation multiplier**, **Thermal relaxation in the cycles** — Rock crumbles down the steepest slopes and builds scree at their foot.
- **Hillslope diffusion**, **Diffusion in the cycles** — Soil creeps downhill and rounds the ridges.
- **Uplift ×** — How strongly the ground rises while water wears it.

#### Final regional relaxation

- **Final sill carving fraction** — How far a hollow's rim is cut so that its water escapes.

#### Reconstruction

- **Domain warp multiplier** — Bends the shapes of the land so that they look less regular.
- **Reconstruction** — How the coarse land is turned into the fine one.

#### Ridged detail

- **Ridge detail fraction** — Sharpness of the ridges.

#### Surface erosion

- **Surface erosion steps** — Rounds of fine erosion.
- **Surface incision multiplier** — How hard running water digs its valleys.
- **Surface sill carving fraction** — How far a hollow's rim is cut so that its water escapes.
- **Route surface over depressions (0 / 1)** — 1: water crosses closed hollows while it digs. 0: it stops in them.
- **Surface thermal multiplier** — Rock crumbles down the steepest slopes and builds scree at their foot.
- **Surface diffusion multiplier** — Soil creeps downhill and rounds the ridges.

#### Phasor detail

- **Phasor detail**, **Phasor intensity** — Fine regular ridges and gullies added along the slopes.

#### Fractal refinement

- **Fractal refinement** — Adds slope-dependent detail below the source cell size.
- **Detail amplitude (source cells)** — Height of the small bumps added to the ground.
- **Hurst exponent** — Low values give rough ground, high values smooth ground.
- **Lacunarity** — How much smaller each layer of detail is than the one before.
- **Maximum detail octaves** — Number of layers of detail.
- **First wavelength (source cells)** — Size of the largest bumps added.
- **Detail slope exponent** — How much rougher steep ground is than gentle ground.
- **Detail floor on flat terrain** — Roughness kept on flat ground.
- **Coastal detail fade (m)** — The detail fades near the sea, below this height, so that the coast keeps its line.

#### Posterior fluvial conditioning

- **Posterior conditioning** — Prepares the land so that water flows: wear it, open the closed hollows, or both.
- **CPU fluvial strength** — Strength of this preparation.
- **Maximum opening depth (m)** — Deepest cut allowed to let water out of a hollow.
- **Maximum opening length (m)** — Longest cut allowed to let water out of a hollow.

#### Aeolian transport

- **Aeolian passes** — Rounds of wind moving sand.
- **Wind blows towards (°)** — Dunes lie across this direction.
- **Maximum transport (m / pass)** — Sand moved at each round.

#### Coastal finishing

- **Coastal erosion cycles** — Rounds of fine erosion.
- **Coastal incision ×** — How hard running water digs its valleys.
- **Coastal thermal ×** — Rock crumbles down the steepest slopes and builds scree at their foot.
- **Coastal diffusion ×** — Soil creeps downhill and rounds the ridges.

#### Rivers, lakes and riverbeds

- **Generate hydrology** — Rivers and lakes.
- **Hydrology engine** — Vector draws smooth rivers with widths and lakes in balance; Rust is the older grid method.
- **Rivers reach their valley heads** — Vector chain: a river continues up its valley to the head and takes the side valleys it passes.
- **Lake policy** — No lakes turns off the kept basins and synthetic lakes; carved lakes only apply to the Rust chain.
- **Maximum total lake coverage (%)** — Kept basins stop once their combined area reaches this share of the map.
- **Maximum individual lake area (%)** — A basin larger than this share of the map is breached or filled, not kept.
- **Erode terrain for drainage** — Rivers may dig the land to reach the sea.
- **Show eroded terrain** — Shows the beds dug by the rivers.
- **Pre-hydrology conditioning** — Prepares the land so that water flows: wear it, open the closed hollows, or both.
- **Conditioning strength** — Strength of this preparation.
- **Conditioning maximum breach depth (m)** — Deepest cut allowed to let water out of a hollow.
- **Breach bank profile** — How a breach meets the relief: gentle valley sides that vary along the course, or a narrow cut with a short talus.
- **Conditioning maximum breach length (m)** — Longest cut allowed to let water out of a hollow.
- **River catchment threshold (km²)** — Zero chooses a threshold adapted to map size.
- **Lake water balance** — A lake keeps only the water that rain brings and the sun does not take.
- **River tracing** — Vector gives smooth courses; Grid follows the cells of the relief.
- **Braiding**, **Anabranches** — Rivers may split into several arms around bars and islands.
- **Terrain-guided meanders** — Bends follow the shape of the valley floor.
- **Avulsions** — Rivers may leave an old bed and take a new one across the plain.
- **Confluence angles** — Angle at which two rivers join: wider in wet climates, or left to the slope.
- **River deltas** — Large rivers may spread into several mouths at the sea.
- **Minimum vector-lake depth (m)** — A shallower hollow does not become a lake.
- **Minimum vector-lake area (ha)** — A smaller lake is not drawn.
- **Meander slope threshold (m/km)** — Rivers wind only where the valley is gentler than this.
- **Target sinuosity** — How much the rivers wind across flat land.
- **Vector channel width multiplier** — Makes every river narrower or wider.
- **Vector hydrology grid** — A finer grid follows the land better and takes longer.

#### Natural cover

- **Detailed forest canopy** — Draws the woods tree by tree instead of a plain green area.
- **Forest density (%)** — Land covered by woods.
- **Natural clearings (%)** — Open glades inside the woods.

### Places

#### Main choices

- **Shared culture** — Who builds: streets, houses, walls and names follow it.
- **Global density** — People per square kilometre over the whole map.
- **Region population** — Everyone who lives on the map, in towns and on farms.
- **Cities**, **Towns**, **Villages**, **Hamlets**, **Farmsteads** — How many places of this size the map gets.
- **Isolated buildings** — How many buildings stand alone in the country: mills, workshops, shrines.
- **Isolated buildings density** — How close together those buildings stand.
- **Population spread by class** — Adjust each class separately. At 0%, the region determines the sizes. At 100%, the generator samples equal intervals across the available range. A fixed population or density limits the spread to preserve the total. Manually entered populations stay fixed.
- **Farming intensity** — A manual value of 0 targets half the usual cultivated area, 50 keeps the usual target and 100 doubles it. Suitable land and access can limit the result. For example, a settlement that normally needs 40 ha will aim for 80 ha at 100. Clear the value to let the seed choose the pattern.
- **Highway**, **Main road**, **Local road**, **Track** — How many roads of this class leave the map.
- **Name profile** — Chooses the linguistic tradition used to generate place names.
- **Name source** — Chooses real geographic names, invented names or a mixture.
- **Map language** — Chooses the language used to display map names.

#### 1 · Towns

- **Main settlement name** — Leave empty to let the culture name it.
- **Main settlement site** — The kind of place where the main town stands, if the land has one.
- **Main position X (m)**, **Main position Y (m)** — Fixed place of the main town, from the top left corner.
- **Main mountain face preference** — How much the main town seeks a mountain face to stand against.
- **Main woodland preference** — How much the main town seeks the woods.
- **main site weight** (bridge, confluence, meander, harbor, estuary, valley, hilltop, plain, lakeshore, island, spur, pass) — How much this kind of site attracts.
- **Settlement density** — Number of towns, villages and hamlets.
- **Dispersed farms density** — Lone farms scattered over the countryside.
- **Remote places frequency (0 = none)** — Rare single places where nobody expects a building: summit temples, cliff monasteries, hermitages on sea stacks, lost ruins.
- **Build small places automatically up to (inhabitants)** — After the main town is shown, smaller places are built in bounded groups, larger neighbours first.
- **Spacing multiplier** — Distance kept between places.
- **Main settlement clearance** — Empty country kept around the main town.
- **Satellite clustering** — Draws small places towards the large ones.
- **Edge margin / map width** — Share of the map's edge left without a town.
- **Flatness weight**, **Buildable land weight**, **Fresh water weight**, **River access weight**, **Coast access weight**, **Flood avoidance weight**, **Defensible ground weight** — How much this counts when a place is chosen.
- **Site variation weight** — Chance in the choice of places.
- **Elevation preference (low → high)** — -1 settles the lowlands, +1 the heights, 0 has no preference.
- **regional weight** (bridge, confluence, meander, harbor, estuary, valley, hilltop, plain, lakeshore, island, spur, pass) — How much this kind of site attracts.
- **Placement raster resolution** — A finer grid follows the land better and takes longer.
- **Farmland surplus (0 = subsistence, 2 = export)** — Cultivated area = settled population × 0.7 ha per inhabitant × (1 + surplus).
- **Cultivated land** — Share of the farmland a full map would hold.

#### 2 · Roads between towns

- **Road development level** — From simple tracks to the straight paved roads of an empire.
- **Road surface** — What the main roads are made of.
- **Road construction profile** — Who builds the roads: how straight they run and what slopes they accept.
- **Road network density** — 0 joins each place once; 1 adds many links between them.
- **Slope cost** — How much roads avoid slopes.
- **Maximum grade (0 = profile default)** — Steepest comfortable slope of the main roads.
- **Water crossing cost** — How much roads avoid crossing water.
- **Road meandering** — How much roads wander.
- **Shared road corridors** — 0 gives each journey its own road; 1 gathers them on shared main roads.
- **Tracks to activity sites (mills, quarries…)** — Small tracks lead to the mills, quarries, mines and other work sites.

#### 3 · Villages and hamlets

- **Regional composition** — Let the map choose its places, set how many of each size, or list them yourself.
- **Population distribution**, **Zipf exponent** — How size falls from the largest town to the smallest.
- **Minimum population** — No place smaller than this is founded.
- **Population variation** — Chance in the size of each place.

### Town

#### Main choices

- **Sprawl · 0.5 compact / 2 dispersed** — How spread out the towns are: 0.5 is compact, 2 is loose.
- **Fortifications** — Whether the towns have walls, and how many rings.
- **Settlement form** — Chooses the settlement’s plan grammar, from an isolated site to a metropolis.
- **Culture** — Chooses the cultural rules for streets, lots and buildings.
- **Density multiplier** — Scales density around the cultural default: 1 keeps it, higher values favour smaller lots and more building coverage.
- **Growth phases (0 = cultural)** — Growth-stage count for the legacy outline: 0 chooses by culture and population, 1–5 requests a count.
- **Street pattern** — Chooses the internal street pattern: cultural, grid, organic, radial, terraces, branching or clusters.
- **Parcel layout** — Chooses how blocks are divided into lots, such as strips, courtyards, compounds or gardens.

#### Composition

- **Fortification style** — The kind of wall: stone, earth, bastions, palisade.
- **Moat** — Water or a dry ditch in front of the wall.
- **Monasteries**, **Harbour**, **Arena**, **Crafts & activities**, **Suburbs** — Whether the towns have some.
- **Morphology preset** — Applies a set of street and parcel dimensions.
- **Recipe** — Chooses the planning recipe for this growth zone.
- **Generation scope** — Builds a complete settlement with growth zones, or an isolated district using one local recipe.
- **Growth zone** — Chooses core, middle, edge, suburb or village rules, affecting lot sizes, density and building heights.
- **Site adaptation** — Strength of adaptation to the site: 0 favours the abstract plan, 1 fully uses terrain and access constraints.
- **Radius multiplier** — Scales the settlement radius: 1 keeps its default extent, 2 requests twice the radius.
- **Radius (0 = automatic)** — Indicative settlement radius in m.
- **Monument reservation** — Reserves space for a major landmark such as a castle, cathedral or palace.
- **District placement** — Arrangement of districts within the working area: centred, rectangular, skewed or notched.
- **District count** — Requested number of districts for the district-layout generator.
- **Footprint family** — Chooses the overall shape of the built area, such as compact, elongated, branching or several separate clusters.
- **Growth mechanism** — Chooses how the built area grows: the legacy outline, access-led expansion, a road ribbon or merging nuclei.
- **Footprint budget** — Sizes the built area from population and density, or from the requested radius.
- **People per hectare (0 = cultural)** — Planning population per hectare of total urban land, including streets and open space.
- **Aspect ratio** — Length-to-width ratio of the footprint.
- **Orientation** — Rotates the footprint’s main axis, in degrees.
- **Boundary irregularity** — Amount of variation in the outer boundary: lower values give smoother edges, higher values more uneven edges.
- **Growth nuclei** — Number of initial growth centres.
- **Nucleus separation** — Controls the spacing between growth nuclei.
- **Growth anisotropy** — Strength of growth in preferred directions.
- **Growth cohesion** — Strength of compact growth around existing land.
- **Growth epochs** — Number of successive land-expansion steps in the footprint system.
- **Satellite share** — Share of development allocated to satellite clusters away from the main core.
- **Branch depth** — Strength of branching in footprints that support arms or a tree-like structure.
- **Gap size** — Size of gaps between separated parts of the footprint, in m.
- **Regular grid outline** — Keeps a more regular outline for grid-based settlements.
- **Ribbon width variation** — Variation in the width of road-ribbon development: 0 keeps the base width, higher values vary it more.
- **Planned town edge** — Ragged edge of bastides and other planned towns: 0 keeps the grid to its last block, higher values loosen and thin the outermost blocks outside the walls.
- **Zone density** — Keeps each growth zone’s own density, or blends density near zone boundaries.
- **Shanty scale** — Scales informal peripheral development: 0 disables it, 1 keeps the cultural amount, higher values add more.
- **Influencing culture** — Adds a second cultural influence to the settlement.
- **Influence share** — Share assigned to the influencing culture: 0 uses the main culture, 1 uses the influencing culture throughout.
- **Culture mixture distribution** — Places the second culture in newer growth phases or in separate spatial sectors.
- **Sector angle** — Rotates the dividing axis between cultural sectors, in degrees.
- **Growth rings** — Number of district rings in the district-layout generator.
- **Large camps** — Chooses how large camps expand: one ring, concentric rows or several daughter camps.
- **Camp ring wobble** — Variation in the outline of a camp ring.
- **Natural camp approaches** — Experimental: adapts approach roads to the camp rather than forcing a regular entrance layout.
- **Hide unused quarters** — Experimental: removes unused district areas from the generated plan.
- **Testing · small-place capacity tolerance** — Experimental: adjusts capacity tolerance for small settlements during land allocation.
- **Enclosure** — Chooses no enclosure, a masonry wall, a palisade or the culture’s default defence.
- **Fortification construction** — Chooses how the enclosure is built.
- **Heights castle** — Controls a castle on high ground: automatic, disabled or explicitly requested.
- **Castle seat** — Places the manor, keep or castle at the town centre, as if the town grew around it, or leaves it on the heights.
- **Place power on high ground** — Favours higher ground when placing seats of power such as a castle.
- **Planned wall** — Chooses a rectangular planned wall or a wall following the settlement outline.
- **Wall extension** — Chooses how new walls extend an older enclosure: concentric circuits or an attached extension.
- **Reuse old enclosure as citadel** — Allows an older enclosure to become an inner citadel as the settlement expands.
- **Wall terrain adaptation** — Strength of wall adaptation to terrain and site constraints.
- **Wall stiffness** — Resistance of the wall outline to bending: higher values favour straighter segments.
- **Wall relief** — Strength of relief in the wall-routing cost.
- **Tower spacing** — Target distance between wall towers, in m.
- **Ditch wetness** — Preference for water-filled rather than dry defensive ditches.
- **River defences** — Chooses riverbank walls, riverbank walls with a defensive chain, or no river defences.
- **Gate-village intensity** — Intensity of gate-village development: 0 keeps inherited roadside ribbons, 1 favours gate markets and branching lanes.
- **Medieval wall policy** — Enables the medieval policy for arranging town walls and their growth.
- **Dry ditches** — Requests dry defensive ditches in the legacy fortification policy.
- **Legacy river control** — Enables the legacy river-defence policy.
- **Harbour type** — Chooses harbour structures.
- **Port enclosure** — Places the port inside the town wall, in a separate enclosure or outside it.
- **Port detachment** — Controls how far the port can sit apart from the main settlement.
- **Port shelter preference** — Strength of preference for sheltered water when choosing a port location.
- **Sheltered harbour** — Favours a sheltered harbour location when the waterfront offers one.
- **Canal density (empty: culture)** — Controls canal development in lagoon settlements.
- **Site archetype** — Declares the site context, such as harbour, bridge or hilltop, for urban planning decisions.
- **Culture** — Chooses the cultural rules for streets, lots and buildings.
- **Street pattern** — Chooses the internal street pattern: cultural, grid, organic, radial, terraces, branching or clusters.
- **Parcel operator** — Chooses how blocks are divided into lots, such as strips, courtyards, compounds or gardens.
- **Generate through** — Chooses the last generation stage to run: plan, parcels, programme or buildings.

#### Urban roads and streets

- **Road exits** — Controls how streets connect to roads leaving the settlement: retain the old outline, adapt connections or close exits.
- **Peripheral road** — Adds no road, a partial road or a complete road around the settlement.
- **Main street through the built area** — Treats a regional road crossing the built area as the town’s main street.
- **Regional axis alignment** — Aligns the main streets with regional roads or with the culture’s preferred directions.
- **Access generation** — Chooses adaptive or cultural local access generation.
- **Allow stairs** — Allows pedestrian stairs where the terrain is too steep for an ordinary street or lane.
- **Maximum street grade** — Maximum slope allowed for ordinary streets, shown as a percentage: 10% rises 10 metres over 100 horizontal metres.
- **Maximum lane grade** — Maximum slope allowed for lanes, shown as a percentage.
- **Maximum stair grade** — Maximum slope allowed for stair connections, shown as a percentage.
- **Widths by settlement size** — Scales street widths to settlement size so small places keep smaller roads.
- **Street operator** — Chooses the street-generation operator: organic paths or a grid.
- **Grid spacing / 1**, **Grid spacing / 2** — Spacing between grid lines in each of the two grid directions, in metres.
- **Lane spacing / 1**, **Lane spacing / 2** — Spacing between local lanes in each of the two grid directions, in metres.
- **Block area / Core / 1**, **Block area / Core / 2**, **Block area / Middle / 1**, **Block area / Middle / 2**, **Block area / Edge / 1**, **Block area / Edge / 2**, **Block area / Faubourg / 1**, **Block area / Faubourg / 2**, **Block area / Village / 1**, **Block area / Village / 2** — Range of target block areas in square metres for this growth zone.
- **Local access operator** — Chooses local access inside blocks, such as closes, branching dead ends, hutong or roji lanes.
- **Access depth** — Depth reached by local access ways inside blocks, in m.
- **Access budget** — Budget for adding local access ways.
- **Parcel depth / Core / 1**, **Parcel depth / Core / 2**, **Parcel depth / Middle / 1**, **Parcel depth / Middle / 2**, **Parcel depth / Edge / 1**, **Parcel depth / Edge / 2**, **Parcel depth / Faubourg / 1**, **Parcel depth / Faubourg / 2**, **Parcel depth / Village / 1**, **Parcel depth / Village / 2** — Range of lot depths in metres for this growth zone.
- **District area** — Area threshold in square metres between coarse district streets and finer local lanes.
- **Minimum block area** — Minimum block area in square metres.
- **Minimum block width** — Minimum block width in metres, measured as twice the inscribed radius.
- **Street-width multiplier** — Scales all street widths: 1 keeps their reference widths.
- **Street width by rank / 1**, **Street width by rank / 2**, **Street width by rank / 3**, **Street width by rank / 4**, **Street width by rank / 5** — Street width in metres for this road rank.
- **Street-width variation** — Variation around the reference street widths.
- **Street curvature** — Strength of bends in generated streets.
- **Contour following** — Strength of street alignment with terrain contour lines.
- **Terrain influence** — Weight of terrain in the street direction field.
- **Grid skew** — Angular skew variation applied to the grid, in radians.
- **Direction-field twist** — Rotation added to the street direction field, in radians.
- **Direction-field noise** — Amplitude of angular disturbances in the street direction field, in degrees.
- **Direction-field wavelength** — Wavelength of direction-field variation, in metres.
- **Direction-field randomness** — Amount of random variation in the direction field guiding streets.
- **Plaza threshold area** — Fork-shaped pieces below this area in square metres can become plazas.
- **Cul-de-sac ratio** — Probability of adding a local cul-de-sac to a deep block.
- **Passage depth** — Relative depth of a local passage into its block: larger values extend it farther towards the interior.
- **Long cuts** — Length threshold in metres above which a subdivision street becomes a higher-rank route.
- **Merge parallel streets** — Enables merging of nearby parallel streets to reduce redundant routes.
- **Parallel street merge** — Strength of the parallel-street merge.
- **Clean street ends** — Cleans street endings and short leftover road pieces after generating the network.
- **Organic branch variation** — Variation of branches in organic street patterns: 0 keeps the base pattern, higher values vary it more.
- **Varied roadside villages** — Reads a roadside village from its site: farm plots of their own width and depth, knots of houses, a green, field tracks and sometimes a back lane with a second row.
- **Deep block lanes** — Experimental: adds lanes to reach the interiors of deep blocks.
- **Village bridge budget** — Experimental: sizes village bridges to connect the banks that need access, accounting for existing land connections.
- **Street frontage** — Experimental: prunes unused local paths and streets while retaining necessary through routes.
- **Align enclosed grid** — Experimental: aligns an enclosed grid with its surrounding enclosure.
- **Links join roads** — Experimental: connects secondary footprint patches to the nearest served road when it is closer than the settlement nucleus.
- **Testing · access-way mouths on the axis** — Experimental: aligns local access-way entrances with the road axis.
- **Testing · remove road remnants** — Experimental: removes leftover pieces of roads around crossings.
- **Testing · join street ends** — Experimental: connects nearby street endings to improve continuity.
- **Testing · prune useless roads** — Experimental: removes redundant or unhelpful roads from the local network.
- **Orientation** — Aligns the street pattern with roads, cardinal directions, terrain or water.

#### Parcels

- **Culture** — Chooses the cultural rules for streets, lots and buildings.
- **Morphology preset** — Applies a set of street and parcel dimensions.
- **Recipe** — Chooses the planning recipe for this growth zone.
- **Growth zone** — Chooses core, middle, edge, suburb or village rules, affecting lot sizes, density and building heights.
- **Cultural parcel recipe** — Chooses the cultural lot recipe, such as burgage strips, courtyard plots or compounds.
- **Street operator** — Chooses the street-generation operator: organic paths or a grid.
- **House / court area / Core / 1**, **House / court area / Core / 2**, **House / court area / Middle / 1**, **House / court area / Middle / 2**, **House / court area / Edge / 1**, **House / court area / Edge / 2**, **House / court area / Faubourg / 1**, **House / court area / Faubourg / 2**, **House / court area / Village / 1**, **House / court area / Village / 2** — Range of reference house or courtyard areas in square metres for this growth zone.
- **Building coverage / Core / 1**, **Building coverage / Core / 2**, **Building coverage / Middle / 1**, **Building coverage / Middle / 2**, **Building coverage / Edge / 1**, **Building coverage / Edge / 2**, **Building coverage / Faubourg / 1**, **Building coverage / Faubourg / 2**, **Building coverage / Village / 1**, **Building coverage / Village / 2** — Range of the fraction of each lot covered by buildings: 0 leaves open land, 1 allows full coverage.
- **Street frontage / Core / 1**, **Street frontage / Core / 2**, **Street frontage / Middle / 1**, **Street frontage / Middle / 2**, **Street frontage / Edge / 1**, **Street frontage / Edge / 2**, **Street frontage / Faubourg / 1**, **Street frontage / Faubourg / 2**, **Street frontage / Village / 1**, **Street frontage / Village / 2** — Range of lot frontage widths along the street, in metres, for this growth zone.
- **Minimum street front** — Smallest street front aimed for when cutting house lots, in metres.
- **Parcel depth / Core / 1**, **Parcel depth / Core / 2**, **Parcel depth / Middle / 1**, **Parcel depth / Middle / 2**, **Parcel depth / Edge / 1**, **Parcel depth / Edge / 2**, **Parcel depth / Faubourg / 1**, **Parcel depth / Faubourg / 2**, **Parcel depth / Village / 1**, **Parcel depth / Village / 2** — Range of lot depths in metres for this growth zone.
- **Align homes to streets** — Aligns homes with the street serving their lot.
- **Denser smallholdings** — Uses denser arrangements for small agricultural holdings.
- **Town plot enclosure (empty = culture)** — Amount of enclosure around town lots.
- **Countryside field enclosure (empty = culture)** — Amount of enclosure around countryside fields.
- **Enclosure material** — Chooses walls, hedges or fences for lot boundaries.
- **Fill deep lots** — Allows buildings farther into deep lots, behind the street frontage.
- **Parcel tilt** — Random tilt of the shared parcel frame, in degrees.
- **Wide-lot probability** — Probability of generating a wider lot.
- **Lot-merging probability** — Probability of merging adjacent lots.

#### Programme

- **Intent** — Declares whether this place is a complete settlement, an isolated building or an activity site.
- **Template** — Selects an activity programme, such as a farm, mine or trading post, to guide the site’s uses and buildings.
- **Settlement condition** — Chooses whether the settlement is thriving, declining, abandoned or ruined.
- **Decay intensity** — Strength of decline or ruin applied to the settlement.
- **Historical policy** — Sets historical strictness: strict filters incompatible choices, inspired permits adaptations, fantasy allows broader combinations.
- **Historical period** — Historical context used to select suitable activities and buildings.
- **Declared navigable access** — Declares access to navigable water for activities that need river or sea transport.
- **Singular buildings (monuments, inns, stables, warehouses)** — Amount of landmarks and utility buildings: 1 uses catalogue counts, 0 keeps only the nucleus landmark, up to 3 adds more.
- **Agriculture weight** — Weight of agricultural activity in the programme: higher values favour more farming-related uses.
- **Commerce weight** — Weight of commerce in the programme: higher values favour trade-related uses.
- **Craft weight** — Weight of craft production in the programme: higher values favour workshops and related uses.
- **River function weight** — Weight of river-related activity in the programme.
- **Port function weight** — Weight of port activity in the programme, subject to suitable waterfront access.
- **Capital function weight** — Weight of capital functions in the programme, favouring seats of power and related uses.
- **Known resources** — Known resources available to the settlement.
- **Site choices and lore** — Declared site choices and context used by the programme.

#### Building sites and massing

- **Project architecture** — Chooses city volumes, compact house plans or detailed house models for generated buildings.
- **House plans** — Simple creates one main body per home.
- **Culture** — Chooses the cultural rules for streets, lots and buildings.
- **Requested floors** — Requested number of building levels, within the selected building model’s supported limits.
- **Building typology** — Chooses the building arrangement on lots: cultural, attached rows, courtyards, compounds or detached homes.
- **Fit source dimensions to lot** — Adapts source building dimensions to the available lot during urban placement.
- **Low houses in the countryside** — Favours low buildings in countryside settlements and rural lots.
- **House outbuildings (share kept)** — Share of eligible rural, village and suburb homes keeping their outbuildings: 0 removes them, 1 keeps all.
- **Back buildings of town lots** — Share of eligible town lots that build behind the front house.

#### Architecture and houses

- **Architectural pack** — Architectural family used to select building models and materials.
- **Recipe** — Chooses a building model within the selected architectural pack.
- **Roof system** — Chooses the roof shape.
- **Requested floors** — Requested number of building levels, within the selected building model’s supported limits.
- **Footprint system** — Chooses the building’s ground-plan system, within the selected model’s supported forms.
- **Source size multiplier** — Scales the source building model: 1 keeps its reference size.
- **House variation** — Amount of variation between generated houses: lower values repeat the source more closely.
- **Wealth** — Wealth level used to choose building details and quality: higher values favour richer variants.
- **Historical policy** — Sets historical strictness for architectural sources: strict, historically inspired or fantasy mixture.
- **Era** — Filters architectural sources by historical era.
- **Allow later traditions** — Allows architectural traditions later than the selected era when choosing source models.
- **Source variant** — Pins a particular variant of the selected building model.
- **Body count** — Requested number of main building bodies, within the model’s supported limits.
- **Courtyard ratio** — Share of the building plan reserved for its courtyard.
- **Roof pitch** — Roof slope in degrees.
- **Roof overhang** — Distance the roof projects beyond the walls, in m.
- **Structural frame material** — Chooses the material of the building’s structural frame.
- **Wall infill material** — Chooses the material filling the walls between structural members.
- **Wall coating** — Chooses the exterior coating or finish applied to walls.
- **Roof cladding** — Chooses the roof covering material.
- **Source site slope** — Slope of the source building’s site, in degrees, used to adapt its base and supports.
- **Free workshop preset** — Selects a free-workshop building preset.
- **Exact width** — Exact width of the free-workshop building, in m.
- **Exact depth** — Exact depth of the free-workshop building, in m.
- **Support kind** — Chooses how the workshop building is supported: ground, posts, piers, raft or rock.
- **Support height / Minimum**, **Support height / Maximum** — Height range of the building supports, in metres.
- **Support material** — Chooses the material used for the workshop building’s supports.
- **Roof frame material** — Chooses the material supporting the roof in the free workshop.
- **Base material** — Chooses the material of the building base in the free workshop.

<!-- end of the settings -->
