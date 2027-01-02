# House types

Ordinary town lots take a documented house type (`rust/crates/core/src/urban/forms/house_types.json`): the plan, storeys, roof, materials and details of one real house, chosen together. This file gives the source of each figure. A figure marked *est.* has no source yet: it is an estimate, to be replaced when one is found.

## How a culture gets its houses

1. `parts`: shared pieces (a plan, a roof, a wall, a street front). Each is a partial type.
2. `types`: parts merged in order, then the type's own figures.
3. `packs`: the list of types of an architecture pack. `cultures`: the list of a culture that differs, with its shares by zone and, if needed, parts laid over every type (its own brick, its own storey height).
4. `trades`: who lives there, from the role of the quarter (`craft:weavers`, `port`, `gardens`...), its wealth and whether the town put a shop on the lot. The household comes first: the house is chosen among those built for its trade, and where none fits the lot it takes an ordinary one and keeps its trade, which changes its street front, its yard and its floor plan.

A lot first takes a type whose frontage, depth and wealth range hold it. Where none does, or where the sides of the lot turn, it takes the type of its culture nearest in means whose own street range, with square corners, still stands between its walls: the house keeps the measures of its type and leaves the rest of the lot open. The passes that tidy a lot later may add to a laid house, never cut it. Only a lot where no type stands keeps the home of its culture's kit (`styles.json`), and is counted.

The roles a town gives its dwellings decide first. `roles` names those a type is for, the ordinary homes when absent; `grand` marks the large house of a culture, which a mansion takes. A court house takes a type with a court, a compound one with a yard or a court, a farm one of the villages (its barns come from `farmsteads.rs`). Where none of these stands on the lot, any home of the culture does, before the home of its kit.

`streets` says where a type stands: `on` names the streets (`main`, `street`, `lane`; all when absent), and `run` is the share of those streets the type lines without a break, drawn once for the whole street. A type with a `run` stands nowhere else.

The lot lays the house and hands its street wall to the massing with it, so the house stands exactly where its lot put it; if the ground left to build on refuses the chosen type, the next one of the culture that stands there is laid. On a slope it keeps its street and stands on a footing.

The page reads the same file (`web/src/render/houseTypes.ts`): one rule gives the storeys and openings of the street wall, for the 3D house and for its floor plan (`rust/crates/interiors/src/typed.rs`). The roof over a floor one can stand on is a level of its own there (`attic.rs`): a chamber, a store or a lumber room by type and trade. Doors, gates, signs and the steps up from a falling street are in `houseTypeDoor.ts`; the engine records how far the street lies under the floor (`front.falls`).

One description serves every view. The 3D view of the map draws it whole next to the camera (the block level `nearest` of `render/world/buildingsBlocks.ts`), then bodies with painted openings, then boxes. Extra and Ultra keep the whole house much farther away.

## State of each culture

| Culture | Types | Own or shared | State |
|---|---|---|---|
| european-organic | street-range-hall-with-yard, jettied-row, gabled-hall, street-range-hall, jettied-rents, courtyard-hall, cruck-longhouse | own | for review |
| hanseatic | traufenhaus-mit-hof, giebelhaus, traufenhaus, bude, buden-row, hallenhaus | own | for review |
| italian-comune | casa-con-corte, schiera, portico-house, palazzetto, casa-torre, schiera-row, schiera-cell, schiera-cell-row, palazzo-con-cortile, casa-da-lavoratore | own | for review |
| flemish-cloth-town | diephuis, houtgevel, breedhuis, godshuis-row | own | for review |
| rynek-town | kamienica, dum-s-podloubim, kamieniczka, dom-podcieniowy | own | for review |
| bastide | maison-de-tete, maison-bloc, couvert-pierre, couvert-bois, maison-de-ruelle, maison-de-terre | own | for review |
| venetian-lagoon | casa-a-portego, casa-in-calle, casetta, case-in-serie | own | for review |
| ksar-oasis | dar-ksourienne, dar-sans-patio, dar-a-puits-de-lumiere, tighremt | own | for review |
| hadhrami-tower | bayt-shibami-saghir, bayt-shibami, bayt-al-tajir | own | for review |
| native-pueblo | pueblo-adobe-house, pueblo-room-block, pueblo-terrace-block | own | for review |
| ottoman | koy-evi, dis-sofali-ev, konak, dukkan | own | for review |
| byzantine-greek | anogokatogo, dromiko, archontiko | own | for review |
| newar | pikhache, pikhache-dalan, pikhache-sanjhya, chukache | own | for review |
| japanese-jokamachi | dozo-mise, tsumairi-machiya, ura-nagaya, tsushi-nikai-machiya, ashigaru-yashiki, ogata-machiya, buke-yashiki, omotedana-ura-nagaya, yotsumadori-minka | own | for review |
| sahel | maison-simple, maison-a-enclos, maison-toucouleur, maison-marocaine | own | for review |
| hausa-kano | gidan-zaure, gidan-tsakar-gida, gidan-bene | own | for review |
| swahili-stone-town | nyumba-ya-makuti, nyumba-ya-mawe, omani-courtyard-house, makan-dukan, duka-row | own | for review |
| yoruba | agbo-ile, orowa, agbo-ile-oloye | own | for review |
| ethiopian-highland | chika, tukul, tukul-two-storey | own | for review |
| great-zimbabwe | dhaka-house, dhaka-stone-enclosure | own | for review |
| kraal | umuzi, umuzi-extended | own | for review |
| aztec | calli-de-tierra, calli-de-patio, tecpan-cuexcomate | own | for review |
| maya | casa-de-servicio, casa-de-alfareros, casa-de-albarrada, casa-de-galeria, xa-anil-naj | own | for review |
| inca | recinto-de-patio, kancha-qosqo-ayllu | own | for review |
| mississippian | wall-trench-small-house, wall-trench-house, wall-trench-elite-house | own | for review |
| nomad-camp | ger-four-khana, ger-five-khana | own | for review |
| mongol-ordu | ger-four-khana, ger-five-khana, ger-six-khana | own | for review |
| siberian-camp | chum-family, chum-large | own | for review |
| native-plains | tipi-family, tipi-large | own | for review |
| inuit-camp | iglu-travel, iglu-family, iglu-two-family, inuit-sod-house | own | for review |
| chinese | za-yuan, sanheyuan, yijin-siheyuan, erjin-siheyuan, pumian-fang, pingding-pu, zuofang-yuan, nong-yuan | own | for review |
| korean | sijeon, ttwari-jip, choga, giwa-hanok, yangban-hanok | own | for review |
| vietnamese-citadel | nha-tranh, nha-ong-gac-xep, nha-ong, nha-ong-hang-bac, xuong-pho, nha-ba-gian, nha-nam-gian | own | for review |
| russian-kremlin | izba, pyatistenok, khoromy | own | for review |
| slavic-gord | polziemianka, chata-zrebowa, zagroda-zrebowa, dom-dwuizbowy | own | for review |
| caucasian-highland | baniani-sakhli, darbazi, glkhatun, machubi, melikis-aparank | own | for review |
| wizard-city | foreland-land, timber-foreland, backland | own | for review |
| orcish | bone-hut, bone-hut-great | own | for review |
| myconid-colony | trullo | own | for review |
| lizardfolk-swamp | crannog, loch-roundhouse | own | for review |
| merfolk-tidal | clochan, clochan-group | own | for review |
| medina | dwira, dar-fassi, dar-notable, hanut | own | for review |
| japanese-contemporary | pencil-biru, sangai-date, nagaya-shoten, mokuchin-apato, nikai-date, manshon, noka | own | for review |
| southeast-asian-tropical | nha-pho, tuek-thaeo, nha-hem, thaohao, ban-dieo, khrueng-tuek | own | for review |
| south-asian-metropolis | builder-floor, punjabi-makan, colony-makan, kholi, bar-chawl, kothi, gaon-makan | own | for review |
| informal-urban-expansion | casa-barriada, casa-volada, choza-de-estera, face-me-i-face-you, lagos-storey-building | own | for review |
| latin-american-hillside | casa-favela, casa-comuna, predio-de-quitinetes, barraco, edificio-zona-sul, casa-de-corredor | own | for review |
| sub-saharan-african-metropolis | maison-a-balcon, maison-basse, rooming-house, immeuble-dakar, maison-parcelle, concession-medina, storey-compound, accra-compound-house, villa-east-legon | own | for review |
| american-grid | brownstone, old-law-tenement, two-flat, workers-cottage, frame-house | own | for review |
| art-deco-metropolis | setback-tower, apartment-house-1920s, brownstone, old-law-tenement, two-flat, frame-house | own | for review |
| industrial-victorian | bylaw-terrace, bay-window-terrace, back-to-back, garden-cottage-pair, garden-villa | own | for review |
| garden-city | garden-cottage-pair, garden-cottage-row, garden-villa | own | for review |
| haussmannian | immeuble-de-rapport, immeuble-a-oriels, immeuble-restauration, maison-de-faubourg, maison-a-loyer, pavillon, villa-vesinet | own | for review |
| belle-epoque | zinshaus, arbeiterzinshaus, berhaz, villa-hietzing, small-detached-house | own | for review |
| mediterranean-modern | casa-de-renta, casa-de-pisos, villa-sarria, small-detached-house | own | for review |
| european-contemporary | etagehus, infill-block, portiekwoning, stadswoning-row, villa-hellerup, small-detached-house | own | for review |
| post-socialist-european | kamienica-czynszowa, blok-wielkoplytowy, dom-kostka, small-detached-house, villa-cotroceni | own | for review |
| latin-american-grid | casa-chorizo, casa-de-altos, edificio-de-renta, casa-chorizo-with-yard, villa-belgrano | own | for review |
| north-african-contemporary | immeuble-casablanca, habitat-adapte, maison-trame, maison-trame-raised, maison-a-cour-du-bled, villa-anfa | own | for review |
| middle-eastern-contemporary | beirut-immeuble, amman-apartment-house, amman-house, beirut-central-hall | own | for review |
| modernist-functionalist | superquadra-slab, superquadra-400, chandigarh-shop-flat, chandigarh-terrace, casa-w3, casa-cidade-satelite, casa-lago-sul | own | for review |
| soviet-socialist | stalinka, khrushchyovka, panelka, dvukhetazhka, chastny-dom, dacha | own | for review |
| global-high-rise | tong-lau, podium-tower, pencil-tower, resettlement-block, nt-village-house | own | for review |
| gulf-contemporary | abu-dhabi-block, marina-tower, deira-block, bait-shabi, villa-khaliji | own | for review |
| eco-city | baugruppe-passivhaus, vauban-row, hammarby-block, solarsiedlung-house, holzhaus | own | for review |
| chinese-megacity | gaoceng-tower, duoceng-slab, lilong, gongren-xincun, woshou-lou, nongcun-loufang | own | for review |
| korean-high-rise | apateu-slab, apateu-tower, sangga, dagagu-villa, dasedae-piloti, saemaul-house | own | for review |
| american-suburbia | minimal-tract-house, ranch-house, two-storey-stucco, craftsman-bungalow, dingbat, shop-with-flats, rural-ranch | own | for review |
| australian-suburban | queenslander, stump-cottage, fibro-cottage, triple-fronted-brick, six-pack, project-home, awning-shop, acreage-house | own | for review |
| persian | khaneh-ye-kuchak, khaneh-ye-eyvan, khaneh-ye-andaruni-biruni, isfahan-dokan, khaneh-house-with-yard | own | for review |
| mesopotamian | ur-linear-house, ur-courtyard-house, ur-area-five-house, ur-street-shop | own | for review |
| levantine-tell | saidiyeh-one-room-house, four-room-house, beth-shean-pillared-house, four-room-house-with-yard, saidiyeh-house-with-yard | own | for review |
| oasis-caravan | bukhara-one-court-house, bukhara-ayvan-house, bukhara-birun-darun-house, telpak-furushon-dokon | own | for review |
| egyptian-planned | deir-el-medina-row-house, amarna-central-hall-house, amarna-walled-villa, amarna-house-with-yard | own | for review |
| nubian-fortified | dongola-two-room-house, nubian-barrel-vault-house, hamadab-block-house, dongola-ecclesiastics-house, nubian-vault-house-with-yard | own | for review |
| necropolis | deir-el-medina-row-house, menkaure-temple-apartment, khentkawes-causeway-house | own | for review |
| indian-temple | banarasi-karigar, luxa-angan, basphatak-chowk-ghar, kashmiri-mal-haveli | own | for review |
| dravidian-temple | thinnai-kutcha, agraharam-muttram, chettiar-valavu | own | for review |
| rajput-fort | jaisalmer-chowk, jaisalmer-jharokha, jaisalmer-haveli | own | for review |
| indus-planned | mohenjo-daro-small-house, mohenjo-daro-court-house, mohenjo-daro-great-house | own | for review |
| himalayan-terraces | leh-khangpa, ladakhi-rabsal, ladakhi-khangpa-yard | own | for review |
| tibetan-monastery | tsong-khang, gora, zim-sha | own | for review |
| khmer | phteah-rong, phteah-rong-doeung, phteah-keung | own | for review |
| bagan | ein-east-pwa-saw, ein-minnanthu, ein-the-pyin-taw | own | for review |
| javanese-courts | omah-kampung, omah-limasan, omah-joglo | own | for review |
| barbarian | handwerkerhaus-wierde, wohnstallhaus-wierde, herrenhof-wohnhalle | own | for review |
| barbarian-norse | skeie-langhus, vorbasse-langhus | own | for review |
| norse-ringfort | trelleborghus-hovedborg, trelleborghus-forborg | own | for review |
| barbarian-celtic | rath-small-roundhouse, rath-large-roundhouse | own | for review |
| celtic-oppidum | maison-sur-poteaux-corent, maison-sur-radier-corent, maison-aristocratique-corent, halle-sur-cour-corent | own | for review |
| native-iroquoian | iroquoian-short-longhouse, iroquoian-extended-longhouse | own | for review |
| pnw-plank-village | haida-plank-house, haida-plank-house-sgang-gwaay, haida-plank-house-kung | own | for review |
| guarani-village | oga-guasu, oga-guasu-rengger | own | for review |
| maori-pa | wharepuni-thatch, wharepuni-slab | own | for review |
| budj-bim | wuurn, wuurn-large | own | for review |
| gnomish | grachtenhuis, breed-grachtenhuis, pakhuis | own | for review |
| goblin-warren | grubenhaus, grubenhaus-large | own | for review |
| roman-core | taberna, strip-house, casa-a-graticcio, insula, domus-ad-atrio, domus-con-peristilio, villa-rustica | own | for review |
| al-andalus | casa-elemental, casa-con-zaguan, casa-nazari-porticada, casa-almaceria, corral-taller, casa-de-alqueria, tienda-de-alcaiceria | own | for review |
| the other 16 | none yet | kit of `styles.json` | not started |

States: not started, inherited (a pack's list, not checked for this culture), checked (sources read, list corrected), finished (details, a floor plan per type and all detail levels reviewed on pictures).

## European timber towns (`european-organic`)

Reference: York, Rouen and other timber-framed towns, 14th to 16th century.

| Type | Figure | Value | Source |
|---|---|---|---|
| jettied-row | depth of the range | 4.9–6.4 m | Ranges 16–21 ft deep [1] |
| | bay | 3.4 m | Bays 10–12 ft long [1] |
| | frontage | 3–11.5 m | One bay per tenement, Lady Row [2], to three bays; upper limit *est.* |
| | storeys | 2, sometimes 3 | Lady Row, 1316: two storeys [2]; three common from the 15th century [1] |
| | ridge | along the street | About half of the multi-storey framed houses [1] |
| jettied-rents | plan | a row of two-storey dwellings under one roof, a door each, one room to a floor | Lady Row [2], [3] |
| | width of one dwelling | 5 m | *est.* |
| | place | fronts of 13.5 m and more, on any street | Small houses at the edge of the town and in back yards, Stamford [4]; on main streets *est.* |
| gabled-hall | depth | 9.1–12.2 m | Houses at right angles run back 30–40 ft, three bays [1] |
| | frontage | 4.5–9 m | Narrow gabled fronts [1]; Rouen plots 5–6.5 m [5]; Cluny front 6.90 m [6]; limits *est.* |
| | storeys | 3, sometimes 2 | Usually three [1] |
| | ridge | across the street | [1] |
| | frame | posts about 0.55 m apart, no braces; windows in pairs between a sill rail and a head rail; shop across the whole front | Gothic house in Reims, drawn in 1844 [7] |
| street-range-hall | range and hall | 5.2–6.4 m deep, hall 7–12 m behind | Goodramgate 41–45: front range of three storeys, one-storey hall behind [2]; length *est.* |
| | frontage | 8–20 m | Single ranges along the street 40 and 44 ft wide, two ranges with carriage entries, Stamford [4]; limits *est.* |
| | passage | 4 houses in 5 | Through passage to the yard is usual [1]; share *est.* |
| street-range-hall-with-yard | plan | the same range, 8–13 m wide, against one side of a front of 12–30 m; a wall with a gate closes the rest, the yard lies behind it | Halls set along the street with a yard beside them, Pantin 1962 [8], read in a search summary: to be confirmed; widths *est.* |
| courtyard-hall | plan | a street range with a cart gate, a side range and the hall range round a court, for a mansion or a court house | Strangers' Hall, Norwich: hall set back from the street, its courtyard the way in, a porter's lodge at the gate [612]; court 5.5–11 m, heights and share of timber *est.* |
| cruck-longhouse | plan | the farm: one body 13–18 by 4.6–5.4 m at the back of its croft, door in the middle of the long wall, smoke through the roof | Longhouses of Wharram Percy, the excavated one on crucks, 14th century [613]; measures *est.* |
| all | walls | seven in ten show the frame, the others are rendered over | Lady Row is rendered [3]; share *est.* |
| | jetties | street side only | Usually on the front only [1]; near systematic in Rouen until the ban of 1520 [5]; projection 0.45 m a floor *est.* |
| | shops | 35–70 % | Shops probable on ground floors [1]; shares *est.* |
| | chimneys | brick stacks | Brick stacks from the 16th century, no medieval ones in timber houses [1] |
| | storey heights, pitch 48–56°, openings | | *est.* |

## Hanseatic towns (`hanseatic`)

Reference: Lübeck, Stralsund, Wismar, 13th to 16th century.

| Type | Figure | Value | Source |
|---|---|---|---|
| giebelhaus | frontage | 5.4–11 m | Plots 8.10–9.50 m wide in Lübeck [9]; lots about 10 x 30 m in Stralsund [10]; lower limit *est.* (the town's own lots) |
| | depth | 14–19.5 m | Cellars 17–19.5 m long in Wismar [11]; lower limit *est.* |
| | ground floor (Diele) | 4.5–5.6 m high | 5–7 m in the 16th century [9]; 4.5–5 m [10] |
| | storage floors in the gable | 1.85 m | Wismar [11] |
| | storeys under the eaves | the Diele, often one over it | Early houses have only a work hall and three to five storage floors [9] |
| | rear wing | about half the width, two storeys, 7–11 m | Half the width, always two storeys [9]; usually 10 m long [10] |
| | street wall | stepped gable, blind niches, rows of loft hatches [9]; one wide window under a low arch on each side of the portal, pilasters rising over the steps | Wulflamhaus [12] |
| traufenhaus | ridge, cross gable | along the street, 3 in 4 with a cross gable | Eaves houses with high ground floor and a stepped cross gable from the late 16th century [9]; share *est.* |
| traufenhaus-mit-hof | plan | the same house, 6.5–10.5 m wide, beside a wall with the gate (*Torweg*) to its yard | Gateways beside houses in the Lübeck house files [13], read in a search summary: to be confirmed; widths *est.* |
| hallenhaus | plan | the farm: byre, threshing floor and house under one thatched roof, a great door in the gable, no chimney; 9.5–12 by 18–24 m | House of Maxdorf, 1786: 22.4 by 10 m, 8.9 m high [614]; the older two-post kind taken a little smaller, *est.* |
| bude | front, storeys | wall of up to 11 m to the street, usually two storeys, brick | Eaves wall about 10 m, usually two storeys, craftsmen [10] |
| | place | side streets, alleys, edge of the town | [9] |
| buden-row | plan | several Buden under one roof, a door each, 5 m wide, on fronts of 12 m and more on any street | *est.* |
| all | share of gabled houses | 6 in 9 in the core, fewer outside | Gabled to eaves houses about 35:65 over a whole town [14] |
| | pitch 48–61°, depth of eaves houses, openings | | *est.* |

## Italian communes (`italian-comune`)

Reference: Bologna, Siena, Viterbo, San Gimignano, 13th to 15th century.

| Type | Figure | Value | Source |
|---|---|---|---|
| schiera | frontage | 3.5–9 m | Lots of 16, 18 and 22 ft around a module of 20 [15]; 3.50–4.50 and 7–9 m [16] |
| | storeys | 3, 2 or 4 | Via dei Rossi 66–70, Siena: four [17]; shares *est.* |
| schiera-row | plan | two or more row houses built together, 5.6 m each (18–22 ft), on any street | Module [15]; building together *est.* |
| schiera-cell, schiera-cell-row | plan | the row house before it grew backwards: one room deep, on shallow lots | One module on the street [15]; depth 5–6.4 m taken equal to that module, *est.* |
| casa-con-corte | plan | one row house 5–8 m wide and one room deep, beside a wall with the gate to its court | Court houses described for Iglesias [18], read in a search summary: to be confirmed; widths *est.* |
| portico-house | depth of the walk | 2.66 m | Bologna, statute of 1288: at least 7 Bolognese feet [19] |
| | place | whole main streets, about one in three | The walk runs on from house to house [19]; share *est.* |
| | front | round arches with a pale band, a string course at each floor, wide eaves on brackets | [20], a later house of the same kind |
| palazzetto | storeys, front | 3 high storeys, large pointed arches at street level, brick | Via dei Rossi 44, Siena [17] |
| palazzo-con-cortile | plan | four ranges round a court with a walk on arches on three sides, three or four storeys, stone, for a mansion or a court house | Palazzo Davanzati, Florence, mid-14th century: three arches on the street, court behind them with the stair, four floors over it, *pietra forte* [615]; measures *est.* |
| casa-da-lavoratore | plan | the farm of a *podere*: one compact body of two storeys, 10–14 by 8–10 m, the animals under the rooms | House on the holding, as the sharecropping lease asks [616]; measures and openings *est.* |
| casa-torre | wall | rows of putlog holes, some filled, in Ultra | Spacing 1.45 m by about 1.9 m, *est.* |
| casa-torre | storeys | 4–6 | Towers up to 54 m stand in San Gimignano; a lived-in tower house is lower, *est.* |
| all | pitch | 17–19.5° | Slopes of 30–35 % in central Italy [21] |
| | range depth, storey heights, openings | | *est.* |

Not drawn yet: the house with an outside stair and landing (*profferlo*) of Viterbo, about 8 m of front: its stair would stand in the street.

## Flemish cloth town (`flemish-cloth-town`)

Reference: Bruges, with one house of Oudenaarde, 14th to 17th century. The brick house with a stepped gable is the front of the later Middle Ages and after; the timber front stood beside it until the 17th century.

| Type | Figure | Value | Source |
|---|---|---|---|
| diephuis | frontage | 4.5–9 m | Kraanplein 4: 8.3 m [22]; Vlamingstraat 45: 7.95 m [23]; Oudenaarde, Hoogstraat 7: 4.8 m inside [24]; street fronts in two quarters of Bruges: medians 7.1 and 8.5 m, one in ten under 4.7 and 5.2 m [25] |
|  | depth of the front house | 11–15 m | 12.3 m [22]; 11.3 m inside over a cellar of 13.8 m [24]; upper limit *est.* |
|  | ridge | across the street | "Diephuis" [22], [26] |
|  | storeys | 2, or 3 | Two and an attic [22]; three [26]; shares *est.* |
|  | back house | 2 storeys, lower than the front house, 0.55–0.7 of the front, 6–12 m | Lower rear wing [26]; a rear range 5.3 m wide and 14.6 m long [23]; chance and lengths *est.* |
|  | pitch | 55–62° | Ten roofs measured in Bruges, 55 to 62° [23] |
|  | gable | stepped, eleven steps and a top piece; loft hatch between round windows | [26] |
|  | wall, cover | brick, Flemish pantiles | Brick from the start, about 1270–1300 [22]; [26] |
|  | bay | 2.4 m | Three bays on 7.95 m [23], [26] |
|  | openings | slightly arched over the windows | Upper windows [26], on a front of the early 18th century; *est.* before |
|  | ground 3.6–4.2 m, storey 3–3.4 m, openings, shops, loft |  | *est.* |
| houtgevel | form | deep house with a jettied timber front | Fronts of this kind were replaced in brick in 1678, 1707 and 1716 [23] |
|  | frontage and depth | 4–8.5 m, 10–14 m | The same plots [25]; *est.* for this type |
|  | roof | as the diephuis | [23] |
|  | jetty 0.35 m, heights, openings, 2 or 3 storeys |  | *est.* |
| breedhuis | form | ridge along the street | Stands beside the deep house, Kuipersstraat 23 [23] |
|  | depth | 5.5–8 m | One house 5.5 m deep and 6 m wide [23]; upper limit *est.* |
|  | pitch | 55–60° | Kuipersstraat 23: 60° [23]; lower limit from the other roofs [23] |
|  | frontage | 4.5–13 m | Footprints [25]; that the widest belong to this type is *est.* |
|  | storeys 1–3, heights, openings |  | *est.* |
| godshuis-row | plan | a row of one-room dwellings under one roof, two bays each: a door, a window | De Meulenaere, 1613: 24 dwellings in two rows of twelve round a garden [27], [28] |
|  | width of one dwelling | 3.9 m | Rows of 49.0 m and 45.3 m for twelve dwellings each: 4.1 and 3.8 m [29] |
|  | depth | 5.2–5.8 m | 5.6 m and 5.4 m; St Joseph 5.2 m [29] |
|  | storeys | 1 | [27], [28] |
|  | wall | brick, whitewashed (written as plaster, so that the wash is drawn), tarred plinth | White [27]; plinth [30] |
|  | cover | pantiles 3, slates 2 | Slate [27]; pantiles [30]; shares *est.* |
|  | chimneys | one stack for two dwellings back to back | [27] |
|  | pitch 48–54°, height 2.6–2.9 m, openings |  | *est.* |

## Rynek town (`rynek-town`)

Reference: Kraków, Wrocław, Toruń, and the towns of Bohemia, 13th to 16th century; Lanckorona for the timber house.

| Type | Figure | Value | Source |
|---|---|---|---|
| kamienica | frontage | 6.5–11.5 m | Wrocław houses 6.5–9.5 m wide [31]; fronts on the market of Kraków about 10 m [32]; upper limit *est.* |
|  | depth | 11–17 m | Wrocław: about 11 m at first, longer after enlargement; 9.2 x 18, 8.1 x 18.9, 6.5 x 12.5 m [31]; Toruń about 16 m [33] |
|  | rear wing | 0.5–0.65 of the front, 5–8 m | 5 x 6.75 m behind a house of 9 x 11.25 m [31]; chance *est.* |
|  | storeys | 2, or 3 | Two, then three in the 14th and 15th centuries [32]; shares *est.* |
|  | ground floor | 3.8–5.2 m | 3–4 m in Kraków [32]; 3–6 m in Toruń [34], a great hall over 5 m [33] |
|  | storage floors | 2 m | Toruń [34] |
|  | gable | stepped, blind niches, pinnacles | [34], [32], [33] |
|  | door | 1.2 m wide, near one edge of the front | 0.9–1.2 m, no carts [32] |
|  | hearth | half way along a side wall | [34] |
|  | upper storeys 3–3.5 m, pitch 56–61°, openings, shops |  | *est.* |
| kamieniczka | plan | craftsman's house, two or three bays wide | [34] |
|  | storeys | 1, sometimes 2 | "Typically single-storey" [34]; share *est.* |
|  | frontage and depth | 4.5–9 m, 9–12 m | Toruń 4.6 x 12, 6 x 12, 8 x 10 m [33]; Wrocław 7 x 9, 7 x 11 m [31] |
|  | walls | brick 3, timber 1 among the poor | Early houses of wood or half-timber [34]; shares *est.* |
|  | heights, pitch 50–56°, openings |  | *est.* |
| dum-s-podloubim | frontage | 7–12.5 m | České Budějovice 8.6–9 m, Třeboň 10.5 m [35]; Telč, houses on the square: median 11.0 m, one in ten under 8.1 m [36] |
|  | depth | 15–21 m | České Budějovice and Třeboň 21 m, arcade included in one case [35]; lower limit *est.* |
|  | rear wing | about half the front | One wing in the yard is usual [35]; length *est.* |
|  | arcade | under the upper floor | Arcades before the houses [37], [38]; depth 3.5 m: two bays measure almost 8 m in Čáslav, no. 150 [38], so one is at most 4 m; 3.5 *est.* |
|  | storeys | 2, sometimes 3 | Two [37]; share *est.* |
|  | ridge, pitch 45–52°, walls, colours, heights, openings |  | *est.* |
| dom-podcieniowy | form | one storey, timber, tall roof, gable to the square, wide eaves on posts, tall masonry base | Lanckorona, rebuilt in the old form after a fire at the end of the 19th century [39]; log walls *est.* |
|  | frontage and depth | 7–15 m, 11–14 m | Houses on the square of Lanckorona: median front 12.9 m, median depth 12.2 m, 11 houses [40]; lower limit *est.* |
|  | cover | shingles, thatch among the poorest | *est.* |
|  | walk 2.4 m, pitch 45–52°, heights, openings |  | *est.* |
| all | arcades lined without a break | 2 main streets in 5 | *est.*; in the sources they line the market square, which the format cannot name |
| dum-s-podloubim, kamieniczka, dom-podcieniowy | chimney | 0.9 m beside the ridge, in the middle 40–60 % of the depth | No source read: *est.* |

Not built yet: dum-s-prujezdem.

## Bastide (`bastide`)

Reference: Villefranche-de-Rouergue, Figeac, Saint-Antonin, Monpazier, 13th and 14th century; Mirepoix for the timber arcades, 16th century. Figeac and Saint-Antonin are older towns with planned quarters of the same pattern, not bastides.

| Type | Figure | Value | Source |
|---|---|---|---|
| maison-de-tete | place | head of the block, gable to the main street | [41] |
|  | frontage and depth | 5.5–9 m, 12–19.5 m | About 6 x 12 m in Figeac; 7.5 x 15–20 m in Villefranche [41]; Monpazier, many plots 7.5–8 m wide and 19.5 m deep [42] |
|  | street front | shop arches over the whole width; the door is on the side lane | [41], [43] |
|  | storeys | 3, sometimes 2 | Most houses of Saint-Antonin have two floors over the ground floor [43]; share *est.* |
|  | heights | ground 3.2–3.8 m, storeys 3.1–3.5 m | Total height 10–12 m with two upper floors [43]; split *est.* |
|  | windows | in pairs, under a string course at each floor | 13th and 14th century [43]; sizes *est.* |
|  | arches | pointed | The relieving arches of the shop openings and windows are low or pointed [43]; *est.* for the arch seen in front |
|  | walls, cover | stone; half-round tiles 4, stone slabs 1 | Tiles today, several houses first had limestone slabs [43]; shares *est.* |
|  | pitch | 17–19.5° | *est.* (the earth houses of Perpignan are at 14–17° [44]) |
| maison-de-ruelle | place | continuous rows on the lanes, eaves to the lane | [41] |
|  | frontage | 3.5–13 m | Mostly 5.5–6 m, from 3 to 9 m, in Figeac; 4.5–7.5 m in Villefranche [41]; above 9 m *est.*, one front in ten in Monpazier is over 14 m [42] |
|  | depth | 5.8–7.5 m | 5.8–6 m; 7–7.5 m [41] |
|  | storeys 2–3, heights, openings, pitch |  | *est.* |
| maison-bloc | form | large rectangular house with one or two upper floors, arches or wide openings on a main street | [45] |
|  | frontage | 9–15 m | One house on two head plots [41]; upper tenth of the fronts of Monpazier [42]; *est.* for this type |
|  | depth 9–13 m, heights, pointed arches |  | *est.* |
| couvert-pierre | form | stone house over an arcade round the market | Monpazier: 22 arcaded houses, 17 stand [46]; storeys carried on arcades were usual on the squares of the French planned towns [37] |
|  | frontage and depth | 5–10 m, 11–16 m | Monpazier plots [42]; limits *est.* |
|  | walk | 3.5 m | *est.*, from [38] |
|  | arches | pointed | First windows of Monpazier [47]; arcade *est.* |
|  | storeys 2–3, heights, openings |  | *est.* |
| couvert-bois | form | timber floors on posts over the walk, first floor projecting, shop at street level | Mirepoix [48] |
|  | storeys | 3, sometimes 2 | Two upper floors [48]; share *est.* |
|  | ridge | continuous along the square | [48] |
|  | frontage and depth, jetty 0.3 m, heights |  | *est.* |
| maison-de-terre | frontage | 3.5–9 m | 3.5–7 m, on average 5 m [44]; above 7 m *est.* |
|  | depth | 9–12 m | 9–15 m, about 10 m in Perpignan [44] |
|  | storeys and heights | 2 and a low loft; ground 2.6–2.9 m, storey 2.4–2.6 m | Eaves at 6 m at most, ridge at 9 m at most [44]; split *est.* |
|  | pitch | 14–16.7° | Fall of 25 to 30 % [44] |
|  | walls | rammed earth on a stone base | [44]; share rendered *est.* |
|  | who | labourers, craftsmen | "Prolétariat" and the working part of the middling sort [44] |
|  | cover, openings | tile | *est.* |

## Venetian lagoon (`venetian-lagoon`)

Reference: Venice, 14th to 16th century. **The weakest table of the group**: the published measures are in books that could not be read (Trincanato, *Venezia minore*; Maretto; Goy). Only forms, storeys and the fronts of the larger houses have sources.

| Type | Figure | Value | Source |
|---|---|---|---|
| casa-a-portego | plan | a hall through the depth of the house, rooms on one or both sides; front in three parts, a group of lights in the middle, single windows beside it | [49]; rooms on one side only from the chapter titles of [50] |
|  | arches | ogee | Hardly a palace in Venice without some window of this order, from the late 13th century [51] |
|  | walls | brick, never thick; plastered red (crushed brick) or white (marble dust) | Plasters from the 16th century [49]; shares and tints *est.* |
|  | frontage | 6.5–14 m | Smaller named palaces: 9.7, 9.9, 10.4, 11.2, 12.9, 13.1 and 13.4 m [52]; under 9.7 m *est.* (houses with rooms on one side only [50]) |
|  | depth | 13.5–20 m | 13.5, 13.5, 14.2, 17.8, 20.7 m; others to 37 m [52] |
|  | storeys | 3 or 4 | Mostly 4 levels on the map [52]; share *est.* |
|  | heights | ground 3.4–4 m, storeys 3.4–4 m | Palazzo Barbaro: 21 m, four levels [52]; split *est.* |
|  | roof, size of openings | low, ridge along the street | *est.* |
| casa-in-calle | form | shop below, dwelling above | Calle del Paradiso [53] |
|  | storeys | 2–4 | Two in Calle del Paradiso [53]; others *est.* |
|  | frontage 4–9 m, depth 7–10 m, heights |  | *est.* |
| casetta | every figure | 4–12 x 6–8 m, 1–3 storeys | *est.* |
| case-in-serie | form | several alike houses built at once | Calle de la Masena, first half of the 16th century [54]; 26 houses in Calle del Paradiso [53] |
|  | storeys | 2–5 | Five [54]; two [53] |
|  | wall, cover | brick with Istrian stone, half-round tiles | [54] |
|  | front | regular, the flues standing out of the wall between the houses | [54] |
|  | width of one house 5 m, depth, heights |  | *est.* |

## Oasis ksar (`ksar-oasis`)

Reference: Aït-Ben-Haddou in the Ounila Valley for the fortified house, and the Mdagra, Outat and Todra valleys for ordinary housing. The models represent the surviving southern Moroccan tradition from the 17th to the early 20th century. [55], [56], [57], [58], [59], [60]

| Type | Figure | Value | Source |
|---|---|---|---|
| dar-ksourienne | frontage and depth | 4.5–8.1 m by 5.0–9.0 m | Houses at El Khorbat cover 30 to 200 m² [60]. At Aït-Ben-Haddou one mapped building in five is under 46 m², and half have a short side under 8.1 m [61]. Reading the El Khorbat areas as ground areas and splitting them into front and depth are *est.* |
|  | storeys and heights | 2 or 3 levels, ground 3.2–3.6 m, upper 3.0–3.3 m | El Khorbat houses have 3–4 levels in 10–14 m overall [60]. The fewer levels of the smallest houses, the split and the weights are *est.* |
| dar-sans-patio | frontage and depth | 6.5–12.0 m by 8.0–12.0 m | 60–100 m² per floor for closed rectangular houses [56]; entrance on the short side [62]. Aït-Ben-Haddou outlines: short side 8.1 m in the middle and 12.2 m at four fifths, long side 11.8 m in the middle [61]. Dimension ranges *est.* from these. |
|  | storeys | Usually 2, sometimes 3 | [56], [62]. Weights *est.* |
|  | ground and upper heights | 3.0–3.6 m and 2.7–3.2 m | [56] gives the floor count. The floor heights of this smaller form are *est.* |
|  | plan | Deep rectangle divided into three spaces. Entry hall and stairs, animals below, family rooms and storage above. Light and air come through a roof opening or the doorway of a roof stair enclosure. | [56], [62] |
| dar-a-puits-de-lumiere | frontage and depth | 12.0–16.0 m by 12.0–16.0 m | Hensens gives at least 12.0 m on each side for the square prototype [55]. Outlines of Aït-Ben-Haddou: one in five is over 12.2 m on its short side, one in ten over 15.1 m [61], so houses of this size stand there. Upper limits *est.* |
|  | storeys | 3 levels, the highest partly covered | [55] |
|  | ground and upper heights | 4.0–5.0 m and 3.0–4.0 m | [55]. Three such levels make 10 to 13 m, within the 10–14 m of the 3- and 4-level houses of El Khorbat [60]. Their treatment as floor-to-floor measurements is *est.* |
|  | light well | A square opening over the central room, arcades carried on 2, 4, 8 or more pillars, and a covered lantern at terrace level | [55] |
|  | entry | A vestibule parallel to the street, then stairs or a turn into the central room. The stair is in a corner. | [55] |
| all | who | Every modest trade in the three ordinary houses. Traders in the two larger ones. Leading households in the light-well house and the fortified house. Silversmiths, blacksmiths and carpenters lived in the ksar of Amzrou, traders and craftsmen in that of Tamnougalt. | [55], [57], [59]; smiths and craftsmen [63], [64]. Dyer, tanner, potter, shopkeeper and the sharing of trades among types *est.* |
|  | walls and cover | Bare rammed earth, adobe in the upper work, and earth on timber for the flat roofs. Stone is used at the base where present. | [55], [56], [58], [60] |
|  | roof edges and access | Parapets 0.3–1.2 m across the types. Some closed houses have a roof stair enclosure. El Khorbat has stepped triangular crenels. | [56], [60]. Parapet heights and the stair-head share are *est.* |
|  | frontage details | Bay 2.6 m, door 0.9 × 1.9 m, few street openings, higher and more frequent above the ground floor. Street opening sizes, sills, shares, entry position and earth colour as in the data. | *est.* |
|  | wealth and shares | As in the data | *est.* |
|  | hearth and flue | Side hearth and inherited earth stack as drawing proxies | *est.* |
| tighremt | plan | Four wings around an open court, with high towers at the corners. The upper parts bear adobe ornament. | [57], [58], [59] |
|  | frontage and depth, court and ranges | 14.0–22.0 m frontage and overall depth, 5.0–8.0 m court, 3.5–5.5 m range depth | *est.* |
|  | height and storeys | Houses at Aït-Ben-Haddou rise to 15.0 m including the turrets. Use 3–4 main storeys, ground 3.1–3.5 m, upper 2.7–3.0 m. | Total in [58]. Main storey count, height split and weights *est.* for this form. |

## Hadhrami tower houses (`hadhrami-tower`)

Reference: the walled town of Shibam, Wadi Hadhramaut, Yemen. The reference is the 16th- to 19th-century tower tradition, read through surviving houses and later surveys. `Bayt` means house. The three profiles describe variations within Shibam. [65], [66], [67], [68], [69]

| Type | Figure | Value | Source |
|---|---|---|---|
| bayt-shibami-saghir | frontage and depth | 5.0–8.0 m by 7.0–10.0 m | Lower half of the 491 outlines mapped in the walled town: short side 5.0 to 7.9 m, long side 8.0 to 12.6 m [61]. The smallest house is given as 15.8 m² [70]. Cut between the three profiles and short side on the street *est.* |
|  | storeys | 4 or 5 | These heights are frequent [65]. The poorer flats were also multi-storey [68]. The link to the compact footprint and the weights are *est.* |
| bayt-shibami | frontage and depth | 6.0–12.3 m by 9.0–13.0 m | Outlines: short side 6.0 m at one fifth, 7.9 m in the middle, 12.3 m at nine tenths; middle area 102 m² [61]. About 500 m² gross across six floors, or 83 m² per floor [71]. Cut between profiles *est.* |
|  | storeys | 5 or 6, with 6 favoured | [65], [66], [71], [72]. Weights *est.* |
| bayt-al-tajir | frontage and depth | 9.5–14.0 m by 10.5–16.0 m | Upper outlines: short side 10.6 m and long side 16.4 m at four fifths, 209 m² at nine tenths [61]; link to the merchant house *est.* |
|  | storeys and hall | 5–8 storeys. Large merchant houses can have a reception room with six timber columns. | [65], [66], [72], [68]. The distribution across this footprint and the weights are *est.* |
| all | ground and upper heights | 4.0–5.0 m and 3.3–3.8 m | Ground floor 4.0–5.0 m [67]. An earlier observer gives up to 3.7–4.0 m for ground-floor storerooms [68]. The Arabic study gives about 4.0 m per storey [73]. Rooms are 3.0–3.5 m high inside [65], to which 0.3 m of floor is added, *est.* Check: 4.5 m and seven storeys of 3.5 m make 29 m, the height of the tallest house with eight storeys [66]. |
|  | walls | Sun-dried mud brick over limestone. At Shibam, roughly 0.85 m façade walls in Darles’s construction account and about 0.30 m near the roof in Lehmann’s account. | [65], [74] |
|  | roof and finish | Flat earth deck with lime plaster finish. Brown earth render below (written `plaster` with a brown wash) and white lime on exposed parts and around upper openings. | [65], [71], [74], [68], [75] |
|  | parapets and rooftop access | 0.9–1.7 m plain parapets. Some tall houses used crenels: `crown: crenel` for `bayt-al-tajir`, waiting for the engine. Stairs rise through the house to open terraces and rooftop rooms. | [65], [67], [68]. Heights and stair-head shares *est.* |
|  | frontage details | Ground and first floor with high vents and few openings. Larger shuttered openings above. Bay 2.7 m and door 1.1 × 2.1 m. Ordinary tower shop chance 0.2. | Vents, doors, shutters and occasional lower-floor shops in [65], [67], [72], [73], [68], [75]. Sizes, sills, shares, door position and colour swatch *est.* |
|  | who | Every trade lived in the tower houses: workers, artisans and cultivators in the compact and ordinary ones, shopkeepers and traders in the ordinary one, wealthy traders and leading households in the large one. | [65], [67], [72], [68], [69], [75]. Weaver, dyer, tanner, smith, potter and the sharing among size bands *est.* |
|  | internal services | Ground-floor storage or livestock. A stair-side light well, with kitchens and washrooms stacked by the service shaft. A reception floor and open terraces higher up. | [67], [73], [68] |
|  | wealth and shares | As in the data | *est.* |
|  | hearth and flue | Side hearth and inherited plaster stack as drawing proxies | *est.* |

## Taos Pueblo (`native-pueblo`)

Reference: the Northern Tiwa pueblo of Taos, New Mexico. The pueblo belongs to a late 13th- and early 14th-century settlement tradition. The profiles use 19th-century room measurements and the frontage of the late 19th to early 20th century, when wall doors became common. [76], [77], [78], [79], [80]

| Type | Figure | Value | Source |
|---|---|---|---|
| pueblo-adobe-house | place and storeys | Small adobe houses or groups of 1–2 storeys, inside and outside the old wall by 1896 | [76]. Storey weights *est.* |
|  | frontage and depth | 4.8–13.2 m by 6.0–9.0 m | [76] documents the form and [77] measures cells in the main houses. One cell of 4.3 m to two cells of 6.1 m side by side, walls included; transferring those cells to the low houses is *est.* |
| pueblo-room-block | frontage and depth | One cell wide, 4.8–9.2 m, with about two cell depths, 11.5–17.5 m | Ward’s ground rooms are 4.27 × 5.49 m, 6.10 × 6.71 m and 7.32 × 8.23 m inside [77]. Adding wall allowance and putting them in sequence is *est.* |
|  | storeys | Mainly 2, also 3 | Parsons’s 1936 account [76]. Weights *est.* |
| pueblo-terrace-block | form and storeys | Receding adobe cells, reaching 5 storeys in the North House and 4 in the South House | [76], [78] |
|  | frontage and depth | A representative two-cell-wide section, 9.2–16.5 m by 20.0–32.0 m | Morgan gives about 76.2 × 39.6 m for the full North House [77]. Both section ranges are *est.* from room dimensions and the stepped plan. |
| all | ground and upper heights | 2.4–2.8 m and 2.4–2.6 m | Ward’s clear heights are 2.13–2.44 m below and 2.13–2.21 m above [77]. Bourke records a 3.66 m square room 2.44 m high [76]. The floor-to-floor allowance is *est.* |
|  | walls and roof | Adobe and mud render (written `plaster` with an earth wash). Flat roof of vigas and smaller wood under earth. Ward reports walls about 0.51 m thick below and 0.25 m above, and a 0.10–0.15 m mud coat on the roofs and floors. | [77], [78], [79] |
|  | openings and bay | Door of 0.76 × 1.37 m and window of 0.36 × 0.36 m as size references. Bay 4.8 m. | Ward’s sample includes doors of 0.76 × 1.37 m and 0.71 × 1.47 m and windows from 0.20 × 0.41 m to 0.46 × 0.46 m [77]. Bay, use of these sizes on the later frontage, sills, shares and colour are *est.* |
|  | early access | External ladders from terrace to terrace, with entry through roof or floor hatches. Ward’s three hatches measure about 0.91 × 0.76 m, 0.91 × 0.61 m and 0.56 × 0.76 m. | [76], [77], [78], [79] |
|  | parapet | 0.0–0.3 m at the exposed roof edge | *est.* |
|  | hearth | Corner fireplace in the later houses, represented by a side hearth | [76], [77]. Stack material in the data is *est.* |
|  | who | Cultivators and gardeners, potters, drum makers and hide dressers | [77], [81]. Labourer, weaver and use across all three profiles *est.*: no source tells one family from another by its house. `Tanner` stands for the documented work of dressing hides. |
|  | wealth and shares | No wealth filter. Zone shares and the 4- to 5-storey weights as in the data. | *est.* |

## Ottoman town (`ottoman`)

Reference: Bursa and its eastern foothills, with Mudanya and Safranbolu for comparison, 17th to 19th century. The Muradiye house represents the Bursa town tradition. Konarı gives a measured small house. Safranbolu gives the mansion and timber shop. [82], [83], [84], [85], [86], [87]

| Type | Figure | Value | Source |
|---|---|---|---|
| koy-evi | house body | 5.08–8.0 m wide and 6.0–8.0 m deep | Konarı, block 126, plot 8, drawing 12 gives a 5.08 m span [83]; wider examples and depth band *est.* |
|  | storeys and ground height | 2 storeys; upper floor at 3.16 m above the ground-floor datum | Section A–A and first-floor plan of the same house [83] |
|  | walls and roof | Stone below, timber and earth above, clay tiles; hipped at 20° in this type | The Konarı section records stone, timber, adobe and tile [83]. The Bursa foothill survey records hips and gables with clay tile [82]; 20° borrowed from Safranbolu [88], *est.* for the small house |
|  | street front | A double door below and timber windows above; upper windows 0.8 × 1.4 m, eaves 0.8 m | Double door in the Konarı drawing [83]. Cumalıkızık gives windows 0.7–0.9 × 1.3–1.5 m and eaves 0.6–1.2 m [82]; selected sizes, bay spacing, door and upper floor height of 2.4–2.7 m *est.* |
| dis-sofali-ev | house body | 7.8–16.1 m wide and 8.0–11.9 m deep | 22 old houses of Bursa measured in one table: width 7.8 to 20.6 m, 12.5 m in the middle; depth 6.3 to 19.4 m, 8.9 m in the middle [86]. Ends cut for the ordinary house and width taken as the front *est.* |
|  | form and storeys | Outside sofa facing the yard, basement and 2 principal storeys | Muradiye Ottoman House Museum [84], [85]. The basement is excluded from the count under the eaves |
|  | roof and front | Hipped clay-tile roof at 20°, with an enclosed projection on the street side. Stone with brick-filled timber above | The Bursa survey records the hip, materials and projection [84]. The 20° pitch is regional evidence from Safranbolu [88]; pitch at Muradiye, eaves of 0.8 m and projection dimensions and frequency *est.* |
|  | heights and openings | Ground floor 2.4–2.8 m; upper storey 3.0–3.3 m. Door 1.2 × 1.95 m; window 0.8 × 1.4 m | *est.* |
| konak | house body | 13.0–20.7 m wide and 18.6–20.0 m deep | Kaymakamlar, Safranbolu, 13.0 × 18.6 m; Tahir Paşa, Mudanya, 20.7 × 20.0 m [86]. These are two named houses, with each survey width taken as its front |
|  | storeys and heights | 3 storeys; ground floor 3.0–4.5 m; a single upper-storey band of 2.5–3.4 m | The Safranbolu survey records 45 three-storey houses out of 52 and a 3.0–4.5 m band for the ground-floor hall [89]. The uppermost rooms are taller than the winter floor [90]; the combined upper band *est.* |
|  | walls and roof | Timber-frame upper work over masonry, clay tiles, hip at 20°, eaves 0.9 m | Safranbolu roof form and coverings [91], 20° in Sertel [88], masonry base and timber work [89], [90]; the selected eaves and material split *est.* |
|  | projection and openings | Enclosed upper-room bay, 0.45–0.85 m out over 0.25–0.55 of the front. Few openings below | The upper-room projections and their brackets are documented [89], [90]; depth, share, frequency, glazing choice, door, window and sill dimensions *est.* |
| dukkan | use and construction | Small shops side by side under one sloping roof, often in two rows back to back. Two measured kinds: vaulted, of rough stone and brick, 15th to 17th century; and timber frame filled and plastered, with a low mezzanine, 19th century. Guilds worked and sold there | Skopje [92]; guild market of Safranbolu [87], [93] |
|  | frontage and depth | One shop 2.5 m wide with 10.15 m² of floor (stone), 3.15 to 3.4 m wide (timber). Drawn 2.8 m, two to a lot, 4.0–5.5 m deep | [92]; mean width and depth from the floor area *est.* |
|  | heights | Ground 3.0–3.3 m, mezzanine 1.5–1.6 m | Timber shop 3.0 m and 1.52 m; stone shop, top of vault 2.75 m [92]. Upper limits *est.* |
|  | front and roof | Wooden boards that close the shop at night and make the display table by day; one or two small windows in the mezzanine; roof sloping one way, shared with the neighbours, 15–20° | [92]; pitch and sizes *est.* |

## Byzantine hill town (`byzantine-greek`)

Reference: Mystras, late 13th to mid-15th century. The roadside houses below the Laskaris complex give the compact example. The ordinary long house follows the contours. The noble house takes its plan from the elongated houses set across the slope. [94], [95], [96], [97]

| Type | Figure | Value | Source |
|---|---|---|---|
| all | masonry and roof | Stone rubble with brick among the stones; timber-framed gable, tile cover, 20–25° | Masonry [98]; gabled upper roofs [94], [96]. Tile cover and pitch for these particular houses *est.* |
| anogokatogo | house body | Nearly square, 4.5–7.5 m wide and 5.0–7.5 m deep | The Calligases identify a square roadside house below the later Laskaris complex [95]; outer measures and ridge direction *est.* |
|  | storeys and front | 2 storeys; an upper group of 3 lights under a large arch | The second storey and the triple window surrounded by an arch are recorded in the survey [95]; light sizes and treatment of the rest of the front *est.* |
|  | heights and openings | Ground 2.4–2.8 m; upper 2.6–3.0 m. Door 0.9 × 1.85 m | *est.* |
| dromiko | frontage and depth | 7.0–12.0 m wide and 5.65–7.0 m deep | Dominant contour-parallel rectangle [94]. The upper-hall drawing on slide 59 carries a 5.65 m dimension [96]; use as a depth anchor. Two unnamed outlines at Mystras measure 10.6 × 6.0 and 10.9 × 6.1 m, two more 14.4 × 9.2 and 16.3 × 6.4 m [99]; their use as houses and the limits *est.* |
|  | storeys and use | 2 storeys, with service rooms below and the main hall above | Bouras and the Byzantine museum guide [94], [97] |
|  | openings and hearth | Lower wall nearly blind, arched windows above, fireplace at one wall | Lower openings and upper arches [96], [97]. House Xi retains a corner hearth [100]; opening sizes, sill levels and bay spacing *est.* |
|  | heights and openings | Ground 2.6–3.0 m; upper 2.8–3.3 m. Door 1.0 × 2.0 m | *est.* |
| archontiko | house body | Short front of 6.0–8.0 m and main body 19.5–22.0 m deep | The Frangopoulos house is elongated across the contours [94], [96]. At Laskaris, the long upper room was 5.0 × 19.0 m [95]; the ranges are *est.* for an outer shell, based on a room in a different mansion |
|  | storeys and substructure | Typically 2 principal storeys, with a 3-level alternative and a vaulted lower part | The general count in Bouras [94], the evolved 3-level Laskaris complex [95], and the Frangopoulos vault [96]; weights *est.* |
|  | front and balcony | Upper hall with arched openings and an open sun balcony. Projecting version 0.8–1.3 m out over 0.45–0.8 of the front | Open sun balconies and their masonry supports [96], [97]. The Frangopoulos example is recessed [96]; projection dimensions, frequency and aperture sizes *est.* for the projecting variant |
|  | heights and openings | Ground 2.8–3.3 m; upper 3.0–3.6 m; door 1.1 × 2.1 m | *est.* |

## Newar town (`newar`)

Reference: Bhaktapur, Patan and Kathmandu, late Malla to early Shah tradition, 17th to early 19th century. Later surveys document the inherited house form. Their measurements do not date the surveyed houses to the Malla period. [101], [102], [103]

| Type | Figure | Value | Source |
|---|---|---|---|
| all | shared walls and roof | Brick with timber within it; gable along the street, about 30°, under clay tiles; eaves 1.05 m | Masonry, gable and clay tile [101], [102], [103]; about 30° and usually more than 1.0 m projection in the Kathmandu survey [104]; selected eaves dimension *est.* |
|  | shared openings and hearth | Low timber doorway, small lower openings and a hearth on the kitchen level. Door 0.8 × 1.45 m | Slusser gives doors generally below 1.52 m and sparse lower openings [102]. Historical accounts put the kitchen at the top [101], [102]; selected sizes and lateral hearth position *est.* |
|  | usual floor height | 2.20–2.50 m floor to floor | Housing Report 99 includes the structure in the measurement [101]; Delft gives the same interval [105] |
| pikhache | frontage and depth | 3.0–9.0 m wide and 5.0–7.0 m deep | The valley-wide survey gives 4–8 by 5–9 m [101], the Delft thesis the same band [105]. In the centre of Bhaktapur 1,739 outlines have a short side of 3.0 m at one tenth, 4.4 m in the middle and 7.8 m at nine tenths, a long side of 4.2, 6.9 and 13.1 m [106]. Use for the poorer two-storey variant *est.* |
|  | storeys and occupants | 2 storeys at the fringe. Craft and farming households, including potters in the smaller Talako fabric | Two storeys on the fringe [107]; potters, artists and part-time cultivation at Talako [108]. Association of the surveyed Talako households with this precise elevation *est.* |
|  | front and cover | Sparse ground floor with timber lattice above. Straw thatch and tile options | Small lower openings and timber lattice [102]. Thatch and tile are documented there, and the Bhaktapur heritage report records restrictions on small tiles [109]; openings and wealth threshold for the two covers *est.* |
| pikhache-dalan | frontage and depth | 3.5–9.0 m wide and 5.0–9.0 m deep | Housing Report 99 gives 4–8 by 5–9 m, and shows a street house with a dalan [101]; outlines of Bhaktapur [106] |
|  | section and use | 3 full storeys with an attic kitchen; shop or workshop on the street level | Three storeys and top kitchen [101], three storeys with a half-storey attic [102]; shop share and attic height of 1.8 m *est.* |
|  | shop front | Twin timber posts and a beam in place of much of the lower brick front; wood boards close the shop. Posts about 0.10–0.15 m square | Dalan construction and 4–6 inch posts [110]; shop shutters [103] |
| pikhache-sanjhya | frontage and height | 6.0–9.0 m wide, 6.1 m deep; 2.13 m floor to floor | The measured Kathmandu case is 25 × 20 feet with 7-foot storeys [110]; 7.6 m is the measured one, limits *est.* |
|  | storeys and use | 3 storeys under the main eaves and a fourth kitchen level accommodated in the roof; shop below | Four levels including the kitchen with a dormer and a small terrace [110], text and elevation |
|  | upper front | Central group of 3 carved lights on the third level; lower shop front and side entrance | [110], figures 23 and 24; light dimensions, loft height and shop implementation *est.* |
| chukache | plan and occupants | Four domestic ranges around one sunken court, with an example of all ranges built together for a well-to-do household | Slusser distinguishes accretive and unitary courts [102]; the house term is recorded in the Malla-house lecture [111] |
|  | range and court | Ranges 5.5–6.1 m deep; court 4.0–8.0 m across | Slusser’s standard range is 18–20 feet across its short axis [102]; the court bounds *est.* |
|  | storeys and front | 3 full storeys with attic; passages from street to court, and deep bracketed eaves | Ordinary range and quadrangle construction [102]; the low gated entry [111]; equal storey counts around the court, arches absent, passage probability and dimensions *est.* |

## Japanese castle town (`japanese-jokamachi`)

Reference: Edo-period castle towns, 17th to mid-19th century. The ordinary merchant house comes from Iga Ueno, the larger one from Hagi and Hikone, and the warrior residence from Iga Ueno and Sakura. Edo provides the documented back-lane rental form. [112], [113], [114], [115], [116], [117]

| Type | Figure | Value | Source |
|---|---|---|---|
| ura-nagaya | dwelling width and depth | About 2.7 × 3.6 m for the nine-shaku, two-ken unit | Edo-Tokyo Museum [112]; the Braille Library exhibition independently describes the dimensions and layout [118] |
|  | row frontage and position | 8.2–16.2 m for a one-sided row; behind street houses, reached by a lane | The museum reconstruction has three units of the smaller size and two wider units facing the other way [112]. Lanes and rear position [118]; width bounds *est.* for equal units, with the three-unit minimum rounded up |
|  | storey and fabric | One level, light wood walls, thin partitions, shingle cover and a hearth on the dirt floor just inside the entry | Full-scale reconstruction and description [112]. Fukagawa rental households include craftspeople, peddlers and waterfront labourers [119] |
|  | heights and openings | Ground level 2.3–2.6 m, small door and window, roof at 20–28° with ridge along the row | *est.* |
| tsushi-nikai-machiya | form and siting | Shop facing the street, low upper storey, side earth-floor passage; a yard and separate rooms or stores behind | Iga’s survey records the low upper floor, eaves to the street and successive rear buildings [113]; shop arrangement [120] |
|  | frontage and front-house depth | 4.5–9.1 m wide and 9.0–10.0 m deep | Iga plots span 2.5–3.5 ken on average [113], converted at about 1.82 m per ken; Edo town plots 3.5 to 10 ken [121], cut here at 5. The Edo exhibition gives a front house about 5 ken deep [118]; application of this depth interval to Iga *est.* |
|  | walls and roof | Exposed timber framing with infill, lattice upper windows, tiled gable along the street, hinged shop closures | Timber and lattice in the older Iga houses [113], regional tiled roofs and shop closures [120]; 22–30° pitch, 0.65 m eaves and shop and passage frequencies *est.* |
|  | heights and openings | Ground 2.4–2.6 m, low upper storey 1.6–1.8 m. Door 0.95 × 1.9 m; upper light 0.8 × 0.65 m | *est.* |
| ashigaru-yashiki | plan and measures | One-storey house of 66–82 m² standing free in its garden behind a hedge, about ten such lots in a row; entry on the gable side; shingles held by stones. Body 6.5–8.0 by 9.5–11.0 m | Foot soldiers' quarters of Kanazawa [122]; split of the area into width and depth *est.* |
|  | heights and openings | Ground 2.5–2.9 m, pitch 14–20°, door 1.1 × 1.9 m | *est.* |
| ogata-machiya | main-body dimensions | 9.1–18.2 m wide and 12.7–14.9 m deep | Kikuya, Hagi, 13.0 × 14.9 m [114], [123]; Hirota, Hikone, 7.5 × 7 ken [115], converted to about 13.7 × 12.7 m. Town plots of 5 to 10 ken for the range of fronts [121]; a front filled from side to side *est.* |
|  | mass and covering | Low timber main body with a tiled gable and eaves facing the street | Tiled gable at Kikuya [114], [123]; street-facing eaves explicitly recorded at Hirota [115]. One storey and the timber wall encoding for the selected main body *est.* |
|  | front and rear arrangement | Front trading room, long side passage, rear projection and separate stores behind the house | Kikuya plan description [123]; the national register measures a south projection of 6.7 × 7.1 m [114]. Numerical openings, eaves, passage and shop settings *est.* |
|  | heights and pitch | Ground 2.8–3.2 m; gable pitch 22–30° | *est.* |
| buke-yashiki | main-body dimensions | 11.8–17.7 m wide and 8.8–9.1 m deep | Irimajiri, Iga, 17.7 × 8.8 m [116]; Satō, Sakura, 6.5 × 5 ken, about 11.8 × 9.1 m [117] |
|  | form and place | Thatched hip-and-gable main house behind a gate or hedge; a separate guest side and family side | Irimajiri roof and gate [116]; Satō’s original thatch and room division [117]; Sakura street hedges [124]. One principal storey and a simplified single main body *est.* |
| yotsumadori-minka | plan | the farm: a thatched hip-and-gable house of four rooms and an earth floor, 13–18 by 7.3–9.1 m, at the back of its yard | Nakamura house, Nagahama, 22.8 by 7.7 m, and Hirata house, 19.7 by 10.9 m, both thatched with hip-and-gable roofs [617]; ordinary farms taken shorter, heights *est.* |
|  | heights and openings | Ground 2.5–2.9 m; roof pitch 42–52°; door 1.1 × 1.9 m with timber openings | *est.* |
| dozo-mise | body | 10.9 m wide, 7.3 to 8.2 m deep, two storeys; a tiled gable, its eaves on the street; the shop open on the front | Osawa house, Kawagoe, 1792: 6 by 4 or 4.5 ken, the sources differ [620]; narrower fronts from 7.2 m, heights *est.* |
|  | walls | thick clay and plaster, white then black | [620] |
| tsumairi-machiya | form | gable on the street, low upper floor, pantiles, white walls, projecting lattices, narrow and deep; whole streets of them | Kawaramachi, castle town of Sasayama, laid out in 1609, houses from the end of Edo on [621]; 4.5–9.1 m fronts as the other shop houses, depth, heights and share of the streets *est.* |
| omotedana-ura-nagaya | plan | Shop house on the street, its depth about 5 ken; behind it, along a lane entered by a gate beside the shop, a row of let rooms. One row where the front is about 3 ken, one on each side where it is about 5 | [118], [121] |
|  | measures | Front house 4.5–9.1 m wide and 9.0–10.0 m deep. Row 3.6 m deep and 8.1–16.2 m long, three to six rooms of 2.7 m. Plot 20 ken deep | Depth of the shop, rooms and plot [118], [121]; number of rooms *est.* One row only is drawn |

## Sahel (`sahel`)

Reference: Djenné, Inland Niger Delta, Mali. The late 19th- and early 20th-century town is the reference for the mix of façades. Surviving houses, early accounts and recent surveys document the tradition. [125], [126], [127], [128]

| Type | Figure | Value | Source |
|---|---|---|---|
| maison-simple | form | Plain fronts joined along the street. One form has no inner court and can have narrow windows on both levels. | [129], [126] |
|  | house and lot | Front 5.5–9 m, built depth 7–11 m. Lot depth 11 m and up. Spare depth is a rear service yard. | *est.* |
|  | storeys | One or two. Small two-storey houses are described in the street-front account. | [129], [127]; one-storey share *est.* |
| maison-a-enclos | arrangement | Discrete buildings in a large enclosure. Rooms are added in stages around the open ground. | [125], [126] |
|  | bodies and lot | Street body 5–7 × 6–8 m. A rear room group of 3–4.5 × 3–4 m can leave room to work in the yard. Lots from 7–30 × 12 m and up. | *est.* |
| maison-toucouleur | form | Two storeys around a court. A massive entrance canopy, the *gum hu*, and a largely blind ground floor. | [125], [129], [127] |
|  | lot and court | Front 8–17 m, lot depth from 12 m, court side 3–6 m, room range 2.8–3.8 m. | *est.* |
| maison-marocaine | form | Two storeys around a court. Pilasters rise across the street front. The door is the only low opening. Small lattice windows are upstairs. | [125], [129], [127] |
|  | lot and court | Front 8–19 m, lot depth from 12 m, court side 3–6 m, room range 2.8–3.8 m. | *est.* |
| all | wall and terrace | Banco with earthen render. Palm timber carries the terrace. The cylindrical hand-shaped *djenné ferey* is older than the rectangular moulded *toubabou ferey*. | [125], [126], [130], [128] ; two storeys under roof terraces confirmed by [128] |
|  | wall batter | The management plan gives walls 0.80 m thick at the base and 0.30 m at the top. | [130], p. 47 ; not found elsewhere, *est.* |
|  | heights and openings | Ground floor 2.6–3.0 m and upper floors 2.4–2.8 m. Parapet 0.30–0.65 m. Doors 0.9–1.2 m wide and 1.9–2.1 m high. Window dimensions, bay widths, render colour, roof access frequency and single-storey enclosure bodies. | *est.* |
|  | wealth and zone weights | Plain and enclosed houses span the full wealth band on suitable lots. The decorated courts are weighted toward the centre. | *est.* |
|  | who | all ordinary trades | *est.* |

## Hausa Kano (`hausa-kano`)

Reference: Kano and the surrounding Hausa towns, 19th-century forms and their 20th-century survivals. The small round *zaure* and the tall reception block are regional variants. Kano plans provide the evidence for the common walled compound. [131], [132], [133]

| Type | Figure | Value | Source |
|---|---|---|---|
| gidan-zaure | form | A round thatched entrance hut, a screened route to the household and small separate dwellings in the mud-walled compound. | [131], ch. 3 |
|  | sizes | Entrance and dwelling about 3–4 m across. Moughtin records a change in roof assembly above 4 m diameter. Lot front 9–24 m and depth from 10 m. | [131], ch. 5, for the construction threshold; body and lot limits *est.* |
| gidan-tsakar-gida | form | A gate room leads from the public approach to an inner working court. Food preparation and service spaces sit deeper in the compound. | [131], [132], [133] |
|  | azara spans | Straight palm-wood joists span about 1.8 m economically. Corbels extend an example to 2.7 m. A shallow corbelled dome covers about 3.4 m square. | [131], pp. 103–105 ; [134] confirms 1.8 m as the masons' safe span; 2.7 and 3.4 m *est.* |
|  | bodies | Gate block 3–4.3 m in each direction and room ranges 2.4–4.2 m deep outside the walls. The traditional reception-room areas reported in the surveys are 9–16 m². | [131], [135]; outside dimensions and body lengths *est.*; outlines in old Kano agree in order [136] |
|  | plot evidence | Later Kano survey examples include inherited mud compounds on 200 and 300 m². The 200 m² case was remodelled, while the 300 m² plan records successive mud and palm-wood phases. | [132], fig. 5.2 and appendix |
| gidan-bene | form | The reception block can have two storeys with an upper guest room. Domestic blocks behind it stay low in this version. | [131], ch. 3 |
|  | bodies and lots | A 3.8–5 × 3.5–4.6 m reception block and low room ranges of the ordinary span. Lots 20–44 m wide and from 20 m deep. Additional space belongs to the successive yards. | [131], [133] for the arrangement; dimensions *est.* |
| all | wall construction | The seclusion wall is 3–4 m high in Moughtin's account. Mud walls and palm-wood roof supports occur in the surveyed Kano tradition. | [131], [132], [133] ; height of 3–4 m *est.* |
|  | heights and openings | Ground 2.2–3.0 m and upper floor 2.4–2.8 m. Cone pitch 43–52°. The earthen roof has a low 0–0.30 m edge. Door sizes, small high vents, bay spacing, body gaps and one storey for ordinary ranges. | *est.* |
|  | wealth and zone weights | The ordinary plan spans all wealth bands. Extra land is yard for work and service uses. Room size stays bounded by construction span. | *est.* |
|  | who | all ordinary trades | *est.* |

## Swahili stone town (`swahili-stone-town`)

Reference: Lamu and Shela for the 18th- and 19th-century stone house and the Langoni light-built dwelling. Zanzibar Stone Town and Ng’ambo supply the 19th-century bazaar and Omani forms, with the market halls at the turn of the 20th century. [137], [138], [139], [140], [141], [142]

| Type | Figure | Value | Source |
|---|---|---|---|
| nyumba-ya-makuti | form | One storey. A pole frame packed with earth or earth and coral, palm-leaf roofing, and a small walled yard separating the house from service rooms. The Ng’ambo example has a steep hip. | [137], [139] |
|  | main body | The Lamu mud-house survey averaged 5.7 × 8.4 m. | [143], p. 31, reporting Ghaidan's survey |
|  | service body and lots | Service body 2.4–3 × 2.4–3 m. Front can be 6.5–40 m and depth 12 m or more where a small house and service yard adjoin open or planted ground. | *est.* |
| nyumba-ya-mawe | plan | Entrance *daka*, open *kiwanda*, then several narrow parallel rooms. A *daka* is about 3 m wide. The public-to-private sequence runs into the lot. | [137], [138], [144] |
|  | surveyed proportions | 2.4–3.0 m clear room span, 5.8–10.3 m room length and court areas of 14–45 m² in Steyn's examples. Ghaidan's town survey gives a mean stone-house envelope of 11.3 × 17.6 m as reported by Donley-Reid. | [143], [138], pp. 163–164 |
|  | drawing and lot limits | Rear block 5.8–11.3 × 7.8–9.8 m for the connected room sequence. A 3 m wide front entrance body frames the other side of the open ground. Admit on 6–14 × 11–23 m lots. | [137], [143], [138]; outside body limits and lot band *est.* |
|  | storeys | One or two. Steyn reports that 36% of the town houses in Ghaidan's count were double-storey. The upper rooms matter in the traditional occupied examples described by Archnet. | [138], [144]; weights *est.* |
|  | wall and terrace | Coral rubble, lime mortar and mangrove poles. Ghaidan gives a coral-and-lime roof build-up of 0.30–0.50 m. The outward wall is ordinarily near-blind. | [137], [144] |
| omani-courtyard-house | plan and construction | Two or three storeys at the street, with lower utility wings in the surveyed reconstruction. Plastered coral walls 0.58–0.60 m thick, flat roofs, pointed loggias. Plain and crenellated parapets both occur. | [140], [142] |
|  | surveyed proportions | A reconstructed court of 8.9 × 6.5 m, room depth about 3 m, loggia depth about 3 m and clear heights exceeding 5 m in the rooms later subdivided. The data use a single court span band of 6.5–8.9 m. | [142]; lot limits, exact floor-to-floor heights and the use of one span band *est.* |
| makan-dukan | street frontage | Zanzibar bazaar shop-houses often had about 5 m of frontage. The data admit 4.6–6 m. | [145], p. 231; limits *est.* |
|  | arrangement | The shop opens across the street face behind folding wooden doors. Domestic space is behind or above it. The model takes the two-storey version. | [139], [145], [140] |
|  | depth | Built range 8–12 m and lot depth 11–22 m. Little open service space can sit beyond the rooms. | *est.* |
| duka-row | use | Small stalls belong to the market. At Zanzibar's 1904 Sayyidieh Market, the lower halls were divided into stalls. The 19th-century account reviewed by Sheriff describes stalls about 0.30–0.61 m above the street. | [145], [141] |
|  | cell and lot | One cell 1.5 m wide, 3–4 m deep, grouped on a 4.6–6 × 5–8 m market lot. One low storey, shutter boards and a flat lime-finished roof as a drawing proxy. | *est.* |
| all | other drawing dimensions | Makuti ground 2.3–2.7 m and pitch 42–52°. Lamu floors 2.7–3.3 m. Omani minimum drawn ground 5.1 m, upper floor 4.2–5.2 m. Shop and shop-house floors 2.5–3.5 m. Remaining openings, parapets, door sizes, colours and hatch or stair-head frequencies are drawing estimates. | *est.* |
|  | who | all ordinary trades | *est.* |
|  | wealth and zone weights | Full wealth bands for modest and ordinary dwellings where they fit. In Lamu this maps residence, including occupants of modest means in the stone house, rather than eligibility to commission a stone house. | *est.* |

## Yoruba (`yoruba`)

Reference: Ile-Ife, Oyo-Ile, Ekiti and the wider Yoruba town tradition. Oyo-Ile gives archaeological evidence from about 1570–1837. Later observed compounds, including those in Owo and around Shaki, document the continuing construction and the range of court sizes. [146]–[147]

| Type | Figure | Value | Source |
|---|---|---|---|
| agbo-ile | form | Rooms face a shared open court with a covered inner walk. Small courts occur in ordinary compounds. Some rural examples have detached buildings around the court. | [148], [149], [147] |
|  | room measurements | Oyo-Ile comparison rooms 2–3 m wide and 3–5 m long. Adeokun records a traditional 3.05 m house module. Bowen's 19th-century account gives rooms about 1.83–2.13 × 3.66–4.57 m. | [146], [150], [147] ; none of these sizes could be read again, *est.* |
|  | rendered range and court | 2.4–3.8 m outside range depth and 3–8 m court side. Ojo gives an average court of about 3.05 m square for Ekiti. | [150], [149], [147]; exterior range and upper court limit *est.* |
| orowa | form and module | Roofed central hall instead of an impluvium, with small rooms around it. The room example is about 2.8 × 3.0 m. Orowa houses and court houses can occupy the same family land. | [146], [148] |
|  | body and lot | Main body 7–11 × 7–11 m, with an optional second dwelling body 5–8 × 5–8 m and shared open ground. Main roof is a hip pitched 42–52° in the drawing. | *est.* |
| agbo-ile-oloye | form | Chief's compound with an enlarged public court, sometimes followed by private courts. A high entrance roof or *kobi* can mark the public side. | [148], [149] |
|  | court size | Ojo records a regional average of about 30.5 m square around Shaki. This type admits a principal court side of 7–30 m. | [149]; lower limit and assignment of the largest courts to this type *est.*; not found elsewhere, *est.* |
| all | walls | Cob, rammed earth or daub with timber roof framing. The bedrooms are usually blind. | [146], [150], [147] |
|  | heights and openings | One storey in the data. Bowen found a clear height of scarcely 1.83 m below the mud ceiling. Eaves are modelled at 2.1–2.7 m, with a higher hall in the Orowa option. | [147] for clear height; floor and eave heights, bay widths and openings *est.* |
|  | who | all ordinary trades | *est.* |
|  | wealth and zone weights | Both small compounds and Orowa houses take all wealth bands. On wide family land the Orowa body keeps its size and may be joined by another dwelling. | *est.* |

## Ethiopian highland (`ethiopian-highland`)

Reference: Lalibela, especially the church precinct and Hadish Adi, northern Ethiopian highlands. The forms are those recorded in the 1970 survey and the later preservation missions. The dossier uses that surviving local tradition for the highland town. [151], [152]

| Type | Figure | Value | Source |
|---|---|---|---|
| chika | form | The less costly circular, single-storey wattle-and-earth house of the town and surrounding countryside. | [151], section 2.1.1 |
|  | size and cover | Body 3.5–4.5 m across, under grass thatch. The report's example of a small earth building is 10 m² and is not identified as a measured circular chika. | [151] for materials and the small building example; diameter and roof pitch *est.* |
| tukul | form | A one-level, single-room stone dwelling. Rough local stone is laid in mud mortar. | [151], section 2.1.1 |
| tukul-two-storey | form | Ground level and one upper floor. An outside stone stair leads to the living floor over the stock space in the preservation plan. | [151], [152], paragraphs 282–286 |
| all | setting | The municipal figures cited by the mission place more than half of church-compound houses on plots under 50 m², often little more than the house itself. The same report records rough stone compound fences and larger allotments used for gardens after resettlement. | [151], sections 2.1.1 and 2.2.3 |
|  | lot fit | Compact core plots use a working band of 4–7 × 5–7 m. On hill-town outskirts or rural ground the dwelling stays the same size within garden or compound space. | *est.* |
|  | heights and openings | Ground 2.1–2.6 m and upper floor 2.2–2.5 m. Thatch pitch 43–52°. Doors, high vents, eave projections and two-storey entry reserve. | *est.* |
|  | who | all ordinary trades present in the reference town | *est.* |
|  | wealth and zone weights | The one-level stone type admits all bands. The two-level form has more weight near the centre and the chika at the fringe. | *est.* |

## Great Zimbabwe (`great-zimbabwe`)

Reference: Great Zimbabwe, especially the valley enclosures and the house clusters beyond stone walls, 12th–15th century. House evidence comes from excavated floors and the recorded enclosure layout. [153]–[154]

| Type | Figure | Value | Source |
|---|---|---|---|
| dhaka-house | arrangement | Field walking found clusters of three to five huts away from stone walls. Of 30 floors exposed in one unwalled area, some are too small to have been living spaces. | [153] |
|  | body size | A circle about 4.0 m across inside, from the 12.57 m² mean living floor of **modern** Shona homesteads in rural Gwanda. The drawing uses 4.2–4.8 m outside. This is not an excavated measure. | [153] for the modern analogue; use for the 12th–15th century and external allowance *est.* |
| dhaka-stone-enclosure | principal house | Circular houses of 10 m diameter or more occur among the largest examples. The type uses a 10 m main body and smaller dwellings beside it. | [155], pp. 148–149 ; no readable source gives it, *est.* |
|  | site dimensions | The first walled valley enclosure was about 25 m across, with an attached yard about 60 m across. The early hill enclosure was about 40 m across. | [154], pp. 55–57 |
| all | fabric and storeys | Single-level circular dwellings in solid dhaka, a clay and weathered granite mix. Timber supports carry grass thatch. Some houses preserve moulded platforms and hearths, and some had a veranda. | [156], fig. 3.8 and ch. 3; [155] |
|  | roof and heights | Garlake infers a roof rise of at least 6 m for the largest bodies. With a 10 m diameter, that gives about 50° for a straight cone. Lesser huts use 40–50°. Wall height 1.6–2.4 m, openings and eaves as in the data. | [155]; exact roof reconstruction, lesser pitch and wall heights *est.* |
|  | lot fit | The ordinary walled cluster fits frontages 25–55 m. Lot depth starts at 26 m, with extra depth left open. These are working allotments around fixed hut sizes. | *est.* |
|  | who | all ordinary trades present in the reference town | *est.* |
|  | wealth and zone weights | Ordinary clusters span all bands. The large stone enclosure is weighted toward the core and higher wealth. | *est.* |

Not built yet: dhaka-earth-enclosure.

## Kraal (`kraal`)

Reference: the 19th-century Zulu *umuzi* of present-day KwaZulu-Natal, with later architectural accounts used to check the beehive dwelling. An *isibaya* is the stock enclosure within the homestead. [157]–[158]

| Type | Figure | Value | Source |
|---|---|---|---|
| umuzi | dwelling | A wattle dome thatched down to the ground. Grout's dwelling is 12–15 feet across, or 3.66–4.57 m. Frescura gives about 4 m for an ordinary dwelling. | [157], [159] |
|  | door | One low arch 0.46 m wide and 0.61 m high. The later account also describes an entrance that requires stooping. | [157], [158] |
|  | stock enclosure and ring | Huts stand 1.83–2.74 m outside the pen and about twice that distance from their neighbours. The head's hut is at the back. The two gates face the same way. | [157] |
|  | compact envelope | About 21–35 m across the occupied ring, from a pen of 2–4 rods, two hut depths and two pen clearances. The figures are rounded. | [157]; the rectangular lot envelope derived from these observations is *est.* |
| umuzi-extended | expanded form | Several households could build around the same fold. The type admits wider ground with more huts in the wings of the ring. | [157]; greater lot limits and hut counts *est.* |

## Aztec (`aztec`)

Reference: Late Postclassic Tenochtitlan, chiefly the 15th and early 16th centuries. Yautepec, Capilco and Cuexcomate in Morelos supply excavated comparisons. The noble house comes from Cuexcomate.

| Type | Figure | Value | Source |
|---|---|---|---|
| calli-de-tierra | footprint | Small detached room, 3.8–4.5 × 3.5–4.5 m outside. The recorded minimum in the capital is 10 m². Excavated ground-level rooms at Cuexcomate and Capilco averaged 14 m² inside | [160], [161]; outside dimensions *est.* |
|  | lot | 5–17 m wide. A low-walled yard can take up the spare width and depth | [162]; lot limits and side gate *est.* |
| calli-de-patio | occupied area | Usually 30–40 m² for the houses in Calnek's Tenochtitlan sample. Rooms grouped around patios, with a kitchen and a steam bath | [160] ; no second source found for 30–40 m², so *est.* |
|  | bodies | A 4.5–5.5 × 4.8–5.8 m main room and a 2.8–3.5 × 2.6–3.3 m back service room, with open ground between | [160], [162]; the division of area, body dimensions and placement *est.* |
|  | lot | 6–45 × 17–200 m. An open work yard and, on canal properties, a garden can take up land behind the rooms. One sample of compounds with chinampas covers 87–267 m². Recorded chinampas alone range from 4 to 1,377 m² | [160]; dimensional limits, spacing and gate position *est.*; areas of 100–500 m² for residential plots are quoted by [163]; 87–267 m² *est.* |
| tecpan-cuexcomate | plan and base | Connected ranges and exterior areas, on platforms 0.6 m high, around a patio reached by one entrance | [161], fig. 6A |
|  | compound area | 540 m², including the compound's open space | [164], comparison of elite house compounds |
|  | lot and ranges | Lot 24–36 × 24–55 m. Court 10–14 m across, with ranges 4.5–6.5 m deep. The model regularizes the uneven ranges and omits the higher west platform | [164], [161]; dimensional split and lot limits *est.* |
|  | walls | Lime plaster and dressed stone used more extensively than in commoner houses | [161] |
| all | heights and fittings | Commoner eaves 2.3–2.7 m, noble eaves 2.8–3.3 m. Noble door 1.2 × 2.1 m and bay 3 m, commoner bay 2 m. The noble roof covering, rim and single-storey model are provisional | *est.* |
| all | wealth bands and zone weights | The ordinary yard takes households of any wealth. The tecpan needs a large plot of its own | *est.* |

## Maya (`maya`)

Reference: Mayapán, northern Yucatán, principally about 1200–1450. The apsidal house is a traditional Yucatán and Quintana Roo comparison, used for the village.

| Type | Figure | Value | Source |
|---|---|---|---|
| casa-de-servicio | footprint | Q-57 base 4.50 × 3.20 m. A remnant of the wall turns around a bench | [165], fig. 5.6 |
|  | walls and roof | A perishable superstructure is the excavators' interpretation for the service group. A low base of 0.15–0.30 m and a thatched hip at 42–52° are used | [165], [166]; base height, wall construction, roof shape and pitch *est.* |
|  | lot | 5.5–50 × 7–200 m. The plot is the part of a shared service yard allotted to the small dwelling. Q-57 stood 3 m behind Q-56, beside the group's main patio | [165]; plot limits and placement on a generated lot *est.* |
| casa-de-alfareros | footprint | Q-40a, a rectangular house opening east, 7.50 × 5.00 m | [165], fig. 5.14 |
|  | who | Household pottery and effigy mould production, with copper-bell working | [165] |
|  | roof and lot | A thatched hip at 42–52°. The house was inside the Q-41 estate wall. Its allotment is 8.5–50 × 10–200 m, without a second wall around the house itself | [165], [166]; the specific roof, walls above the base and allotment limits *est.* |
| casa-de-albarrada | footprint and base | X-43, 10 × 6 m, on a platform 0.25 m high | [165], fig. 5.10 |
|  | porch and lot | One house within a stone boundary wall, with a front veranda. Porch depth 1–1.5 m. Lot 11–55 × 12–200 m, with a side gate | [165], [166]; porch depth, supports, gate and lot limits *est.* |
|  | walls and roof | Low masonry below a perishable upper wall in the reconstruction. A thatched hip at 42–52° | [165], [166]; upper wall for X-43, roof shape and pitch *est.* |
| casa-de-galeria | surveyed house | Y-45a reached 22 × 20 m and eight rooms. The principal upper gallery is 17 × 4.6 m inside. The transverse rooms lie about 1 m below the two upper galleries | [165], fig. 5.11 and chapters 4–5 |
|  | upper body and lot | The two upper galleries are represented by one 18–19 × 10–11 m body. The full house needs at least 22 × 20 m before yard space. The type admits 22–60 × 22–200 m lots | [165]; exterior envelope for the upper galleries and lot limits *est.* |
|  | walls and roof | Masonry and plaster at the benches and walls. A perishable roof is suggested for the probable kitchen. The current model gives the upper galleries a thatched gable at 38–48° | [165]; upper roof form, cover and pitch *est.* |
| xa-anil-naj | main house and roof | 8 × 4–4.5 m, 4.5 m to the top in the Quintana Roo study. Roof slope 45° | [167], [168] |
|  | form and materials | One apsidal body with a long ridge and rounded roof ends. Woven rods can be left bare or mud-coated and whitewashed. Guano palm cover | [167], [168], [169] |
|  | floor and eaves | Ordinary low earth or limestone base, entered at ground level or a short step up. Eaves roughly 2.2–2.4 m, derived from the recorded ridge height, span and slope | [167]; base height 0–0.25 m and eave range *est.* |
|  | solar | Main house parallel to the frontage, with a smaller kitchen behind. One account gives about 20 × 40 m for the solar. A Quintana Roo study gives 800–1,000 m² for newly allotted plots. Model lot 16–45 × 20–200 m, kitchen 3–4 × 2.5–3.2 m | [167], [168]; lot limits, kitchen dimensions and side gate *est.* |
| all | openings | One door per displayed front. Approximate door widths 0.8–1.2 m and heights 1.75–2 m. No regular window bays. The apsidal house also has a rear door [167], [168] | *est.* for the model |
| all | heights and fittings | Mayapán eaves 2.2–3.2 m across the types. One room level per body. Eaves overhang 0.55–0.60 m. Weights and colours for wall finishes are provisional | *est.* |
| all | wealth bands and zone weights | The modest dwelling and the ordinary house with its own yard admit all wealth levels within their lot envelopes | *est.* |

## Inca (`inca`)

Reference: Cusco and the upper Urubamba, 15th century to the early 16th century. Ollantaytambo supplies the regular town compound. Machu Picchu supplies small terrace houses and the comparison for dependent dwellings. Kusikancha supplies the large Cusco form.

| Type | Figure | Value | Source |
|---|---|---|---|
| recinto-de-patio | form | A small room and a terrace patio. Machu Picchu also has small domestic buildings grouped behind larger compounds, possibly for resident servants | [170], [171], pp. 189–191 |
|  | footprint and lot | 4.5–5.5 × 2.5–3.2 m. One measured comparator elsewhere at Machu Picchu is about 4.88 × 2.59 m. The lot is 7–45 × 8–200 m, with room for a terrace yard or rural working ground | [172], [173], [170], [171]; dimensions for the small houses in the sectors described, lot limits and placement *est.*; no source read gives these sizes, *est.* |
|  | walls and roof | Rubble stone and thatched gable in the reconstruction. Roof 50–58°, one level | [174], [173], [171]; roof pitch and eave height for this type *est.* |
| kancha-qosqo-ayllu | compound | Documented urban examples 24.25 × 22.95 m and 28.35 × 24.70 m. Mackay reports about 25 × 22 m and 30 × 25 m from other plans or surveys | [172], table 8.1; [173], fig. 22b ; the street grid of Ollantaytambo [175] agrees; the figures to the centimetre *est.* |
|  | patio | 11.4 × 12.4 m or 12.4 × 13.4 m, with smaller open spaces at the corners | [172] |
|  | plan | Four separate buildings in a stone enclosure. Two mirror-image compounds normally make a block. One entrance per compound from its longitudinal street | [172], [174], p. 79 |
|  | bodies and lot | Approximate front and back bodies 10–12 × 5–6 m. Side bodies turn through a right angle. Lot 24.25–40.5 × 22.95–60 m. A wider surveyed Qosqo Ayllu enclosure is 39.95 × 45.50 m | [172], [173]; body ranges and upper admission limits *est.* |
|  | walls and roof | Stone walls. Protzen gives about 55–58° for surviving gables and proposes hips on the front-open hall. The model gives both roof forms a thatched cover | [174], pp. 84–86; pitch on the hip and assignment to every body *est.* |
|  | openings | Main rooms face the yard. Trapezoidal doors and high gable openings. The model uses a 1.5 × 2.2 m door. The more elaborate entrance could have doubled jambs | [174], pp. 81 and 85–88; [173], fig. 22b; selected door proportions and omission of the high windows from the front *est.* |
| all | heights and fittings | Eaves 2.2–2.6 m in the small house, 2.5–3 m in the standard kancha and 2.7–3.3 m at Kusikancha. One level per body in these models. Door dimensions for small and large compounds, bay spacing, veranda-free fronts and clearances are provisional | *est.* |
| all | wealth bands and zone weights | Ordinary houses take all wealth levels. The richest compound needs a large tract of its own | *est.* |

Not built yet: kancha-kusikancha.

## Mississippian (`mississippian`)

Reference: Cahokia and the American Bottom, Lohmann and Stirling phases, about 1050–1200. The large house is a tentative comparison from the Audrey site in the lower Illinois River valley.

| Type | Figure | Value | Source |
|---|---|---|---|
| all | wall construction | Poles in wall trenches with woven mat walls and earth banked along the outside. There is little evidence for daub at this date in the American Bottom | [176], [177] |
|  | roof | Bundled grass thatch. Gable and hip are both reconstructions supported for rectangular ICT-II houses. Model slopes 40–50° | [176], [177]; pitch and choice by type *est.* |
| wall-trench-small-house | footprint | 2.8–3.0 × 3.6–4.0 m. The smaller ICT-II class averaged 2.90 × 3.84 m and includes feature 305, 10.8 m², judged probably domestic. Several other small buildings had different uses | [176]; envelope limits and association with modest households *est.*; [178] mean Lohmann floor 10.35 m² agrees |
| wall-trench-house | footprint | 3.13 × 5.52 m, the average ICT-II domestic rectangle. Audrey has likely dwellings of 3.12 × 6.04 and 3.18 × 6.43 m. Tract 15A plotted lengths run about 3.7–6.9 m | [176], [179], table 4.1 and fig. 4.13 ; [178] mean Stirling floor 18.55 m² over 85 buildings agrees (3.13 × 5.52 = 17.3 m²) |
| wall-trench-elite-house | footprint | Audrey Structure 4, 13.58 × 6.85 m, about 93 m² | [179], table 4.1 |
|  | plan | A large rectangle beside a possible screen wall. It may have been an elite residence or a communal or administrative building | [179], chapter 4 |
|  | lot | 16–55 × 12–200 m with open ground, widest wall presented to the lot front | [179]; orientation to the lot and dimensions *est.* |
| all | floor below ground | ICT-II means are 0.29 m for the ordinary rectangular class and 0.23 m for the small class. The format places the floors at grade | [176] |
|  | storeys | One room level in the reconstructed low dwelling | [177]; application to the Audrey building *est.* |
|  | heights and openings | Eaves 1.8–2.7 m across the three types. Doors 0.7–1.0 m wide and 1.4–1.7 m high. Window share 0. Bay spacing and clearances are provisional | *est.* |
| all | who | all ordinary trades except the trade listed below. Smith covers working metal such as copper | *est.* |
| all | wealth bands and zone weights | The ordinary household group takes all wealth levels. The Audrey comparison has low weight | *est.* |

## Nomad camp (`nomad-camp`)

Reference: traditional Mongolian herding camps, with late 20th- and early 21st-century observations of the Mongolian steppe. The Ulaanbaatar field survey supplies measurements of the same transportable lattice construction.

| Type | Figure | Value | Source |
|---|---|---|---|
| ger-four-khana | body diameter | 4.5–4.9 m | A maker sells the four-wall ger at 4.90 m across, 1.50 m wall, 2.10 m centre, crown 1.40 m, door 1.50 × 0.90 m [180]. Lower end *est.* ([181] and [182] refused the review). |
|  | wall and total height | Wall 1.43–1.50 m. The measured four-panel mean reaches 2.15 m at the crown cover. | [182], table 3. Approximate wall height of 1.50 m in [181]. |
|  | roof pitch | 22–27° | About 22° from the four-panel survey means in [182], using the rise from the wall top to the crown cover over half the difference in diameters. Upper end *est.* from the smaller diameter in [181]. |
| ger-five-khana | body diameter | 5.4–5.8 m | Standard five-wall ger 5.80 m [183]; the maker gives 6.10 m, wall 1.60 m, centre 2.30 m, crown 1.50 m [180]. Lower end *est.* |
|  | wall and total height | Wall 1.48–1.50 m. Overall 2.30–2.50 m. | 1.50 m wall and 2.30 m top [183]; the rest from [181] [182], not reopened. |
|  | roof pitch | 20–26° | *est.* from the diameter and heights of [183]; upper end from [182], not reopened. |

## Mongol ordu (`mongol-ordu`)

Reference: Mongol imperial court camps near Karakorum in the Orkhon Valley, mid-13th century. Rubruck supplies the contemporary account. Modern measured lattice gers supply the domestic proportions where the historical account gives none. [181], [182], [184]

| Type | Figure | Value | Source |
|---|---|---|---|
| ger-six-khana | body diameter | 5.96–6.40 m | One six-wall sample and one description ([182], [181], not reopened). The maker gives 7.30 m in its table and 6.50 m on a product page, wall 1.70 m, centre 2.70 m, crown 1.80 m [180]: modern manufactured gers, so the upper end stays below. |
|  | wall and total height | Wall 1.50–1.57 m. Overall 2.30–2.50 m, with a sampled six-panel crown-cover height of 2.37 m and diameter of 1.37 m. | [181], [182], table 3. |
|  | roof pitch | 19–22° | About 19° from the six-panel survey dimensions in [182]. Upper end *est.* from the larger modern form and general height in [181]. |
| all | lot eligibility and shares | Four- and five-panel gers retain their lot bands. Six-panel lots are 7–40 × 7–200 m. The ordinary ger takes wealth 0–1, the largest ger 0.5–1. | *est.* |
| ger-five-khana | who | All ordinary trades. All 12 catalogue trades are admitted by the ordinary dwelling. | *est.* |

## Siberian camp (`siberian-camp`)

Reference: tundra Nenets reindeer camps of Yamal and neighbouring country. The recorded tradition runs from the 19th-century accounts to recent Yamal museum and field records. Both types use the winter hide cover.

| Type | Figure | Value | Source |
|---|---|---|---|
| chum-family | body diameter | 5–6 m | The museum gives 5–8 m and Khomich distinguishes smaller pointed dwellings [185], [186]. The division at 6 m is *est.* |
|  | rise and pitch | 3.4–4.3 m clear rise and 53–60° shell pitch. | 36–40 poles of 5 m [185]; 25–50 poles [187]. Rise and pitch *est.* from the diameter and a crossing below the pole tips. |
| chum-large | body diameter | 6–8 m | A rich man's chum differs only by its greater size [187]. Upper limit 8 m, up to 20 people [185]. Lower limit *est.* |
|  | rise and pitch | 3.5–5.5 m clear rise and 49–54° shell pitch. | *est.* [186], once cited for long poles, did not load. |

## Plains camp (`native-plains`)

Reference: Blackfoot bison-hunting camps of the northern Plains, southern Alberta and Montana, 19th century, during horse transport and the use of buffalo-hide covers. Later measurements and interviews help identify the older form. [188], [189], [190]

| Type | Figure | Value | Source |
|---|---|---|---|
| tipi-family | body diameter | 4.27–4.88 m | The average lodge was 14–16 ft across [191]; about 16 ft [189]. |
|  | height and pitch | 3.3–4.2 m to the top of the cover. 57–60° as the pitch of a centred cone. | Average standing height about 17 ft (5.18 m), poles 18–20 ft [191], 12–14 hides [191]. The rise of the cover below the pole tips and the pitch are *est.* |
| tipi-large | body diameter | 4.88–7.62 m | Average 16 ft, large ones 25 ft, 20–30 hides, poles up to 30 ft [189]. |
|  | height and pitch | 3.5–6.6 m to the top of the cover at 55–60° using the body diameters above. | *est.* |

## Inuit winter camp (`inuit-camp`)

Reference: snow houses of the eastern and central Canadian Arctic, from Boas's 1880s account and Mathiassen's Iglulik-region observations of 1921–24, checked against the 1993 Resolute field reconstruction. The sod house is a different regional winter-base option, from Hare Harbour on the Quebec Lower North Shore around 1700. [192], [193], [194], [195], [196]

| Type | Figure | Value | Source |
|---|---|---|---|
| iglu-travel | chamber diameter and height | Interior diameter 2.13–3.05 m. Clear rise 1.52–2.18 m. | A journey shelter 7 ft across and 5 ft high [192]. The small Resolute reconstruction measured 3.05 × 2.18 m inside [193], table 2. |
|  | outside diameter | 2.43–3.35 m. | Interior dimensions [192], [193]. An allowance of 0.15 m per side is *est.* from the thickness of the blocks described in [192]. |
|  | roof pitch | 55° equivalent envelope angle, calculated from the paired interior radii and rises. | [192], [193], table 2. |
|  | entry | Low snow-block closure, 0.65 × 0.70 m. No window in the travel form. | Short-stay plan and closure [194]. Opening dimensions *est.* |
| iglu-family | chamber diameter and height | Interior diameter 3.0–3.5 m, one family. Clear rise 1.8–2.2 m. | A single family mostly builds 3–3.5 m [194]. Rise *est.* |
|  | outside diameter, pitch | 3.3–3.8 m. 50–55°. | *est.* from the interior and blocks of 15–20 cm [194] |
|  | entry and light | Arched opening 0.75 × 1.0 m, ice pane 0.5 × 0.5 m. | An ice window above the door [194]; sizes *est.* |
| iglu-two-family | chamber diameter and height | Interior diameter 4.10–4.30 m, two families. Clear rise 2.45–2.65 m. | Repulse Bay 4.3 × 2.65 m, for two families; Itibdjeriang 4.10 × 2.45 m, same type [194], figs. 77–78. |
|  | outside diameter, pitch | 4.40–4.60 m. 48–51°. | [194]; 0.15 m wall allowance and angle *est.* |
|  | entry and light | Arched opening 1.15 × 1.60 m, ice pane 0.60 × 0.60 m. Sill in the data 1.75 m. | [194], fig. 78; sill *est.* |
| inuit-sod-house | body | One rectangular room, 8 × 4 m in the data, with a rear sleeping platform. | Hare Harbour Structure 4 measured 4 × 8 m [195]. Order as front and depth *est.* |
|  | entrance passage | 2 m long and 1 m wide, sunken below room level and facing the water. Included in lot clearance and recorded here for drawing. | [195], paras. 37–38, [196], fig. 6. |
|  | walls and interior | Stone and sod in a charcoal-rich foundation, flagstone floor and one occupied level. | [195], [196]. `stone` records the mineral part of the mixed wall. |
|  | roof and height | Timber and sod roof. Estimated low ridge along the long axis, 5–10°. Wall height provisionally 1.4–1.8 m. | Timbers at Hare Harbour [196]. Sod roof construction from Labrador [197]. Nearly flat roof with longitudinal beam in the related Greenland form [198]. Pitch and height *est.* for Structure 4. |
|  | openings and lamp | Door placeholder 0.85 × 1.10 m. No facade glazing in the data. `side` serves for the lamp position. | *est.* |
| all | lot eligibility and shares | Travel shelter 5–16 × 5–200 m, one-family snow house 5.5–16 × 6–200 m, two-family snow house 7–16 × 7–200 m, sod house 9–16 × 9–200 m. All take wealth 0–1. | *est.* |
| all | who | Labourer, craftsman, merchant, tanner and fisher are catalogue matches for camp work, exchange, hide preparation and fishing. | *est.* |

## Chinese (`chinese`)

Reference: Qing Beijing, 18th century to 1920, and the villages round it.

| Type | Figure | Value | Source |
|---|---|---|---|
| all | room (jian) | 3.05 x 3.65 m, or 3.65 x 3.65 m; good ones over 3.35 x 4.25 m, poor ones under 2.45 x 3.65 m | Police census and tariff of the town, in feet: 10 x 12, 12 x 12, 11 x 14, 8 x 12 [199]. Thickness of the walls added in the bodies below, *est.* |
|  | storeys | one | "Peking is built almost entirely on one floor" [199]; [200], [201] |
|  | walls | brick, and earth for the poor | Brick and mud [199]; the town paid 70 dollars a room for brick, 20 for earth [199] |
|  | floor to eaves | 2.7–3.3 m, 3–3.7 m in the large house | 2.6 m, and 3 m in the main hall [202]; the rest *est.* |
|  | roof | tile, masonry gables, 26.6–33.7°, eaves 0.6 m | [200], [201], [202] |
| za-yuan | plan | rows of single rooms round a shared yard, one family to a room | One family in one room is counted as one house, up to five in a building of five rooms [199] |
|  | bodies | rows of two to five rooms, 6.1–15.3 x 3–3.7 m | Rooms [199]; numbers of rooms *est.* |
|  | roof | nearly flat, lime and ash, 8–16° | *est.* |
| sanheyuan | plan | hall and one or two side halls, wall to the street, small store beside the gate | [201], [203] |
|  | bodies | hall of three rooms 9.2–11.5 x 3.9–5 m, sides of two or three 6.1–9.6 x 3.1–3.9 m | Rooms [199]; the sum *est.* |
|  | lot | 12.5–24 x 18–36 m | Lots of one court 100–400 m² [204]; limits *est.* |
| yijin-siheyuan | plan | one court, four halls, gate at the corner | [200], [202], [204] |
|  | bodies | hall 9.6–13.5 x 4.4–6 m, south range 9.2–16.5 x 3.6–4.8 m, sides 6.1–10 x 3.4–4.3 m | Hall rooms of 3.6 x 4.8 m, others 3.3 x 4 m [202]; three to five rooms, limits *est.* |
|  | lot | 13.5–24 x 21–36 m | 25 x 26 m [202]; 15–25 x 25–50 m [201]; lower limits *est.* |
| erjin-siheyuan | plan | outer court behind the south range, then the family court with a gallery | [200], [204], [203] |
|  | bodies | hall 11.5–17 x 5.5–7.5 m, south range 13–24 x 4–5.2 m of five or seven rooms, sides of three rooms 9.2–11.5 x 3.9–5 m | Numbers of rooms [200]; rooms over 3.35 x 4.25 m [199]; the sum *est.* |
|  | lot | 16–32 x 28–52 m | 300–800 m² for two courts [204]; width [201]; limits *est.* |
| pumian-fang | front | 6.1–18 m, two to five rooms | Just over 6 m for three narrow bays, 3.2 m a wide one [205]; 15 m for five [206] |
|  | depth of the shop | 5–12 m | One shop is 15 m deep [206]; limits *est.* |
|  | storeys | 1 or 2 | [207], [206]; shares *est.* |
|  | front | wooden panels taken down by day, brick at the sides | [207]; openings and eaves *est.* |
| pingding-pu | low shop of one floor under a flat roof with a painted board, 3.7–6.5 m deep |  | *est.* |
| zuofang-yuan | plan | shop on the street, workshop along the yard, home at the back | Shop with yard, home or workshop behind [207], [205]; men slept where they worked [199]; sizes *est.* |
| nong-yuan | plan | hall at the back of a walled yard, stable, sty | The linked yards of Chuandixia [208]; bodies from the same room [199], the rest *est.* |
|  | walls, roof | rammed or raw earth; earth, thatch or tile | *est.* |
| all | who, wealth, shares, gaps, doors |  | *est.* |

## Korean (`korean`)

Reference: Hanyang and neighboring Gyeonggi, late Joseon. The Seoul excavations show older continuities. Naganeupseong provides a measured-in-bays comparison for a poor house in a walled town.

| Type | Figure | Value | Source |
|---|---|---|---|
| choga | plan | small thatched house with a kitchen and two rooms in line, set behind the yard wall | [209], [210] |
|  | body and lot | three bays, body 6-8.4 × 3.2-4.2 m, plot 8-34 × 10 m or deeper | [209] counts 83 houses of three or four bays in the late-18th-century Suwon material. The Naganeupseong example has three bays and a yard with a vegetable patch [210]. Metric dimensions and lot limits *est.*; bodies of this order stand in Hahoe [211] |
|  | roof | rice-straw thatch over a low hip, pitch 25-36° | Hip and thatch [212]. Pitch *est.* |
|  | walls and porch | framed walls with earth infill, a narrow wooden platform in front of the rooms, depth 0.55-0.8 m | Platform [210]. Wall infill and platform depth for this type *est.* |
|  | ground and openings | one low level, 2.05-2.4 m to the eaves, short doors, 0.55 m eaves | *est.* |
| giwa-hanok | plan | tiled Gyeonggi house, inner and outer quarters facing across a yard | [213], [214] |
|  | lot and bodies | plot 14-34 × 18 m or deeper, inner hall 8-11 × 3.4-4.8 m, outer hall 5.5-8 × 3.2-4 m | *est.*; bodies agree in order with [211] |
| sijeon | body | two bays by three, about 5 m wide and 8 m deep, side by side along the street | Shops of Jongno, 19th century [622]; the rows of 1414 counted 2,027 bays [622]; tiled gable, heights and openings *est.* |
| ttwari-jip | plan | rooms all round a yard under one joined roof | Square house of the west of Gyeonggi [623]; yard 4–8 m, ranges 3–3.8 m, the high small windows on the street *est.* |
| yangban-hanok | plan | separate quarters, gate buildings and a garden on a larger property | [215], [216] |
|  | lot and bodies | plot 22-42 × 26 m or deeper, inner hall 9-13 × 5.5-7.5 m, reception hall 12-15 × 7-10 m, optional gate wing 3-4 × 6-9 m | Yun Bo-seon's reception hall is five bays by four [215]. Metric sizes, lot limits and the simplified position of the gate wing are *est.* |
|  | roof and veranda | tiled hip-and-gable, double eaves, wooden platform half a bay deep, modeled at 1.1-1.4 m | Half-bay platform and double eaves [215]. Metric depth *est.* |
| all | outside and heat | street privacy, wood frames and heated floors by the kitchen, with a low masonry base | [217], [213], [214], [215]. Opening heights, sizes, shares and numerical base heights *est.* |
| all | who | all ordinary trades | *est.* |
| all | shares and wealth | the tiled giwa house starts at wealth 0.35; labourers live in the choga, whose lots cover the same fronts | *est.* |

## Vietnamese citadel (`vietnamese-citadel`)

Reference: Thăng Long and Hanoi, 18th and 19th centuries; Đường Lâm for the villages.

| Type | Figure | Value | Source |
|---|---|---|---|
| nha-tranh | low house of bamboo and mud under thatch, kitchen apart, hedge; body 5.5–10.5 x 3.6–5 m, 1.9–2.3 m to the eaves |  | *est.* |
| nha-ong-gac-xep | plan | shop in front, loft for the goods, rooms past the yard | [218], [219], [220] |
|  | front, lot depth | 2–5.5 x 10–60 m | Short ones of 3–5 x 10 m [218]; 2–6 x 20–60 m [221]; limit *est.* |
|  | storeys | one and a half | "No house higher than the king's litter, no window of a loft on the street" [222]; loft [219] |
| nha-ong | front, lot depth | 2.2–6.5 x 16–60 m | 2–6 x 20–60 m [221]; 2–4 m [223], [224]; 5 to 6 x 28 m at 87 Mã Mây [225]; limits *est.* |
|  | storeys | two, rooms and light wells one after the other | [223], [225], [219] |
|  | first body | 4.2–8 m deep | Two to three steps of 2.1–2.5 m [218]; their number *est.* |
|  | upper floor | blind, or a shuttered slit | The rule [222]; share of slits *est.* |
| nha-ong-hang-bac | front, lot depth | 5–13 x 26–64 m | 6.7 x 33.5 m at 47 Hàng Bạc [224]; 6.655 m [226]; limits *est.* |
|  | first body | 5.5–9 m deep | About 6 m [226]; upper limit *est.* |
|  | heights | ground 3.3–3.9 m, upper floor 2.4–3 m | Levels +3.696 and +7.174 m [226]; the split *est.* |
|  | gables | stepped above the roof | [222]; on the larger houses only, *est.* |
| xuong-pho | plan | shop, workshop in the yard, home behind | Craft work past the shop [219], [222]; sizes *est.* |
| nha-ba-gian | plan | hall of three bays facing a brick yard, kitchen apart | [227], [228], [229], [220] |
|  | bodies | hall 7–10.5 x 4.2–6 m, kitchen 2.6–3.6 x 4–7 m | Three bays of 2.1–2.5 m [218], and two ends; depth and ends *est.* |
| nha-nam-gian | bodies | hall 11.5–16.5 x 5.5–7.5 m, side house 3.2–4.5 x 6–12 m | Five bays by three [228], bays [218]; sizes *est.* |
| all | who, wealth, shares, other heights and openings |  | *est.* |

## Russian kremlin and posad (`russian-kremlin`)

Reference: Veliky Novgorod, 11th to 15th century. The houses stand for the residential quarters of the fortified town and its posad. The five-wall house is especially characteristic of the earlier levels. [230] [231]

| Type | Figure | Value | Source |
|---|---|---|---|
| izba | plan and storeys | One heated log room with a corner stove. This type draws the low, single-storey form. | [230], [231], [232]; choosing one storey for the whole size band is *est.* |
|  | main body | 4.0–5.0 × 4.0–5.6 m, 16–28 m². Single-room houses run from 16 to 80 m² and more. | Areas [230]; front and depth, and keeping the small end for the poor, *est.* The first draft took 3.2 × 3.8 m from [231], which would not open |
|  | height | 2.25–2.6 m. | *est.* The first draft cited [232], which would not open |
| pyatistenok | main body | 5.2–7.3 × 7.5–10.1 m, 39–74 m². Five-wall houses measure 40–100 m², most often 70–80 m² in the 10th–12th centuries, the commonest house of those centuries. | Areas [230]; front and depth *est.*, once taken from [231] |
|  | partition | A transverse log wall separates the cold entrance room from the heated room. The cold entrance room is 2.5–3.5 m wide. | [230] |
|  | podklet | One heated level over a cold storage level. The occupied floor is drawn 1.2–1.5 m above grade. | [230]; 1.5 m is the reported upper limit for the low podklet, 1.2 m *est.* |
|  | height | 2.6–3.2 m for the inhabited level above the podklet. | *est.* |
|  | porch | External wooden entrance porch or stair. Porch depth 1.2–1.6 m. The cold entrance room is inside the measured body. | A stair up to the heated floor [230]; porch form and dimensions *est.* |
| khoromy | plan and scale | Several log chambers linked by rooms or passages. A simple sequence is heated room, entrance hall and cold chamber. The excavators give 150–250 m² of usable space for developed examples with more than one level. | [230] |
|  | bodies and heights | Main block 8–10 × 10–12 m with a 2.8–3.6 m inhabited level above a 1.3–1.5 m podklet. Optional cold chamber 4–5 × 5–6 m. The two drawn bodies give the scale of the ensemble. | [230]; body dimensions and level heights *est.* |
| all | walls and roof | Horizontal pine logs. Split roof boards and thin wooden shingles are drawn as `shingle`. The gable is one documented roof form. Smoke from the stove could leave through a sliding opening and the loft. | [230]; the gable and shingles *est.* |
| all | pitch and openings | Gable 38–48° with its ridge across the street axis. Door 0.85 × 1.8 m. Windows 0.45 × 0.45 m, or 0.65 × 0.65 m on the larger house. Bay spacing and eaves as in the data. | *est.* |
| all | lots and outbuildings | A palisade encloses the house, yard and stores. The standard town plot is 15 × 30 m, narrow side on the street, at most 465 m², with one dwelling and two or three service buildings. Boyar yards reach 750–1,400 m² and more. Another study gives 150–400 m² to plain townsmen, 650–850 m² to rich ones and about 1,500 m² to boyars. Broad or deep lots keep the same house dimensions and use the extra ground for circulation, storage or work. The small izba can stand within a richer estate. | [230], [233], [234]; admissible bounds, gate positions, outbuilding sizes and chances *est.* |
| all | wealth and zone shares | The ordinary plan spans all wealth bands. The larger ensemble favours merchants and the upper band. | *est.* |
| all | who | all ordinary trades | *est.* |

## Slavic gród (`slavic-gord`)

Reference: Ostrów Lednicki, Greater Poland, and Ostrówek at Opole, Silesia, 10th to early 13th century. The compact types refer to the fortified settlement and its close outer bailey. The fenced homestead is for the outlying settlement and village. [235] [236] [237] [238]

| Type | Figure | Value | Source |
|---|---|---|---|
| polziemianka | body and sunk floor | 3 × 4 m at Ostrów Lednicki, excavation square 596. Floor 0.2–0.3 m below the excavated natural soil. A 1 × 1 m entrance passage opens towards the west. | [235], p. 31 |
|  | walls and roof | A low timber body under a thatched gable. The wall fabric at square 596 is lost. Log and wattle walls and thatched gables are regional parallels. | [235], [239]; log walls and the precise gable for this example *est.* |
| chata-zrebowa | body and walls | 3.5–4.6 × 3.5–5.0 m for the compact log house. Lednica examples include 4 × 3.5, 4.2 × 4.4 and 4.6 × 4.0 m. Opole house 19 is 5 × 4 m. | [235], table 1 and pp. 25–26, [236], p. 223 |
|  | siting | Separate houses. The excavators found roughly 1.5 m between some of the houses in Lednica's eastern outer bailey. At Opole, a small paved yard separates house 52 from its neighbours. | [235], [236] |
|  | roof | Gable under straw thatch. Exact slope and front orientation are unknown. | [235], [239]; choice for the compact above-ground house *est.* |
| zagroda-zrebowa | yard | The same main house, with a fence and a possible detached rear byre. Byre 2.4–3.2 × 3–4 m. | [239], [238]; assigning this arrangement to the outer zones, gate position, gap, byre dimensions and chance *est.* |
|  | main body | Same 3.5–4.6 × 3.5–5.0 m body as the compact log house. | [235], [236] |
| dom-dwuizbowy | body and section | 5.2 × 7.0 m and 36.4 m². Floor about 0.8 m below grade. Entrance passage 2.5 × 4.0 m. The hearth is beside a wall. A beam suggests a division into two rooms. | [235], pp. 27–28 and figs. 6a–b |
|  | independent comparison | Usual buildings at Opole are 9–23 m², houses of about 30 m² are rare and the largest has 34 m². | [237], p. 211, confirmed in the review |
| all | elevations and openings | One storey. Model floor to eaves 2–2.6 m across the types at their own floor levels. Pitches 40–50°. Doors 0.8 × 1.65 m, with a smaller door on the small sunken house. Wall openings are sparse. Bay spacing and eaves as in the data. | *est.* |
| all | lot bands | The compact zones use closely spaced bodies, paths and small working courts. Larger peripheral plots carry a fenced homestead with the same small main body. The large sunken house has room for its long entrance passage. | [235], [236], [240], [238]; all eligibility bands *est.* |
| all | wealth and zone shares | Both ordinary forms cover the full wealth band in their zones. The two-room sunken house is a rare, larger option near the stronghold. | *est.* |
| all | who | all ordinary trades | *est.* |

## Caucasian highland (`caucasian-highland`)

Reference: Eastern and southern Georgia, Upper Svaneti and Armenian Syunik. Chachkari has dated timber from a medieval darbazi [241]. Digomi and Balanta supply later surveys of the Georgian tradition. Chazhashi supplies the Svan section. Khnatsakh is a 16th- or 17th-century Armenian comparison [242]. Each type describes its own locality and tradition.

| Type | Figure | Value | Source |
|---|---|---|---|
| baniani-sakhli | plan and walls | A flat earthen roof on posts above a low dwelling cut into the slope. The Kartli museum example has river cobbles and flat Georgian brick in lime mortar, a windowed front towards the yard and a fireplace. The urban tradition is attested at Tbilisi and Akhaltsikhe. | [243], [244] |
|  | body and elevations | Compact 5.8 × 7.0 m body, 2.4–2.8 m at the wall head. Door 0.9 × 1.85 m and window 0.7 × 0.85 m. Opening shape and spacing as in the data. | *est.* |
| darbazi | hall | Digomi has one 6.4 × 8.6 m room, with a porch in front. The raised centre of the ceiling starts over a 3.5 × 4.0 m timber frame. | [245], p. 57 |
|  | body and porch | Drawn exterior 7.6 × 9.8 m, with a 1.2 m porch in front. | [245]; short side towards the approach, 0.6 m wall allowance and porch dimensions and posts *est.* |
|  | roof and section | Corbelled timber crown under earth, with a smoke and light opening above the central hearth. Balanta has a crown over 5.7 m across and eight steps. At Karagadzha the opening is 0.85 m across, about 7 m above the floor. Three sides can be banked into the slope. | [245], [246], [247], [244] |
|  | height and doorway | 2.5–3.0 m to the wall head below the crown. Door 0.85 × 1.8 m. Bay spacing as in the data. | *est.* |
| glkhatun | plan and roof | One main room in volcanic stone, partly buried, with a central hearth. The corbelled timber `hazarashen` is covered with earth. The `yerdik` lets in light and out smoke. In the single-room form the only other opening is the door. | [248] |
|  | body | 8–10 × 8–11 m externally. The survey discusses single rooms up to 50–100 m². The 6 × 7 m secondary hall at Khnatsakh is a smaller measured interior in a different household setting. | [248], [242]; the exterior width and depth band *est.* |
|  | height | 2.4–3.0 m to the wall head below the crown. The measured scale of the central support is 2.3–2.8 m. | [248]; conversion from post height to wall head *est.* |
|  | door and bay | Board door 0.85 × 1.8 m. Bay spacing in the data is a drawing parameter for a largely blind façade. | [248]; dimensions *est.* |
| machubi | plan and storeys | Two levels in a rough stone quadrangle. Family and animals shared the lower level around a central hearth. The upper room served for summer living and winter hay. The dwelling could connect to a tower by an upper passage. | [249], [250] |
|  | body | 9–11 × 9.5–12 m, 86–132 m². The nomination gives 80–130 m² on the ground; a regional account gives 200 m² on average. | [251], [252]; front and depth *est.* |
|  | heights | Ground 3.4–4.0 m. Upper level 2.4–2.9 m to represent the room under the roof. | [249], [252]; the latter gives 4 m for the lower room, the lower bound and upper level *est.* |
|  | roof and openings | A gable with slate as at Ushguli. Pitch 20–32°. Small openings are rare and sometimes shuttered. Door 0.9 × 1.8 m, window 0.45 × 0.55 m. | [249], fig. 4, [250]; pitch, orientation, opening dimensions and frequency *est.* |
| melikis-aparank | plan and walls | Two surviving buildings in the mansion yard at Khnatsakh. The front block has two levels and the rear `glkhatun` one main room. Both have 1.2 m rough stone walls with dressed stone at the openings. The former enclosure wall is recorded. | [242] |
|  | bodies | Front block 6.3 × 8.6 m and rear hall 8.4 × 9.4 m in the data, calculated by adding two 1.2 m walls to the respective interiors of 3.9 × 6.2 m and 6.0 × 7.0 m. | [242] |
|  | floor heights | Ground 4.1–4.2 m and upper level 3.0–3.4 m. The front room is reported as 3.9 m high internally. The rear hall uses the same ground height as a temporary drawing value. | [242]; floor-to-floor allowance, upper height and rear height *est.* |
|  | roof and front | Front block gabled over a barrel-vaulted room. Rear hall has a gabled `hazarashen`. Porches and openings are arched in the survey. Pitch 22–32°, stone cover, porch depth 1.2–1.6 m and drawn opening sizes as in the data. | [242]; pitch, cover, porch shape and dimensions, opening dimensions and bay spacing *est.* |
| all | lot bands | On compact slopes the house backs into the bank. Georgian houses could gain side or rear utility rooms and a lower roof could serve the dwelling uphill. Svan houses also stand in groups with some open space around the group. Larger lots keep the body sizes and take open ground or the measured second house. | [247], [242], [249], [250], [243]; frontage, depth, clearances and allocation by zone *est.* |
| all | flat roof drawing values | Zero parapet and no stair head on the earth-roof part. Blind wall entries have zero window share. | *est.* |
| all | wealth and zone shares | The compact flat-roofed house covers all wealth bands. The mansion is reserved for the upper band. | *est.* |
| all | who | all ordinary trades | *est.* |

## Wizard city (`wizard-city`)

Reference: Edinburgh, High Street and Lawnmarket, 16th and 17th century. Stone, steep, narrow and very tall, with stair towers: the tower the engine gives a mage stands well beside it.

| Type | Figure | Value | Source |
|---|---|---|---|
| foreland-land | frontage | 5–11 m | Plots laid out in quarters of a unit, 5.5 m at Riddle's Court; one of 24 feet, 7.3 m [253]; upper limit *est.* |
|  | storeys | 5, or 4 to 6 | Gladstone's Land: 5 and an attic [254]; "some five, some six storeys high", 1636 [253]; shares *est.* |
|  | arcade | 2.2 m deep, round arches | Fronts moved forward by 1.6 to 2.9 m, 2.2 m on average, at 13 sites [253]; two round arches [254] |
|  | gable, string courses | gabled heads to the street, a course at each floor | [254] |
|  | roof | crow-stepped gable | Side gable of the same house [254]; that it faces the street *est.* |
| timber-foreland | form | stone house behind a boarded timber front | "Lined to the outside and faced with boards", 1636 [253] |
|  | jetty | 0.45 then 0.3 m | One house: 0.76 m in all [253]; split by floor *est.* |
|  | storeys | 3 or 4 | Moubray House 4, John Knox House 3 [255]; shares *est.* |
| backland | form | lower house behind, along the close | Moubray House: narrow range of 3 storeys to the rear [255] |
|  | frontage | 7–30 m | One house of 17 m along its close [253]; limits *est.* |
| all | wall | rubble or ashlar, some harled | [254], [256] |
|  | depth, heights, pitch, covers, bays |  | *est.* |

## Orcish (`orcish`)

Reference: Mezhyrich on the Dnieper, about 18 000 years ago.

| Type | Figure | Value | Source |
|---|---|---|---|
| bone-hut | diameter | 4.4–6 m | Three of about 6 m; area of the four 12–24 m² [257], which makes 3.9 to 5.5 m |
|  | wall | limb bones below, flat bones on the roof, hide over them | [258], where the hide is a supposition |
| bone-hut-great | diameter | 7–10 m | *est.*: no hut of this size is measured here |

## Myconid colony (`myconid-colony`)

Reference: trulli of Alberobello and the Itria valley. A round cap on a white stem, and nothing that is not true of the trullo.

| Type | Figure | Value | Source |
|---|---|---|---|
| trullo | plan | squarish room under one cone; round only for field shelters | [259] |
|  | outside | 5–7 m | Walls of 0.8 m and more [259] on each side of a room of 3.5–5 m, *est.* |
|  | height of the wall | 1.9–2.2 m | 1.6 to 2 m up to the start of the vault [259]; upper part *est.* |
|  | cover | limestone slabs, dry | [259] |
|  | wall | limewashed plaster | Outer wall often plastered and whitewashed [259] |
|  | openings | the door, a very small window | [259]; sizes *est.* |
|  | chimney | stone stack | [259] |

Not built yet: trullo-di-due.

## Lizardfolk swamp (`lizardfolk-swamp`)

Reference: Scottish lochs, Iron Age.

| Type | Figure | Value | Source |
|---|---|---|---|
| crannog | form | thatched round house on a timber platform, on piles in the water | Reconstruction at Loch Tay, after Oakbank [260], [261] |
|  | platform | about 15 m | 168 piles, footbridge of 20 m [260] |
|  | diameter of the house | 9–12 m | 11.7 m at the Black Loch of Myrton, which stood on peat and not on piles [262]; lower limit *est.* |
|  | floor over the water | 1.5–2.5 m | *est.* |
| loch-roundhouse | form | round house on a bed of logs, post ring inside, stakes outside, hearth in the middle | [262] |
|  | diameter | 6.5–9 m | *est.*: smaller than the one excavated |

## Merfolk tidal (`merfolk-tidal`)

Reference: Fahan, Dingle peninsula: dry stone huts above the sea.

| Type | Figure | Value | Source |
|---|---|---|---|
| clochan | diameter inside | under 3.5 to 5.6 m | Three huts: under 3.5, just over 4 and 5.6 m [263] |
|  | outside | 6–7 m | The hut of 4 m with walls of about 1 m, *est.* |
|  | height of the wall as it stands | 1–2.2 m | 1 m and 2.25 m [263] |
| clochan-group | plan | two or three huts joined by low passages | Passages 1.1–1.95 m high and 1.9–2.75 m long [263] |
|  | outside | 7–8, 6–6.6, 5–5.8 m | The three huts of [263] with walls, *est.* |

## Fez medina (`medina`)

Reference: Fez al-Bali. The dar tradition is represented from the Marinid period through surviving 17th- and 18th-century houses. Earlier excavated houses inform the plan and materials. The measured hanut is an early 20th-century observation of the older market form. Its dimensions are dated to the survey.

| Type | Figure | Value | Source |
|---|---|---|---|
| dwira | frontage and depth | 6.5–10.5 m frontage, 7.0 m minimum depth | *est.* |
|  | court and ranges | Small open court, with two to four rooms around it. The template places two ranges. Court 2.4–4.0 m, range 2.0–3.0 m. | The Fez survey review records two to four rooms off the court [264]. Chosen range count and dimensions *est.* |
|  | storeys and heights | Ground and one upper floor. Ground 2.8–3.5 m and upper floor 2.5–3.0 m. | One upper floor and a terrace in the surveyed small houses [264]. Both heights *est.* |
|  | walls and roof | Rammed earth or brick, with a terrace. Parapet 0.6–1.1 m. | Rammed earth documented in a small earlier Fez courtyard house [265]. Brick and rubble in the later tradition [266]. Terrace [264]. Material mix, roof finish, parapet and stair-head chance *est.* |
|  | entry and openings | Bent entry and a blank street base with occasional small upper openings | Bent vestibule in the small excavated house at al-Qarawiyyin [265]. Low rectangular doors in the Fez tradition [266]. Door, bay and window dimensions and upper opening share *est.* |
| dar-fassi | frontage and depth | 11.0–15.0 m frontage, 11.0 m minimum depth and 2.4–3.3 m ranges | The surveyed Fez court walls commonly run 6.0–10.0 m [267]. A standing house lists a ground room 2.81 m deep [268]. The outside envelope and range limits *est.* |
|  | court and gallery | Court 6.0–8.0 m. Four ranges and a timber gallery on two sides, 1.3–2.0 m deep. | *est.*: after [267], [266], not reopened |
|  | storeys and heights | Two or three storeys. Ground 3.7–4.7 m and upper floors 2.8–3.5 m. | Sibley describes usually three storeys, with intermediate levels and full court height of 9.0–18.0 m, averaging 11.5 m [267]. A standing example lists a clear second-floor room height of 3.05 m [268]. Height split and storey weights *est.* |
|  | walls and roof | Brick and rubble, with plaster on finished faces and a stair-served terrace. Parapet 0.9–1.7 m. | *est.*: after [266], [267], not reopened |
|  | entry and openings | Bent entry, small upper street openings. A masriya can have its own door and stair. | Bent vestibule [265], low rectangular street doors [266]. O'Meara records an independently accessed upper lodging with street windows that could be let [269]. Door, bay and ordinary upper window settings *est.* |
| dar-notable | frontage and depth | 13.0–20.0 m frontage, 14.0 m minimum depth and 2.8–4.5 m ranges | Dar Adiyel is reported as unusually spacious [270]. A standing house with an 8.60 × 7.85 m court lists ground and upper room depths of 2.81 m and up to 4.50 m [268]. Dar Adiyel's outer dimensions and template limits *est.* |
|  | court and arcades | Court sides 7.8–10.0 m, four ranges, arcaded galleries on the court. Gallery depth 1.8–2.6 m. | Standing court dimensions [268], surveyed 6.0–10.0 m walls and upper galleries [267], horseshoe openings at Dar Adiyel [270], [266]. Rich-house limits, gallery count and depth *est.* |
|  | storeys and heights | Three storeys. Ground 4.5–5.8 m and upper floors 3.0–3.8 m. Rooms and galleries can sit at different levels. | Fez court height range and intermediate levels [267]. The modern listing gives 5.80 m clear in one ground-floor room, 3.05 m clear in a second-floor room and documents intermediate rooms [268]. Floor-to-floor split *est.* |
|  | walls and roof | Brick and rubble under plaster, with a terrace. Parapet 0.9–1.7 m. | *est.*: after [270], [266], [267], not reopened |
|  | entry and openings | Quiet street facade and low door. Large doors and arcades face the court. | Low rectangular street doors and large interior doors [266]. Facing principal rooms [267]. Door size, bay, upper street windows and their frequency *est.* |
| hanut | frontage and depth | One cell 1.5 m wide, 2.0–3.0 m deep; lots of 4.5–6.6 m hold three or four. | The slipper-market survey gives about 1.5 × 2.0 m per unit [271]. The usual Arab shop is 1.5 m wide and 3 m deep [272]. Lot widths *est.* |
|  | height and levels | About 2.5 m clear, floor about 0.8 m above the market surface. One shop level in the data. | *est.*: after [271], not reopened |
|  | shutters | Lower wooden leaf folds down. Upper leaf forms an awning. | [271] |
|  | walls and roof | Brick with a flat roof in the single-bay drawing. Parapet 0.3–0.6 m. | *est.* |
|  | place | Rows of narrow shops in the market lanes around the qaysariyya | Historic shop category [269]. Surveyed shops in the slipper market [271] and independent description of rows of attached market stalls [273]. |
| dwira | lots and wealth | Any wealth | *est.* |
| all | selection settings | Lot and wealth preferences, occupational assignments and shares by zone | *est.* |

## Japanese city of today (`japanese-contemporary`)

Reference: Tokyo, 1950 to today: Kyojima, Setagaya, Kanda; the country of Saitama.

| Type | Figure | Value | Source |
|---|---|---|---|
| pencil-biru | front | 4–14 m | Outlines 4.0, 6.9, 14.3 m [274] |
|  | depth | 8.2–19.8 m | Outlines, four to nine storeys: from 8.2 m, the quarter at four, to 19.8 m, the half at eight [274] |
|  | storeys | 5, 7 or 9 | 2, 6, 10; most often 9 (46 buildings), 5 (43) and 8 (25) [274]; shares *est.* |
|  | storey | about 3.1–3.5 m | Heights 6.3, 12.9, 28.3 m for 2, 6 and 10 storeys [274]: 2.1 to 3.2 m, the map rounds; upper limit *est.* |
|  | stair outside, signs up the front, shop below |  | *est.* |
| sangai-date | front | 4.1–8.3 m | Outlines, three storeys: 4.1, 6.5, 10.9 m [275]; 3.8, 5.6, 8.8 m [276]; upper limit at three quarters |
|  | depth | 6.7–10.9 m | Outlines, three storeys: 6.7, 9.1, 14.3 m [276]; half 10.9 m [275] |
|  | storeys | 3 | [276]: 533 buildings out of 1,849 |
|  | place | the smallest lots | Kasukabe, near Tokyo, 1996: of the houses rebuilt by their owners, all had a third storey on less than 60 m², 47 % on 60 to 80 m², 35 % on 80 to 100 m² [277] |
|  | height | 8–9 m | 7.7 to 9.3 m, half and three quarters [276] |
|  | car under the house, 0.3–0.5 m to the neighbour |  | *est.* |
| nikai-date | body | 5–10.9 x 8.1–13.8 m | Outlines, two storeys: 5.0, 7.3, 10.9 x 8.1, 11.2, 17.1 m [275]; depth to three quarters |
|  | storeys | 2 | [275]: 930 buildings out of 1,255 |
|  | height | 6.4–8.1 m | [275] |
|  | hip roof with tile or slate 22–28°, block wall, balcony for washing |  | *est.* |
| mokuchin-apato | storeys | 2, rooms in a row on an outside gallery with an iron stair | *est.* |
|  | body | 5–17 x 7.3–12.7 m | Outlines, two storeys, quarter to nine tenths of the long side: 7.3, 8.4, 12.7 m [276]; length *est.* |
| nagaya-shoten | width of one shop | 3.6 m | Two ken; the poor row house of Edo had 2.7 x 3.6 m [278]; outlines, two storeys: 3.5, 5.2, 8.0 m [276] |
|  | depth | 6.4–9.9 m | Outlines, two storeys: 6.4, 8.4 and 9.9 m, tenth, half and three quarters [276] |
|  | tile roof 22–27°, shutters |  | *est.* |
| manshon | front | 10–32 m | Outlines, nine and ten storeys: 6.2, 10.6, 19.4 m [274]; on wider lots *est.* |
|  | depth | 12–20 m | Outlines, nine storeys, half 15.9 m [274]; limits *est.* |
|  | storeys | 7, 10 or 14 | 10 and 12 [274]; 14 *est.* |
|  | balconies along the whole front with partitions, tiled walls |  | *est.* |
| noka | body | 13.2–20.3 x 9–13.4 m | Outlines, half and nine tenths: 9.0 and 13.4 x 13.2 and 20.3 m [279] |
|  | gablet roof, store house, barn, hedge |  | *est.* |

## Southeast Asian city (`southeast-asian-tropical`)

Reference: Ho Chi Minh City and Hanoi, 1980 to today; Bangkok, 1955 to today.

| Type | Figure | Value | Source |
|---|---|---|---|
| nha-pho | front | 3.6–7.7 m | Outlines 3.6, 6.7, 12.6 m [280]; 3.5, 5.6, 9.7 m [281]; lots of at least 4.5 m and 45 m² [282]; older houses about 3 m, new ones 5 to 6 m [283] |
|  | depth | 9.1–18.5 m | Outlines, long side, half and three quarters 14.6 and 18.5 m [280]; 10 to 30 m [283]; lower limit *est.* |
|  | light | a well when the house is deeper than 18 m | [282] |
|  | storeys | 3 to 6 | At most six; four in lanes under 6 m [282]; 3 to 7 [283]; shares *est.* |
|  | height | at most 16, 20 or 24 m | For four, five and six storeys [282] |
|  | ground floor | 3.9–4.4 m | At least 3.6 m clear [282]; floor added *est.* |
|  | balcony | 0.9–1.4 m | 1.2 m at most where the pavement is narrow, its underside at 3.5 m or more, none in lanes under 4 m [282]; limits *est.* |
|  | roof | a room for the stair on the terrace | [282] counts it apart, as "+ 1 tum" |
| nha-hem | body | 3.5–7 x 6.9–11.4 m | Outlines 3.5 and 5.6, tenth and half, x 6.9 and 11.4 m [281]; upper limit of the front *est.* |
|  | 1 or 2 storeys, sheet metal roof |  | *est.* |
| tuek-thaeo | width of one house | 4 m | Outlines, four storeys, the narrowest quarter 3.9 m, five storeys 4.0 m [284] |
|  | depth | 9.5–18.1 m | Outlines, three storeys from 9.5 m, four storeys to 18.1 m at three quarters [284] |
|  | storeys | 3 or 4, or 2, or 5 | 111, 104, 95 and 68 buildings [284] |
|  | form | a row of equal houses under one flat roof | *est.* |
|  | grilles and glass over the whole front, signs |  | *est.* |
| thaohao | width of one house | 4.5 m | Outlines, tenth and quarter: 4.2 and 4.7 m [285] |
|  | depth | 7.8–11.6 m | Outlines, tenth and quarter of the long side [285] |
|  | 2 or 3 storeys, tile roof 28–35°, a car behind a gate in front |  | *est.* |
| ban-dieo | body | 7.8–13 x 10–15 m | Outlines, half and nine tenths: 7.8 and 14.8 x 12.5 and 19.6 m [285]; only 26 buildings; limits *est.* |
|  | hip roof 30–38°, eaves 1 m, garden wall |  | *est.* |
| khrueng-tuek | lower floor of brick or concrete, upper floor of boards, jars for rain water, body 5.5–9 x 7–12 m |  | *est.* |

## South Asian metropolis (`south-asian-metropolis`)

Reference: Delhi, 1947 to today; Mumbai, 1900 to today.

| Type | Figure | Value | Source |
|---|---|---|---|
| bar-chawl | storeys | 4, or 3, or 5 | Ground floor and two or three [286]; ground and three in the BDD chawls [287]; 5 *est.* |
|  | form | rooms on a line, galleries in front and often behind, stair at one end, toilets at the other | [286] |
|  | room | 3.05 x 4.9 m | 160 sq ft, 14.9 m² [287]; its sides *est.* |
|  | homes | 24–80 | Eighty in a BDD chawl: ten on each side of a corridor of 3 m, on four floors [287] |
|  | height | 12 m for four floors | [288]: 3 m a storey |
|  | depth | 8.3–14.5 m | Outlines, three storeys, tenth and half: 8.3 and 9.8 m; five storeys to 14.5 m [289] |
|  | length | 12–64 m | Outlines, three storeys: 19.1, 22.7, 64.3 m [289]; short pieces *est.* |
|  | tile roof 24–30°, gallery of 1.2–1.8 m with an iron rail |  | *est.* |
| builder-floor | front | 4.8–17 m | Outlines, four storeys: 4.8, 9.6, 13.9 m [290]; upper limit *est.* |
|  | depth | 12–20 m | Outlines, four storeys: 15.8, 18.8 and 20.0 m, tenth, half and three quarters [290]; lower limit *est.* |
|  | storeys | 4, or 3, over parked cars | 3, 4, 5 [290]; the open ground floor, one home to a floor *est.* |
|  | height | about 14 m | One building [290] |
| punjabi-makan | front | 4.6–10.7 m | Outlines 4.6, 8.8 and 10.7 m, tenth, half and three quarters [290] |
|  | depth | 9.5–16.3 m | Outlines 14.8 and 16.3 m, tenth and quarter [290]; 10.5 and 12.1 m [291]; lower limit *est.* |
|  | 2 storeys and a room on the roof, balcony, painted render |  | *est.* |
| colony-makan | body | 4.4–13 x 8.3–15.7 m | Outlines 4.4, 8.5, 13.0 (three quarters) x 8.3, 13.0, 15.7 (three quarters) m [292]; only 17 buildings |
|  | 1 to 4 storeys, bare brick, floors standing 0.6 m over the lane |  | *est.* |
| kholi | body | 2.9–6.3 x 4.3–9.5 m | Outlines, tenth to three quarters [293] |
|  | form | "sitting" chawl: one storey, in rows, with a front and a back | [286] |
|  | a second room on top, reached by a ladder outside; sheets of metal |  | *est.* |
| kothi | body | 8.5–16.4 x 12.1–18.7 m | Outlines, quarter to nine tenths and quarter to three quarters [291] |
|  | 2 storeys, deep balconies, servants' rooms, garden wall |  | *est.* |
| gaon-makan | brick house round a court, great door, flat roof |  | *est.* |

## Self-built city (`informal-urban-expansion`)

Reference: Lima, Villa El Salvador from 1971; Lagos, Ajegunle and Mushin from 1950.

| Type | Figure | Value | Source |
|---|---|---|---|
| casa-barriada | lot | 7 x 20 m | [294]: blocks of 24 lots of 140 m² |
|  | front | 5.8–10.4 m | Outlines 5.9, 7.4, 9.9 m [295]; 5.8, 8.2 and 10.4 (three quarters) m [296] |
|  | depth | 9.4–17.6 m | Houses of 10.2 x 6.6, 10.5 x 6.1 and 16 x 7 m [297]; outlines 9.4, 17.6, 20.2 m [295] |
|  | storeys | 1 or 2, or 3 | Four houses of one floor, one of two; at most three [297]; shares *est.* |
|  | storey | 2.6–2.9 m | 2.7 and 2.75 m, one of 2.3 m [297] |
|  | wall | concrete frame with brick; render on the street side only, when there is money | [297], [298] |
|  | roof | flat, with the steel of the next floor standing out | [297] |
|  | front | often 2 m back, for a garden to come | [297] |
| choza-de-estera | body | 3.5–6 x 6–7.5 m | 3.5 x 7 m, 2.2 m high [297]; upper limits *est.* |
|  | wall, roof | wood or woven mats, no frame; sheet metal | [297] |
| casa-volada | body | 5.8–13.4 x 12–20.8 m | Outlines 5.8, 8.2, 13.4 x 8.4, 18.8 and 20.8 (three quarters) m [296] |
|  | storeys | 4, or 3, or 5 | 1, 3, 4 on eight buildings [296]; 5 *est.* |
|  | upper floors 0.6 m over the pavement, tiles and mirror glass, shops below |  | *est.* |
| face-me-i-face-you | plan | rooms on two sides of a corridor that leads to the street door, kitchen and toilets shared behind | [299] |
|  | storeys | 1, or 2, or 3 | One to three [300]; shares *est.* |
|  | front | 8–18 m | Outlines, half and nine tenths: 9.5 and 14.0 m [301]; 9.1 and 13.3 m [302]; limits *est.* |
|  | depth | 12.7–24 m | Outlines, quarter to three quarters [301]; 12.1 and 22.5 m [302] |
|  | hip roof of sheet metal 18–25°, low porch |  | *est.* |
| lagos-storey-building | 2 to 4 storeys, two flats to a floor, balconies, body 9–18 x 12–18 m |  | *est.* |

## Hillside city (`latin-american-hillside`)

Reference: Rio de Janeiro, Rocinha and Santa Marta, with Copacabana below; Medellín, Comuna 13 and Santo Domingo. 1950 to today.

| Type | Figure | Value | Source |
|---|---|---|---|
| casa-favela | front | 3.9–9.6 m | Outlines 4.4, 6.5, 9.6 m [303]; 4.0, 5.9, 8.8 m [304] |
|  | depth | 5.3–11.7 m | Outlines 6.3, 9.3 and 11.7 m, tenth, half and three quarters [303]; 6.1, 8.6 m [304]; lower limit *est.* |
|  | roof slab | 5 x 5 m in the poor parts, 7 x 10 m in the settled ones | [305] |
|  | storeys | 3 or 2, or 1, or 4 | 3 the commonest, 31 %; 2.1 on average over 10,638 buildings [305]; other shares *est.* |
|  | height | 3.5, 6.7, 10.3 m | [304]: one, two and three storeys of about 2.8 m with a parapet, division *est.* |
|  | form | concrete frame, brick infill, a slab to live on and build on | [305]; the same in Paraisópolis [306] |
| barraco | one storey, boards, zinc roof |  | [305]; body about 5 x 5 m and height 2.3–2.5 m *est.* |
| casa-comuna | front | 3.9–9.7 m | Outlines 3.9, 5.9, 9.0 m [307]; 5.6, 8.2 and 9.7 (three quarters) m [308] |
|  | depth | 5.8–12.2 m | Outlines 6.6, 9.5 and 12.2 m, tenth, half and three quarters [307]; lower limit *est.* |
|  | 1 to 3 storeys, sheets of fibre cement 7–12°, paint, balcony |  | *est.* |
| predio-de-quitinetes | storeys | 4 to 7 | 179 houses of six to eleven storeys, 1.6 % [305]; shares *est.* |
|  | body | 4.4–12 x 6.3–15.3 m | Outlines 4.4, 9.6 x 6.3, 15.3 m, tenth and nine tenths [303]; upper limit of the front *est.* |
| edificio-zona-sul | front | 10.5–20 m | Outlines 9.5, 13.1, 20.0 m [309] |
|  | depth | 17.3–25.5 m | Outlines 17.3, 25.5 m, tenth and half [309] |
|  | storeys | 10, 12 or 14 | 10, 12, 16 [309]; shares *est.* |
| casa-de-corredor | country house with a porch along the front, tile roof 20–28°, body 7–12 x 6–9 m |  | *est.* |

## West African metropolis (`sub-saharan-african-metropolis`)

Reference: Dakar, Médina and Parcelles Assainies from 1972; Accra, Jamestown, Nima, Osu and East Legon.

| Type | Figure | Value | Source |
|---|---|---|---|
| maison-parcelle | lot | 150 m² | Nine in ten [310]; 10 x 15 m from the outlines [311] |
|  | front | 6.7–15 m | Outlines 6.7, 9.5, 12.3 m [311]; upper limit *est.* |
|  | depth | 10.5–16.2 m | Outlines 11.3, 15.1 and 16.2 m, tenth, half and three quarters [311] |
|  | open ground | 49 m² of 150, later 12 of 122 | Two surveyed houses [312] |
|  | storeys | 1 to 4 | Small houses of one floor raised to three and four, rooms let [312]; shares *est.* |
|  | balcony on each floor, door in the middle, tiles |  | *est.* |
| concession-medina | lot | 300–400 m² | [313]; a large Lébou one had 1,007 m², 29 % built [312] |
|  | form | buildings round a yard, kitchen and outhouses behind a wall | [312] |
|  | front | 12–34 m | Outlines, short side, three quarters and nine tenths: 12.5 and 15.1 m [314]; upper limit *est.* |
|  | boards or blocks, roof of sheets or tiles, shops on the street |  | *est.* |
| immeuble-dakar | body | 10–34 x 12.5–19.8 m | Outlines, three quarters of each side: 12.5 and 19.8 m [314]; limits of the front *est.* |
|  | storeys | 5, or 4, or 7 | 1, 4, 5 on eight buildings [314]; 7 *est.* |
| accra-compound-house | storeys | 1 | 1,205 of 1,316 buildings [315]; 8 % of the houses have rooms higher up [316] |
|  | form | three or four low buildings round a yard, 10 to 15 rooms | [317]; from 3 to 40 homes [316] |
|  | area built | about 100 m² | [317] |
|  | front | 11.5–34 m | Outlines, three quarters and nine tenths of the short side: 14.4 and 20.3 m [315]; limits *est.* |
|  | roof | sheet metal, going out over the yard as a verandah | [317]; 15–22° *est.* |
|  | rooms 3.5–4.3 m deep, some rooms let as shops on the street |  | Shops [316]; depth *est.* |
| storey-compound | form | two storeys round the yard, a front after the European taste, shops | [317] |
|  | front | 14–30 m | Outlines, two storeys: 7.8, 11.8, 17.6 m [318]; limits *est.* |
|  | storeys | 2, or 3 | 95 and 11 buildings [318] |
|  | gallery of wood round the yard, hip roof 18–26° |  | *est.* |
| maison-a-balcon | form | two storeys, trade below and the home above, a balcony along the street, roof terrace of lime mortar | House types of the inventory of Saint-Louis [624], [625]; fronts, heights and washes *est.* |
| maison-basse | form | one low storey under tiles | Counted as rare in Saint-Louis [624], [625]; all figures *est.* |
| rooming-house | form | one or two storeys of plastered walls, rooms on both sides of a corridor, balconies on the street | Lagos, "face-me-I-face-you", after the houses of the returned Brazilians [626]; 8.7–14.5 by 14–20 m from two rooms of about 3.6 m and the corridor *est.* |
| villa-east-legon | body | 10.8–17.7 x 14.8–20.2 m | Outlines, quarter to three quarters, and tenth to half [319] |
|  | storeys | 2, or 1 | 2 and 3 on three buildings [319]; shares *est.* |
|  | hip roof 24–32°, rooms for servants at the back, wall |  | *est.* |

## American grid city (`american-grid`)

Reference: New York (Park Slope, Lower East Side) and Chicago (North Lawndale, Pilsen), about 1860 to 1915.

| Type | Figure | Value | Source |
|---|---|---|---|
| brownstone | frontage | 5–9 m | Outlines of Park Slope: 5.2, 6.1, 8.3 m [320]; upper limit *est.* |
|  | depth | 13–17 m, and a rear wing of 3–6 m | Outlines 13.8, 19.0, 25.1 m, wings included [320]; where the house ends and the wing begins *est.* |
|  | storeys and heights | 3 or 4 above the basement; ground floor 3.4–3.9 m, others 3–3.3 m | Whole height 11.7, 13.4, 15.1 m [320]; its division *est.* |
|  | stoop 1.2–1.8 m, stone 3 to brick 2, openings, homes 1–4 |  | *est.* |
| old-law-tenement | frontage | 5.5–12 m | Most houses 20–25 ft (6.1–7.6 m), 22 and 23 ft the commonest [321]; outlines of the Lower East Side 6.5, 7.7, 11.9 m [322] |
|  | depth | 18.3–24 m | 60–80 ft (18–24 m) on a lot of 100 ft [321]; outlines 18.3, 23.8, 27.3 m [322] |
|  | storeys | 5, or 4 or 6 | Five on average [321]; 5 and a raised basement, 97 Orchard Street [323]; five or six [324]; shares *est.* |
|  | heights | ground floor 3.4–3.8 m, others 3–3.2 m | Nominal 12 ft (3.66 m) a storey [321]; median height of the outlines 17.6 m [322], which for five storeys leaves about 3.2 m and a cornice |
|  | homes | 10–24 | Four on a landing [323], [324]; shops below *est.* |
|  | rooms | front room 3.4 x 3.8 m, bedroom 2.6 m square, flat 30 m² | [323] |
|  | wall | red brick | [323] |
|  | openings, shops 0.8 |  | *est.* |
| two-flat | frontage | 5.5–9.2 m | Outlines of North Lawndale 6.2, 7.2, 8.0 m [325]; standard lot 25 x 125 ft, 7.6 x 38 m [326]; upper limit *est.* |
|  | depth | 15–20 m | Outlines 15, 20, 26.2 m [325] |
|  | storeys | 2, or 3 | 2, 2, 3 [325]; shares *est.* |
|  | sides | 0.3–0.5 m to the lot line | 2–3 ft between two houses [326] |
|  | front | wide steps to a porch on one side, a bow of windows on the other, basement half sunk | [326] |
|  | heights, stoop 1–1.5 m, brick 3 to stone 2 |  | *est.* |
| workers-cottage | frontage | 5.5–9.2 m | Outlines of Pilsen 5.8, 6.5, 7.9 m [327]; upper limit *est.* |
|  | depth | 8.9–17.5 m | Outlines 8.9, 17.5, 30.1 m, sheds and wings included [327] |
|  | storeys | 1, or 2 | 1, 2, 4 for the whole quarter [327]; that the cottage is the low one *est.* |
|  | wood 3 to brick 2, gable to the street, pitch 35–45°, heights |  | *est.* |
| frame-house | body 7–10 x 9–13 m, 1 or 2 storeys, porch 1.8–2.4 m, setback 5–9 m, heights, pitch |  | *est.* |

## Art Deco metropolis (`art-deco-metropolis`)

Reference: New York, 1916 to 1940: Grand Concourse in the Bronx, Manhattan avenues. The older rows stood on: `brownstone`, `old-law-tenement` and `two-flat` come from the American grid. Miami Beach is not documented here.

| Type | Figure | Value | Source |
|---|---|---|---|
| apartment-house-1920s | frontage | 12–62 m | From 40 ft (12 m) to a whole block [328]; outlines, long side 30.7, 43.5, 62.2 m [329] |
|  | depth | 22–27 m | Outlines, short side 18, 27.5, 37.5 m [329]; rear yard taken off, *est.* |
|  | storeys | 6, or 5 | Five and six [328]; shares *est.* |
|  | heights | ground floor 3.1–3.5 m, others 2.9–3.1 m | Whole height 14.1, 20.1, 23.4 m [329]; division *est.* |
|  | form | light courts open to the street, door at the bottom of the court; brick | [328] |
|  | windows in pairs, homes 20–70, shops 0.4 |  | *est.* |
| apartment-house-1930s | form | six storeys, wide metal casements, some at the corners | Grand Concourse [627]; fronts and depth as above; the corner windows are not drawn |
| setback-tower | first setback | above the 12th storey | Height up to twice the width of the street in the "two times" districts [330]: 36.6 m on a street of 60 ft (18.3 m), 12 storeys of 3.1 m |
|  | steps | 3 m back at each | For each foot back, 4 ft more height, 3 ft in the "one and a half times" districts [330]: three storeys cost 2.3–3.1 m |
|  | storeys 12, 15 or 19, frontage 14–62 m, depth 20–26 m, heights, openings, homes |  | *est.* |

## Industrial Victorian city (`industrial-victorian`)

Reference: Manchester and Leeds, 1800 to 1900.

| Type | Figure | Value | Source |
|---|---|---|---|
| bylaw-terrace | frontage | 4–7 m | 16 ft (4.9 m) [331]; outlines of Moss Side 4.3, 6.2, 8.4 m [332]; upper limit *est.* |
|  | lot | about 4.9 x 16–17 m | 34 houses to the acre with streets of 42 ft and a back passage of 9 ft [331]: reckoned from these |
|  | depth | 6.5–8.5 m | Main house 6 m deep in a standard terrace of 1990 [333]; two rooms of 13 ft in the older two-up two-down [334]; upper limit *est.* |
|  | rear wing | 2–4.5 m long | 4 x 2 m [333]; upper limit and chance *est.* |
|  | 2 storeys, seldom 3; heights, pitch 30–36°, slate, openings |  | *est.* |
| bay-window-terrace | frontage 4.5–8 m, depth 8.5–11 m, 2 or 3 storeys, heights, front garden 1–3 m |  | *est.* |
| back-to-back | width of one dwelling | 3.6 m | Fronts of 3.55 m on average, five in 17.84 m [335]; 3.6 m in the next street [335] |
|  | depth | 4.6–5.2 m | About 5 m, 19 m² of floor [335] |
|  | storeys | 2 or 3, over a cellar | [335]; shares *est.* |
|  | wall | red brick; the walls between houses one brick wide | [335] |
|  | heights, pitch, openings |  | *est.* |

## Garden city (`garden-city`)

Reference: Letchworth and Welwyn, with Bournville as forerunner, 1895 to 1930.

| Type | Figure | Value | Source |
|---|---|---|---|
| garden-cottage-pair | width of one house | 6.1–8.3 m | 15–25 ft, on average 20 ft 6 in (6.25 m) [331]; 22 ft 6 in (6.86 m) in the Tudor Walters report [336]; outlines of Letchworth 5.7, 6.6, 10.2 m [337] |
|  | depth | 7.5–9 m | Outlines of Letchworth, long side 7.9, 9.0, 14.6 m [337] |
|  | lot | 300–400 m² | 10–12 houses to the acre [331]: 340–400 m² with its share of the road |
|  | ground floor | 2.7–2.85 m | Clear height 8 ft 3 in (2.51 m) advised, 8 ft 9 in built in one pair [338]; floor added |
|  | upper floor | 2.6–2.75 m | Clear height 8 ft (2.44 m) [338]; floor added |
|  | roof | long slopes over low eaves | Walls 5 ft 6 in high under the roof upstairs [338]; pitch 42–50° *est.* |
|  | floor area | 79 m², 98 m² with a parlour | [336] |
|  | walls, covers, washes, openings, setback, gap |  | *est.* |
| garden-cottage-row | width of one house | 6.25 m | [331] |
|  | rooms | living room 3.8 x 4.0 m, kitchen 2.4 x 3.8 m | [338] |
|  | depth | 7.5–8.5 m | [337]; for rows *est.* |
| garden-villa | body | 9.5–15 x 8–11 m | Outlines of Welwyn: short side 6.7, 9.9, 12.6 m, long side 9.0, 12.7, 18.3 m [339]; that the large ones are villas *est.* |
|  | setback, sides, garage |  | *est.* |

## Haussmannian boulevard city (`haussmannian`)

Reference: Paris, 1853 to 1914; its suburbs to 1939.

| Type | Figure | Value | Source |
|---|---|---|---|
| immeuble-de-rapport | frontage | 9.9–26 m | Outlines of the 9th district, short side 9.9, 15.5, 25.1 m; of the 17th 8.7, 13.4, 21.9 m [340] |
|  | storeys | 6, or 5, under the mansard | 4, 6, 7 in the 9th, 4, 7, 8 in the 17th, attic storeys counted by some [340]; shares *est.* |
|  | heights | ground floor 3.8–4.3 m, others 3–3.2 m | Front of at most 20 m on streets of 20 m or more, no storey under 2.60 m clear, 1859 [341]; the division *est.*: six storeys make 20 m |
|  | roof | mansard | Within a line at 45° from the cornice, 1859, within an arc from 1884 [341]; slopes, height and dormers *est.* |
|  | depth 11–14 m, rear wing, balconies on the 2nd and 5th floors, bay, openings, homes |  | *est.* |
| immeuble-a-oriels | form | the same house with a glazed oriel | Oriels allowed from 1882, in iron and wood, then in brick and stone from 1893 [618]; share of the front and depth *est.* |
| immeuble-restauration | storeys | shop, entresol and three square storeys, seven regular bays | House of 1834, rue d'Alger [619]; five or six floors, 2.3 m bays, heights and covers *est.* |
| maison-de-faubourg | storeys | one floor over the ground floor, a gabled dormer in a tiled roof | Corner house of the 18th century, rue Saint-Sébastien, called typical of the old faubourg [619]; two or three floors more, fronts and heights *est.* |
| maison-a-loyer | frontage | 8.7–20 m | Lower tenth of the outlines [340]; upper limit *est.* |
|  | storeys and heights | 4 to 6; ground floor 3.2–3.6 m, others 2.7–2.9 m | Fronts of 11.70 m on streets under 7.80 m, 14.62 m up to 9.75 m, 17.55 m above, 1783–84 [341]; the division *est.*: four, five and six storeys make 11.7, 14.6 and 17.4 m |
|  | depth, wings, plaster, zinc and tile, washes |  | *est.* |
| pavillon | storeys | a raised ground floor, at most one more, and an attic | [342] |
|  | wall, cover | rough millstone or brick left bare; machine-made interlocking tiles | [342] |
|  | place on the lot | behind a front garden, a little off one or both sides | [342]; distances *est.* |
|  | body 6.5–9 x 7.5–9.5 m, heights, pitch |  | *est.* |
| villa-vesinet | body | 8.1–12.6 x 12.2–18.5 m | Outlines of Le Vésinet, middle half: short side 8.1, 9.7, 12.6 m, long side 12.2, 15.0, 18.5 m [343] |
|  | storeys | 2, or 3 | 2, 3, 5 on 56 buildings, flats included [343]; shares *est.* |
|  | slate, steep hip, millstone, brick or render, heights, garden |  | *est.* |

## Belle Époque capital (`belle-epoque`)

Reference: Vienna and Budapest, 1859 to 1914.

| Type | Figure | Value | Source |
|---|---|---|---|
| zinshaus | frontage | 10–27 m | Outlines of Josefstadt, Vienna: short side 12.2, 18.8, 24.5 m [344]; limits *est.* |
|  | storeys | 5, or 4 | 4, 5, 6 [344]; later rules allow a ground floor and four more [345]; shares *est.* |
|  | heights | ground floor 4–4.6 m, others 3.5–3.9 m | Clear heights of 3.40–4.60 m on the main floors, up to 5 m on the ground floor, least 3.20 m at the top [346]; the average taken *est.* |
|  | whole height | 18–20 m to the eaves | At most 24.65 m in 1859 [345], 25 m in 1883 with the top floor at most 20 m above the street [347] |
|  | depth, wings, tiles, pitch, washes, homes |  | *est.* |
| arbeiterzinshaus | heights | 3.45–3.7 m | 3.20 m clear in all storeys [346]; floor added |
|  | storeys | 3 or 4, seldom 2 | At most four outside the city limits until 1890 [346]; shares *est.* |
|  | form | small flats in a line along a passage on the court side, kitchens lit from the passage | [346] |
|  | frontage, depth, wings, washes, homes 16–40 |  | *est.* |
| berhaz | frontage | 14–30 m | Outlines of Budapest VII: short side 10.7, 17.5, 26.7 m [348]; limits *est.* |
|  | depth of the lot | from 22 m | Long side 17.8, 32, 51.4 m [348] |
|  | storeys | 4, or 3 or 5 | 3, 4, 6 [348]; shares *est.* |
|  | court 5–10 m, galleries on iron brackets, ranges 6–9 m, heights |  | *est.* |
| villa-hietzing | body | 12.6–17.4 x 16.3–24.6 m | Outlines of Hietzing, Vienna, middle half: short side 12.6, 14.8, 17.4 m, long side 16.3, 19.3, 24.6 m [349] |
|  | storeys | 2, or 1 or 3 | 1, 2, 3 on 38 buildings [349]; shares *est.* |
|  | wall | brick 2 to render 3 | Red brick fronts are common in the Cottage quarter of Vienna [350]; shares *est.* |
|  | tiled hip, heights, garden |  | *est.* |
| small-detached-house | body | 6.9–10.4 x 9.5–12 m | Outlines of Wawer, Warsaw: short side 5.8, 9.0, 11.9 m, middle half 6.9–10.4 m; long side 9.6, 12.1, 16.9 m [351] |
|  | storeys | 1 or 2 | 1, 2, 3 on 196 buildings [351]; shares *est.* |
|  | roof, walls, heights; that Vienna, Barcelona and Copenhagen had the like |  | *est.* |

## Mediterranean modern city (`mediterranean-modern`)

Reference: Barcelona, the Eixample, 1860 to 1930. Nothing was found for Naples: the culture has Barcelona's houses only.

| Type | Figure | Value | Source |
|---|---|---|---|
| casa-de-renta | frontage | 8.2–21.5 m | Outlines of the Eixample, short side 8.2, 13.6, 21.2 m [352] |
|  | whole height | 19–22 m | At most 20 m, and 22 m where the street is 20 m wide, ordinance of 1891 [353] |
|  | ground floor | 4.3–5 m | 4 m clear at least [353]; floor added, upper limit *est.* |
|  | other storeys | 3.05–3.3 m | 2.80 m clear in houses of 20 m, 3 m in lower ones [353]; floor added |
|  | storeys | 6, or 5 | Reckoned from these heights; today 5, 7, 10 with the storeys added since [352]; shares *est.* |
|  | depth | 16–21 m | Outlines, long side 21.3, 33.7, 49.1 m, with what fills the yard [352]; *est.* |
|  | flat roof, parapet, light shafts, balconies, washes, homes |  | *est.* |
| casa-de-pisos | whole height | 15.5–17.5 m | 90 palms (17.46 m) on streets up to 6.79 m wide, 100 palms (19.40 m) on wider ones, ordinance of 1856 [353]; that the poor house kept under it *est.* |
|  | frontage 6.5–17.5 m, depth 12–16 m, 4 or 5 storeys, balconies |  | *est.* |
| small-detached-house |  | as above | *est.* for this coast |
| villa-sarria | body | 8.8–12 x 14.8–22 m | Outlines of Sarrià, lower half of the short sides, 5.9, 8.8, 12.0 m, and lower part of the long ones, 14.8, 18.3, 22.0 m [354]; that these are the villas *est.*, since half the buildings there have five storeys or more |
|  | storeys | 2, or 3 | *est.* |
|  | flat tiled roof, washes, heights, garden |  | *est.* |

## European contemporary city (`european-contemporary`)

Reference: Copenhagen (Vesterbro, about 1870 to 1900) and Amsterdam (Rivierenbuurt, 1922 to 1934; IJburg, 2006 to 2017). The city of today is mostly made of its older blocks.

| Type | Figure | Value | Source |
|---|---|---|---|
| etagehus | frontage | 10–40 m | At least about 16 m [355]; outlines of Vesterbro 10.4, 14.7, 23.7 m on the short side, 14.1, 23.2, 39.9 m on the long one [356] |
|  | depth | 10–12 m | [355] |
|  | storeys | 5, seldom 4 or 6, and an attic over a cellar | [355]; 4, 5, 6 on 46 buildings [356]; shares *est.* |
|  | homes | two on a landing, a staircase every 10–20 m | [355] |
|  | roof | steep, or cut flat at the attic | [355]; pitch *est.* |
|  | heights, brick 3 to plaster 2, openings |  | *est.* |
| portiekwoning | frontage | 6.4–14.5 m | Outlines of 278 houses, short side 6.4, 8.6, 12.1 m [357]; upper limit *est.* |
|  | depth | 10.3–13.6 m | Long side 10.3, 12.1, 20.8 m, three quarters under 13.6 m [357] |
|  | whole height | 13–19 m | 12.8, 15.7, 19.4 m on 269 houses [357] |
|  | date | 1922–1934 | [357] |
|  | 4 storeys of 2.8–3 m and a tiled roof, wide windows |  | *est.*, made to agree with the whole height |
| stadswoning-row | width of one house | 5.7 m | Outlines of IJburg, short side 4.8, 5.7, 9.9 m [358] |
|  | depth | 10–11 m | Long side 10.0, 10.9, 18.0 m [358] |
|  | storeys | 3, or 2 or 4 | 2, 3, 4 on 56 houses [358]; shares *est.* |
|  | whole height | 9–13 m | 6.8, 10.8, 13.9 m on 244 houses [358] |
| villa-hellerup | body | 10.6–14.5 x 14–20.4 m | Outlines of Hellerup, Copenhagen, middle half: short side 10.6, 11.9, 14.5 m, long side 14.0, 16.2, 20.4 m [359] |
|  | storeys | 1 under a tall roof, or 2 | One and a half in the usual house of this school, 1915–1940 [360]; that the villas of Hellerup follow it, and the shares, *est.* |
|  | wall, roof | brick, tiled gable at 43–47° | Red or yellow brick, tiles, pitch of 45° [361]; the half hip at the ends of the ridge [360], [361] cannot be written |
|  | heights, garden |  | *est.* |
| infill-block | 4 to 6 storeys of 2.9–3.1 m, depth 11–14 m, glass 0.4, balconies 1.4–2 m |  | *est.* |

## Post-socialist European city (`post-socialist-european`)

Reference: Warsaw (Praga, Ursynów, Wawer) and Bucharest (Cotroceni), 1880 to 1989.

| Type | Figure | Value | Source |
|---|---|---|---|
| kamienica-czynszowa | depth of the front house | 12–13 m | Two rows of rooms [362] |
|  | wings | 6 m wide, one room deep, round a yard | [362]; written as 0.28–0.42 of the front; lengths *est.* |
|  | frontage | 11–43 m | Lots 20–43 m wide [363]; outlines of Praga, short side 8.7, 14.6, 31.6 m [364]; lower limit *est.* |
|  | storeys | 4, or 3 or 5 | 1, 4, 6 on 38 buildings [364]; shares *est.* |
|  | heights | ground floor 4–4.5 m, others 3.6–4.2 m | Flats of 4.10 m in front and 3.80 m in the wings of one large house [362]; lower limit *est.* |
|  | gate passage | 2.4 m wide | Just over 2 m in the 1860s, 2.5 m in the 1880s, 2.7 m in the 1890s, over 3 m after 1900 [362] |
|  | roof 20–30° in sheet metal, washes, balconies, homes |  | *est.* |
| blok-wielkoplytowy | storeys | 5 or 11 | The two heights of nearly every panel system [365]; 2, 5, 13 at Ursynów [366]; shares *est.* |
|  | storey height | 2.7–2.8 m | 2.70 m, 2.80 m from 1975 [365] |
|  | depth | 10–11.5 m | Two rows of rooms 4.80 m deep, between walls 5.40 m apart [365]; outlines, short side 10.1, 21.3, 36.9 m [366]; outer walls and the sum *est.* |
|  | homes | two or three on a landing | [365]; number of staircases *est.* |
|  | one staircase each 15 m, balconies, washes |  | *est.* |
| dom-kostka | body | 9–10.4 x 9.6–12.1 m | Outlines of Wawer, upper half of the short sides, lower half of the long ones [351]; that these are the cubes *est.* |
|  | storeys | 2 | [351]; *est.* for the cubes |
|  | roof | flat | Common in towns from the middle of the 1950s [365] |
|  | heights, windows, garage 0.5 |  | *est.* |
| villa-cotroceni | body | 10–13.5 x 12–18 m | Outlines of Cotroceni, Bucharest: short side 8.9, 11.8, 17.8 m, long side 12.3, 17.7, 26.5 m [367] |
|  | storeys | 2, or 1 or 3 | 1, 2, 3 on 30 buildings [367]; shares *est.* |
|  | render, hip in tile or sheet metal, heights, garden |  | *est.* |
| small-detached-house |  | measured here, see Vienna | [351] |

## Latin American grid city (`latin-american-grid`)

Reference: Buenos Aires, 1880 to 1940. Mexico City is not documented: the sources on the `vecindad` did not open, so it has no type.

| Type | Figure | Value | Source |
|---|---|---|---|
| casa-chorizo | frontage | 7.5–13 m | Lot of 10 varas, 8.66 m [368]; upper limit *est.* |
|  | length | 16–30 m, up to half a block, about 50 m | [368] |
|  | rooms | 4 x 4 m in a line beside an open yard | [368]; hence front range 4.4–5.2 m and wing 0.45–0.55 of the front |
|  | height | 4.3–5.3 m | Ceilings of 4–5 m [368]; roof added |
|  | 1 storey, flat roof, parapet, washes, one family or one to a room |  | *est.* |
| casa-chorizo-with-yard | the same house on a wider lot, its yard walled |  | *est.* |
| casa-de-altos | the same plan on two storeys, depth 8–10 m, heights 3.9–4.8 m |  | *est.* |
| edificio-de-renta | frontage | 8–21 m | Lot of 8.66 m, living room and one bedroom on the street [369]; outlines of Monserrat, short side 7.9, 13.6, 20.4 m [370] |
|  | depth | front block 12–16 m, rear part 8–20 m | Lots 30–60 m deep; on those of 60 m about 28 % stays open [369]; division *est.* |
|  | storeys 5, 7 or 9, heights, balconies, homes |  | *est.* |
| villa-belgrano | body | 8.7–14.4 x 16.2–26.6 m | Outlines of Belgrano R, Buenos Aires, middle half of 38 only: short side 8.7, 10.8, 14.4 m, long side 16.2, 20.5, 26.6 m [371] |
|  | storeys | 2 | 2, 2, 4 on 16 buildings [371] |
|  | steep tiled gable, brick or render, heights, garden |  | *est.* |

## North African contemporary city (`north-african-contemporary`)

Reference: Casablanca, 1917 to today. Nothing was looked for in Tunis.

| Type | Figure | Value | Source |
|---|---|---|---|
| immeuble-casablanca | frontage | 11–31 m | Outlines of the centre, short side 11.3, 19.4, 30.8 m [372] |
|  | depth | 13–17 m | Long side 16.8, 27.2, 48.4 m [372]; *est.* |
|  | storeys | 5, or 4 or 6 | 2, 5, 6 on 10 buildings only [372]; shares *est.* |
|  | heights, white render, balconies, homes |  | *est.* |
| habitat-adapte | length | up to 60 m | [373] |
|  | storeys | up to 5 | [373]; shares *est.* |
|  | rooms | spans of 2.96 and 3.66 m, rooms of 9–11 m² | [373] |
|  | form | each flat with its own walled patio on the front | [373]; written as `balcony`, 2–2.96 m deep, *est.* |
|  | depth 8.5–10 m, heights, homes |  | *est.* |
| maison-trame | lot | 8 x 8 m | [373], [374] |
|  | court | 3.85–5 m a side | 21 and 35 m² in two plans, one side of 3.85 m [373]; 5 x 5 m [374] |
|  | rooms | 2 or 3, each 9.9–17.6 m², in an L | [373], [374] |
|  | street wall | blind, one door | [373]; few small openings left to `blind-wall`, *est.* |
|  | 1 storey |  | [373] |
|  | height 2.8–3.1 m |  | Wall of 2.8 m round the court [375] |
| maison-trame-raised | footprint | 7.9–10.5 x 7.9–11.5 m | Outlines of Hay Mohammadi, short side 8.1, 9.1, 10.4 m, shortest long sides 10.4–11.1 m [376] |
|  | 2 to 4 storeys, court roofed over, heights, washes |  | *est.* |
| maison-a-cour-du-bled | rooms 3.2–4 m deep round a walled yard |  | *est.* |
| villa-anfa | body | 12.3–17.6 x 17.1–24.4 m | Outlines of Anfa, Casablanca, middle half: short side 12.3, 14.8, 17.6 m, long side 17.1, 20.4, 24.4 m [377] |
|  | storeys | 2 | 2 on all 22 buildings that carry it [377] |
|  | white render, flat roof, wide windows, heights, garden |  | *est.* |

## Middle Eastern contemporary city (`middle-eastern-contemporary`)

Reference: Amman, rules in force; Beirut, 1880 to today.

| Type | Figure | Value | Source |
|---|---|---|---|
| amman-apartment-house | setbacks | street 3–5 m, sides 2.5–5 m | Zones A to D: street 5, 4, 4, 3 m; sides 5, 4, 3, 2.5 m; rear 7, 6, 4, 3 m [378]; 4–7 m in the code of 1979 [379] |
|  | share built | 39–55 % | [378] |
|  | lot | front from 12 m | At least 25, 20, 18, 12 m and 1000, 750, 500, 300 m² [378] |
|  | body | 8.5–15 x 12–19 m | Outlines of Jabal Amman, short side 8.5, 12.3, 18 m, long side 12.7, 17.1, 29.8 m [380] |
|  | storeys | 4, or 2 or 3 | At most four [378]; 2, 3, 5 on 25 buildings [380]; shares *est.* |
|  | heights | ground floor 3.2–3.6 m, others 3.1–3.4 m | At most 16 m for four [378]; a building of 15 m taken as the case in a study [379]; the usual height within it *est.* |
|  | stone facing, balconies, garage, homes |  | *est.* |
| amman-house | storeys | 1 or 2, and a room on the roof | Two and a roof, 9 m at most [378]; shares *est.* |
|  | body | 8.5–12 x 10–14.5 m | The smaller half of the outlines [380] |
|  | heights, walls left bare by the poor |  | *est.* |
| beirut-central-hall | plan | rooms on both sides of a long hall that ends in a triple arch | [381] |
|  | storeys | 2, seldom 3 | Two in 81 % of the houses of one study of the mountain villages [381]; for Beirut *est.* |
|  | storey height | 4–5 m | Rooms 4–5 m high [381] |
|  | roof | red tiles on a timber frame | [381]; hipped, 26–34° *est.* |
|  | body 12–16 x 14.5–18 m, walls, washes, balcony |  | *est.* |
| beirut-immeuble | frontage | 10.4–24 m | Outlines of Hamra, short side 10.4, 15.3, 23.4 m [382] |
|  | depth | 14.8–18 m | Long side 14.8, 22.2, 35.6 m [382]; upper limit *est.* |
|  | 5, 7 or 9 storeys, heights, balconies along the whole front, homes |  | *est.* |

## Modernist city (`modernist-functionalist`)

Reference: Brasília, 1957 to 1980, with Guará, its satellite town; Chandigarh, 1951 to 1965.

| Type | Figure | Value | Source |
|---|---|---|---|
| superquadra-slab | length | 30–90 m | Outlines, seven storeys: 68.6, 80.7, 85.2 m [383]; the shorter pieces *est.*, see "Lots false" |
|  | depth | 10.4–19 m | Outlines, seven storeys: 10.4, 12.4, 19.9 m [383] |
|  | storeys | 6 on open pillars | [384] |
|  | ground floor | open to all, on pillars | [384]; 2.8–3.6 m high *est.* |
|  | storey 3–3.2 m, a staircase every 15 m |  | *est.* |
| superquadra-400 | length, depth | 30–82 x 8.7–12.5 m | Outlines, four storeys: 51 to 80 m long, 8.7, 11.9, 13.6 m deep [385]; shorter pieces *est.* |
|  | storeys | 4, the ground floor lived in | Ground floor and three [384] |
|  | height | 11–12 m | 11 to 13 m [385]; storey 2.8–3 m *est.* |
| casa-w3 | front | 6.1–10.4 m | Outlines 6.4, 6.7, 8.5 m [386]; widened to the rows of Guará, 6.1, 9.9, 11.9 m [387] |
|  | depth | 12–20 m | Outlines 18.5, 21.3, 25.7 m [386], courts and sheds behind included; lower limit *est.* |
|  | storeys | 2 | 2, 2, 3 [386] |
|  | height | about 6–7 m | 6.0, 7.2, 10.1 m [386] |
| casa-cidade-satelite | body | 6.1–11.9 x 14.1–21 m | Outlines 6.1, 9.9, 11.9 x 14.1, 18.4, 23.3 m [387] |
|  | storeys | 1, or 2, or 3 | 1, 1, 3; 1,236 houses of one storey out of 1,771 [387] |
|  | tile roof, front wall with a gate |  | *est.* |
| casa-lago-sul | body | 13.6–19.4 x 20–35 m | Outlines 16.2, 18.0, 23.7 x 21.5, 30.7, 40.6 m [388]; one storey only 13.6 to 23.4 m wide [388] |
|  | storeys | 2, or 1 | 281 of two, 125 of one [388] |
|  | pool house, glass |  | *est.* |
| chandigarh-terrace | width of one house | 5.1 m | Outlines, short side 5.0, 7.6, 10.4 m [389]: one house or two; which is which *est.* |
|  | depth | 8.6–13.6 m | Outlines, long side 13.4, 14.6, 16.2 m [389], yards and verandahs included; lower limit *est.* |
|  | storeys | 1 or 2, in rows | [390]: types 8 to 14 as terraces of one or two storeys |
|  | wall | bare brick, with brick lattice and projecting bricks for shade; small windows | [390] |
|  | yards | front and back | [391] |
|  | verandah | 1.5–2.2 m | Verandahs [392]; depth *est.* |
| chandigarh-shop-flat | width of one shop | 7.8 m | Outlines, short side 7.6, 7.9, 12.3 m [393] |
|  | depth | 13.6–20 m | Outlines, long side 13.6, 15.2, 20.0 m [393] |
|  | storeys | 3, shop below and flats above | [391]; share of 2 *est.* |
|  | arcade 2.4 m deep, heights |  | *est.* |

## Soviet city (`soviet-socialist`)

Reference: Moscow and Minsk, 1935 to 1985.

| Type | Figure | Value | Source |
|---|---|---|---|
| stalinka | length | 24–165 m | Outlines, long side 38.3, 68.9, 164.9 m [394]; lower limit *est.* |
|  | depth | 12–17.3 m | Tenth and quarter of the short sides, 12.0 and 17.3 m [394]; above that the outline holds wings |
|  | storeys | 5, 7 or 9 | 4, 7, 13; quarters 5 and 9 [394]; shares *est.* |
|  | storey | 3.15–3.5 m | Clear height 2.9–3.2 m [395]; floor added *est.* |
|  | lift | above five storeys | [395] |
|  | wall | brick or cinder block, rendered, or faced with stone or ceramic slabs | [395]; shares *est.* |
|  | shops 0.7, arch to the yard 0.4, cornice 0.8 m, metal roof 20–28° |  | *est.* |
| khrushchyovka | length | 32–90 m | Outlines, long side 47.5, 64.2, 77.4 m [396]; 52.6, 71.6, 89.2 m [397]; lower limit two staircases |
|  | depth | 12.2–13.3 m | Outlines, short side 12.2, 13.3, 17.9 m [397]; 12.4, 12.8 and 14.9 m, tenth, quarter and half [396] |
|  | storeys | 5 | [398] |
|  | storey | 2.7 m | [398] |
|  | staircase | every 16 m | Four of them in the standard house; 64.2 m [396] divided by four, *est.* |
|  | roof | flat, bitumen, edge standing out | [398]; 0.6 m *est.* |
|  | shops | few | On the ground floor of some [399]; share *est.* |
| panelka | length | 27–200 m | Outlines, nine storeys: 28.7, 28.8, 80 m [396]; 26.4, 65.5, 155.8 m [400] |
|  | depth | 13.4–15 m | Outlines, nine storeys: 13.4, 14.7, 17 m [396] |
|  | storeys | 9, or 12, or 17 | 2, 9, 15 [400]; 16 or 17 [401]; shares *est.* |
|  | storey | 2.8–2.9 m | Clear height 2.64 m [401]; floor added *est.* |
| dvukhetazhka | body | 22.4–36.7 x 12–16.4 m | Outlines 22.4, 23.3, 24.1 x 14.4, 16.1, 16.4 m [402]; 25.4–36.7 x 12–15.9 m [396] |
|  | storeys | 2 | [402], [396] |
|  | hip roof 26–34°, slates of asbestos cement, render in ochre, garden and sheds |  | *est.* |
| chastny-dom | body | 5.8–9.4 x 8.1–13 m | Outlines 5.8, 8.1, 10.5 x 8.1, 10.9, 16.7 m [403], sheds included; the old rural house 6 x 7 to 7 x 7 m [404] |
|  | storeys | 1 | [403] |
|  | gable to the street 32–42°, logs under boards, shutters, fence, shed, bath house |  | *est.* |
| dacha | body 4–6.5 x 5–8 m, steep gable, glazed verandah, in the middle of the garden |  | *est.* |

## High-rise city (`global-high-rise`)

Reference: Hong Kong, 1955 to 2010.

| Type | Figure | Value | Source |
|---|---|---|---|
| podium-tower | body | 20–62 x 19–32.4 m | Outlines 19.1, 29.3, 32.4 x 30.2, 32.7, 39.2 m [405]; 28.3 x 29.8 m, and 34 to 47.6 m a side [406]; the cross of eight flats 32 x 32 m [407] |
|  | storeys | 20, 34 or 40 | 20 [405]; 33, 39 and 41 [406]; 34 [408]; shares *est.* |
|  | storey 2.9–3.1 m; podium of 3 storeys, 30–60 x 30–45 m, shops in it |  | *est.* |
| tong-lau | width of one house | 4.5 m | Outlines, six storeys, the narrowest quarter: 4.6 to 5.0 m [409] |
|  | depth | 12.9–21.2 m | Outlines, six storeys: 12.9, 16.8, 21.2 m [409] |
|  | storeys | 6, or 9, or 4 | 4, 9, 14; quarter 6 [409]; shares *est.* |
|  | height | about 20 m for six storeys | 21 m and above [409]; division *est.* |
|  | balcony closed with glass, 0.9–1.2 m over the pavement, shop in every house |  | *est.* |
| pencil-tower | body | 9–20 x 16–24.6 m | Outlines, 12 to 14 storeys: 9–14 x 15–21 m; 22 to 31 storeys: 12–16 x 16–25 m [409] |
|  | storeys | 13, 24 or 30 | [409]; shares *est.* |
| resettlement-block | storeys | 7, or 8, or 16 | Mark I six or seven, Mark III eight, Mark IV to VI sixteen [410]; shares *est.* |
|  | plan | two slabs, rooms back to back, each opening on an outside deck that runs the whole front | [410] |
|  | room | 11.15 m² | 120 sq ft [410] |
|  | depth | 9.5–13 m | Two rooms of about 3 x 3.7 m and two decks, reckoned, *est.* |
|  | storey 2.5–2.8 m |  | *est.* |
| nt-village-house | body | 6.1–9.2 x 7.5–10.7 m | Outlines 5.1, 6.7, 9.2 x 8.5, 10.7, 17.8 m [411]; roofed area at most 65.03 m² [412] |
|  | storeys | 3, or 2 | At most three [412]; 3 on 246 buildings [411] |
|  | storey | 2.74 m | At most 8.23 m for three [412] |
|  | balconies, garden wall |  | *est.* |

## Gulf city (`gulf-contemporary`)

Reference: Dubai and Abu Dhabi, 1965 to today.

| Type | Figure | Value | Source |
|---|---|---|---|
| villa-khaliji | body | 9.5–18.4 x 15.8–26 m | Outlines 9.5, 15.3, 21.2 x 15.8, 20.7, 31.2 m [413]; 10.5, 15.9, 22.2 x 17.1, 22.9, 36.2 m [414] |
|  | storeys | 2, or 1 | One or two [415], [416] |
|  | place on the lot | in the middle, behind a high wall, with a service block | [415] |
|  | lot | from 24 x 20 m in the 1960s to 31 x 44 m today | [415] |
|  | reception pavilion at the gate, heights, garage |  | *est.* |
| bait-shabi | lot | 20 x 20 m, or 24 x 24 m | [416] |
|  | wall | 3 m, all round | [416]; the front range as high, 3.1–3.4 m *est.* |
|  | area built | 90–120 m² | [416]: a range of 4–5 m on two sides of the court gives 110 to 150 m² |
|  | rooms | two bedrooms, reception, kitchen, bath | [416] |
|  | roof | flat, slept on | [416] |
|  | storeys | 1 | [417]: 13 buildings of one storey, 6.5, 10.4, 12.3 m x 8.9, 15.4, 24.7 m |
| deira-block | front | 12–54 m | Outlines, short side 12.1, 20.2, 33.4 m, long side 19.5, 33.4, 52.7 m [418] |
|  | depth | 12.1–26 m | Short side, tenth to three quarters [418] |
|  | storeys | 4 or 5, or 7 | Heights 15, 20 and 50 m, round figures of the map [418]; storeys reckoned at 3.5 m, shares *est.* |
|  | shops 0.9, balconies |  | *est.* |
| abu-dhabi-block | body | 16–50 x 15.3–26.6 m | Outlines, 14 storeys: 15.3, 16.5, 19.2 x 21.4, 22.6, 29.3 m; 19 storeys: 17.6, 18.8, 31.2 x 24.1, 25.6, 39.1 m [419] |
|  | storeys | 14 or 19 | 6, 14, 21 [419]; shares *est.* |
|  | pointed arches over the shops, podium |  | *est.* |
| marina-tower | body | 28–90 x 21.2–39.5 m | Outlines 21.2, 28.4, 49.1 x 31.6, 42.2, 84.9 m [420] |
|  | storeys | 32, 42 or 50 | Half, three quarters and nine tenths [420] |
|  | storey 3.3–3.6 m, base of 5 storeys for cars, glass |  | *est.* |

## Eco city (`eco-city`)

Reference: Freiburg, the quarters of Vauban and Schlierberg, 1996 to 2010. Hammarby in Stockholm for the centre.

| Type | Figure | Value | Source |
|---|---|---|---|
| vauban-row | width of one house | 6 m | Outlines, three storeys, tenth and quarter: 5.9 and 6.1 m [421] |
|  | depth | 10.8–13.1 m | Outlines, three storeys: 10.8, 11.4 and 13.1 m, tenth, quarter and half [421] |
|  | storeys | 3, or 4, or 2 | 60 buildings of three, 90 of four, 48 of two [421]; in rows of houses 3 first, *est.* |
|  | roof | a slope of 5–10°, planted | 5°, planted, on the passive house [422]; upper limit *est.* |
|  | walls | timber front, or render | Prefabricated timber walls [422]; shares *est.* |
| baugruppe-passivhaus | body | 10–42 x 10.4–13.7 m | 41.0 x 10.4 m [422]; outlines, four storeys: 6.2, 11.6, 16.2 x 10.6, 19.9, 37.9 m [421] |
|  | storeys | 4, or 5 | Five levels [422]; 90 and 20 buildings [421] |
|  | north side | an outside gallery that serves the flats | [422] |
|  | south side | a balcony 1.5 m deep along the whole front | [422] |
|  | homes | 6–20, of 36 to 170 m² | [422]; number *est.* |
|  | use | workshops and offices with the flats | [422]; share 0.3 *est.* |
| hammarby-block | body | 24–75 x 14.2–20.2 m | Outlines 14.2, 20.2, 62.2 x 24.3, 53.3, 103.3 m [423] |
|  | storeys | 5, 6 or 7 | 4, 6, 8 [423] |
|  | height | 18–22 m | 15, 24.5, 29 m [423] |
|  | deep balconies with glass, pale render |  | *est.* |
| solarsiedlung-house | body | 5.7–11.4 x 9.2–12.1 m | Outlines, two storeys, tenth to three quarters and tenth to half [424] |
|  | storeys | 3, or 2 | [425] |
|  | wall, place | timber frame, all turned to the south | [425] |
|  | roof | wholly of solar cells, standing out over the south side | [425]; 18–25° and 1.2 m *est.* |
| holzhaus | body | 7.3–12 x 9.1–14 m | Outlines, two storeys: 7.3, 12.0, 16.9 x 9.2, 19.0, 51 m [421]; upper limits *est.* |
|  | boards and tile, gable 30–40°, bicycle shed |  | *est.* |

## Chinese megacity (`chinese-megacity`)

Reference: Shanghai, 1900 to today, and Shenzhen, 1985 to today.

| Type | Figure | Value | Source |
|---|---|---|---|
| lilong | width of one house | 4 m | Hall about 4 m wide; later 3.5 to 4.5 m [426] |
|  | depth | 10.2–15.5 m | Outlines of rows, short side, quarter and three quarters [427]; about 15 m in the first ones, 14 m later [426] |
|  | storeys | 2, or 3 | 3.3 and 3 m high [426]: two storeys; share of 3 *est.* |
|  | ground floor | 3.5–4 m | 3.6 m [426]; limits *est.* |
|  | front | wall about 5 m high round a small court, with the stone gate | [426] |
|  | lanes | main one 5 m, side ones 3 m | [426] |
|  | segment arch at the gate, shops on the street 0.25 |  | *est.* |
| gongren-xincun | body | 22–62 x 9.6–12.9 m | Outlines 9.6, 12.9, 23.5 x 22.9, 40.6, 62.1 m [428] |
|  | storeys | 2, then 3 | Two in 1951 and 1952, a third added from 1959 to 1962 [429] |
|  | look | white walls, red roofs | [429] |
|  | rooms | 13.4–13.9 and 5.2–8.2 m²; three households to a kitchen | [429] |
|  | tile roof 28–34° |  | *est.* |
| duoceng-slab | storeys | 6, or 7 | No lift up to seven [430] |
|  | plan | staircases, each for 2 to 5 flats on a floor | [430] |
|  | length, depth | 30–80 x 10–13 m | The later blocks of Caoyang: 11.2, 12.9, 15.4 m deep, quarters and half [428]; lengths *est.* |
|  | balconies closed with glass, staircase every 15 m |  | *est.* |
| gaoceng-tower | body | 28–64 x 14–25 m | Outlines 19.7, 33.3, 46.1 x 35.3, 45.5, 62.8 m [431], base and wings included; depth *est.* |
|  | storeys | 33, 28, 22 or 11 | 11, 28, 48; quarters 22 and 34 [431] |
| woshou-lou | body | 5.9–14 x 8.5–15.3 m | Outlines 6.7, 9.3, 12.1 x 9.8, 13.0, 17.0 m [432]; 4.9, 6.7, 9.5 x 7.7, 9.9, 14.6 m [433]; plots of 10 x 10 m [434] |
|  | storeys | 7, or 8, or 5 | Mostly seven, up to eight and to twelve [434]; shares *est.* |
|  | gap | 0.2–0.9 m | Under 1 m, lanes under 4 m [434] |
|  | shops below 0.6, floors standing 0.8 m out |  | *est.* |
| nongcun-loufang | storeys | 3, or 2 | At most three [435]; share *est.* |
|  | storey | 2.8–3.3 m | 2.8 to 3.6 m [435] |
|  | floor area | 120–320 m², most 200–240 m² | [435] |
|  | body | 7.4–12 x 8–12.7 m | 67 to 120 m² a floor, reckoned from the area; one measured 7.4 x 12.7 m *est.* |
|  | lot | 135 to 170 m² by rule, 250 to 360 m² as found, long from north to south | [435] |
|  | gable roof, kitchen apart, garden wall |  | *est.* |

## Korean city (`korean-high-rise`)

Reference: Seoul, 1975 to today; villages of Jeolla.

| Type | Figure | Value | Source |
|---|---|---|---|
| apateu-slab | length | 30–120 m | Outlines, 15 storeys: 60 to 120 m [436]; 41, 59 and 80 m [437] |
|  | depth | 9.8–14.7 m | Outlines, 15 storeys: 9.8, 10.3, 10.9 m, tenth, half and three quarters [436]; 11.3, 13.1, 14.7 m [437] |
|  | storeys | 15, or 12, or 5 | [437], [436]; shares *est.* |
|  | storey | 2.7–2.8 m | *est.* |
|  | front | balconies along the whole south side, closed with glass | *est.* |
| apateu-tower | body | 28–90 x 15.6–27 m | Outlines 15.6, 27.2, 40.7 x 26.6, 42.7, 86.3 m [438]; 25 to 29 m square at 31 storeys [436] |
|  | storeys | 25, 32 or 35 | 10, 29, 35; three quarters 32 [438] |
|  | height | about 2.95 m a storey | 85 m for 29, 103 m for 32, roof and ground floor included [438]; division *est.* |
| dagagu-villa | body | 6.3–11.7 x 9.8–20.3 m | Outlines 6.3, 9.1, 11.7 x 9.8, 12.6, 20.3 m [439] |
|  | storeys | 3, or 2, or 4 | 2.9 on average [440] |
|  | homes | 3–10 | 8.3 on average, of 43 m² [440]; limits *est.* |
|  | ground floor | 0.8–1.3 m above the street, over a half basement | Half basements until the 1990s [440]; height *est.* |
|  | red brick, outside stairs, room on the roof |  | Room on the roof [440]; the rest *est.* |
| dasedae-piloti | storeys | 4 on pillars, cars below | At most four, pillars not counted [441] |
|  | size | at most 660 m² and 19 homes | [440] |
|  | body | 8.5–18 x 10.9–15.7 m | Middle half of the long sides [439]; front *est.* |
| sangga | 3 to 5 storeys, shops on the ground floor and above, signs, body |  | *est.* |
| saemaul-house | area | 33–83 m², or 89–117 m² from 2009 | Standard plans of 10 to 25 pyeong [442]; means of 89 and 117 m² [443] |
|  | body | 8–12.5 x 5.4–8.3 m | Outlines, short side, tenth to half, and long side to half: 5.4, 8.3 x 9.1, 12.5 m [444], sheds included |
|  | lot | 495 or 660 m² | [443] |
|  | place | at the back of a wide yard | [443]: the yard between road and house |
|  | roof 15–22°, slates or steel sheet, store, plastic greenhouse |  | *est.* |

## American suburb (`american-suburbia`)

Reference: Los Angeles, 1905 to 1970, and Phoenix, 1955 to today.

| Type | Figure | Value | Source |
|---|---|---|---|
| craftsman-bungalow | body | 7.6–11.8 x 11–19 m | Outlines 7.6, 10.3, 13.4 x 11.0, 16.0, 22.0 m [445], porch included |
|  | storeys | 1 | 1, 1, 2 [445] |
|  | height | 4.1–5.5 m | Quarter and half [445] |
|  | lot | 10–30 m wide | Lots of 28 to 55 ft (8.5–16.8 m) named for the houses of the catalogue [446] |
|  | low gable to the street, porch 1.8–2.7 m deep on thick pillars, garage at the back |  | *est.* |
| minimal-tract-house | body | 10.2–13.6 x 12.5–18 m | Outlines 10.2, 12.4, 13.6 x 12.5, 16.3, 22.1 m [447], garage and additions included; 25 x 40 ft (7.6 x 12.2 m) without them [448] |
|  | height | about 5 m | 4.6, 5.1, 5.7 m [447]; roof 16–24° *est.* |
|  | garage | for one car | [448] |
| ranch-house | body | 12.4–16 x 15.5–18.2 m | Outlines 10.1, 13.7, 15.8 x 15.5, 15.9, 18.2 m [449] |
|  | area | about 140 m² | 1,500 sq ft by the middle of the 1960s [448] |
|  | front | garage for two cars standing forward, so that the house shows an L | [448] |
|  | roof | low, with wide eaves, shingles | [448]; 15–22° and 0.9 m *est.* |
|  | walls | stucco and boards | [448]; brick *est.* |
| dingbat | front | 12–17.5 m | Lot of 50 x 150 ft, 15.2 x 45.7 m [450]; outlines 11.0, 13.1, 16.2 m [451] |
|  | depth | 21.5–34 m, and the open carport | Outlines 21.5, 37.1, 40.1 m [451]; carport 5.5 m taken off, *est.* |
|  | storeys | 2, or 3 | [450] |
|  | height | 5.4–10.6 m | [451] |
|  | front | upper floor on thin posts over the cars | [450], [452] |
|  | homes | 4–16 | [452] |
|  | wall, roof | coloured stucco; flat | [450], [452] |
| two-storey-stucco | body | 11.6–15.2 x 18.1–23.8 m | Outlines 11.6, 12.5, 15.2 x 18.1, 22.5, 26.4 m [453] |
|  | 2 storeys or 1, tile roof 18–24°, garage for two or three cars |  | *est.* |
| shop-with-flats | form | row of shops along the tram streets, homes or offices above | [454] |
|  | storeys | 1 or 2 | [454]; shares *est.* |
|  | width of one shop 6 m, depth 15–22 m |  | *est.* |
| rural-ranch | body 17–23 x 9–13 m along the road, porch, barn, workshop |  | *est.* |

## Australian suburb (`australian-suburban`)

Reference: Brisbane, 1880 to 1940, for the houses on stumps; Sydney, Melbourne and Perth, 1945 to today.

| Type | Figure | Value | Source |
|---|---|---|---|
| stump-cottage | body | 6–9.3 x 10–14.8 m | Core of 6 x 7 m, four rooms and a corridor [455]; outlines 7.8, 9.3, 13.9 x 12.7, 17.5, 25.9 m [456], verandahs and rooms behind included |
|  | verandah | 1.7–2.4 m | 1.72 to 3.04 m [455] |
|  | stumps | 0.5–1.8 m high | From a few centimetres to 3 m, 0.3 m thick, 2 to 3 m apart [455]; limits for the small house *est.* |
|  | roof, wall | corrugated iron, hipped over the core; boards | [455]; pitch 28–38° *est.* |
| queenslander | body | 10.5–13.6 x 14.8–21 m | Outlines 10.1, 12.9, 16.3 x 13.4, 17.3, 27.6 m [457]; upper half of [456] |
|  | verandah | 1.8–3 m, at the front and along a side | [455], [458] |
|  | stumps | 1.5–3 m | [455]; lower limit *est.* |
|  | fence | low | 1.2 m [458] |
|  | storey 3.3–3.7 m |  | *est.* |
| fibro-cottage | wall | sheets of asbestos cement on a timber frame, war houses of 1942 to 1943 | [459] |
|  | body 8–11 x 9–13 m, gable 22–28°, colours |  | *est.* |
| triple-fronted-brick | body | 11.2–16.3 x 11–17 m | Outlines 10.1, 13.9, 17.8 x 14.1, 20.0, 28.8 m [460]; 8.4, 11.9, 14.3 x 12.9, 18.6, 25.8 m [461]; additions behind taken off, *est.* |
|  | front | three steps back, one storey, cream, light red or brown brick | [462] |
|  | hip roof with tiles 22–28°, garage beside |  | *est.* |
| six-pack | body | 8.6–12.6 x 20.7–31.5 m | Middle half of [463]: 8.6, 10.5, 12.6 x 20.7, 26.1, 31.5 m; 10.3, 12.7, 15.4 x 22.5, 28.4, 34.3 m [464] |
|  | storeys | 3, or 2 | [465]; 2 in [464] |
|  | place | the long side down the narrow lot | [465] |
|  | hip roof, balconies, cars under the front |  | *est.* |
| project-home | body | 12.7–16.3 x 21.7–25.7 m | Outlines 12.7, 13.7, 16.3 x 21.7, 23.6, 25.7 m [466] |
|  | 1 storey, brick, metal hip roof 22–26°, garage for two cars in front |  | *est.* |
| awning-shop | shops of 5 m, walk under a roof on posts, parapet, home above or behind |  | *est.* |
| acreage-house | body 13–20 x 12–18 m, verandah all round, one or two round water tanks, machine shed |  | *est.* |

## Persian city (`persian`)

Reference: historic Yazd houses, chiefly Qajar survivals and the older courtyard tradition described in surveys. Isfahan supplies the Safavid bazaar example. The domestic measurements are from Yazd.

| Type | Figure | Value | Source |
|---|---|---|---|
| khaneh-ye-kuchak | Frontage and depth | 8–11 m frontage and 8–10 m building depth. Roaf gives 10 × 10 m as an example of a small house plot. | [467]; frontage band and building depth *est.* |
|  | Plan and fabric | Small house without an interior court, with earthen walls and a terrace. Roaf records poor houses as exceptions to Yazd's dominant courtyard plan. | [467]; compact rectangular outline and roof build-up for this type *est.* |
|  | Storeys and heights | One storey. Ground 2.6–3.1 m. | *est.* |
|  | Openings and selection | Small openings, entrance to one side, parapet and stair access. Labourers, artisans and other working households. | *est.* |
| khaneh-ye-eyvan | Frontage and depth | 12–22 m frontage, at least 14 m deep. The courtyard survey gives examples of about 6 × 8 m and 8 × 10 m in smaller courtyard houses. | *est.*: after [468], not reopened |
|  | Plan and fabric | Earthen walls and a terrace around one court. The court has a summer iwan, with the winter rooms across from it. The model uses a 6–8 m court span and 3–4 m ranges. | [467] [469] [468] [470]; range depth and roof details *est.* |
|  | Storeys and heights | One main level with an occasional second. The Fahadan study describes court elevations of 4–6 m. The model uses 3.2–4.2 m at ground level and 2.4–3.2 m above. | *est.*: after [468], [470], [471], not reopened |
|  | Openings and selection | A bent entry through the outer wall. Aperture size, bay spacing, wealth band and zone shares are for placement. | *est.* |
| khaneh-ye-andaruni-biruni | Frontage and depth | 30–50 m frontage and 40–100 m lot depth. Roaf gives up to 50 × 100 m for large houses with several courts. A later study reports a 2,379 m² plot for Lariha. | [467] [471]; bands and assignment of frontage *est.* |
|  | Plan and fabric | A main family court and a separate reception court are documented. At Lariha the main court faces a tall iwan with a windcatcher behind it, off the axis. | [467] [470] [471] |
|  | Storeys and heights | One main level for the Lariha example. Its tall iwan rises above the surrounding parts. The outer ranges use 3.6–4.5 m ground heights and 4–6 m depths. | *est.*: after [470], [471], not reopened |
|  | Openings and selection | The outside wall is largely blind. The main court uses a 15–20 m span from the affluent-house examples. The type stands for merchant and elite households. | [467] [469] [468]; aperture sizes, access proportions and selection *est.* |
| isfahan-dokan | Frontage and depth | 3–4 m frontage for ordinary Iranian dokans. Cell depth 4–6 m. | *est.*: after [472], not reopened |
|  | Plan and fabric | Single shop in a continuous bazaar frontage. Brick vaults cover the Isfahan bazaar passages. A short shuttered row also survives at Shahshahan. | [472] [473] [474]; brick barrel over the individual cell, roof cover and pitch proxy *est.* |
|  | Storeys and heights | One shop level, 2.6–3.1 m to the top of the wall in the model. | *est.*: after [472], not reopened |
|  | Openings and selection | Recessed shuttered selling front for retailers and craftspeople. | [472] [474]; aperture sizes and selection *est.* |

## Mesopotamia (`mesopotamian`)

Reference: Ur, Old Babylonian period, chiefly the early second millennium BCE. The large Area 5 house was occupied before 1835 BCE in the chronology used by its excavator [475].

| Type | Figure | Value | Source |
|---|---|---|---|
| ur-linear-house | Frontage and depth | 4–6 m frontage and 7–8 m building depth. Stone finds most linear houses under 50 m². | *est.*: after [476] and the plan [477], not reopened |
|  | Plan and fabric | Three or four rooms in a narrow unit. Woolley reads Nos. 5 and 7 Paternoster Row as probable shops [478], so they are no evidence for this house. | *est.*: after [476], not reopened |
|  | Storeys and heights | One storey, ground 2.4–2.8 m. | *est.* |
|  | Openings and selection | Small entrance, sparse external openings and placement among working households. | *est.* |
| ur-courtyard-house | Frontage and depth | 9–14 m frontage and at least 10 m of lot depth. Stone places the usual courtyard house at 80–100 m² or more. | *est.*: after [476], not reopened |
|  | Plan and fabric | Rooms around a paved court with an entrance turn. The model gives ranges 2.5–3.5 m deep and a court span of 3–5 m. Woolley reconstructs a gently inward-falling roof at No. 3 Gay Street. | *est.*: after [476], [479], not reopened |
|  | Storeys and heights | One or two. Woolley's two-level reconstruction has a timber gallery about 0.9 m deep. Ground 2.8–3.5 m and upper level 2.4–3 m. | *est.*: after [479], not reopened |
|  | Openings and selection | Small street door through a turning lobby. Shopkeepers and merchants are among the documented households. | [479] [480]; openings, other trade assignments and selection *est.* |
| ur-area-five-house | Frontage and depth | Two adjacent outer walls each measure 16 m. A rear open area measures at least 14 × 10 m. The JSON uses a 16 m front and 26 m minimum lot depth. | [475]; rectangular approximation to the irregular sides and minimum combined depth *est.* |
|  | Plan and fabric | Fired-brick walls, rooms around an internal court and a separate rear open area. A kitchen stair and a courtyard cooking installation were recorded. | [475]; court span of 5–7 m, 3–4 m range depth and terrace cover *est.* |
|  | Storeys and heights | Two in the model. Ground 3–3.6 m and upper level 2.5–3.1 m. | [475]; a stair was found, while its destination and the reconstructed storeys and heights are *est.* |
|  | Openings and selection | Entry at the northwest corner, then two rooms before the court. The household included the principal of the Ningal temple and a producer who helped provision it. | [475]; exterior openings and wealth band *est.* |

## Levantine tell (`levantine-tell`)

Reference: the Iron Age II southern Levant, chiefly the late ninth through seventh centuries BCE. The examples come from Tell es-Sa'idiyeh, Tel Beer Sheba and Tel Beth-Shean.

| Type | Figure | Value | Source |
|---|---|---|---|
| saidiyeh-one-room-house | Frontage and depth | 3.5–4.5 m frontage and 5.5–6.5 m building depth. The oblong one-room example numbered 60–62 has an area of 24.5 m². | *est.*: after [481], not reopened |
|  | Plan and fabric | A single multipurpose room with street access. The early houses at the tell have mud-brick walls on stone foundations. | [481]; terrace and roof cover for this example *est.* |
|  | Storeys and heights | One storey, 2.4–2.8 m at ground level. | *est.* |
|  | Openings and selection | Door opening onto the street, with small high windows in the model. | [481]; dimensions and selection *est.* |
| four-room-house | Frontage and depth | 5.5–8 m frontage and 8.5–10 m building depth. Beer Sheba II houses are commonly 50–70 m² including outer walls. Eight comparable Sa'idiyeh houses are about 55 m² gross. Urban four-room houses average 40 to 80 m² [482]. | [482], [481], [483]; exterior split and limits *est.* |
|  | Plan and fabric | Lengthwise spaces divided by pillars or walls, with a transverse room at the back. Sa'idiyeh has burnt ceiling beams and vegetal roof material. The Tell Beit Mirsim farmhouse has a dry-stone structure. | [481] [483] [484]; terrace finish and material weights for the urban type *est.* |
|  | Storeys and heights | One or two. A stair establishes an upper level at the Tell Beit Mirsim farmhouse. Ground 2.6–3.1 m and upper level 2.3–2.8 m. | *est.*: after [483], [484], not reopened |
|  | Openings and selection | Narrow street entrance with few high openings. Labourers, craftspeople and weavers are placement categories. | *est.* |
| beth-shean-pillared-house | Frontage and depth | Building 28636 measures 14 × 14 m outside its walls. | *est.*: after [485], not reopened |
|  | Plan and fabric | Large square mud-brick building with rooms opening into a central hall. The hall is carried as indoor space. | [485]; terrace cover *est.* |
|  | Storeys and heights | One or two with an estimated 3–3.6 m ground height and 2.5–3 m upper height. | *est.* |
|  | Openings and selection | The entrance is in the north façade. The occupants' trades are unidentified. | [485]; aperture sizes and high wealth band *est.* |

## Oasis caravan town (`oasis-caravan`)

Reference: Bukhara and its oasis. The surveyed houses chiefly represent the late emirate, in the nineteenth and early twentieth centuries. The domed market cell comes from the Shaybanid covered markets of the sixteenth century.

| Type | Figure | Value | Source |
|---|---|---|---|
| bukhara-one-court-house | Frontage and depth | 6–10 m frontage and at least 8 m of lot depth. | *est.* |
|  | Plan and fabric | Poor houses could have just one or two rooms. The model puts one range behind a small court and a blind boundary wall. Timber frame with earth or adobe fill. | [486] [487]; 3–4 m range depth, 3–5 m court span and roof settings *est.* |
|  | Storeys and heights | One storey, 2.5–3 m at ground level. | *est.* |
|  | Openings and selection | Doors and windows face the court. | [486] [487]; opening sizes and placement weights *est.* |
| bukhara-ayvan-house | Frontage and depth | 12–18 m frontage and at least 14 m of lot depth. | *est.* |
|  | Plan and fabric | The Musa Khoja house has one principal court and a measured covered ayvan of 4.60 × 4.80 m. The timber frame is filled with adobe or clay. | *est.*: after [486], not reopened |
|  | Storeys and heights | Two levels in parts. The surveyed street wall reaches 6 m. The drawing marks room heights including 4.40, 2.40 and 2.30 m. Model ground 2.6–3.2 m and upper level 2.3–2.8 m. | *est.*: after [486], not reopened |
|  | Openings and selection | Side gate and covered passage into the court. | [486]; apertures, wealth and selection *est.* |
| bukhara-birun-darun-house | Frontage and depth | 20–32 m frontage and at least 24 m of lot depth. | *est.* |
|  | Plan and fabric | An outer guest and work court and an inner family court. Living rooms and ayvans face the courts. The model carries the larger court at 7–11 m and ranges at 4–6 m. | *est.*: after [486], [487], not reopened |
|  | Storeys and heights | Two levels in parts, beside a tall summer room. Pisarchik gives 5 m or more for rich summer rooms and 1.5–2 m for the raised foundation and platform in rich houses by the early twentieth century. Model ground 3–3.6 m and upper level 2.3–2.8 m. | *est.*: after [486], not reopened |
|  | Openings and selection | Court-facing openings and a blind perimeter. Merchants and other affluent households are placement categories. | [486] [487]; dimensions and selection *est.* |
| telpak-furushon-dokon | Frontage and depth | Cell 3–4 m wide and 3–6 m deep. | *est.* |
|  | Plan and fabric | Small domed retail cells surround the covered crossing. Brick walls and a masonry dome. The complex is about 38 m across. | *est.*: after [488], [489], [490], not reopened |
|  | Storeys and heights | One shop level in the model, with the wall head at 2.8–3.4 m. The published 5–7 m height refers to the surrounding galleries of Zargaron, a different market. | *est.*: after [488], [489], [490], not reopened |
|  | Openings and selection | Retail and working fronts open into the market. Telpak Furushon housed hat sellers, booksellers and bookmakers. | [488] [490]; individual openings and selection *est.* |

## Planned Egyptian town (`egyptian-planned`)

Reference: Deir el-Medina on the Theban west bank in the New Kingdom, and Akhetaten at Amarna in the fourteenth century BCE. The Deir el-Medina type also supplies the workforce housing for the Theban necropolis.

| Type | Figure | Value | Source |
|---|---|---|---|
| deir-el-medina-row-house | Frontage and depth | Typical example about 5 × 15 m. The model uses 4.5–6 m frontage and 12–16 m building depth. | [491] [492]; bounds *est.* |
|  | Plan and fabric | Four successive spaces, with a central column in many middle rooms and a hearth near the middle or the dais. Beam-and-earth terrace over mud-brick construction. | [491] [492] [493]; roof parapet and head above the stair *est.* |
|  | Storeys and heights | One main level with roof access. Ground 2.5–3 m. | [491] [492]; height *est.* |
|  | Openings and selection | Tomb workers and artisans lived here. Domestic weaving is attested. | [491]; apertures and wealth and zone settings *est.* |
| amarna-central-hall-house | Frontage and depth | 7–12 m frontage and 10–14 m building depth. Standard plans span a wide size range. Even the smallest city examples can be about 30 m². | [493] [494]; exterior bands for an intermediate house *est.* |
|  | Plan and fabric | A near-square roofed central hall gives access to the other rooms. Mud brick with timber beams, plant material and mud roofing. | [493] [494]; model parapet and roof access details *est.* |
|  | Storeys and heights | One or two in the model. Evidence for an upper level includes stairs. One reconstruction covers about two-thirds of the ground floor. Ground 2.8–3.5 m and upper level 2.4–2.9 m. | [493] [494] [495]; heights and weights *est.* |
|  | Openings and selection | The plans screen the inner hall behind an entrance sequence. Craft installations are known in the Main City. | [493] [494] [495]; apertures and assignment of trades to this size band *est.* |
| amarna-walled-villa | Frontage and depth | Mansion bodies can exceed 400 m². The model body is 20–25 × 20–24 m within an enclosure of at least 24 m frontage and 25 m depth. | [493] [495]; width and depth split and enclosure bands *est.* |
|  | Plan and fabric | A detached mud-brick high-hall house behind a walled enclosure. Excavated compounds include space for workshops, wells, gardens and animal keeping. Roofs use plant material and mud over beams. | [493] [495] |
|  | Storeys and heights | Two in the model. The upper rooms cover only part of the footprint in the reconstruction. Ground 3.5–4.4 m and upper level 2.7–3.2 m. | [493] [494] [495]; heights and overall massing *est.* |
|  | Openings and selection | The larger examples include the vizier Nakht's house, K50.1. The model has a side gate in the enclosure. | [493] [495]; aperture sizes and gate and selection settings *est.* |

## Fortified Nubian town (`nubian-fortified`)

Reference: the Meroitic Upper Town at Hamadab in the second to fourth centuries CE, medieval Christian Nubia including Old Dongola, and Old Dongola in the early Funj period. The last example supplies a small house with measured domestic rooms in the former citadel.

| Type | Figure | Value | Source |
|---|---|---|---|
| dongola-two-room-house | Frontage and depth | 5.8–7.2 m frontage and 8–10 m building depth. U178, the larger room of U171/178, is 5.2 × about 5.8 m inside. | [496]; outer bands *est.* |
|  | Plan and fabric | Front living room and narrow rear store. U171/178 is fired brick. Mud brick is common at the site. Flat palm-leaf roofing is the documented Funj-period pattern. | [496] [497]; wall weights and parapet *est.* |
|  | Storeys and heights | One storey, ground 2.4–2.9 m. | *est.*: after [497], not reopened |
|  | Openings and selection | U178 has an entrance 0.85 m wide at its southwest corner. | [496]; door height, higher openings and selection *est.* |
| nubian-barrel-vault-house | Frontage and depth | 6–9 m frontage and 9–12 m building depth. | *est.* |
|  | Plan and fabric | Front room with enclosed service rooms behind. In late Christian Nubia thicker walls supported brick barrel vaults. | [498]; earth cover and one representative barrel for the roof envelope *est.* |
|  | Storeys and heights | One main level. Wall head 2.2–2.6 m, with about 1.2–1.8 m of rise per clear vault in the proposed drawing. The JSON pitch is a 45–55° proxy. | *est.* |
|  | Openings and selection | The documented plan has one entrance. Some rear stores were entered through overhead openings. | [498]; aperture dimensions, trade assignments and selection *est.* |
| hamadab-block-house | Frontage and depth | 12–16 m frontage and 12–16 m building depth. Excavators estimate about 200 m² for some individual households within the blocks. | *est.*: after [499], not reopened |
|  | Plan and fabric | A subdivision of a mud-brick block, with interconnected rooms and occasional larger spaces that may have been open. | [499] [500]; roof form, earth cover and full rectangular envelope *est.* |
|  | Storeys and heights | Probably one storey in the examined block. Model ground 2.5–3.1 m. | *est.*: after [499], [500], not reopened |
|  | Openings and selection | Typical doorways about 0.8 m wide from a street or alley. Spinning and weaving are documented in the residential quarter. | *est.*: after [499], not reopened |
| dongola-ecclesiastics-house | Frontage and depth | House A.106 measures about 10 × 11.4 m. The model treats the 10 m side as the frontage. | [501]; assignment of the street-facing axis *est.* |
|  | Plan and fabric | Four interconnected ground-floor rooms and an upper habitation level of similar area. Wooden ceiling beams were identified in room 4. | [501]; terrace and upper roof cover *est.* |
|  | Storeys and heights | Two. Beam sockets put the ground-floor room height at about 3.6 m. Model ground floor-to-floor 3.7–3.8 m and upper floor 2.4–2.9 m. | [501]; allowance for the floor structure and upper height *est.* |
|  | Openings and selection | Six slits in the south wall of room 4 were 0.16 × about 0.60 m, starting about 2.50 m above the floor. An inner door was 0.81 × 1.90 m. | [501]; applying these openings to the drawn exterior and assigning wealth *est.* |

## Necropolis (`necropolis`)

Reference: the Old Kingdom service settlements of the Giza pyramid complexes and the New Kingdom tomb workers' village at Deir el-Medina. These are dwellings associated with burial grounds. Deir el-Medina is the same physical example already described under `egyptian-planned`.

| Type | Figure | Value | Source |
|---|---|---|---|
| menkaure-temple-apartment | Frontage and depth | 3–5 m front and 5–9 m building depth for a small temple-court unit. Published individual floor areas include 16.80, 38.44 and 49.62 m². | *est.*: after [502], not reopened |
|  | Plan and fabric | Compact mud-brick apartments within the Menkaure Valley Temple court. Part of the accommodation may have served rotating personnel. | [502]; terrace reconstruction and rectangular envelope *est.* |
|  | Storeys and heights | One storey, ground 2.3–2.8 m. | *est.* |
|  | Openings and selection | Doors open into the precinct. The occupants' exact assignments are uncertain. | [502]; opening sizes and placement weights *est.* |
| khentkawes-causeway-house | Frontage and depth | Building E measures 15.70 × 12.05 m, about 189 m². The JSON treats the long side as the frontage. | *est.*: after [502], [503], not reopened |
|  | Plan and fabric | Mud-brick rooms with an open court shared with Building F in an early phase. A later entrance took a zigzag route toward the interior. | [502] [503]; flat earth roof and rectangular roof envelope *est.* |
|  | Storeys and heights | One in the model, ground 2.7–3.3 m. | *est.* |
|  | Openings and selection | Door at the side of the modeled front. Attribution to the official Ireru is an interpretation. | [502] [503]; apertures, wealth band and selection *est.* |

## Indian temple town (`indian-temple`)

Reference: Varanasi, chiefly the 19th and early 20th centuries. The Basphatak house is near Kashi Vishwanath. The weaving houses are a surviving Madanpura tradition recorded in recent fieldwork [504], [505], [506].

| Type | Figure | Value | Source |
|---|---|---|---|
| banarasi-karigar | trade and section | Brick weavers' house. The usual section has a loom at ground level and living space upstairs. The loom and family can have separate entrances. | [504], [505] |
|  | dimensions and roof | Front 4.0–7.0 m, building depth 8.0–12.0 m, terrace, ground 2.8–3.3 m and upper floor 2.6–3.0 m | *est.* |
| luxa-angan | storeys and construction | Two storeys. The table gives 2.75 m floor to floor; the section shows a 5.95 m wall for the two. Brick in lime mortar, limewash over plaster and lime-concrete ceilings. | [506], House 4 |
|  | court and footprint | The open court is 2.0 × 2.7 m inside a 1.0 m gallery. The plot is 91.87 m², the sections 10.44 × 8.8 m. | [506]; front 8.8–10.5 m, minimum lot depth 8.8 m and range 2.7–4.6 m *est.* from the plans |
|  | frontage details | Terrace parapet and openings in the data | *est.* |
| basphatak-chowk-ghar | storeys and construction | Three full storeys and a stair tower (the table says G+3, average height 10.65 m). The sections show a 9.21 m wall for the three: 2.97–3.07 m each. Ground-floor shops, lakhori brick with stone cladding, limewashed plaster and lime-concrete ceilings. | [506], House 3 |
|  | court and footprint | Plan 8.86 × 12.87 m, plot 113.9 m². The effective opening grows from about 2.3 × 2.3 m at ground level to about 3.8 × 3.9 m on the second upper floor. | [506]; front 8.86–12.9 m from the plan, range 2.7–4.4 m, porch depth and the single court interval *est.* from these drawings |
| kashmiri-mal-haveli | status and elevation | Three-storey mansion in Siddheshwari Gali. Carved columns and arches, walls reported at about 0.76 m thick, and entrances at opposite ends. | [507], local report on the ruin |
|  | openings and stair | Main door reported at about 0.91 × 1.83 m, stone stair about 1.52 m wide, and screened openings on the lane. | [507] |
|  | footprint and section | Front 24.0–42.0 m and minimum lot depth 26.0 m are provisional bounds for a house with multiple halls. The court arrangement, range depths, roof and storey heights are provisional. | *est.* |
| all | selection and minor details | Wealth bands, zone weights, unmeasured openings and bays, roof access and hearth placement | *est.* |

## Dravidian temple town (`dravidian-temple`)

Reference: the Kaveri temple settlements around Kumbakonam, with modest Tamil houses from village surveys and merchant houses of Chettinad, chiefly 1850–1940. The dimensions come from standing traditions in Tamil Nadu. The assembled evidence gives regional comparators for the rings of Madurai [508]–[509], [510].

| Type | Figure | Value | Source |
|---|---|---|---|
| thinnai-kutcha | small house and street porch | A two-room mud house about 4.5 × 6.0 m including the porch. The covered front platforms and the passage between them occupy about a quarter of its area. The drawing shows a hipped thatch roof. | *est.*: after [508], not reopened |
|  | local comparison | A surveyed linear house has a 4.0 × 2.3 m verandah, a hall of 3.0 × 4.4 m and a coconut-leaf roof on bamboo. Its walls are brick with stucco. | *est.*: after [511], not reopened |
|  | model limits | Front 4.5–5.0 m, covered range 4.5–7.0 m, porch 1.5–2.3 m, one level at 2.2–2.6 m and roof pitch 42–52° | *est.*: after [508], [511], not reopened |
| agraharam-muttram | frontage and plot | Tippirajapuram fronts of 7.32, 7.92 and 9.14 m. Backyards run 18.29–27.43 m. | [512], section 22.5; lot minimum 29.0 m *est.* from the backyard and front accommodation |
|  | court and section | Kumbakonam case: first court 5.63 × 2.05 m, second 3.65 × 2.05 m, both listed at 2.28 m high. Rooms in table 2 are 3.65 m high. | *est.*: after [513], not reopened |
|  | plan and materials | Attached row, right-hand entrance in Tippirajapuram, thinnai at the street, rooms and kitchen in successive kattus, open muttram under inward slopes. The Pudaiyalur survey gives brick party walls, wooden entrance posts and pot tiles. | [511], [512] |
| chettiar-valavu | frontage and depth | A measured plan is reported as 22.25 × 62.36 m. Another published plan labels the main valavu 13.72 × 4.57 m. | *est.*: the plan sizes of [514] and [510] were not found |
|  | plan and materials | Merchant house with successive courts, brick and lime plaster, tiled slopes and covered court walks. The measured house has single-height and two-level parts. | [514], [509] |
|  | heights | A two-level section gives the plinth at 0.10 m, first floor at 3.89 m and roof level at 7.65 m. The ground-to-first interval above the plinth is 3.79 m. | [514], zone 4; variation across ranges and upper floor-to-eaves height *est.* |
| all | selection and minor details | Remaining porch and gallery depths, door and window sizes, roof pitches, weights, wealth and zone shares | *est.* |

## Rajput fort town (`rajput-fort`)

Reference: Jaisalmer, chiefly the standing 19th-century fabric and the older fort-house tradition recorded in the architectural surveys. The modest types come from Vinod Gupta's survey. The mansion evidence includes Hotel Suraj, Nathmal Ji and the Patwa houses [515]–[516].

| Type | Figure | Value | Source |
|---|---|---|---|
| jaisalmer-chowk | form and place | One-storey house at the periphery, with a room, a verandah and a court. A larger variant adds a front verandah or a side room. Poor houses use rough stone, mud mortar and mud finish. | [515], figure 5 |
|  | dimensions | Front 4.0–7.0 m, lot minimum 8.0 m, range 2.5–3.5 m, court 2.0–3.5 m, and ground floor 2.6–3.0 m | *est.* |
| jaisalmer-jharokha | form | Two or three storeys in middle-income houses. The lower plan resembles the small court house. Rooms and small terraces are added above, with a street balcony at the first upper floor. | [515], figure 6 |
|  | dimensions | Front 5.5–10.0 m, lot minimum 12.0 m, ranges 2.8–4.0 m, court 2.0–4.0 m, heights 2.6–3.3 m, balcony depth 0.45–0.75 m | *est.* |
| jaisalmer-haveli | court and occupants | Mansion built for rich merchants or court families. The central court is surrounded by rooms or verandahs. The fronts can have bracketed stone jharokhas with pierced screens. | [515], [517], [516] |
|  | dimensions | Hotel Suraj has a court about 5.0 × 3.0 m, timber beam spans of 3.0–4.0 m and a plinth just above 1.0 m. | *est.*: after [518], not reopened |
|  | storeys | Three, four or five above ground | [515] gives four or five for its mansion class, [517] records three at Nathmal Ji and [516] records five for the Patwa example; weights *est.* |
| all | roof and walls | Gupta records local stone walls, older decks with timber and 0.45–0.60 m of earth, and stone slabs in some later decks. Mud plaster finishes the roof. Matthews records mud plaster on Hotel Suraj before the concrete replacement. | *est.*: after [515], [518], not reopened |
| all | selection and minor details | Wealth and zone weights, parapet and stair-head values, minor opening sizes and undocumented occupations | *est.* |

## Indus planned town (`indus-planned`)

Reference: Mature Harappan Mohenjo-daro, about 2600–1900 BCE. The named excavation examples come from separate blocks and phases. They give a range of city house scales [519]–[520].

| Type | Figure | Value | Source |
|---|---|---|---|
| mohenjo-daro-small-house | size and plan | Dikshit gives a small house of about 8.23 × 9.14 m with four or five living rooms. Marshall separately records some units of two rooms or fewer. | *est.*: after [519], not reopened; [521] records two-room units |
| all | wall and access | Fired brick in the city houses, with mud brick also used in construction. A multiroom house commonly uses a private court and access from a side street. | [519], [521], [522] |
| mohenjo-daro-court-house | footprint and court | Mackay's House III measures 17.68 × 12.60 m at entrance level. Its probable entrance court measures 10.34 × 4.47 m. | [523], printed page 104 |
|  | doorway and possible shop | Main entrance about 1.19 m wide, around the corner from the main façade. Another room, accessible only from outside, may have been a shop. | [523] |
| mohenjo-daro-great-house | footprint and court | HR House VIII: street front 25.91 m, depth 29.57 m, court roughly 9.75 m square. The lane door was narrowed to 2.29 m. | [521], chapter on buildings; front and court intervals *est.* around these figures |
|  | upper floor and fittings | Rooms at ground and upper levels around the court. There is a porter’s lodge near the entrance, a well, a bathing space and brick drainage. | [521] |
| all | roof and storeys | Terracotta models show flat roofs with one and two storeys. Excavated stair and drainage evidence supports upper use in larger houses. | [521], [522] |
| all | model assumptions | Floor-to-floor heights, minor opening sizes, flat-roof parapets, stair-head chances, range depths, lot and wealth bounds beyond the examples and zone weights | *est.* |
| all | trades and wealth | Household buildings occur with pottery, shell, stone and copper working. Floor area gives an imperfect proxy for wealth. | [522], [520]; assignment of the craft uses to the middle-scale court type and the numerical wealth bands *est.* |

## Himalayan terraces (`himalayan-terraces`)

Reference: Old Leh and the dry Ladakhi countryside, chiefly 19th- and early 20th-century fabric, with older house traditions. Leh supplies the alleys and the rabsal houses. The enclosed livestock yard comes from the Ladakhi rural-house survey [524]–[525].

| Type | Figure | Value | Source |
|---|---|---|---|
| leh-khangpa | residents and section | Ordinary Leh housing included farm workers and craftspeople. Stock or stores occupied the low ground floor, with few openings. Adobe and rough stone were used with timber and an earth roof. | [524], [526], [525] |
|  | storeys and heights | Khirze House has two storeys, recorded at 2.30 m and 2.50 m. The local housing guide also records the two-level form. | *est.*: after [526], [525], not reopened |
|  | footprint and frontage | Front 5.5–10.0 m, range 7.0–11.0 m, minimum lot depth 9.0 m. These are compact alley-house estimates. Khirze's published floor area was left as an area because it does not identify a street frontage. | *est.* |
| ladakhi-rabsal | occupants and elevation | Decorated timber balconies for wealthy trading and aristocratic households. The Sofi trading family's house has two storeys. Munshi and Choskor illustrate decorated upper reception spaces. | [524], [527] |
|  | dimensions | Front 8.5–16.0 m, range 8.0–13.0 m, ground 2.3–2.6 m and upper storeys 2.5–2.8 m. The oriel stands 0.6–0.9 m out. | *est.*: after [526], not reopened |
| ladakhi-khangpa-yard | rural section and use | Two-level house, livestock and storage below, kitchen and family rooms above. The published plan shows a yard for cattle. The roof is used for work and storage. | [528], figure 7, [525] |
|  | dimensions | Lot front 12.0–24.0 m, minimum depth 18.0 m, main body 8.0–13.0 × 7.0–10.0 m, ground 2.2–2.5 m and upper level 2.4–2.8 m | *est.* |
| all | selection and minor details | Parapets, openings, upper balcony share, yard gap, width limits, material weights, roof access, wealth bands and zone weights | *est.* |

## Tibetan monastic town (`tibetan-monastery`)

Reference: historic Barkhor and adjoining old Lhasa, chiefly the 17th to early 20th centuries. This is the lay housing of a town organised around religious institutions, including ordinary courtyards formerly let by temples [529], [530]. A monk's cell or a lama's institutional residence requires its own household or institution model.

| Type | Figure | Value | Source |
|---|---|---|---|
| tsong-khang | usage and storeys | Small shop at ground level with the owner's living floor above. The Beijing Tsong-khang section shows two levels. | [529] |
|  | dimensions | Front 4.0–10.0 m, range 6.0–10.0 m and lot minimum 6.0 m | [531] reports individual Tibetan dwelling widths of 4.0, 6.0, 8.0 and 10.0 m; use as a shop-house band and all depth limits *est.* |
| gora | plan and storeys | Two or three storeys in ordinary courtyard compounds. Several courts can connect. Tadongshar has three surveyed levels and an arga roof. | [529], [530], [532] |
|  | plan dimensions | Compound front 12.0–20.0 m, lot minimum 14.0 m, single model court 3.0–6.0 m, range 2.5–4.0 m | *est.* |
| zim-sha | estate section | Noble house with a three-storey main block, two-storey outer block, a central gate and top-floor rooms with broad windows. The lower floors include storage, stables and service rooms. | [529], Pomdatsang section |
|  | plan dimensions | Front 18.0–30.0 m, lot minimum 20.0 m, court 5.0–9.0 m and range 3.0–5.0 m | *est.* |
| all | construction | Stone and earth with timber, flat earthen roofs and visibly battered outer walls. Surveyed Barkhor walls are about 0.40–0.80 m thick. The ordinary roof is often arga. | *est.*: after [529], [530], [532], not reopened |
| all | heights | A Tibetan dwelling account gives 2.20 m clear inside and a 2.0 m column grid. The model uses floor-to-floor heights of 2.4–2.9 m for modest dwellings and 2.6–3.2 m for the noble house. | [531]; conversion to those floor-to-floor bands and the use of the column grid for bay spacing *est.* |
| all | selection and minor details | Parapets, openings and weights, wealth, zone weights, gallery depth and stair-head chances | *est.* |

## Khmer (`khmer`)

Reference: Angkor Thom and the Greater Angkor region, 12th to early 14th century. The medieval evidence establishes raised dwellings and a distinction between thatched common houses and selectively tiled elite residences. Later Cambodian surveys supply the timber forms and physical dimensions. [533] [534] [535] [536] [537]

| Type | Figure | Value | Source |
|---|---|---|---|
| phteah-rong | body | 4 × 6 m | [535] gives 4 × 6 m to 6 × 10 m for the traditional house. Giving the small end to the poor, the short side as front and the move to Angkor are *est.* |
|  | form and storeys | One raised living storey. Plain gable. The rông has an undivided interior. | [534] [537] |
|  | walls and cover | Palm-leaf mats on a timber frame. Thatch roof. | Mats [535], commoners' thatch [533]. `wattle` stands in for leaf matting, *est.* |
|  | lift, ground, storey | 2.2–3.0 m above grade. 2–2.2 m from living floor to eaves, repeated for the storey field. | Typical lift 3 m on the coast [535]; lower limit and storey *est.* |
|  | pitch, ridge, bay, door, window | 34–37°. Across the street. 1.8 m. 0.85 × 1.8 m. 0.65 × 0.75 m. | *est.* |
| phteah-rong-doeung | body | 5 × 9 m | Commoner's house built in 1886, table 1 [536]. The survey does not name its type. Reading it as a rông doeung, short side as front, is *est.* |
|  | form and storeys | One raised living storey, gable roof, awning on the short front (a real doeung also has a rear awning), kitchen behind. Farm households. Houses of this family surveyed by APSARA date from the early 20th century to the 1940s. | [537] |
|  | walls and cover | Bamboo wickerwork on the poorer house, boards on the better one. Thatch. | Bamboo wickerwork and original thatch on the measured house [536]; boards in more sophisticated houses [535]; wealth bands *est.* |
|  | heights | 5.5 m high overall. The model uses a 1.6–1.8 m lift and 2.1–2.2 m to the eaves. | Overall height [536]; the division *est.* |
|  | pitch, ridge, bay, door, window, porch depth | 35–37°. Across. 2 m. 0.9 × 1.9 m. 0.8 × 0.95 m. 1.2–1.5 m. | *est.* |
| phteah-keung | body | 6 × 11.8 m | High-ranking house built in 1866, table 2 [536]. The survey does not name its type. Orientation and transfer to an elite pavilion at Angkor are *est.* |
|  | form and storeys | One living storey raised over an open undercroft. Upper gable with two slopes and lower roof with four slopes. | [537], fig. 11 |
|  | walls and cover | Wood boards. Tile on the main sleeping pavilion. | Boards and tile on the measured high-rank house [536]. At Angkor the main bedroom and family shrine could have tile. The rest of the residence had thatch. [533] |
|  | heights | The surveyed high-rank house is 7 m high overall. The model uses a 2.8 m lift and 2.2–2.3 m to the eaves. The storey field repeats 2.2–2.3 m. | Overall height [536]. The division of the height is *est.* |
|  | pitch, ridge, bay, door, window, eaves | 32–34° for the single-slope approximation. Across. 2 m. 1 × 2 m. 0.85 × 1.1 m. 0.9 m. | *est.* |
| all | lot size and use | Lot fronts 4–40, 5.5–40 and 7–40 m. Depths 6–200, 11–200 and 12–200 m. Wealth 0–0.55, 0–1 and 0.55–1. Wide or deep lots keep open working or garden space around a fixed house. | House and living space on the same mound [538]. Eligibility limits and wealth bands *est.* |
| all | who | all ordinary trades | *est.* |

## Bagan (`bagan`)

Reference: the 11th- to 13th-century royal city of Pagan and the Bagan plain. Postholes and earth floors are recorded at Shwe Creek and Otein Taung. A depiction at Ananda shows a small raised house. The measured houses below come from the later villages around Bagan. *Ein* is Burmese for house. [539] [540] [541]

| Type | Figure | Value | Source |
|---|---|---|---|
| ein-east-pwa-saw | body | 5.6 × 4.26 m. The separately described veranda is 5.6 × 2.7 m. | House 3, East Pwa Saw [539]. The veranda shares the 5.6 m side. The model keeps the reported house rectangle because the account leaves the relationship between the two depth measurements unclear. |
|  | walls and cover | Woven bamboo panels and bamboo thatch. | [539] |
|  | section | One room on swept earth, with a raised sleeping platform inside. | [539] |
|  | bay | 2.5 m | Post spacing about 8 feet, usually 8–10 feet, in central Myanmar [542] |
|  | ground, storey, pitch, ridge, door, window | 2.2–2.5 m. 2.2–2.5 m. 38–46°. Across. 0.85 × 1.85 m. 0.7 × 0.8 m. | *est.* A tradition of a roof as high as the walls [542] agrees with a steep roof |
| ein-minnanthu | body | 6.5 × 5.4 m enclosed. | Survey measurements in the text, rounded there to tenths of a metre [539], fig. 4.56 |
|  | veranda and kitchen | 4.4 m veranda depth. Separate 2.7 × 2.9 m kitchen at the side. | [539], figs. 4.52 and 4.56 and accompanying text |
|  | section | One raised living storey. Sleeping platform above the living floor. Model lift 0.9–1.2 m. | [539]. The Minnanthu lift is unmeasured. Model limits are *est.*, informed by the 0.914 and 1.143 m clearances at East Pwa Saw. |
|  | walls and cover | Woven bamboo panels, timber posts, toddy-palm leaves. | [539] |
|  | bay | 2.5 m | [542] |
|  | ground, storey, pitch, ridge, door, window | 2.3–2.6 m. 2.3–2.6 m. 38–46°. Across. 0.9 × 1.95 m. 0.8 × 0.95 m. | *est.* |
| ein-the-pyin-taw | roofed footprint | 9.1 × 12.8 m, including the 6.4 m deep front veranda. | [539], fig. 4.3 and accompanying text |
|  | plan and storeys | Earth floor through the veranda and part of the enclosure. Raised living platform, partial upper sleeping floor, cooking corner on the veranda. The model stores one full storey and the gross roofed footprint. | [539] |
|  | walls and cover | Woven bamboo walls where enclosed, timber posts, toddy-palm leaves on both parts. | [539] |
|  | bay | 2.7 m | [542] |
|  | ground, storey, pitch, ridge, door, window | 2.4–2.7 m. 2.3–2.6 m. 38–46°. Across. 1 × 2 m. 0.85 × 1 m. | *est.* |
| all | lot size and use | Fenced lots 14–40 m wide. Depths 7–200, 10–200 and 16–200 m. Wealth 0–0.55, 0–1 and 0.55–1. Excess ground is yard, storage or garden. | Zee Oo's compound sides are 17.7–31.7 m. Ten surveyed compounds averaged 760.7 m² and their buildings covered about 18% on average. Gardens and fence-line storage are recorded. Frontage limits, depth limits, gate placement, body spacing, optional kitchen frequency and wealth bands *est.* [539] |
| all | who | all ordinary trades | *est.* |
| all | modern check | Measured Bamar timber houses in three villages, one of them Minnanthu: plan modules of 17.5 × 24, 24 × 24 and 25 × 18 ft (5.3–7.6 m), bays of 6–9 ft (1.8–2.7 m), post footings 0.46 m, one fenced site about 19 × 15 m. The paper does not tie each drawing to a village; many of these houses have two storeys and metal roofs today. | [543] |

## Javanese courts (`javanese-courts`)

Reference: the Mataram court-town tradition at Kotagede, with documented houses and halls from the late 18th to mid-20th century. Wates supplies the measured limasan. The compact kampung uses an East Javanese comparison for its size. [544] [545] [546] [547] [548] [549]

| Type | Figure | Value | Source |
|---|---|---|---|
| omah-kampung | body | 5 × 10 m. | The Tengger survey gives 5–6 m frontages and about 10 m length [545], not reopened by the review. Transfer to Kotagede is *est.* |
|  | form and storeys | Simple gable over one domestic level. Small houses use the kampung roof. | [544] [545] [546] |
|  | walls and cover | Woven bamboo for the poorer house, boards for the better one. Clay tile. | Woven bamboo and wood walls in Kotagede [542]; tile [546]; wealth bands *est.* |
|  | heights | Ground and storey 2.4–2.6 m. A Kotagede kampung pavilion has 2.5 m posts and an overall height of 4.5 m. | Posts of 2.5 m and a 4.5 m roof top, Jatmiko's kampung pendapa, [549] table 2. Transfer to the dwelling is *est.* |
|  | pitch, ridge, bay, door, window | 37–40°. Across. 1.8 m. 0.9 × 1.9 m. 0.75 × 0.9 m. | *est.* |
| omah-limasan | body | 8.61 × 9.68 m at Budi Santoso 2. Budi Santoso 1 is 8.76 × 9.23 m. The model keeps the dimensions of house 2. | [547] |
|  | form and fabric | One domestic level. Rectangular hip-roofed body, clay tiles and original wooden gebyog panels. House 2 has a limasan pacul gowang roof and a small front emper within the surveyed envelope. | [546] [547] |
|  | openings | Front door 1.23 × 2.10 m. Window module 0.91 × 0.84 m. | [547]. The window is measured on the west wall. Its use as the front module is *est.* |
|  | heights | Ground and storey 2.5–3.0 m. Floor 0.2–0.3 m above grade. | *est.* The first draft took 3.25 m porch posts from [547], which the review could not open; Kotagede sections show outer eaves of 2.0–2.5 m and inner ones of 3.0–3.5 m [542] |
|  | pitch, ridge, bay | 23–29° for the hip approximation. Along. 2.72 m as a façade bay. | Pitch and ridge *est.*. The 2.72 m post interval is measured at the emper [547]. Transfer to the façade is *est.* |
| omah-joglo | residential body | Omah UGM dalem: 8.9 × 9.65 m, oriented by the front and side gaps. | [548] |
|  | Kotagede comparison | Dalem 8.24 × 6.56 m with a 2.14 m front gallery and an 8.24 × 7.10 m open hall; another 7.15 × 8.4 m, gallery 2.66 m, hall 8.4 × 7.3 m, side ranges 6.2 × 9.9 and 4.1 × 9.9 m. Both lie a little under the model's 8.9 × 9.65 m. | Heritage records [550] [551]; [552] shows the same plan under a limasan roof |
|  | compound layout | Open pendapa in front, 8.96 × 8.20 m. A 2.2 m longkangan separates the pendapa from the dalem. There are side ranges and service space beyond. | [548] |
|  | dimensions check | Dalem 9.65 × 8.9 m, pendapa 8.96 × 8.20 m, passage 2.2 m, confirmed in the review. | [548] |
|  | storeys and fabric | One enclosed living level in the dalem. Teak framing and wooden panels under a tiled joglo roof. The roof rises above four central posts. | [546] [547] [548] [549] |
|  | heights | Eaves 2.35–2.5 m. Floor lift 0.3–0.35 m. Roof top about 6–7 m. | Outer posts of the pendapa 2.36 m, four central posts 3 m, level differences 0.30–0.35 m [548]; roof tops of six measured pavilions 6.3–7.2 m [549]; pendapa 6–7 m [542]. Giving the outer post height to the dalem wall is *est.* |
|  | pitch, ridge, bay, door, window | 40–45° for the single-slope silhouette, which gives a roof top near 6.5 m. Along. 2.25 m. 1.2 × 2.1 m. 0.95 × 1.15 m. | *est.* |
| all | lot size and use | Lot fronts 5–40, 9–40 and 10–40 m. Depths 10–200, 10–200 and 22–200 m. Wealth 0–1, 0.2–0.9 and 0.55–1. The narrow house can stand on a larger lot with its yard. The joglo stands behind a wall and gate. | Small yards, street-facing walls and gated houses of prominent households [553]. Broad lots with room for other buildings [548]. The limits and wealth bands are *est.* |
| all | who | all ordinary trades | *est.* |

## Germanic village (`barbarian`)

Reference: Feddersen Wierde on the German North Sea coast, principally the first to fourth centuries AD. Styding in southern Jutland provides a separate comparison for the byre house. [554], [555], [556]

| Type | Figure | Value | Source |
|---|---|---|---|
| handwerkerhaus-wierde | body | 5–5.5 m × 10–14 m | *est.* after Haarnagel's craft houses; the synthesis refused the reading |
|  | use | A small dwelling with craft work beside the hearth. | [555]; room shares *est.* |
| wohnstallhaus-wierde | body | 5.8–6.0 m × 18–22 m | Three-aisled byre houses about 20 × 5 m at Feddersen Wierde [556]; main houses 19–22 × about 5 m at Styding [554] p. 6. The 5.8–6.0 m width is *est.* |
|  | plan | Two post rows. Living end with the hearth, byre at the other end, side doors between. | Three-aisled byre house [556]; door positions *est.* |
| herrenhof-wohnhalle | body | 6.30 m × 23.10 m | *est.* after the residential hall of the excavation synthesis, not opened |
|  | plan | A continuous three-aisled hall without livestock stalls or transverse room divisions | *est.* |
| all | walls | Wattle in a post frame, with clay daub attested in collapsed walling | Wattle daubed with clay [556]; the same finish for the hall *est.* |
|  | storeys and heights | One occupied level. Wall heads at 1.25–1.55 m for the two small types and 1.4–1.6 m for the hall. The nominal upper-storey value is 2.0–2.4 m. | [557], quoting Haarnagel's published wall-height interpretation was above 1.0 m and below about 1.5–1.6 m. Exact bands, hall height and unused upper-storey value *est.* |
|  | roof | Gable, ridge along the building's long axis, 45–55 degrees, thatch | *est.* |
|  | openings and hearth | A blind modelled street face apart from one door, 0.85 × 1.1 m. Bay 2.0 m, eaves 0.45 m. The paired side doors and the byre door belong on their own faces. | [557]; door size, bay, eaves and one-face representation *est.* |
|  | lot fit | Detached houses, each on its own mound and later in farmyards grouped on the shared mound. | Mounds for single houses, then joined [556]; limits and wealth bands *est.* |
|  | households | One household under each roof, people and cattle together in the byre house. About 300 people and 26 byre houses at the height of the village. | [556]; one household per house *est.* |
|  | who | Ordinary farm and craft trades, with the elite household represented at the residential hall | *est.* |

## Norse farmstead cluster (`barbarian-norse`)

Reference: Viking Age farms at Vorbasse, Jutland, in the eighth to tenth centuries, and at Skeie on Hundvåg, southwest Norway, in the late ninth to tenth centuries. These are two regional examples of a farmstead tradition. [558], [559], [560]

| Type | Figure | Value | Source |
|---|---|---|---|
| skeie-langhus | body | 4.0 m × 17.5 m | *est.* after House II at Skeie; the regional study could not be opened. A comparison: a house about 15 m long and 6 m wide at Haugsted [560] |
|  | plan | Three-aisled house on open farm ground. The narrow end faces the model street. | *est.* |
| vorbasse-langhus | body | 6–7 m × about 30 m | About 30 m at Vorbasse [558], [559]. A wider comparison is the 7 m mid-body span of the 36.5 m farm longhouse near Jelling [560]. The encoded width range at Vorbasse is *est.* |
|  | plan | Slightly bowed long sides with two doors offset from each other, byre at the east end. Main house in the middle of the fenced holding, small houses inside the fence, weaving huts towards the road. | [558] pp. 55–56, [559] pp. 83–84 |
|  | weaving pit house | A 3.0 × 2.5 m workshop, with a floor about 0.2 m below grade in the measured comparison | Vorbasse loom weights and location [558], [559]. Dimensions and gable entry are from Viborg Vestermark [561]. Applying the comparison at Vorbasse and the 38–45 degree roof and visible wattle screen are *est.* |

## Norse ring fortress (`norse-ringfort`)

Reference: Trelleborg near Slagelse, Zealand, around AD 980. The houses served the garrison and its households. The inner and outer wards are two positions in one fortress. [562], [563], [556]

| Type | Figure | Value | Source |
|---|---|---|---|
| trelleborghus-hovedborg | body | 29.21–29.59 m × about 8 m at mid-body | 29.42 m long [556]; 29.6 m and about 8 m at mid-body [564] p. 23. Nearly 30 × 8 m [562] |
|  | plan | Four blocks of four detached houses. Each house has bowed sides, straight gables, an approximately 18 m central hall and two shorter end rooms. | [564] p. 23, [562], [556] |
| trelleborghus-forborg | body | About 26.33 m long, with a modelled mid-body width of 7–8 m | 26.33 m long [556]; width *est.* |
|  | place | Houses of the outer ward, long axis pointing at the centre of the fort, two of them beside the road. One source counts fifteen, another fourteen. | [562], [556] |

## Irish ringfort (`barbarian-celtic`)

Reference: early medieval Irish raths, principally the sixth to ninth centuries AD. The main footprint comparisons are Lisleagh in Cork and the rural-house survey. Deer Park Farms in Antrim supplies evidence on wattle construction and doorway height. [565], [566], [567]

| Type | Figure | Value | Source |
|---|---|---|---|
| rath-small-roundhouse | body | 4–5 m in diameter | Houses of ringfort dwellers 3.5–7 m across [566]; one of 4.3 m [565]. The 4–5 m class is *est.* |
| rath-large-roundhouse | body | 6–8 m in diameter | 5–8 m in the Cork excavations [565] p. 12; up to 7 m [566]. The 6–8 m class is *est.* |

## Celtic oppidum (`celtic-oppidum`)

Reference: the Late La Tène oppidum of Corent in the Auvergne, late second to mid-first century BC. The types represent its timber domestic and craft quarters and one hall of the market complex. [568], [569], [570]

| Type | Figure | Value | Source |
|---|---|---|---|
| maison-sur-poteaux-corent | body | 4.0 × 4.0 m | *est.* |
| maison-sur-radier-corent | body | About 6 × 10 m | *est.* |
| maison-aristocratique-corent | body | At least 8 × 10 m | Building H, state Ia. The data uses the excavated lower bounds. [568] section 5.2 |
|  | interior and use | A hearth and a storage cellar, with high-status finds in the building group | [568] section 5.2 |
|  | storeys | Two tiers in the drawing | *est.* |
| halle-sur-cour-corent | body | Hall C6, phase Ia, about 19 m along the market by 5.5 m deep | [569] pp. 20–22 and fig. 8 |
|  | function | Shared hall at an open market court. Excavated subdivisions, working pits, storage, doors and selling spaces. Some shops also served as living quarters. | [569] pp. 116–119, [570] |
|  | cells | 4.75 m per unit as four divisions of the 19 m hall. Door 1.0 × 1.9 m, one level at 2.8–3.3 m. | *est.* |
| all | walls and roofs | Timber frame with earth or wattle infill. Vegetal gables at 40–50 degrees, with the hall ridge parallel to the market front. | Posts, sill trenches, daub and possible vegetal cover [569], [570]. Exact roof shape, ridge, pitch and application across the four types *est.* |
| all | fronts | Small house door 0.8 × 1.7 m. Ordinary door 0.9 × 1.85 m. Rich door 1.0 × 1.95 m. Bay 2.0 m for houses. Eaves 0.45 m. The modelled houses have sparse wall openings. | *est.* |
| all | households | One family per house; in the market halls the craftsmen and traders lived behind their selling place. | [570]; one family per house *est.* |

## Iroquoian longhouse village (`native-iroquoian`)

Reference: Southern Ontario, chiefly the 14th to 16th centuries. Mantle and Wiacek supply the measured houses.

| Type | Figure | Value | Source |
|---|---|---|---|
| iroquoian-short-longhouse | body | 5.4–8 × 10–30 m. Mantle houses run from under 10 m to about 55 m long, half of them under about 23 m; widths 5.4–8 m, mostly near 7.3 m. Wiacek houses 6 and 7: 6.6 × 10.3 and 5.5 × 10.4 m | [571] [572] |
| iroquoian-extended-longhouse | body | 6.4–8 × 30–55.5 m. About one Mantle measurement in four passes 30 m, the longest 55.5 m. Wiacek house 3: 7.5–7.9 × at least 43.6 m | [571] [572] |

## Northwest Coast plank-house village (`pnw-plank-village`)

Reference: Haida Gwaii, SGang Gwaay and Ḵung, 18th and 19th centuries.

| Type | Figure | Value | Source |
|---|---|---|---|
| haida-plank-house | body | 7.62–11.28 × 9.14–16.76 m | *est.*; the series of house sizes this came from could not be opened. Dawson gives houses often 40–50 ft a side (12–15 m), so this type is the small end |
| haida-plank-house | height and pitch | Eaves 2–2.75 m, pitch 10–15° | [573]; limits *est.* |
| haida-plank-house-sgang-gwaay | body and pit | House 3: 14.1 × 14.85 m, pit 9.45 × 9.9 m, 1.8 m deep in two steps. Which side is the front is taken, not read | [574]; front side *est.* |
| haida-plank-house-sgang-gwaay | elevation | Side walls 3.5 m, ridge 5.03 m, estimated by the authors from a drawing of a comparable house; pitch about 12° | [574]; pitch *est.* |
| haida-plank-house-kung | body | 54 ft 6 in across the front, 47 ft 8 in deep: 16.6 × 14.5 m | [573] |
| haida-plank-house-kung | elevation | Eaves 3.25 m, ridge 5.03 m, pitch about 12° | [573]; derived values *est.* |
| all | structure | Posts and beams, cedar plank walls, a low gable to the shore, roof planks or bark weighted with stones | [574] [575] |
| all | hearth | A fire in the middle of the floor, in the pit where there is one, under a smoke opening with a movable shutter. More than one fire where several families lived. Pits 6–8 ft deep with one or two steps in the older houses | [574] [573] [575] |
| all | door | One doorway in the front, often through the base of the frontal pole. 0.75 × 1.05 m, no windows | [575]; size, windows and bay *est.* |
| all | households | Several related families under one elder: a chief or head, his family and his brothers' families, sometimes 30 or 40 people | [573] [575] |
| all | placing and spacing | One row facing the beach, just above high water, the shore in front serving as the street. Houses close, often touching; two rows only where room is short | [575] |
| all | lots | Fronts 8–24 m (small), 14.1–24 m (SGang Gwaay), 16.61–24 m (Ḵung); depth at least 10, 15, 15 m | *est.* |
| all | who, wealth, zone shares | Coastal household roles; `patrician` stands for chiefly households. The largest house from wealth 0.55 | *est.* |

## Guaraní village (`guarani-village`)

Reference: Eastern Paraguay and the Paraguay–Paraná basin: the óga guasu of the contact period, and a chief's house seen by Rengger in the early 19th century.

| Type | Figure | Value | Source |
|---|---|---|---|
| oga-guasu | body | 5–6 × 20–50 m, end as front. Reported as 5–6 × 50 m, as up to 4.5 × 50 m, and as about 5 × 50 m | [576] [577]; the 20 m lower end *est.* |
| oga-guasu | elevation | A long vault of poles under palm leaves or bark, about 3.5 m high, reaching the ground. The `ground` of 1 m and the pitch are drawing values | [577]; drawing values *est.* |
| oga-guasu | openings | One account: a single entry of 0.75 × 0.75 m without a door. Another: three doors | [577] [576]; which face carries it *est.* |
| oga-guasu | households and village | Four or five families tied to one chief in each house; four to eight houses make a village | [577] |
| oga-guasu-rengger | body | About 50 × 25 French feet, roughly 16 × 8 m | [578]; the metric conversion (0.32 m per foot) *est.* |
| oga-guasu-rengger | envelope and entry | Two rows of canes leaning together as a tent, reaching the ground, covered with palm and banana leaves, straw and reeds. One square hole 2.5 ft high at ground level in a long side, the only entry; walls of the same make close the ends | [578] |
| oga-guasu-rengger | pitch | 40–50°, drawing bay 2 m | *est.* |

## Māori pā (`maori-pa`)

Reference: Mangakaware 2, Waikato, late pre-contact; early European descriptions for what stood above the floors.

| Type | Figure | Value | Source |
|---|---|---|---|
| wharepuni-thatch | body | 3 × 2.8 m, House 1, used in four phases, the last perhaps as a cooking house | [579] |
| wharepuni-slab | body | 6 × 2.2 m, slab walls; 2.2 m taken as the front | [579]; orientation *est.* |

## Budj Bim (`budj-bim`)

Reference: Gunditjmara Country at Tae Rak (Lake Condah), south-west Victoria.

| Type | Figure | Value | Source |
|---|---|---|---|
| wuurn | body | 3–4 m across, C or U shaped in plan | *est.*; shape [580] |
| wuurn-large | body | 4–5 m across. A stone circle up to 5 m across marks a house | [581]; the 4 m division *est.* |

## Gnomish (`gnomish`), × 0.6

Reference: Amsterdam, 17th century. The engine asks for tall narrow brick houses on canals.

| Type | Figure | Value | Source |
|---|---|---|---|
| grachtenhuis | frontage | 3–4.4 m, taken up to 6.5 m | Lots of 18, 20, 22, 24 and 26 feet of 0.2813 m: 5.1 to 7.3 m [582]; above 4.4 m *est.* |
|  | back house | lower wing | Houses behind joined to the main house [583]; share and sizes *est.* |
|  | wall | brick | [583] |
|  | gable, hoist, 3 to 5 storeys |  | *est.* |
| breed-grachtenhuis | frontage | 6–9 m | House on two lots [582]: 10.1 to 14.6 m |
|  | form | ridge along the street, door in the middle | *est.* |
| pakhuis | depth | 14–24 m | Warehouses much deeper than houses, up to 40 m [582]; lower limit *est.* |
|  | low storeys, shuttered hatches, segmental arches |  | *est.* |
| all | heights, pitch, depth of the houses, windows |  | *est.* |

## Goblin warren (`goblin-warren`), × 0.75

Reference: eastern England, 5th to 8th century.

| Type | Figure | Value | Source |
|---|---|---|---|
| grubenhaus | pit | 2.8–3.3 by 2–2.6 m, 0.45–0.7 m deep | West Stow: 3.7–4.44 by 2.72–3.5 m, 0.58–0.97 m deep [258] |
|  | outside | 2.6–4.2 by 2.2–3.4 m | The pit and a margin, *est.* |
|  | posts | two, at the ends of the ridge | Sometimes none, four or six [258] |
| grubenhaus-large | pit | up to 5.6 by 3.6 m | West Heslerton: 1.5 by 1 to 7.5 by 4.75 m, up to 1.6 m deep [584] |
|  | outside | 5.4–6.4 by 3.6–4.4 m | The pit and a margin, *est.* |

## Roman core (`roman-core`)

Reference: Pompeii and Herculaneum to 79, Ostia in the 2nd century; London before 100 for the long houses of a colonial town, which is what our castrum is.

| Type | Figure | Value | Source |
|---|---|---|---|
| taberna | width of a shop, depth | 4.5 m, 3.9–7 m | Three shops: 4.50 x 4.20, 4.55 x 6.60, 4.02 x 3.92 m [585]; smallest outlines, tenth and quarter: 4.0 and 4.8 x 5.5 and 7.0 m [586] |
|  | floor and loft | ground 4.4–5.2 m with the loft in it | Joists of the loft at 3.10 m [585]; lofts let as lodgings [587]; loft height *est.* |
|  | front | wide opening with boards and a small night door | [588], [589]; window of the loft *est.* |
| strip-house | width | 4–10 m | London: 4 m on average, one of 5 m, one of 3 m [590]; upper limit *est.* |
|  | length | 12–27 m | At least 12.5, 18, 20, 25 m; over 30 m is thought likely [590]; lower limit for a short one |
|  | plan | one room behind the other, shop on the street, porch | [590]; porch of 1 m there, to 2.4 m *est.* |
|  | walls, roof | timber sills with clay, limewashed; tile, or thatch and boards where the walls are too thin for tile | [590]; pitch 24–34° *est.* |
| casa-a-graticcio | storeys | 2, or 3 | Two levels with their own stairs to the street [591]; 3 *est.* |
|  | size | 180 m² on two floors | [592]; front 6.5–13 m, court and ranges *est.* |
|  | front | rooms over the pavement on brick columns | [591]; depth 1.2–1.8 m *est.* |
|  | walls | timber frame filled with rubble, lime | [591], [592] |
| insula | storeys | 3, 4, or 5 | The house of Diana at Ostia had four or five [593]; shares *est.* |
|  | form | brick, shops on the street with a window over each door, lodgings above, balcony | [593]; balcony in "Needs new drawing" |
|  | body | front 7–30 x 12–17 m, floors of 3.1–3.6 m | Outlines of Ostia, short side, quarter and three quarters 7.2 and 16.4 m [594]; the rest *est.* |
| domus-ad-atrio | front | 7–13 m | Plots of 8.5 m at Cosa [595]; 130 m² at the house of the Sarno Lararium [596]; outlines 8.6 and 13.1 m, half and three quarters [597]; limits *est.* |
|  | plan | hall open to the sky, rooms on all sides, garden behind | [595], [596], [598], [599]; sizes *est.* |
|  | storeys | 1, or 2 in part | 60 m² of upper floor [596]; shares *est.* |
|  | front | a shop on one side of the door, or both | *est.*: read on the plans of [586] |
| domus-con-peristilio | front, lot | 11–24 m, 34 m deep and more | Outlines 20.0 x 29.5 m at nine tenths [586]; 22.7 x 34.4 m [597]; limits *est.* |
|  | courts | hall of 8.62 x 13.09 m, then a garden with porticoes | *est.*: after [600], not reopened |
| villa-rustica | form | farm round a yard with columns on three sides, press and wine cellar | Villa Regina at Boscoreale [601]; sizes *est.* |
| all | roof | tile, 17–22°; shed roofs to the hall | [598], [599]; pitch *est.* |
| all | who, wealth, shares, other heights and openings |  | *est.* |

## Al-Andalus (`al-andalus`)

Reference: Siyâsa near Cieza, 12th and 13th centuries; Granada, 14th and 15th; farms of La Mancha, 11th to 13th.

| Type | Figure | Value | Source |
|---|---|---|---|
| casa-elemental | size | from 33 m² | The smallest house of Siyâsa [602], [603] |
|  | front, court, ranges | 4.5–7.5 m; court 1.9–3 m; two ranges of 2–3 m | *est.*: after [602], not reopened |
| casa-con-zaguan | size | 57 m² and more, houses of the town 33–241 m² | [602], [603] |
|  | front, court, ranges | 6–15 m; court 2.8–6.5 m; three ranges of 2–3.2 m | *est.* |
|  | door | at the side, then a passage that turns | [602]; size *est.* |
| casa-nazari-porticada | size | 164, 280 on average, 383 m² | [604]; four houses [605]; Zafra [606] |
|  | court | 5–10.5 m, two porticoes, a pool | 7.5 x 10 m at Zafra [606]; lower limit *est.* |
|  | front | brick door with a pointed arch, blank wall, lattice above | *est.*: after [604], [607], not reopened |
|  | walls | rammed earth and brick, plaster, curved tile | [605] |
| casa-almaceria | form | shops below, lodgings above with their own door, upper floor over the lane | *est.*: the upper lodging is documented at Granada and Fez, no measured one was found |
| corral-taller | workshop along a yard, kiln or vats, room on the street |  | *est.* |
| casa-de-alqueria | house | one range, 10–20 x 3.2–4.2 m | 19.5 x 3 m inside, 60 m², divided into rooms [608]; short ones *est.* |
|  | yard | 13.5 m wide and more | 17 x 14 m on average, 240 m² [608]; lower limit *est.* |
|  | walls, roof | earth on stone, tile or reeds, 16–24° | *est.* |
| tienda-de-alcaiceria | shop | 1.9 m wide, 1.3–4.6 m deep | 1.5 by 2.25 varas; another 4.5 by 5.5 varas [609], [610] |
|  | height | 2.8–3.4 m, loft 1.5 m | Four varas, 3.34 m; a loft up to the roof [609], [610]; the split *est.* |
|  | place | small units in a gated silk market | [611] |
| all | who, wealth, shares, heights and openings |  | *est.* |

## Sources

1. Royal Commission on Historical Monuments, *York*, vol. 5, preface: <https://www.british-history.ac.uk/rchme/york/vol5/lviii-xcviii>
2. The same, Goodramgate: <https://www.british-history.ac.uk/rchme/york/vol5/pp135-148>
3. Lady Row, York, photograph: <https://commons.wikimedia.org/wiki/File:Our_ladys_row_york.jpg>
4. Royal Commission on Historical Monuments, *The Town of Stamford*, 1977, preface on houses: <https://www.british-history.ac.uk/node/108968>
5. B. Gauthiez on Rouen: <https://books.openedition.org/pul/18537>
6. 9, rue du Merle, Cluny: <https://www.persee.fr/doc/bulmo_0007-473x_2010_num_168_3_7565>
7. J. J. Maquart, lithograph: <https://commons.wikimedia.org/wiki/File:Maisons_%C3%A0_pan_de_bois_Reims_03670.JPG>
8. W. A. Pantin, *Medieval English Town-House Plans*, Medieval Archaeology 6–7, 1962–63: <https://archaeologydataservice.ac.uk/catalogue/adsdata/arch-769-1/dissemination/pdf/vol06-07/6_202_239.pdf>
9. Dehio, *Hansestadt Lübeck, Wohnhäuser*: <https://de.dehio.org/bauwerk/hansestadt-luebeck-wohnhaeuser>
10. Bürgerkomitee Stralsund, *Giebelhäuser, Buden, Keller*: <https://buergerkomitee-stralsund.de/wissen/giebelhaeuser-buden-keller/>
11. Wismar, read in search results only (denkmalschutz.de, kultur-mv.de, DGAMN 18575): to be confirmed
12. Wulflamhaus, Alter Markt 5, Stralsund, photograph: <https://commons.wikimedia.org/wiki/File:Stralsund_Alter_Markt_5_Wulflamhaus_386.jpg>
13. Hansestadt Lübeck, files on old houses: <https://www.luebeck.de/file/ae02.pdf>
14. Lübeck bibliography, context of the ratio not verified: to be confirmed
15. *Case medievali*, Storia della città: <https://www.storiadellacitta.it/en/case-medievali/>
16. Cagliari fronts, read in a search result: to be confirmed
17. Catalogo generale dei beni culturali, records 0900403845 and 0900403846
18. Study of the historic houses of Iglesias, ResearchGate 325295043
19. Bologna Welcome and the UNESCO listing of the porticoes
20. Via Santo Stefano, Bologna, photograph: <https://commons.wikimedia.org/wiki/File:Bologna,_Via_Santo_Stefano_2.jpg>
21. University of Trieste, course notes on roofs (moodle2.units.it)
22. V. Debonne on Kraanplein 4, Bruges, 2016: <https://publicaties.vlaanderen.be/view-file/30381>
23. *Onderzoeksrapporten agentschap Onroerend Erfgoed* 97, 2018, roofs and houses of Bruges: <https://oar.onroerenderfgoed.be/publicaties/OAOE/97/OAOE097-001.pdf>
24. *Relicta* 3, Hoogstraat 7, Oudenaarde: <https://oar.onroerenderfgoed.be/publicaties/RELT/3/RELT003-007.pdf>
25. Footprints along Nieuwe Gentweg, Groeninge, Genthof, Carmersstraat and Balstraat, Bruges, 394 buildings, rear buildings included: <https://www.openstreetmap.org/#map=18/51.2035/3.2270>
26. Flemish heritage inventory, Vlamingstraat 45 (core 15th century, front early 18th): <https://inventaris.onroerenderfgoed.be/erfgoedobjecten/29903>
27. Flemish heritage inventory, almshouse De Meulenaere: <https://inventaris.onroerenderfgoed.be/erfgoedobjecten/82042>
28. Archaeological note on De Muelenaere and St Joseph: <https://loket.onroerenderfgoed.be/archeologie/notas/notas/6542/bijlagen/28669>
29. Footprints of both rows and of St Joseph: <https://www.openstreetmap.org/way/496586113>, <https://www.openstreetmap.org/way/496586115>, <https://www.openstreetmap.org/way/496586112>
30. Management plans of two other almshouses of Bruges: <https://plannen.onroerenderfgoed.be/plannen/1439/bestanden/9522>, <https://plannen.onroerenderfgoed.be/plannen/1685/bestanden/11594>
31. Front houses of Wrocław: <https://wratislavia.antiqua.uwr.edu.pl/wp-content/uploads/sites/573/2025/02/IV.-Budynki-przyfrontowe.pdf>
32. Houses of Kraków: <https://medievalheritage.eu/en/main-page/heritage/poland/krakow-clergy-house/>
33. M. Prarat, Mostowa 6, Toruń, *Ochrona Zabytków* 2/2018: <https://ochronazabytkow.nid.pl/wp-content/uploads/2020/01/OZ_2-2018_01_Prarat.pdf>
34. Gothic houses and granaries of Toruń: <https://medievalheritage.eu/en/main-page/heritage/poland/torun-gothic-houses-and-granaries/>
35. J. Muk and J. Urbanec, *Archaeologia historica* 13, 1988: <https://digilib.phil.muni.cz/sites/default/files/pdf/AH_13_1988_09.pdf>
36. Footprints on náměstí Zachariáše z Hradce, Telč, 28 houses, rear wings included in the depth: <https://www.openstreetmap.org/#map=18/49.1840/15.4530>
37. M. Radová-Štiková and M. Hauserová, "Síňový dům", *Archaeologia historica* 17, 1992: <https://digilib.phil.muni.cz/sites/default/files/pdf/AH_17_1992_13.pdf>
38. M. Hauserová on the wide town house with a central gateway: <https://digilib.phil.muni.cz/sites/default/files/pdf/140121.pdf>
39. A. Mitkowska on the market square of Lanckorona: <https://repozytorium.biblos.pk.edu.pl/redo/resources/41318/file/suwFiles/MitkowskaA_LanckoronasMarket.pdf>
40. Footprints on the square of Lanckorona, 11 houses: <https://www.openstreetmap.org/#map=18/49.8450/19.7150>
41. G. Séraphin, *Un modèle de parcellaire médiéval*, 2008: <https://societearcheologiquedumidi.fr/_samf/memoires/hrseri2008/03_Seraphin.pdf>
42. Footprints along rues Notre-Dame, Saint-Jacques and Saint-Joseph, Monpazier, 125 buildings: <https://www.openstreetmap.org/#map=18/44.6835/0.8945>
43. C. Rivals on the houses of Saint-Antonin-Noble-Val: <https://bibnum.savsa.net/files/original/385/653/principales_caracteristiques_de_l_architecture.pdf>
44. D. Baudreu, C.-A. de Chazelles, F. Guyonnet, medieval earth houses of southern France, 2008: <https://societearcheologiquedumidi.fr/_samf/memoires/hrseri2008/06_Baudreu%20.pdf>
45. P. Garrigou Grandchamp, town houses from the 10th to the 13th century, 2002: <https://societearcheologiquedumidi.fr/_samf/memoires/hrseri2002/GARRIGOU.PDF>
46. Mérimée, arcaded houses of Monpazier: <https://pop.culture.gouv.fr/notice/merimee/PA00082660>
47. Cornell University Library, Monpazier: <https://exhibits.library.cornell.edu/bastides-collection/feature/monpazier>
48. Leaflet on the covered walks of Mirepoix: <https://www.pyreneescathares-patrimoine.fr/download/page_78_fr_Mirepoix_couverts.pdf>
49. *Arqueología de la Arquitectura* 7, 2010, pp. 147-168, on the fronts of Venice: <https://arqarqt.revistas.csic.es/index.php/arqarqt/article/download/117/113/114>
50. G. Caniggia and P. Maretto, *La casa veneziana nella storia della città*, contents only, the book was not read: <https://ce.visuallibrary.net/download/pdf/306386.pdf>
51. J. Ruskin, *The Stones of Venice*, vol. II, chapter VII, p. 300: <https://www.lancaster.ac.uk/fass/ruskin/eSoV/texts/vol10/vol10p300.html>
52. Footprints, levels and height of named palaces of Venice, in the order of the fronts: <https://www.openstreetmap.org/way/314484758>, <https://www.openstreetmap.org/way/449268068>, <https://www.openstreetmap.org/way/449429921>, <https://www.openstreetmap.org/way/314489652>, <https://www.openstreetmap.org/way/314478138>, <https://www.openstreetmap.org/way/834763146>, <https://www.openstreetmap.org/way/446527950>
53. A blog on Calle del Paradiso that follows R. Goy's guide, a weak source: <https://capturingvenice.blogspot.com/2014/07/calle-del-paradiso-castello.html>
54. Italian general catalogue, row in Calle de la Masena, Cannaregio: <https://sigecweb.beniculturali.it/sigec/item/print/ICCD14050113>
55. J. Hensens, *Habitat rural traditionnel des oasis présahariennes*, especially pp. 92–96. <https://cinumedpub.mmsh.fr/besm/Pdf/114-03.pdf#page=12>
56. T. Gil-Piqueras and P. Rodríguez-Navarro, *Tradition and Sustainability in Vernacular Architecture of Southeast Morocco*, sections 4.5–4.6 and fig. 14. <https://www.mdpi.com/2071-1050/13/2/684>
57. Morocco, Aït-Ben-Haddou periodic report, house typology and local economy. <https://whc.unesco.org/document/163062#page=2>
58. UNESCO World Heritage Centre, earthen architecture inventory entry for Aït-Ben-Haddou. <https://whc.unesco.org/document/116578#page=64>
59. J. Asencio Juncal, J. M. Lopez-Osorio and C. J. Rosa Jiménez, study of fortified dwellings in the Dadès and Mgoun valleys, section 2. <https://isprs-archives.copernicus.org/articles/XLIV-M-1-2020/723/2020/isprs-archives-XLIV-M-1-2020-723-2020.pdf>
60. El Khorbat local heritage and guesthouse account, Oujdid houses, parapets and covered lanes. <https://www.elkhorbat.com/index.html>
61. OpenStreetMap contributors, building outlines of the ksar of Aït-Ben-Haddou (105 buildings) and of the walled town of Shibam (491), smallest enclosing rectangle of each, measured on 2027-01-01. What stands today; one outline may hold two houses or half of one. Short side at 10, 20, 50, 80 and 90 %: Aït-Ben-Haddou 4.6, 5.5, 8.1, 12.2, 15.1 m, Shibam 5.0, 6.0, 7.9, 10.6, 12.3 m. Long side: 6.0, 8.0, 11.8, 16.1, 19.7 m and 8.0, 9.4, 12.6, 16.4, 19.3 m. <https://www.openstreetmap.org/#map=18/31.0470/-7.1300> <https://www.openstreetmap.org/#map=18/15.9270/48.6268>
62. T. Gil-Piqueras, *Arquitectura de tierra en el Alto Atlas*, thesis, domestic layouts in the Mdagra and Outat surveys. <https://riunet.upv.es/server/api/core/bitstreams/d211a3c7-aced-4cc5-a8e2-a842a79c9c35/content#page=195>
63. Moroccan Jews, *Zagora and Amzrou*, trades of the ksar. <https://moroccanjews.org/home/sites-of-jewish-interest/the-draa-valley/zagora/>
64. Sud-Est Maroc, *Ksar of Tamnougalt*. <https://sudestmaroc.com/en/ksar-of-tamnougalt-the-stronghold-of-the-caids-of-the-draa-valley/>
65. M. Lehmann, *Skylines, Bridges and Mud in the Delta and Elsewhere*, Shibam section and figs. 8 and 11–21. <https://www.ees.ac.uk/static/0ddd0604-dc79-41e1-8b2f3b568bf14094/DW3Lehmann.pdf>
66. ICOMOS, advisory evaluation for Old Walled City of Shibam, height and storey count. <https://whc.unesco.org/document/152951>
67. A. A. Baeissa, *An Evaluation of Spatial Design of House Layout to the Traditional Houses in Shibam Hadhramout, Yemen*, sections 3.1.1–3.1.5. <https://sjsu.seiyunu.edu.ye/index.php/smaj/article/download/38/51/228#page=9>
68. M. de Sturler-Raemaekers, *Towns and Architecture of the Hadhramaut*, 1953, pp. 245–247. <https://pahar.in/pahar/Journals/Royal%20Central%20Asian%20Society%20Journal%201904-1962/1953%20Journal%20of%20the%20Royal%20Central%20Asian%20Society%20Vol%2040%20s.pdf#page=255>
69. UNESCO World Heritage Centre, *Old Walled City of Shibam*, Outstanding Universal Value. <https://whc.unesco.org/en/list/192/>
70. Alawi bin Sumayt, account of walled Shibam, 2018, reported minimum house area. <https://www.aden-tm.net/news/44438>
71. Aga Khan Award for Architecture, *Rehabilitation of the Old City*, gross house area, storeys and roof maintenance. <https://the.akdn/akdn/ky/en/how-we-work/our-agencies/aga-khan-trust-culture/akaa/rehabilitation-old-city>
72. T. Leiermann, *Rehabilitation of Historic Shibam and Zabid, Yemen as an Impulse for Community and Economy*, sections 1.2 and 2.3. <https://link.springer.com/article/10.1186/s43238-021-00044-8>
73. M. H. Imam, A. H. Ibrahim and H. M. Ahmed, study of environmental sustainability in the domestic interiors of Shibam, pp. 322–323. <https://iajadd.journals.ekb.eg/article_448908_6735f01dfa8e28c545b10a907cbf931b.pdf#page=10>
74. C. Darles, *Mud Brick Architecture in Ḥaḍramawt–Yemen*, pp. 158–161. <https://christian-darles.fr/wp-content/uploads/2019/02/Mud-brick-architecture-in-Hadhramawt-Yemen.pdf#page=17>
75. Japan Consortium for International Cooperation in Cultural Heritage, Yemen survey, Shibam houses and commerce. <https://www.jcic-heritage.jp/wp-content/uploads/2022/12/2010Report_Yemen_eg.pdf#page=18>
76. U.S. National Park Service, Taos Pueblo National Historic Landmark nomination, item 7, pp. 3–5. Includes observations by Bourke, Miller and Parsons. <https://npgallery.nps.gov/pdfhost/docs/NHLS/Text/66000496.pdf#page=7>
77. L. H. Morgan, *Houses and House-Life of the American Aborigines*, 1881, pp. 144–147, including John Ward’s 1864 measurements. <https://upload.wikimedia.org/wikipedia/commons/1/11/Houses_and_house-life_of_the_American_aborigines_%28IA_houseshouselifeo00morg_0%29.pdf#page=188>
78. Society of Architectural Historians, *Taos Pueblo*, ADOBE rooms, terraces and changes to entry. <https://sah-archipedia.org/buildings/NM-01-055-0160>
79. Taos Pueblo tribal government, FAQ on family homes, construction and early roof entry. <https://taospueblo-nsn.gov/faq/>
80. U.S. National Park Service, *Taos Pueblo: World Heritage Site*, settlement period and seasonal trade fair. <https://home.nps.gov/articles/000/taos-pueblo-world-heritage-site.htm>
81. J. J. Bodine, *Taos Pueblo*, division of labour and household work. <https://paperzz.com/doc/8488741/bodine-revised---pearson-higher-education>
82. Z. S. Perker and N. Akıncıtürk, *The timber dwelling system of traditional Cumalıkızık houses*, 2011, especially pp. 42 and 46–49. <https://doczz.net/doc/773691/geleneksel-cumal%C4%B1k%C4%B1z%C4%B1k-evlerinde-ah%C5%9Fap-konut-sistemi>
83. D. Yıldız Kaya and O. Ceylan, *Traditional house architecture and conservation in Konarı*, drawing 12, printed p. 56. <https://cdn.vgm.gov.tr/yayin/dergi/restorasyon/restorasyon14.pdf#page=58>
84. B. Canbakış, Uludağ University thesis, Bursa Ottoman House Museum, table 3.12 and adjoining figures. <https://acikerisim.uludag.edu.tr/bitstream/11452/22349/1/Busra_CANBAKIS.pdf#page=78>
85. Turkish Ministry of Culture and Tourism, Bursa Ottoman House Museum brochure. <https://muze.gov.tr/s3/MysFileLibrary/Bursa%20Osmanli-evi-muzesi_ENG-e322dd84-974d-4383-8be1-a984e9724487.pdf#page=2>
86. İ. Canbulat, *Evler*, comparative dimensional table for Ottoman houses. <https://gulevisafranbolu.wordpress.com/wp-content/uploads/2016/04/evler.pdf#page=4>
87. Safranbolu Tourism Information Office, Yemeniciler and Demirciler guild markets. <https://safranboluturizmdanismaburosu.ktb.gov.tr/TR-156238/yemeniciler-ve-demirciler-arastalari.html>
88. S. Sertel, *Safranbolu’s urban fabric through history*, roof discussion around pp. 104–107. <https://www.academia.edu/80591450/Sinan_Sertel_Tarihi_S%C3%BCre%C3%A7te_Safranbolu_Kent_Dokusu_e_kitap_2020_ISBN_987_605_71606_0_7>
89. R. Şahin and A. E. Dinçer, *Evaluating the Design Principles of Traditional Safranbolu Houses*, 2024, sections 5.2.3–5.2.5. <https://www.researchgate.net/publication/383361442_Evaluating_the_Design_Principles_of_Traditional_Safranbolu_Houses>
90. S. G. Bozkurt, study of the interiors and plan types of 19th-century Safranbolu houses. <https://dergipark.org.tr/en/download/article-file/175466>
91. Turkish Ministry of Culture and Tourism, *An Overview of Traditional Safranbolu House Roofs*. <https://www.ktb.gov.tr/EN-98777/an-overview-of-traditional-safranbolu-house-roofs-and-suggetions-for-the-rehabilitation-problems.html>
92. Osaka University dissertation on Skopje’s bazaar, section 3.3.3, street, lot and building relationships. <https://ir.library.osaka-u.ac.jp/repo/ouka/all/34483/27026_Dissertation.pdf#page=99>
93. *Gelenekselden Moderne Yapı Tasarımı ve Malzemesi*, chapter on the Safranbolu arasta, photographs 25–29. <https://iksadyayinevi.com/wp-content/uploads/2020/03/mimarl%C4%B1k-2.pdf#page=116>
94. C. Bouras, *Houses in Byzantium*, Mystras discussion, printed pp. 17–19. <https://ejournals.epublishing.ekt.gr/index.php/deltion/article/download/4579/4355.pdf#page=19>
95. A. and H. Calligas, *The Lascaris House at Mystras*, archaeological and architectural study, pp. 261–278. <https://ejournals.epublishing.ekt.gr/index.php/deltion/article/download/4634/4410.pdf/0#page=2>
96. Aristotle University of Thessaloniki, *Dwellings in Byzantine times*, slides 51–64, including Orlandos’s plans and sections. <https://opencourses.auth.gr/modules/document/file.php/OCRS471/%CE%A0%CE%B1%CF%81%CE%BF%CF%85%CF%83%CE%B9%CE%AC%CF%83%CE%B5%CE%B9%CF%82/03_%CE%92.pdf#page=86>
97. Museum of Byzantine Culture, *Exploring Byzantium: Houses*. <https://exploringbyzantium.gr/EKBMM/Page?id=37&lang=en&level=3&name=ypomeleti&sub=439>
98. Treccani, *Mistra*, domestic architecture section. <https://www.treccani.it/enciclopedia/mistra_%28Enciclopedia-dell%27-Arte-Medievale%29/>
99. OpenStreetMap contributors, building outlines on the hill of Mystras, smallest enclosing rectangles, measured on 2027-01-01. Few ruins are mapped and most have no name. <https://www.openstreetmap.org/#map=17/37.0745/22.3680>
100. *Archaiologikon Deltion* 31, Mystras conservation report on House Xi, printed pp. 116–117. <https://www.aegeussociety.org/wp-content/uploads/2022/04/AD_031_B_1_1976.pdf#page=126>
101. D. D’Ayala and S. S. R. Bajracharya, *Traditional Newari House in Kathmandu Valley*, World Housing Encyclopedia report 99, 2003. <https://world-housing.net/wp-content/uploads/WHEReports/wh100103.pdf#page=1>
102. M. S. Slusser, *Nepal Mandala*, 1982, domestic architecture, printed pp. 130–133. <https://pahar.in/pahar/Books%20and%20Articles/Nepal/1982%20Nepal%20Mandala--Cultural%20Study%20of%20Kathmandu%20Valley%20vol%201%20Text%20by%20Slusser%20s.pdf#page=151>
103. A. W. Macdonald and A. Vergati Stahl, *Newar Art*, 1979, “The Newar House.” <https://pahar.in/pahar/Books%20and%20Articles/Nepal/1979%20Newar%20Art--Nepalese%20art%20during%20the%20Malla%20period%20by%20Macdonald%20s.pdf#page=128>
104. Ritsumeikan University, Kathmandu heritage assessment, roof systems and window frames. <https://r-dmuch.jp/wp/assets/en/project/dl_files/report/2012%2B03%2BKTM%2BFinal%2BReport.pdf#page=48>
105. TU Delft repository, thesis section 2.6, *Newari house*. <https://repository.tudelft.nl/file/File_280f1e95-ef86-43fe-8486-d6a585348632?preview=1#page=18>
106. The same for the centre of Bhaktapur, 1,739 buildings as they stand today; an outline may be part of a house. Area 13, 31 and 96 m² at one tenth, the middle and nine tenths. <https://www.openstreetmap.org/#map=17/27.6720/85.4298>
107. *Art of the Orient* 4, Newar houses section and discussion of Korn’s measurements. <https://hasp.ub.uni-heidelberg.de/journals/ao/article/download/8749/8611/19612#page=6>
108. Western Sydney University thesis, section 7.3.3, houses and occupations around Talako. <https://researchers-admin.westernsydney.edu.au/ws/portalfiles/portal/94865430/uws_71441.pdf#page=258>
109. Asian Coalition for Housing Rights, *Heritage for People in Bhaktapur*, pp. 6–7. <https://www.tibetheritagefund.org/media/reports/ACHR_bhaktapur.pdf#page=8>
110. Nepal building by-laws resource book, section 4.1.4, measured Newar residence and figures 23–24. <https://plgsp.gov.np/sites/default/files/2023-09/Resource_Book_on_Building_Bylaws%20and%20Building%20Permit%20System%20in%20Nepal.pdf#page=152>
111. S. Shrestha, Nepalese Architecture lecture on Malla houses, terminology for the street and court houses. <https://www.scribd.com/document/801336949/Lecture-6-Malla-House>
112. Edo-Tokyo Museum, permanent exhibition, full-scale *munewari nagaya*. Japanese and English versions. <https://edo-tokyo-museum.or.jp/p-exhibition/> <https://www.edo-tokyo-museum.or.jp/en/p-exhibition/>
113. Iga City, survey of historic houses, chapter 2, Ueno castle-town merchant houses. <https://www.city.iga.lg.jp/cmsfiles/contents/0000007/7724/19_03kominka1-100.pdf#page=61>
114. Japanese Agency for Cultural Affairs, national inventory entry for the Kikuya main house. <https://kunishitei.bunka.go.jp/bsys/maindetails/102/3222>
115. Hikone City, inventory record for the former Hirota house and fish wholesaler’s premises. <https://www.city.hikone.lg.jp/kakuka/toshi_seisaku/15/4/3/4214.html>
116. Iga City digital archive, Irimajiri residence, dimensions and ensemble. <https://adeac.jp/iga-city/catalog/mp400190-100040>
117. Chiba Prefecture, designated heritage record for the Satō residence, Sakura. <https://www.pref.chiba.lg.jp/kyouiku/bunkazai/bunkazai/p111-038-2.html>
118. Japan Braille Library, *From Edo to the Shōwa Home*, section on block depth, front shops and back-lane rental rows. <https://www.nittento.or.jp/fureru/exhibition_13.html>
119. Fukagawa Edo Museum, *Notes* 113, occupations and rental households in Fukagawa. <https://www.kcf.or.jp/cms/files/pdf/original/8022_%E8%B3%87%E6%96%99%E9%A4%A8%E3%83%8E%E3%83%BC%E3%83%88113.pdf#page=1>
120. *Sekai Daihyakka Jiten*, entry on the machiya, via Kotobank. <https://kotobank.jp/word/%E7%94%BA%E5%AE%B6-171219>
121. Yamamoto Hirofumi, *Omotedana, uradana*, Imidas: town plots 3.5 to 10 ken wide and about 20 ken deep, houses on the street and rows behind. <https://imidas.jp/jidaigeki/detail/L-57-180-08-04-G252.html>
122. Japan Tourism Agency, multilingual commentary, *Dwellings of the ashigaru*, Kanazawa. <https://www.mlit.go.jp/tagengo-db/common/001537303.docx>
123. Yamaguchi Prefecture, cultural property inventory for the Kikuya residence, Hagi. <https://bunkazai.pref.yamaguchi.lg.jp/sp/bunkazai/summary.asp?mid=20025>
124. Sakura City, historic retainer houses and their approach. <https://www.city.sakura.lg.jp/soshiki/bunkaka/bunkazai/sisetsu/buke/3032.html>
125. UNESCO World Heritage Centre, *Urban Heritage Atlas: Villes anciennes de Djenné*, earthen architecture and house types. <https://whc.unesco.org/fr/atlas-patrimoine-urbain/djenne/>
126. C. L. Joy, *Enchanting Town of Mud*, UCL thesis, 2008, pp. 140–144. <https://discovery.ucl.ac.uk/id/eprint/1444206/1/U591508.pdf>
127. *Conservation of Djenné*, house types and occupations. <https://paperzz.com/doc/8938470/conservation-of-djenn%C3%A9>
128. O. Sacko, *The involvement of local communities in the conservation process of earthen architecture in the Sahel-Sahara region*, *Built Heritage* 5, 2021, figs. 7–9. <https://link.springer.com/article/10.1186/s43238-021-00040-y>
129. Djenné Patrimoine, no. 7, description of the three domestic façades and their openings. <https://djenne-patrimoine.org/dp7.htm>
130. Direction nationale du patrimoine culturel, *Plan de conservation et de gestion des Villes anciennes de Djenné*, 2008, pp. 45–55. <https://fr.scribd.com/document/746290548/Villes-Anciennes-de-Djenne-Management-Plan>
131. J. C. Moughtin, *Hausa Architecture*, chapters 3 and 5, compound and mud-roof construction. <https://www.scribd.com/document/1059536557/Hausa-Architecture-Cliff-Moughtin-251116-112157-1>
132. *Transformation in Hausa Traditional Residential Architecture*, Ahmadu Bello University thesis, Kano field plans, 2005 survey. <https://kubanni-backend.abu.edu.ng/server/api/core/bitstreams/9435c051-ddf2-4f9f-8515-27e0ee58c408/content>
133. *The practice of Hausa traditional architecture: Towards conservation and restoration of spatial morphology and techniques*, Dan-Dago compound, fig. 2. <https://www.sciencedirect.com/science/article/pii/S2468227619307033>
134. S. B. Aradeon, *Traditional Hausa Mud Roofed Architecture*, thesis, Ahmadu Bello University, 1984, abstract. <https://kubanni-backend.abu.edu.ng/server/api/core/bitstreams/be57f255-6aef-48c6-a44e-f83d7e78d689/content>
135. Kano residential survey, *Elixir International Journal*, traditional *zaure* and dwelling plot figures. <https://www.elixirpublishers.com/articles/1673329878_201901017.pdf>
136. OpenStreetMap contributors, 2034 building outlines in old Kano, measured on 2027-01-01. Short side at 10, 25 and 50 %: 3.0, 3.8, 5.6 m. <https://www.openstreetmap.org/#map=17/11.9915/8.5175>
137. U. I. Ghaidan, *Lamu: Case Study of the Swahili Town*, University of Nairobi, 1974, building materials, house plans, Langoni and the market. <https://erepository.uonbi.ac.ke/server/api/core/bitstreams/e7e9c4bc-dbb3-45e0-9879-8fabbee04bbc/content>
138. G. Steyn, *The Lamu house: an East African architectural enigma*, surveyed plans and dimensional comparisons. <https://repository.up.ac.za/server/api/core/bitstreams/e94c0a5a-49d5-46c1-961c-b35a9a007bf9/content>
139. Delft IPHS conference proceedings, 2016, Zanzibar's residential types and Ng’ambo, figs. 2–4. <https://pure.tudelft.nl/ws/portalfiles/portal/56797699/454_399_PB.pdf#page=31>
140. UNESCO World Heritage Centre, *Urban Heritage Atlas: Stone Town of Zanzibar*, Swahili, Omani and Indian types. <https://whc.unesco.org/en/urban-heritage-atlas/stone-town/>
141. Archnet, *Central Market*, Zanzibar, the covered stalls and Darajani Chawl. <https://next.archnet.org/sites/9208>
142. *An Analysis of an Omani House in Stone Town, Zanzibar*, measured case and reconstruction, figs. 11–19. <https://www.academia.edu/70398514/An_analysis_of_an_Omani_house_in_Stone_Town_Zanzibar>
143. L. W. Donley-Reid, *The Social Uses of Swahili Space and Objects*, Cambridge thesis, 1984, p. 31, dimensional averages from Ghaidan. <https://escholarship.org/content/qt73j2m64n/qt73j2m64n_noSplash_1e6ffea8bacba937e575ab5399f1e2d2.pdf#page=43>
144. Archnet, *Vernacular Housing of Lamu (Swahili Housing)*, description and plan sequence. <https://www.archnet.org/sites/6076?media_content_id=49655>
145. A. Sheriff, *Zanzibar’s Old ‘Stone Town’, Tanzania*, in *Mapping the Maritime Silk Routes*, pp. 231–232. <https://www.academia.edu/129529426/Mapping_the_Maritime_Silk_Routes_Trade_and_Cultural_Exchange>
146. C. O. Adeokun, *The Orowa House: A Typology of Traditional Yoruba Architecture in Ile-Ife, Nigeria*. <https://www.researchgate.net/publication/261633236_THE_OROWA_HOUSE_A_TYPOLOGY_OF_TRADITIONAL_YORUBA_ARCHITECTURE_IN_ILE-IFE_NIGERIA>
147. *The House of Oduduwa*, Michigan dissertation, pp. 183–184, Bowen's eyewitness room and ceiling figures and archaeological context. <https://deepblue.lib.umich.edu/bitstream/2027.42/111593/1/gurst_1.pdf#page=196>
148. *South-west Nigerian Housing: Housing Envelopes and Climate-responsiveness*, Liverpool thesis, 2019, pp. 160–169. <https://livrepository.liverpool.ac.uk/3034534/1/201006592_Mar2019_%20vol_1.pdf>
149. G. J. A. Ojo, *Yoruba Culture: A Geographical Analysis*, 1966, compound and courtyard sizes. <https://www.scribd.com/document/1074774377/Yoruba-Culture-a-Geographical-Analysis-G-J-Afolabi-Ojo-1966-01-01-London-Press-c7ac1cf6af18b4cb736cba1d365e85e5-Anna-s>
150. *Methodological Protocols for Understanding Decomposed Mud Wall Residential Structures in Oyo-Ile (c. 1570–1837), Nigeria*, excavation and comparative room dimensions. <https://www.researchgate.net/publication/352879099_METHODOLOGICAL_PROTOCOLS_FOR_UNDERSTANDING_DECOMPOSED_MUD_WALL_RESIDENTIAL_STRUCTURES_IN_OYO-ILE_c_1570-1837_NIGERIA>
151. I. Odiaua, *Earthen Architecture on the Lalibela World Heritage Site*, UNESCO WHEAP report, 2010, sections 2.1–2.2. <https://whc.unesco.org/uploads/activities/documents/activity-21-9.pdf#page=14>
152. *Master Plan for Preservation and Presentation of Cultural Heritage*, Lalibela vernacular, paragraphs 282–286. <https://www.yumpu.com/en/document/view/7206228/master-plan-for-preservation-and-presentation-of-cultural-heritage->
153. S. Chirikure and colleagues, *What Was the Population of Great Zimbabwe (CE1000–1800)?*, *PLOS ONE*, 2017, hut-floor sample and enclosure observations. <https://journals.plos.org/plosone/article/file?id=10.1371%2Fjournal.pone.0178335&type=printable>
154. T. N. Huffman, *The Origin of Zimbabwe Tradition Walling*, *Zimbabwean Prehistory* 29, pp. 55–57. <https://www.researchgate.net/publication/298791690_The_origin_of_Zimbabwe_Tradition_walling>
155. P. Garlake, *Early Art and Architecture of Africa*, pp. 148–149, walls, house sizes and reconstructed thatch. <https://www.scribd.com/document/1058768822/Early-Art-and-Architecture-of-Africa>
156. W. Ndoro, *Great Zimbabwe*, ICCROM, discussion of dhaka walls and house reconstruction, fig. 3.8. <https://www.iccrom.org/sites/default/files/publications/2019-11/iccrom_ics04_zimbabwe_en.pdf>
157. L. Grout, *Zulu Homes and Meals*, 1864 account, hut, door, pen and spacing dimensions. <https://www.tota.world/article/1894/>
158. The Ulwazi Programme, *Zulu Traditional Houses*, construction and use in the Umbumbulu account. <https://www.ulwaziprogramme.org/zulu-traditional-houses/>
159. F. Frescura, *The Indigenous South African Dwelling*, description and dimensions of the Zulu beehive house. <https://francofrescura.sahistory.org.za/lectures/culture-transition/lectures_culture_transition_lecture3/>
160. José Luis de Rojas, *Tenochtitlan: Capital of the Aztec Empire*, 2012, chapters 4 and 6, housing and the market: <https://ndl.ethernet.edu.et/bitstream/123456789/44580/1/122.pdf>
161. Jan Marie Olson and Michael E. Smith, “Material Expressions of Wealth and Social Class at Aztec-Period Sites in Morelos, Mexico,” *Ancient Mesoamerica* 27(1), 2016, pp. 133–147: <https://www.cambridge.org/core/journals/ancient-mesoamerica/article/material-expressions-of-wealth-and-social-class-at-aztecperiod-sites-in-morelos-mexico/59026CA98C6F5497AE468F5DBCBDE398>
162. Michael E. Smith, “City Planning: Aztec City Planning,” sections on commoner housing and palaces: <https://condor.depaul.edu/~dmakagon/student/Mexico_City/MES-08-AzCityPlan-Encyclopedia.pdf>
163. Article in *Anuario de Estudios Americanos* on the layout of Tenochtitlan, quoting residential surfaces of 100 to 500 m². <https://estudiosamericanos.revistas.csic.es/index.php/estudiosamericanos/article/download/778/773/774>
164. Michael E. Smith, Cynthia Heath-Smith and Lisa Montiel, “Excavations of Aztec Urban Houses at Yautepec, Mexico,” *Latin American Antiquity* 10(2), 1999, pp. 133–150: <https://www.latinamericanstudies.org/aztecs/aztec-houses.pdf>
165. Marilyn A. Masson et al., *Settlement, Economy, and Society at Mayapán, Yucatan, Mexico*, 2021, chapters 4 and 5: <https://sites.pitt.edu/~ccapubs/pdfdownloads/PITTmem27-Masson_etal_2021.pdf>
166. Marilyn A. Masson and Timothy S. Hare, “The Structures of Everyday Life in the Postclassic Urban Setting of Mayapan,” housing, gardens and the market: <https://www.researchgate.net/publication/342259363_The_structures_of_everyday_life_in_the_Postclassic_urban_setting_of_Mayapan>
167. “El solar en la zona maya de Quintana Roo,” *Revista Chapingo Serie Horticultura* 5(2), 1999, pp. 169–187: <https://revistas.chapingo.mx/horticultura/revista/articulos/rchshV749.pdf>
168. Ombligo Laboratorio de Diseño Biofílico, “La vivienda indígena maya,” summary of a traditional Yucatán plan and building practice: <https://ombligolab.com/la-vivienda-indigena-maya>
169. Universidad Autónoma de Yucatán, catalogue entry for *Xa'anil naj. La gran casa de los mayas*: <https://catalogo.altexto.mx/xaanil-naj-qitmu.html>
170. Anna Kubicka and Maciej Kasiński, “The Metrological Research of Machu Picchu Settlement,” CAA 2017, discussion of sectors 5B and 5D: <https://publikationen.uni-tuebingen.de/xmlui/bitstream/handle/10900/101850/CAA2017_Kubicka-Kasinski_The%20Metrological%20Research_OA.pdf?isAllowed=y&sequence=1>
171. Luis Guillermo Lumbreras, “Machu Picchu, el mausoleo del emperador,” discussion of small patio houses on terraces: <https://www.machupicchu.gob.pe/wp-content/uploads/2022/02/26-Art.-Machu-Piqchu-el-mausoleo-del-emperador.pdf>
172. Ian Farrington, *Cusco: Urbanism and Archaeology in the Inka World*, 2013, table 8.1 and chapters 5 and 8–10: <https://id.scribd.com/document/359487079/Ian-Farrington-Cusco-Urbanism-and-Archaeology-in-the-Inka-World>
173. William Iain Mackay, doctoral thesis, Universidade de Brasília, 2011, fig. 22b, comparative measurements: <https://repositorio.unb.br/bitstream/10482/10269/3/2011_WilliamIainMackay.pdf>
174. Jean-Pierre Protzen, *Arquitectura y construcción incas en Ollantaytambo*, Biblioteca Nacional del Perú edition, the kanchas, gates, gables and open-front halls: <https://repositoriodigital.bnp.gob.pe/bnp/recursos/2/html/arquitectura-y-construccion-incas/80/>, <https://repositoriodigital.bnp.gob.pe/bnp/recursos/2/html/arquitectura-y-construccion-incas/82/>, <https://repositoriodigital.bnp.gob.pe/bnp/recursos/2/html/arquitectura-y-construccion-incas/85/>, <https://repositoriodigital.bnp.gob.pe/bnp/recursos/2/html/arquitectura-y-construccion-incas/87/>, <https://repositoriodigital.bnp.gob.pe/bnp/recursos/2/html/arquitectura-y-construccion-incas/88/>
175. OpenStreetMap contributors, streets of the old quarter of Ollantaytambo, centre lines measured on 2027-01-01. Three cross streets (Chachacomayoc, Kiswar, T'ika) are 29 and 28 m apart; four long streets (Lares, Costado, Chaupi, Patacalle) are 48, 43 and 53 m apart. Less about 3 m of lane (*est.*), a block is about 25 × 40–50 m and holds two kanchas. <https://www.openstreetmap.org/#map=18/-13.2580/-72.2640>
176. James M. Collins, *The Archaeology of the Cahokia Mounds ICT-II*, Illinois Cultural Resources Study 10, 1990, chapters 4 and 5: <https://libsysdigi.library.illinois.edu/oca/Books2008-07/archaeologyofcah00coll/archaeologyofcah00coll.pdf>
177. Illinois State Museum, “Residential Structures,” American Bottom Mississippian houses and reconstruction: <https://www.museum.state.il.us/RiverWeb/landings/Ambot/prehistory/mississippian/technology/fac-residence.html>
178. Illinois State Museum, Cahokia building density table after Pauketat and Lopinot 1997, Table 6.1. <https://www.museum.state.il.us/RiverWeb/landings/Ambot/prehistory/archives/images/society/pauklopin6_1.html>
179. Christina M. Friberg, *Igniting Interaction through Mississippian Tradition-making: An Interregional Analysis at the Audrey Site*, 2018, chapter 4: <https://escholarship.org/content/qt7w42222c/qt7w42222c.pdf>
180. Mongolia Business, maker's table of four-, five- and six-wall gers (wall and centre heights, crown, door, rafters 64, 81, 96). [Page](https://mongoliabusiness.mn/buy-mongolian-yurt/)
181. Ferenc Zámolyi, *Architecture: Nomadic Architecture of Inner Asia*, Mongolian ger sections and figs. 20–29. <https://www.researchgate.net/publication/314933402_Architecture_Nomadic_Architecture_of_Inner_Asia>
182. Oelun-Ujin Purev and Aya Hagishima, *A Field Survey of Traditional Nomadic Dwelling Gers Used as Urban Habitats in Ulaanbaatar, Mongolia*, 2020, table 3. <https://www.researchgate.net/publication/342876019_A_Field_Survey_of_Traditional_Nomadic_Dwelling_Gers_Used_as_Urban_Habitats_in_Ulaanbaatar_Mongolia>
183. Ariunaa Ganbat and Mehmet Tayfun Yildirim, *GU Journal of Science Part B* 7(3), 2019, pp. 387–400, standard five-wall ger: 5.80 m across, 1.50 m wall, 2.30 m top, door to the south. [Article](https://dergipark.org.tr/en/download/article-file/826348)
184. William of Rubruck, account of the Mongols, sections on dwellings and Karakorum, Rockhill translation. <https://novaonline.nvcc.edu/eli/evans/his111/Documents/Mongols/rubruck.html>
185. Muravlenko Ecological and Local History Museum, *Raw-hide tent*, catalogue object and note on inhabited chums. <https://ar.culture.ru/en/subject/chum-neneckiy>
186. L. V. Khomich, *Nenets*, 1995, p. 87 and fig. 10. <https://naomuseum.ru/upload/iblock/fcf/%D0%9B.%D0%92.%20%D0%A5%D0%9E%D0%9C%D0%98%D0%A7%20%D0%9D%D0%B5%D0%9D%D0%A6%D0%AB%20%201995%D0%93.pdf#page=87>
187. *Na krayu Yamala*, 2015, part IV, with Islavin's description of the Nenets dwelling. <https://ipae.uran.ru/sites/default/files/publications/ipae/0890_2015_NaKrayuYamala.pdf#page=161>
188. John C. Ewers, *The Horse in Blackfoot Indian Culture*, Smithsonian Bureau of American Ethnology Bulletin 159, section on the transport and size of lodges. <https://repository.si.edu/server/api/core/bitstreams/b45eb470-4d9e-447a-841e-83e664ea522f/content#page=153>
189. Walter McClintock, *The Old North Trail*, 1910, chapter XVI, pp. 233–235. <https://archive.sacred-texts.com/nam/pla/ont/ont19.htm>
190. Thomas F. Kehoe, *Stone Tipi Rings in North-Central Montana and the Adjacent Portion of Alberta, Canada*, Smithsonian Bureau of American Ethnology Bulletin 173, site descriptions and table 3. <https://repository.si.edu/server/api/core/bitstreams/25442d88-1403-474a-8218-903c76a9148e/content#page=50>
191. Sid Richardson Museum, *Blackfeet Women*, dimensions of the lodge and its poles. <https://sidrichardsonmuseum.org/blackfeet-women/>
192. Franz Boas, *The Central Eskimo*, 1888, pp. 539–543. <https://www.gutenberg.org/cache/epub/42084/pg42084-images.html>
193. G. Peter Kershaw, Peter A. Scott and Harold E. Welch, *The Shelter Characteristics of Traditional-Styled Inuit Snow Houses*, *Arctic* 49(4), 1996, pp. 328–338, table 2. <https://www.researchgate.net/publication/238077104_The_Shelter_Characteristics_of_Traditional-styled_Inuit_Snow_Houses>
194. Therkel Mathiassen, *Material Culture of the Iglulik Eskimos*, 1928, chapter 7, figs. 76–79. <https://en.wikisource.org/wiki/Material_Culture_of_the_Iglulik_Eskimos/Chapter_7>
195. Vincent Delmas, *Indigenous Traces on Basque Sites: Direct Contact or Later Reoccupation?*, 2018, paras. 36–39. <https://journals.lib.unb.ca/index.php/NFLDS/article/download/28683/1882521456?inline=1>
196. William W. Fitzhugh, *Paradise Gained, Lost, and Regained*, Hare Harbour Structure 4 and fig. 6. <https://www.academia.edu/181206050/Paradise_Gained_Lost_and_Regained_Pulse_Migration_and_the_Inuit_Archaeology_of_the_Quebec_Lower_North_Shore>
197. Cynthia Zutter, *The Shrubs in the Forest: The Use of Woody Species by 18th-Century Labrador Inuit*, pp. 139–140. <https://www.academia.edu/72227935/The_shrubs_in_the_forest_The_use_of_woody_species_by_18th_century_Labrador_Inuit>
198. *Kujataa: A Subarctic Farming Landscape in Greenland*, World Heritage nomination, section on 18th-century Inuit winter houses. <https://kujalleq.cowiplan.dk/media/1265/kujataa__unesco_nomination_2015.pdf#page=114>
199. Sidney D. Gamble, *Peking: A Social Survey*, 1921, on houses, rooms and the town's tariff: <https://archive.org/stream/pekingsocialsurv00gamb/pekingsocialsurv00gamb_djvu.txt>
200. Zhao Yuchun, Beijing siheyuan construction, China Intangible Cultural Heritage Museum. <https://www.ihchina.cn/luntan_details/21922.html>
201. Donia Zhang, *Classical Courtyard Houses of Beijing: Architecture as Cultural Artifact*, 2015. <https://www.academia.edu/21467165/Classical_courtyard_houses_of_Beijing_architecture_as_cultural_artifact>
202. Maria Silva Freire, *Chinese Vernacular Architecture*, 2018, Beijing case and dimensions table. <https://fenix.tecnico.ulisboa.pt/downloadFile/1407770020546724/Chinese%20Vernacular%20Architecture%20.pdf#page=52>
203. Beijing municipal repair guidance, traditional courtyard layout and gate positions. <https://zjw.beijing.gov.cn/bjjs/resource/cms/article/300695/53604260/2019110416163591590.pdf#page=27>
204. Yuyang Wang, *Parametric Interpretation and Generation of Historical Chinese Courtyard Dwellings*, 2022, chapter 6, Table 6-1. <https://livrepository.liverpool.ac.uk/3150949/1/201097292_Mar2022.pdf>
205. Palace Museum study of the Yuanmingyuan market streets, p. 31, comparison with surveys of actual Qianmen shops. <https://www.dpm.org.cn/Uploads/pdf/5071/T00131_00.pdf>
206. Xicheng district heritage inventory, entry 38, old shop front at 50 Di'anmenwai. <https://www.bjxch.gov.cn/xcfw/whfw/xxxq/pnidpv736473.html>
207. Dashilan architectural heritage survey, section on shops and their rear courts. <https://house.focus.cn/zixun/e7a276089d38f552.html>
208. Chuandixia vernacular house survey, Beijing Institute of Civil Engineering and Architecture journal, 1999. <https://bjjz.cbpt.cnki.net/portal/journal/portal//client/paper/preview?cache=false&filePath=files%2Fbjjz%2Fhtmlfulltext%2Fpdf%2F%2F1999%2F01%2F%E5%8C%97%E4%BA%AC%E5%BB%BA%E7%AD%91%E5%B7%9D%E5%BA%95%E4%B8%8B%E5%8F%A4%E5%B1%B1%E6%9D%91%E4%BF%9D%E6%8A%A4%E4%B8%8E%E6%97%85%E6%B8%B8%E5%BC%80%E5%8F%91%E6%8E%A2%E8%AE%A8_%E5%B7%9D%E5%BA%95%E4%B8%8B%E5%8F%A4%E5%B1%B1%E6%9D%91%E4%BF%9D%E6%8A%A4%E4%B8%8E%E6%97%85%E6%B8%B8%E5%BC%80%E5%8F%91%E8%A7%84%E5%88%92%E7%A0%94%E7%A9%B6%E7%BB%84.pdf#page=4>
209. Suwon Research Institute, late-Joseon housing around Suwon, p. 25. <https://www.suwon.re.kr/data/file/town/3535263116_61qGCtS0_9434703941f1e544352e25d8e8422724e8dc6fa5.pdf#page=26>
210. Korea Heritage Service, bamboo-rafter house at Naganeupseong. <https://digital.khs.go.kr/heri/heriDetail.do?ctptNo=1483600960000&ctptUid=13898859685818301709>
211. OpenStreetMap contributors, 316 building outlines of Hahoe village, measured on 2027-01-01, eaves included. Short side at 25, 50 and 75 %: 4.2, 5.1, 6.0 m; long side 7.6, 9.9, 12.8 m. <https://www.openstreetmap.org/#map=18/36.5400/128.5175>
212. National Hanok Center, classification of roof materials and shapes. <https://www.hanokdb.kr/theology_eng/sub_02_01>
213. Nam-Il Jun, urban hanok types and the Gyeonggi prototype, 2012. <https://www.jstage.jst.go.jp/article/jaabe/11/2/11_231/_pdf>
214. Seoul Hanok Portal, traditional house layouts and materials. <https://hanok.seoul.go.kr/m/eng/info/infoHanok.do?tab=2>
215. Academy of Korean Studies, Yun Bo-seon residence, building descriptions and bay counts. <https://encykorea.aks.ac.kr/Article/E0034530>
216. Korea Heritage Service, Yun Bo-seon residence, dated 1870 in the inventory. <https://digital.khs.go.kr/heri/heriDetail.do?ctptNo=1331104380000&ctptUid=13898859678070301046>
217. Seoul Metropolitan Government, Gongpyeong excavated houses and the six-bay house at Imunan-gil. <https://mediahub.seoul.go.kr/archives/2013280>
218. Hanoi Architectural University thesis, pp. 18-19, short Hanoi houses and the timber bay. <https://hau.edu.vn/data/data/hau/files/TRA_toanvanluananFULL.pdf#page=34>
219. Sylvie Fanchette, ed., *Hà Nội, a Metropolis in the Making*, p. 43, tube-house shop, loft and court sequence. <https://www.editions.ird.fr/open_access_download/694/275#page=43>
220. M. H. Ngo, *Hanoi Old Quarter with Its Historic Tube House Transition in the Vietnam Context*. <https://scholar.vlu.edu.vn/server/api/core/bitstreams/2a61d9a9-4d99-4ec0-9327-b2feb30d094a/content>
221. JICA, *The Comprehensive Urban Development Programme in Hanoi Capital City*, Ancient Quarter housing survey. <https://openjicareport.jica.go.jp/pdf/11856127_01.pdf#page=45>
222. On the tube houses of the Old Quarter, *Kiến trúc Việt Nam* 246, 2023: <https://vjol.info.vn/VIENKIENTRUCVN/article/download/89102/75691>
223. Phan Anh Nguyen, Regina Bokel and Andy van den Dobbelsteen, Hanoi tube houses, Delft IPHS conference, 2016, pp. 213-214. <https://pure.tudelft.nl/ws/files/6629330/Nguyen_paper.pdf#page=3>
224. To Kien, *Tube Houses in Hanoi's Old Quarter*, 2009, p. 33 comparison table and chapter 4 survey. <https://kumadai.repo.nii.ac.jp/record/22346/files/21-0168_001.pdf>
225. Vietnam Television, 87 Mã Mây dimensions and rooms. <https://vtv.vn/xa-hoi/tham-pho-xua-ha-noi-nho-ghe-nha-co-87-ma-may-20201007165649483.htm>
226. To Kien, 47 Hàng Bạc historical reconstruction, 2008, Fig. 18 and notes on its evidence. <https://www.jstage.jst.go.jp/article/aija/73/628/73_628_1355/_pdf>
227. Vietnam National University, Đường Lâm house survey, bay arrangements and porch widths. <https://vsl.ussh.vnu.edu.vn/vi/nghien-cuu-khoa-hoc/cong-trinh-bai-bao/nguon-luc-van-hoa-voi-phat-trien-kinh-te-o-lang-viet-co-duong-lam-ha-noi-16206.html>
228. Le Thi Hong Na and Jin-Ho Park, field study of four Đường Lâm houses, 2011. <https://www.researchgate.net/publication/286072147_Applying_Eco-Features_of_Traditional_Vietnamese_Houses_to_Contemporary_High-Rise_Housing>
229. Hanoi tourism authority, Đường Lâm houses, side gates, laterite, tiles and timber frames. <https://hanoi.nssc.gov.vn/lang-co-duong-lam/>
230. B. A. Kolchin and V. L. Yanin, *Fifty Years of Excavations at Novgorod*, 1982, pp. 72–73, [estates and house types](https://archaeolog.ru/media/books_1980s/novgorod_2.pdf#page=73).
231. *Archaeological Study of Novgorod*, 1978, Ilyin Street excavation, [descriptions of numbered log buildings](https://ru.djvu.online/file/t0Q1neIjSldXZ).
232. G. V. Borisevich, “Domestic Architecture of Novgorod,” 1982, [reconstruction of houses and their elevations](https://djvu.online/file/AnpIihpZdiY9W).
233. V. A. Burov, *Russian Archaeology* 3, 2023, [Novgorod estate areas by social group](https://journals.rcsi.science/0869-6063/article/download/138922/116856#page=7).
234. M. I. Petrov, *Archaeological Discoveries 2015*, pp. 50–51, [Nutny IV excavation](https://archaeolog.ru/media/ao/AO2015-redu.pdf#page=51).
235. J. Górecki, M. Łastowiecki and J. Wrzesiński, *Studia Lednickie* III, [early medieval dwellings of Ostrów Lednicki](https://studialednickie.pl/pobierzpdf%2Cwczesnosredniowieczne-budownictwo-mieszkalne-ostrowa-lednickiego.pdf).
236. Bogusław Gediga, [excavations at Ostrówek in Opole, 1959–1963](https://rcin.org.pl/Content/23174/WA308_35170_P243_BADANIA-WYKOPALISKO_I.pdf).
237. Bogusław Gediga, [excavations at Ostrówek in Opole, 1968–1969](https://rcin.org.pl/iae/Content/24358/PDF/WA308_38472_P243_BADANIA-WYKOPALISKO_I.pdf#page=40).
238. Maria Drożdż-Szczybura, p. 37, [early Polish farmstead buildings and the Żyraków evidence](https://repozytorium.biblos.pk.edu.pl/redo/resources/25783/file/suwFiles/DrozdzSzczyburaM_WyrazieArchitektonicznym.pdf#page=37).
239. Medieval Heritage, [early medieval dwellings of the northern Slavic region](https://medievalheritage.eu/pl/2020/12/25/wczesnosredniowieczne-domostwa-mieszkalne-polnocnej-slowianszczyzny/).
240. Włodzimierz Hołubowicz, *Światowit* 24, 1962, [houses, streets and yards at Ostrówek](https://bazhum.muzhp.pl/media/texts/swiatowit-rocznik-poswiecony-archeologii-przeddziejowej-i-badaniom-pierwotnej-kultury-polskiej-i-sowianskiej/1962-tom-24/swiatowit_rocznik_poswiecony_archeologii_przeddziejowej_i_badaniom_pierwotnej_kultury_polskiej_i_slowianskiej-r1962-t24-s515-556.pdf).
241. *Radiocarbon Dating of Archaeological and Archaeobotanical Samples from Georgia*, 1987, sample TB-35, [Chachkari darbazi timber](https://archive.nyu.edu/bitstream/2451/75013/1/dscc_bf221d0257.pdf#page=42).
242. Monument Watch, [the Melik mansion of Khnatsakh, measurements and dating](https://monumentwatch.org/en/monitoring_watch/the-melik-mansion-of-khnatsakh/).
243. Georgian Encyclopedia, [baniani sakhli](https://www.georgianencyclopedia.ge/en/form/23229?post=).
244. *Soviet Ethnography* 2, 1983, pp. 119–121, [the Kartli and Meskheti houses of the Georgian open-air museum](https://dzurdzuki.com/wp-content/uploads/download-manager-files/Sovetskaya-Etnografiya-1983-2.pdf#page=123).
245. N. Severov, 1935, pp. 57–58, [Georgian peasant darbazi houses](https://www.maca.ru/attach/catalog/v_1935_128.pdf#page=59).
246. Darbazi Dialogues, [survey of the Melikidze darbazi at Balanta](https://darbazi.org/pages/melikidze-darbazi.html).
247. Darbazi Dialogues, [fieldwork on Georgian dwellings and earth roofs](https://darbazi.org/pages/about.html).
248. Guillaume Othenin-Girard, [*From Hearths to Volcanoes: The Armenian Glkhatun*](https://drawingmatter.org/wp-content/uploads/2023/05/DMJ_No1_GuillaumeOthenin-Girard_2.pdf).
249. G. Sousa and M. Alcindor, 2020, [survey of the Upper Svanetian vernacular house](https://icich.icomos.org/wp-content/uploads/2020/10/isprs-archives-XLIV-M-1-2020-95-2020.pdf).
250. Irine Elizbarashvili and Irene Giviashvili, [*Architecture of the Upper Svaneti*](https://www.academia.edu/109950477/Architecture_of_the_Upper_Svaneti).
251. Upper Svaneti, World Heritage nomination file, description of the houses (two storeys, 80–130 m² of ground). [UNESCO document](https://whc.unesco.org/document/154075)
252. Polylogzentrum, [regional account of Svan houses and towers](https://www.polylogzentrum.at/perspectives-on-the-development-of-tourism-in-svaneti/).
253. "Framework and form: burgage plots, street lines and domestic architecture in early urban Scotland", *Urban History*: <https://doi.org/10.1017/S0963926814000789>
254. Gladstone's Land, listing LB29233: <https://portal.historicenvironment.scot/designation/LB29233>
255. Pre-1750 buildings in Edinburgh Old Town: <https://www.edinburgh.gov.uk/downloads/file/24351/pre-1750-buildings-in-edinburgh-old-town-conservation-area>
256. John Knox House, listing LB29033: <https://portal.historicenvironment.scot/designation/LB29033>
257. W. Chu and others, chronology of Mezhyrich, 2025: <https://open-research-europe.ec.europa.eu/articles/5-198/v1>
258. Pit-house: <https://en.wikipedia.org/wiki/Pit-house>
259. Trullo: <https://en.wikipedia.org/wiki/Trullo>
260. Undiscovered Scotland, Scottish Crannog Centre: <https://www.undiscoveredscotland.co.uk/kenmore/crannogcentre/index.html>
261. Scottish Crannog Centre, Building a crannog: <https://crannog.co.uk/blog/dalerb-blogs/building-a-crannog/>
262. A. Crone and G. Cavers, "The Black Loch of Myrton", *Antiquity* 89: <https://www.cambridge.org/core/product/44F4F4F49CA3A59E00EE829A88190202/core-reader>
263. Fahan beehive huts: <https://ancientireland.org/fahan/index.htm>
264. Monique Kervran, review of Revault, Golvin and Amahan, *Palais et demeures de Fès II*, p. 195. [Persée](https://www.persee.fr/doc/bcai_0259-7373_1991_num_7_1_918_t1_0194_0000_3?pageId=T1_195).
265. Ahmad Ettahiri, Abdallah Fili and Jean-Pierre Van Staëvel, *Nouvelles recherches archéologiques sur la période islamique au Maroc*, Fez houses at al-Qarawiyyin, pp. 164–166. [Article text](https://www.researchgate.net/publication/344091979_Nouvelles_recherches_archeologiques_sur_la_periode_islamique_au_Maroc_Fes_Aghmat_et_Igiliz).
266. Imane Djilali, comparative study of traditional medina construction, chapter II, pp. 55–56. [Université de Tlemcen](https://dspace.univ-tlemcen.dz/server/api/core/bitstreams/c61d12f8-1d07-417e-9655-a309b93f0515/content).
267. Magda Sibley, *The Courtyard Houses of North African Medinas: Past, Present and Future*, Fez section and figs. 5.8–5.10. Full chapter consulted, with the Fez figures on printed p. 76 of the publisher preview. [Cardiff University publication record](https://orca.cardiff.ac.uk/id/eprint/139857/).
268. *Belle maison traditionnelle à vendre*, dimensions of an undated standing house and its rooms. [Immobilière Fès](https://immobfes.com/property/belle-maison-traditionnelle-a-vendre-2/).
269. Simon M. O'Meara, *An Architectural Investigation of Marinid and Wattasid Fes Medina*, p. 35 and note 74, quoting Garcin. [University of Leeds thesis](https://etheses.whiterose.ac.uk/id/eprint/348/1/uk_bl_ethos_426809.pdf#page=45).
270. *The UNESCO Courier*, October 1996, p. 38, Dar Adiyel, and *Réhabilitation et action sociale à Marrakech*, photo of the Dar Adiyel court. [UNESCO](https://unesdoc.unesco.org/in/rest/annotationSVC/DownloadWatermarkedAttachment/attach_import_fbf0669c-17de-4967-a0dc-b791fe0a0067?_=104412freo.pdf#page=38), [ICOMOS](https://publ.icomos.org/publicomos/jlbSai?base=technica&file=1177.pdf&html=Bur&path=Rehabilitation+et+action+sociale+a+Marrakech%2C+Maroc.pdf#page=8).
271. Guyot, Le Tourneau and Paye, *Le commerce des babouches à Fès*, survey of the slipper shops. [Bulletin économique du Maroc](https://cinumedpub.mmsh.fr/besm/Pdf/11-09.pdf#page=4).
272. *International Journal of Architecture and Design* 25/2, 2014, p. 1117, on the standard shop of the Arab city. [RIT](https://www.rit.edu/academicaffairs/facultyscholarship/submit/download_file.php?id=18144).
273. *The Attarine market in Fez*, description of adjacent market bays. [Hespress](https://www.hespress.com/الجاي-يحكي-عن-سوق-بأربعة-عشر-منفذا-993113.html).
274. Outlines of Kanda, Tokyo, 1,760 buildings, 277 with their storeys: <https://www.openstreetmap.org/#map=17/35.6940/139.7710>
275. Outlines of Kyōdō in Setagaya, Tokyo, 2,758 buildings: <https://www.openstreetmap.org/#map=17/35.6515/139.6350>
276. Outlines of Kyojima, Tokyo, 3,190 buildings: <https://www.openstreetmap.org/#map=17/35.7150/139.8220>
277. On three-storey houses, with the building permits of Kasukabe in 1996, National Institute for Land and Infrastructure Management: <https://www.nilim.go.jp/lab/bcg/siryou/rpn/rpn0032pdf/kh0032013.pdf>
278. "Nagaya": <https://japanese-wiki-corpus.github.io/building/Nagaya%20(long%20house).html>
279. Outlines of a country district of Saitama, 685 buildings, sheds included: <https://www.openstreetmap.org/#map=17/35.9775/139.5100>
280. Outlines of Districts 3 and 10, Ho Chi Minh City, 210 buildings: <https://www.openstreetmap.org/#map=17/10.7730/106.6750>
281. Outlines of Đống Đa, Hanoi, 702 buildings: <https://www.openstreetmap.org/#map=17/21.0160/105.8245>
282. Vietnamese standard TCVN 9411:2012, row houses: <https://cdn.thuviennhadat.vn//upload/bds/NQB/110225/TCVN941..doc>
283. Teoalida, houses of Vietnam: <https://teoalida.com/?p=22852>
284. Outlines of Yaowarat, Bangkok, 1,085 buildings, 417 with their storeys: <https://www.openstreetmap.org/#map=17/13.7410/100.5105>
285. Outlines of Lat Phrao, Bangkok, 26 buildings: <https://www.openstreetmap.org/#map=17/13.7990/100.6005>
286. "Physical and social configurations of the Bombay chawls", Sahapedia: <https://www.sahapedia.org/physical-and-social-configurations-of-the-bombay-chawls>
287. High Court of Bombay, petition on the BDD chawls, 2019: <https://www.livelaw.in/pdf_upload/26680000043201915-453736.pdf>
288. R. Bardhan and others, on the chawls of Mumbai, *Sustainable Cities and Society*: <https://www.repository.cam.ac.uk/bitstream/1810/283263/1/SCS_Socio-architectural.pdf>
289. Outlines of Girangaon, Mumbai, 317 buildings: <https://www.openstreetmap.org/#map=17/19.0000/72.8360>
290. Outlines of Lajpat Nagar, Delhi, 527 buildings, 53 with their storeys: <https://www.openstreetmap.org/#map=17/28.5680/77.2420>
291. Outlines of Karol Bagh, Delhi, 1,069 buildings: <https://www.openstreetmap.org/#map=17/28.6510/77.1925>
292. Outlines of Sangam Vihar, Delhi, 17 buildings: <https://www.openstreetmap.org/#map=17/28.4985/77.2440>
293. Outlines of Dharavi, Mumbai, 743 buildings: <https://www.openstreetmap.org/#map=17/19.0415/72.8535>
294. On the plan of Villa El Salvador, *Ciudad y Territorio*: <https://recyt.fecyt.es/index.php/CyTET/article/download/83929/61972/276458>
295. Outlines of Villa El Salvador, Lima, 216 buildings: <https://www.openstreetmap.org/#map=17/-12.2115/-76.9410>
296. Outlines of San Juan de Lurigancho, Lima, 89 buildings: <https://www.openstreetmap.org/#map=17/-11.9865/-77.0060>
297. Thesis on the self-built houses of southern Lima, Politecnico di Torino: <https://webthesis.biblio.polito.it/15062/1/tesi.pdf>
298. *Caracterización estructural de las viviendas de construcción informal en Villa El Salvador*, Swisscontact and SENCICO: <https://www.swisscontact.org/_Resources/Persistent/1/5/e/8/15e8e1a474c9a25c89ba31e815e1c4d5a612abf7/Peru_SENCICO-CONSTRUYA_situacion_de_viviendas_de_construccion_informal_en_VES.pdf>
299. "Face-me-I-face-you": <https://en.wikipedia.org/wiki/Face-me-I-face-you>
300. S. A. Coker, *A Review of Housing in South Western Nigeria, with an emphasis on Lagos*, thesis, University of York, 1986: <https://etheses.whiterose.ac.uk/id/eprint/10940/1/373313.pdf>
301. Outlines of Ajegunle, Lagos, 1,144 buildings: <https://www.openstreetmap.org/#map=17/6.4510/3.3320>
302. Outlines of Mushin, Lagos, 1,405 buildings: <https://www.openstreetmap.org/#map=17/6.5280/3.3540>
303. Outlines of Rocinha, Rio de Janeiro, 743 buildings: <https://www.openstreetmap.org/#map=17/-22.9880/-43.2475>
304. Outlines of Santa Marta, Rio de Janeiro, 679 buildings, 676 with a height: <https://www.openstreetmap.org/#map=17/-22.9475/-43.1935>
305. *A laje: uma plataforma de participação na favela da Rocinha*, thesis, PUC-Rio, 2023: <https://www.maxwell.vrac.puc-rio.br/63930/63930.PDF>
306. On the houses of Paraisópolis, ACSA, 2021: <https://www.acsa-arch.org/proceedings/International%20Proceedings/ACSA.Intl.2021/ACSA.Intl.2021.3.pdf?v=2>
307. Outlines of Santo Domingo, Medellín, 2,088 buildings: <https://www.openstreetmap.org/#map=17/6.2930/-75.5415>
308. Outlines of Comuna 13, Medellín, 279 buildings: <https://www.openstreetmap.org/#map=17/6.2510/-75.6185>
309. Outlines of Copacabana, Rio de Janeiro, 554 buildings, 27 with their storeys: <https://www.openstreetmap.org/#map=17/-22.9715/-43.1885>
310. "Parcelles Assainies", Habitat International Coalition: <https://hic-net.org/fr/parcelles-assainies/>
311. Outlines of Parcelles Assainies, Dakar, 1,454 buildings: <https://www.openstreetmap.org/#map=17/14.7600/-17.4395>
312. Catalogue on the houses of Dakar, Goethe-Institut: <https://www.goethe.de/resources/files/pdf216/katalog1.pdf>
313. A. Osmont, "Transformations des espaces habités à Dakar": <https://www.epfl.ch/labs/lasur/wp-content/uploads/2018/05/OSMONT.pdf>
314. Outlines of the Médina, Dakar, 1,064 buildings, 8 with their storeys: <https://www.openstreetmap.org/#map=17/14.6850/-17.4505>
315. Outlines of Nima, Accra, 1,384 buildings, 1,316 with their storeys: <https://www.openstreetmap.org/#map=17/5.5830/-0.1985>
316. On the compound houses of Accra, *American Political Science Review*: <https://www.cambridge.org/core/product/A4BE461A4E87807398DCFDCBE9704083/core-reader>
317. "Ghana's compound houses are being crowded out of town", Business Day, 2021: <https://www.businessday.co.za/bd/world/africa/2021-05-06-ghanas-compound-houses-are-being-crowded-out-of-town/>
318. Outlines of Jamestown, Accra, 884 buildings, 569 with their storeys: <https://www.openstreetmap.org/#map=17/5.5365/-0.2115>
319. Outlines of East Legon, Accra, 679 buildings: <https://www.openstreetmap.org/#map=17/5.6390/-0.1600>
320. Outlines and heights of Park Slope, Brooklyn, 412 houses: <https://www.openstreetmap.org/#map=18/40.6730/-73.9765>
321. Gotham Center for New York City History, "Notes on 19th century lot sizes": <https://gothamcenter.org/blog/notes-on-19th-century-lot-sizes>
322. Outlines and heights round Orchard Street, Lower East Side: <https://www.openstreetmap.org/#map=18/40.7193/-73.9890>
323. National Historic Landmark nomination, 97 Orchard Street: <https://npgallery.nps.gov/NRHP/GetAsset/NHLS/92000556_text>
324. "Old Law Tenement" (encyclopedia, secondary): <https://en.wikipedia.org/wiki/Old_Law_Tenement>
325. Outlines of North Lawndale, Chicago: <https://www.openstreetmap.org/#map=18/41.8580/-87.7090>
326. Moss Design, "Greystone" (an architects' page on the Chicago type, secondary): <https://moss-design.com/greystone/>
327. Outlines of Pilsen, Chicago: <https://www.openstreetmap.org/#map=18/41.8558/-87.6615>
328. Landmarks Preservation Commission, Grand Concourse Historic District, designation report: <https://s-media.nyc.gov/agencies/lpc/lp/2403.pdf>
329. Outlines and heights along the Grand Concourse: <https://www.openstreetmap.org/#map=18/40.8325/-73.9200>
330. Building Zone Resolution of New York, 1916, section 8: <https://biotech.law.lsu.edu/cphl/history/laws/1916NYCode_clean.pdf>
331. R. Unwin, *Nothing Gained by Overcrowding*, 1912: <https://tcpa.org.uk/wp-content/uploads/2021/11/Nothing_Gained_By_Overcrowding.pdf>
332. Outlines of Moss Side, Manchester: <https://www.openstreetmap.org/#map=18/53.4585/-2.2425>
333. Standard dwellings for modelling, 1990, "period terrace": <https://aivc.org/sites/default/files/airbase_6101.pdf>
334. "Pre-regulation terraced houses in the United Kingdom" (encyclopedia, secondary): <https://en.wikipedia.org/wiki/Pre-regulation_terraced_houses_in_the_United_Kingdom>
335. Pre-Construct Archaeology, First Street Plot 11, Manchester, assessment report, 2017: <https://archaeologydataservice.ac.uk/catalogue/adsdata/arch-1124-1/dissemination/pdf/preconst1-285462_1.pdf>
336. Levitt Bernstein, *One hundred years of housing space standards* (on the Tudor Walters report): <https://levittbernstein.co.uk/site/assets/files/2682/one_hundred_years_of_space_standards.pdf>
337. Outlines of Letchworth, 418 houses: <https://www.openstreetmap.org/#map=17/51.9740/-0.2160>
338. W. A. Harvey, *The Model Village and its Cottages: Bournville*, 1906: <https://www.gutenberg.org/cache/epub/73532/pg73532.txt>
339. Outlines of Welwyn Garden City, 210 houses: <https://www.openstreetmap.org/#map=17/51.8040/-0.2115>
340. Outlines and storeys in the 9th and 17th districts of Paris: <https://www.openstreetmap.org/#map=17/48.8760/2.3350>
341. "Règlements d'urbanisme de Paris" (encyclopedia, secondary): <https://www.techno-science.net/fr/definitions/reglements-d-urbanisme-de-paris>
342. CAUE 94 and Saint-Maur-des-Fossés, "Pavillons individuels", 2010: <https://www.saint-maur.com/fileadmin/user_upload/Ma_Ville/Cadre_de_vie/Urbanisme/Chartes_ravalement/9_Fiche_Typologie_Pavillons_individuels.pdf>
343. Outlines and storeys of Le Vésinet, near Paris, 420 buildings: <https://www.openstreetmap.org/#map=17/48.8925/2.1300>
344. Outlines and storeys of Josefstadt, Vienna: <https://www.openstreetmap.org/#map=18/48.2115/16.3445>
345. Appendix I, "Gründerzeit", on the building rules of Vienna: <https://nachhaltigwirtschaften.at/resources/sdz_pdf/FFG873475-Anhang-I-Gruenderzeit.pdf>
346. A. Psenner, "Urbane Mischung historisch betrachtet. Der Wiener Zinshaustypus", 2024: <https://repositum.tuwien.at/bitstream/20.500.12708/193424/4/Psenner-2024-Urbane%20Mischung%20historisch%20betrachtet.%20Der%20Wiener%20Zinshausty...-vor.pdf>
347. M. Gschwandtner, thesis on the large flats of the Vienna Zinshaus, TU Wien, 2023: <https://repositum.tuwien.at/bitstream/20.500.12708/189118/1/Gschwandtner%20Marlies%20-%202023%20-%20Grossbuergerliches%20Wohnen%20im%20Zinshaus%20waehrend%20der...pdf>
348. Outlines and storeys of the 7th district of Budapest: <https://www.openstreetmap.org/#map=18/47.5000/19.0665>
349. Outlines and storeys of Hietzing, Vienna, 199 buildings: <https://www.openstreetmap.org/#map=17/48.1850/16.2890>
350. "Cottageviertel" (encyclopedia, secondary): <https://austria-forum.org/af/AustriaWiki/Cottageviertel>
351. Outlines and storeys of Wawer, Warsaw, 198 houses: <https://www.openstreetmap.org/#map=17/52.2300/21.1440>
352. Outlines and storeys of the Eixample, Barcelona: <https://www.openstreetmap.org/#map=17/41.3910/2.1610>
353. C. Carreras, *El Eixample de Barcelona*, table 2, which prints the ordinances of 1856 and 1891 side by side: <https://www.ub.edu/geocrit/sv-169.pdf>
354. Outlines and storeys of Sarrià, Barcelona, 262 buildings: <https://www.openstreetmap.org/#map=17/41.3955/2.1180>
355. "Typology: industrial era", a blog study of Copenhagen blocks (secondary): <https://iancopenhagen.blogspot.com/2016/10/typology-industrial-era.html>
356. Outlines and storeys of Vesterbro, Copenhagen: <https://www.openstreetmap.org/#map=18/55.6675/12.5470>
357. Outlines, heights and dates of Rivierenbuurt, Amsterdam: <https://www.openstreetmap.org/#map=18/52.3455/4.9050>
358. Outlines, heights and dates of IJburg, Amsterdam: <https://www.openstreetmap.org/#map=18/52.3575/4.9970>
359. Outlines of Hellerup, Copenhagen, 228 buildings: <https://www.openstreetmap.org/#map=17/55.7305/12.5700>
360. "Bedre Byggeskik" (encyclopedia, secondary): <https://da.wikipedia.org/wiki/Bedre_Byggeskik>
361. "Murermestervilla" (encyclopedia, secondary): <https://da.wikipedia.org/wiki/Murermestervilla>
362. *Warszawskie kamienice*, a guide to the rented houses of Warsaw: <https://varsavianista.pl/wp-content/uploads/Warszawskie_Kamienice_poradnik.pdf>
363. Tulkowska-Słyk, on the lots of Warsaw rented houses, 2021: <https://arch.pw.edu.pl/index.php/content/download/10431/59848/file/Q_3-2021_A2-Tulkowska-Słyk.pdf>
364. Outlines and storeys of Praga, Warsaw: <https://www.openstreetmap.org/#map=18/52.2555/21.0370>
365. NAPE, TABULA building typology brochure for Poland (panel systems PBU, Dąbrowa, Fadom, WUF-T, OW-T, WWP): <https://episcope.eu/fileadmin/tabula/public/docs/brochure/PL_TABULA_TypologyBrochure_NAPE.pdf>
366. Outlines and storeys of Ursynów, Warsaw: <https://www.openstreetmap.org/#map=17/52.1520/21.0440>
367. Outlines of Cotroceni, Bucharest, 161 buildings: <https://www.openstreetmap.org/#map=18/44.4335/26.0730>
368. "Casa chorizo" (encyclopedia, secondary): <https://en.wikipedia.org/wiki/Casa_chorizo>
369. Alvarez de Toledo, on the type of the flat in Buenos Aires, 1930–1960: <https://revistas.javeriana.edu.co/index.php/cvyu/article/download/5404/4408>
370. Outlines of Monserrat, Buenos Aires, 92 buildings: <https://www.openstreetmap.org/#map=18/-34.6115/-58.3815>
371. Outlines and storeys of Belgrano R, Buenos Aires, 38 buildings: <https://www.openstreetmap.org/#map=17/-34.5755/-58.4720>
372. Outlines of the centre of Casablanca, 88 buildings: <https://www.openstreetmap.org/#map=17/33.5920/-7.6170>
373. On the Écochard grid and the collective blocks of Carrières Centrales, with measured plans: <https://www.redalyc.org/pdf/375/37535373012.pdf>
374. *Africana Studia*, on the housing of Casablanca: <https://ojs.letras.up.pt/index.php/AfricanaStudia/article/download/13864/12466/50007>
375. Socks Studio, "Understanding the grid 1": <https://socks-studio.com/2016/12/07/understanding-the-grid-1-michel-ecochards-planning-and-building-framework-in-casablanca/>
376. Outlines of Hay Mohammadi, Casablanca, 19 buildings: <https://www.openstreetmap.org/#map=18/33.5875/-7.5615>
377. Outlines and storeys of Anfa, Casablanca, 254 buildings: <https://www.openstreetmap.org/#map=17/33.5890/-7.6570>
378. Building rules of Amman by zone, copied by a commercial page: <https://homes-jordan.com/short/V9kaj>
379. *Buildings* 15/12, 2071, 2025, on setbacks and daylight in Amman: <https://mdpi.com/2075-5309/15/12/2071>
380. Outlines of Jabal Amman, 358 buildings: <https://www.openstreetmap.org/#map=17/31.9520/35.9235>
381. Thesis on the traditional houses of Lebanon, Politecnico di Torino: <https://webthesis.biblio.polito.it/39037/1/tesi.pdf>
382. Outlines of Hamra, Beirut, 197 buildings: <https://www.openstreetmap.org/#map=18/33.8955/35.4825>
383. Outlines of the superquadras 100 to 308 south, Brasília: <https://www.openstreetmap.org/#map=17/-15.8175/-47.9015>
384. "Superquadra", Portuguese Wikipedia: <https://pt.wikipedia.org/wiki/Superquadra>
385. Outlines of the superquadras 400 south, Brasília: <https://www.openstreetmap.org/#map=17/-15.8180/-47.8890>
386. Outlines of the W3 Sul houses, Brasília, 647 buildings: <https://www.openstreetmap.org/#map=17/-15.8090/-47.9035>
387. Outlines of Guará, Brasília, 1,771 buildings: <https://www.openstreetmap.org/#map=17/-15.8260/-47.9840>
388. Outlines of Lago Sul, Brasília, 451 buildings: <https://www.openstreetmap.org/#map=17/-15.8390/-47.8675>
389. Outlines of Sector 22, Chandigarh, 403 buildings: <https://www.openstreetmap.org/#map=17/30.7330/76.7735>
390. Jit Kumar Gupta, "Chandigarh: experiment with low cost housing": <https://www.slideshare.net/JITKUMARGUPTA/chandigarh-experiment-with-low-cost-housing-107897277>
391. I. L. Nunes, on Jane Drew in Chandigarh, *CIDADES, Comunidades e Territórios* 47, 2023: <https://revistas.rcaap.pt/cct/article/view/29960/23859>
392. On the housing of Chandigarh, Karlsruhe Institute of Technology: <https://publikationen.bibliothek.kit.edu/1000184812/169006259>
393. Outlines of the shop blocks between Sectors 22 and 35, Chandigarh, 165 buildings: <https://www.openstreetmap.org/#map=17/30.7325/76.7740>
394. Outlines of Kutuzovsky Prospekt, Moscow, 70 buildings: <https://www.openstreetmap.org/#map=17/55.7450/37.5500>
395. "Stalinka", Russian Wikipedia: <https://ru.wikipedia.org/wiki/%D0%A1%D1%82%D0%B0%D0%BB%D0%B8%D0%BD%D0%BA%D0%B0>
396. Outlines of Cheryomushki, Moscow: <https://www.openstreetmap.org/#map=17/55.6800/37.5800>
397. Outlines of Perovo, Moscow, 72 blocks of five storeys: <https://www.openstreetmap.org/#map=17/55.7450/37.7800>
398. "1-464", Russian Wikipedia: <https://ru.wikipedia.org/wiki/1-464>
399. "K-7", Russian Wikipedia: <https://ru.wikipedia.org/wiki/%D0%9A-7_(%D1%81%D0%B5%D1%80%D0%B8%D1%8F_%D0%B4%D0%BE%D0%BC%D0%BE%D0%B2)>
400. Outlines of Serabranka, Minsk, 90 buildings: <https://www.openstreetmap.org/#map=17/53.8620/27.5950>
401. "P-44", Russian Wikipedia: <https://ru.wikipedia.org/wiki/%D0%9F-44>
402. Outlines of Osmolovka, Minsk, 33 houses of two storeys, dated 1947 to 1949: <https://www.openstreetmap.org/#map=17/53.9155/27.5640>
403. Outlines of Grushevka, Minsk, 111 houses of one storey: <https://www.openstreetmap.org/#map=17/53.8850/27.5050>
404. L. N. Chizhikova and M. N. Shmeleva on the Russian rural house, 1955: <https://eo.iea.ras.ru/wp-content/uploads/2019/11/eoarchive_1955_1_054_Chizhikova_Shmeleva.pdf>
405. Outlines of Mei Foo Sun Chuen, Hong Kong, 108 buildings: <https://www.openstreetmap.org/#map=17/22.3375/114.1390>
406. Outlines of Tin Shui Wai, Hong Kong: <https://www.openstreetmap.org/#map=17/22.4575/114.0015>
407. Teoalida, public housing of Hong Kong, sizes of the blocks: <https://www.teoalida.com/?p=18579>
408. Housing Authority, "Public housing blocks design in evolution": <https://www.housingauthority.gov.hk/en/about-us/publications-and-statistics/housing-dimensions/article/20110902/fun-deck-public-housing-blocks-design-in-evolution.html>
409. Outlines of Sham Shui Po, Hong Kong: <https://www.openstreetmap.org/#map=17/22.3305/114.1625>
410. On the standard blocks of Hong Kong, *Architecture* 4, 2024: <https://researchonline.rca.ac.uk/5721/1/architecture-04-00007-with-cover.pdf>
411. Outlines of village houses of Yuen Long, Hong Kong, 519 buildings: <https://www.openstreetmap.org/#map=17/22.4420/114.0265>
412. Buildings Department, New Territories exempted houses: <https://www.bd.gov.hk/en/safety-inspection/ubw/UBW-in-new-territories-exempted-houses/index_ubw_nteh_intro.html>
413. Outlines of the villas of Jumeirah, Dubai, 574 buildings: <https://www.openstreetmap.org/#map=17/25.2005/55.2440>
414. Outlines of the villas of Mirdif, Dubai, 538 buildings: <https://www.openstreetmap.org/#map=17/25.2200/55.4175>
415. S. A. Johnson, on the Emirati villa, *Urban Planning* 9, 2024: <https://cogitatiopress.com/urbanplanning/article/download/7775/3670>
416. Rashid and others, on the houses of the Emirates, *City, Territory and Architecture* 8, 2021: <https://link.springer.com/article/10.1186/s40410-021-00146-x>
417. Outlines of Al Satwa and the quarter to its south-west, Dubai, 820 buildings: <https://www.openstreetmap.org/#map=17/25.2200/55.2715>
418. Outlines of Deira, Dubai, 357 buildings: <https://www.openstreetmap.org/#map=17/25.2695/55.3050>
419. Outlines of the centre of Abu Dhabi, 362 buildings: <https://www.openstreetmap.org/#map=17/24.4890/54.3640>
420. Outlines of Dubai Marina, 167 buildings: <https://www.openstreetmap.org/#map=17/25.0815/55.1405>
421. Outlines of Vauban, Freiburg, 314 buildings: <https://www.openstreetmap.org/#map=17/47.9765/7.8265>
422. Passive house "Wohnen und Arbeiten", Vauban: <https://passivhaus-vauban.de/architektur.html>
423. Outlines of Hammarby Sjöstad, Stockholm, 82 buildings: <https://www.openstreetmap.org/#map=17/59.3030/18.1005>
424. Outlines of Schlierberg and the edge of Merzhausen, Freiburg, 132 buildings: <https://www.openstreetmap.org/#map=17/47.9740/7.8310>
425. "Solar Settlement at Schlierberg": <https://en.wikipedia.org/wiki/Solar_Settlement_at_Schlierberg>
426. Thesis on the lanes of Shanghai, Politecnico di Torino: <https://webthesis.biblio.polito.it/27594/1/tesi.pdf>
427. Outlines of the lanes of Jing'an, Shanghai, 401 buildings: <https://www.openstreetmap.org/#map=17/31.2265/121.4530>
428. Outlines of Caoyang, Shanghai, 361 buildings: <https://www.openstreetmap.org/#map=17/31.2385/121.4000>
429. Van Duyn, thesis on Caoyang, University of Washington: <https://digital.lib.washington.edu/researchworks/bitstreams/afaf43af-684e-45e7-b155-7395d498ce6f/download>
430. "Chinese condos", on staircases and lifts: <https://chinaessays.substack.com/p/chinese-condos>
431. Outlines of Futian, Shenzhen, 112 buildings of over 400 m²: <https://www.openstreetmap.org/#map=17/22.5415/114.0500>
432. Outlines of Shangsha and Xiasha villages, Shenzhen, 503 buildings: <https://www.openstreetmap.org/#map=17/22.5250/114.0275>
433. Outlines of Shipai village, Guangzhou, 249 buildings: <https://www.openstreetmap.org/#map=17/23.1320/113.3390>
434. Thesis on the villages in the city of Shenzhen, Politecnico di Torino: <https://webthesis.biblio.polito.it/17140/1/tesi.pdf>
435. On the rural houses near Nanjing, *Frontiers of Architectural Research* 15, 2026: <https://journal.hep.com.cn/foar/EN/PDF/10.1016/j.foar.2025.05.012>
436. Outlines of Jamsil, Seoul, 152 buildings: <https://www.openstreetmap.org/#map=17/37.5115/127.0875>
437. Outlines of Mok-dong, Seoul, built 1985 to 1986: <https://www.openstreetmap.org/#map=17/37.5360/126.8765>
438. Outlines of Banpo, Seoul, 105 buildings: <https://www.openstreetmap.org/#map=17/37.5035/126.9945>
439. Outlines of Mangwon, Seoul, 190 buildings: <https://www.openstreetmap.org/#map=17/37.5560/126.9040>
440. "The FAR Game", panels, Seoul Museum of Art: <https://sema.seoul.go.kr/semaaa/data/upload/attach/10000/17263/20211217105736511.pdf>
441. "Dasedae" house, Korean Wikipedia: <https://ko.wikipedia.org/wiki/%EB%8B%A4%EC%84%B8%EB%8C%80%EC%A3%BC%ED%83%9D>
442. Kim Jin-hyeong, on the standard farm house plans of Korea, 2007: <https://koreascience.kr/article/CFKO200706950836231.pdf>
443. Hwang Yong-un, on the standard farm house plans of 2009 to 2014, 2019: <https://koreascience.or.kr/article/JAKO201912261947239.pdf>
444. Outlines of villages near Damyang, 2,541 buildings, sheds included: <https://www.openstreetmap.org/#map=17/35.3200/126.9850>
445. Outlines of Highland Park, Los Angeles, 1,308 buildings, half of them of 1907 to 1923: <https://www.openstreetmap.org/#map=17/34.1120/-118.1990>
446. *Honor Bilt Modern Homes*, Sears, Roebuck and Co.: <https://archive.org/download/honorbiltmodernh00sear/honorbiltmodernh00sear_djvu.txt>
447. Outlines of Lakewood, Los Angeles, 1,131 houses, nearly all of 1950: <https://www.openstreetmap.org/#map=17/33.8520/-118.1290>
448. *Tract Housing in California, 1945–1973*: <https://planning.lacity.gov/odocument/7b3709a9-42d8-44ad-ac78-0bcf7fd70312/TractHousinginCalifornia_1945-1973.pdf>
449. Outlines of Maryvale, Phoenix, 664 houses: <https://www.openstreetmap.org/#map=17/33.4985/-112.1650>
450. SurveyLA, *Multi-Family Residential Development, 1910–1980*: <https://planning.lacity.gov/odocument/1a7b1647-4516-45da-9cff-db2db3b9b440/Multi-FamilyResidentialDevelopment_1910-1980.pdf>
451. Outlines of Palms, Los Angeles, 334 buildings, half of them of 1957 to 1967: <https://www.openstreetmap.org/#map=17/34.0260/-118.4090>
452. "Dingbat", Ordinary Homes: <https://ordinaryhomes.blogspot.com/2023/08/dingbat.html>
453. Outlines of a new tract in Gilbert, Phoenix, 218 houses: <https://www.openstreetmap.org/#map=17/33.2740/-111.7540>
454. SurveyLA, *Neighborhood Commercial Development, 1880–1980*: <https://planning.lacity.gov/odocument/7653581a-e554-43eb-840f-2b0e2916eccc/NeighborhoodCommercialDevelopment_1880-1980.pdf>
455. P. Bell, thesis on the houses of North Queensland, James Cook University, 1982: <https://researchonline.jcu.edu.au/37358/1/37358-bell-1982-thesis-volume-1.pdf>
456. Outlines of Paddington, Brisbane, 1,303 buildings: <https://www.openstreetmap.org/#map=17/-27.4600/152.9985>
457. Outlines of Ashgrove, Brisbane, 58 buildings: <https://www.openstreetmap.org/#map=17/-27.4460/152.9860>
458. *Traditional housing alterations and extensions design guide*, Brisbane City Council: <https://www.brisbane.qld.gov.au/content/dam/brisbanecitycouncil/corpwebsite/building-and-planning/documents/traditional-housing-alterations-and-extensions-design-guide.pdf.coredownload.pdf>
459. Heritage investigation of the Duration Cottages, St Marys, Penrith: <https://www.penrithcity.nsw.gov.au/images/council/council-business/Enclosure_3_to_Item_6__Duration_Cottages_Heritage_Investigation.pdf>
460. Outlines of Sunnybank, Brisbane, 104 buildings: <https://www.openstreetmap.org/#map=17/-27.5790/153.0600>
461. Outlines of Bentleigh East, Melbourne, 299 buildings: <https://www.openstreetmap.org/#map=17/-37.9265/145.0560>
462. *Heritage Typology Guide*, City of Wyndham, 2023: <https://wyndham.vic.gov.au/sites/default/files/2024-07/Heritage_Typology_Guide_-_2023-11-13.pdf>
463. Outlines of Lakemba, Sydney, 244 buildings: <https://www.openstreetmap.org/#map=17/-33.9185/151.0750>
464. Outlines of Carnegie, Melbourne, 110 buildings: <https://www.openstreetmap.org/#map=17/-37.8910/145.0560>
465. C. Pickett, on the "six-pack", 2009: <https://www.aicomos.com/wp-content/uploads/2009_UnlovedModern_Pickett_Charles_SixPack_Paper.pdf>
466. Outlines of Baldivis, Perth, 54 houses: <https://www.openstreetmap.org/#map=17/-32.3160/115.8160>
467. Susan Roaf, *The Windcatchers of Yazd*, house plots and organization, pp. 119–121: <https://radar.brookes.ac.uk/radar/file/cc6d925a-6820-470a-99fc-f08818b49437/1/Roaf1988Windcatchers.pdf#page=174>
468. *Architectural Legacies as Climate Shields*, Fahadan courtyard proportions: <https://www.researchgate.net/publication/398302908_Architectural_Legacies_as_Climate_Shields_Traditional_Persian_Design_Countering_Urban_Heat_Islands_in_Yazd>
469. *The Spatial Structure of Yazd Courtyard Houses*, survey of 37 houses: <https://www.mdpi.com/2075-5309/11/6/262>
470. Afsaneh Soltani, Yazd housing thesis, plans and sections of the Lari and Tehrani houses: <https://repositum.tuwien.at/bitstream/20.500.12708/4796/2/Soltani%20Afsaneh%20-%202017%20-%20From%20heritage%20to%20sustainable%20design%20focus%20on...pdf#page=117>
471. *Explaining the Pattern of Natural Ventilation in Central Courtyards of Traditional Houses Based on Orientation*, Lariha and Golshan case descriptions: <https://www.sciencedirect.com/science/article/pii/S3051052X26000033>
472. *Encyclopaedia Iranica*, “Bāzār i. General,” shop frontage and use: <https://www.iranicaonline.org/articles/bazar-index/bazar-i/>
473. *Encyclopaedia Iranica*, “Isfahan xii. Bazaar: Plan and Function,” Safavid commercial levels: <https://www.iranicaonline.org/articles/isfahan-xii-bazaar-plan-and-function/>
474. *Developing a Framework for Qualitative Evaluation of Urban Interventions in Iranian Historical Cores*, Fig. 3.24, observed shuttered frontage at Shahshahan: <https://pure.tudelft.nl/ws/portalfiles/portal/4637657/manuscript_June_2016.pdf#page=125>
475. Adelheid Otto, “When and how Did Ur Recover in the Old Babylonian Period?”, the Area 5 house and its yard: <https://www.vorderas-archaeologie.uni-muenchen.de/personen/professoren/otto/publikationen/ii_99_ao_12icaane-vol-2-oa.pdf#page=18>
476. Elizabeth C. Stone, “Houses, Households and Neighborhoods in the Old Babylonian Period,” pp. 229–235: <https://www.academia.edu/4764666/Elizabeth_C_Stone_Houses_Households_and_Neighborhoods_in_the_Old_Babylonian_Period_The_Role_of_Extended_Families_in_K_R_Veenhof_ed_Houses_and_Households_in_Ancient_Mesopotamia_Istanbul_Nederlands_Instituut_voor_het_Nabije_Oosten_1997_229_235>
477. Plan of 5, 7 and 9 Paternoster Row, after Miglus: <https://www.researchgate.net/figure/A-building-with-three-3-or-4-room-row-houses-5-7-and-9-Paternoster-Row-Ur-after_fig1_315837726>
478. Leonard Woolley, Max Mallowan, *Ur Excavations VII. The Old Babylonian Period*, 1976, pp. 23–33 and the house catalogue. [Internet Archive](https://archive.org/details/ur-excavations-vii.-the-old-babylonian-period)
479. Leonard Woolley, *Excavations at Ur*, domestic houses and reconstruction of No. 3 Gay Street, pp. 180–185: <https://www.fadedpage.com/books/20181186/html.php>
480. Hafford, Einwag and Otto, “Balance weights from the recent excavations at Ur, 2015–2019,” merchant households and excavation areas: <https://www.vorderas-archaeologie.uni-muenchen.de/personen/professoren/otto/publikationen/hafford-einwag-otto_ur_weights.pdf#page=9>
481. Ra'eda Abdalla and Zeidan Kafafi, *Domestic Houses in Iron Age II in the Northern Jordan Valley*, Tell es-Sa'idiyeh plans and descriptions: <https://fis.uni-bamberg.de/server/api/core/bitstreams/b91f4887-18ef-4d96-a3a7-c13d06d5cdbf/content#page=18>
482. Avraham Faust, Shlomo Bunimovitz, *The Four-Room House*, 2014, on house sizes. [Bar-Ilan](https://lisa.biu.ac.il/files/lisa/shared/135-_faust-bunimovitz-2014-in_household_religion-four_room_houses.pdf)
483. Avraham Faust, “Differences in Family Structure Between Cities and Villages in Iron Age II,” *Tel Aviv* 26, habitation areas and upper-storey evidence: <https://www.academia.edu/1504565/Differences_in_Family_Structure_Between_Cities_and_Villages_in_Iron_Age_II_Tel_Aviv_26_1999_233_252>
484. Israel Antiquities Authority, *Tell Beit Mirsim (South)*, 2019 excavation report and plan: <https://hadashot.iaa.org.il/Report_Detail_Eng.aspx?id=25641>
485. Amihai Mazar, *Excavations at Tel Beth-Shean 1989–1996*, vol. I, Building 28636 and comparison tables: <https://www.academia.edu/37224993/Mazar_A_2006_Excavations_at_Tel_Beth_Shean_1989_1996_Volume_I_From_the_Late_Bronze_Age_IIB_to_the_Medieval_Period_Jerusalem_Israel_Exploration_Society_and_the_Hebrew_University_of_Jerusalem>
486. Antonina Pisarchik, *The Urban Dwelling of Bukhara and Khiva* (Russian), measured Musa Khoja house: <https://abashin.org/wp-content/uploads/2024/04/pisarchik.pdf>
487. R. U. Pardaeva, survey of vernacular architecture in the Bukhara oasis (Russian), guest and family courts: <https://www.academia.edu/108076345/>
488. Mavlyuda Yusupova, “Trade Buildings of Bukhara in the Fifteenth and Sixteenth Centuries” (Russian), *San'at*: <https://sanat.orexca.com/2000-rus/2000-3-2/mavluda_usupova/>
489. *Evolution of Mass Public Buildings and Complexes*, plans and dimensions of Bukhara's trading domes: <https://media.neliti.com/media/publications/407500-evolution-of-mass-public-buildings-and-c-1605f9f1.pdf#page=7>
490. *Historical Bazaars of Central Asia*, commercial cells at Telpak Furushon: <https://www.researchgate.net/publication/339156503_Historical_bazaars_of_central_asia_-_predictors_of_modern_shopping_centers>
491. Aikaterini Koltsida, *Domestic Space and Gender Roles in Ancient Egypt*, Deir el-Medina and Amarna village houses: <https://burning.farm/downloads/BurningFarm_Domestic%20Space%20and%20Gender%20Roles%20in%20Ancient%20Egypt_Aikaterini%20Koltsida.pdf>
492. Artehistoria, section and plan of a typical Deir el-Medina dwelling: <https://artehistoria.com/obras/vivienda-de-deir-el-medineh-seccion-y-planta>
493. Egyptian Museum Berlin, *Amarna* exhibition catalogue, domestic building materials, house sizes and room plans: <https://www.smb.museum/fileadmin/website/Museen_und_Sammlungen/Aegyptisches_Museum_Papyrussammlung/02_Sammeln_Forschen/Sammlung/Nofretete/Katalog/amarna-catalogue-english_low-res_8MB.pdf#page=72>
494. Kate Spence, “Settlement Structure and Social Interaction at El-Amarna,” cross-section of domestic plans: <https://austriaca.at/0xc1aa5576_0x00238951.pdf#page=2>
495. Amarna Project, “Main City,” excavated dwellings, upper-floor evidence and workshops: <https://www.amarnaproject.com/amarna-the-place/main-city/>
496. *Old Dongola: Development, Heritage, Archaeology*, fieldwork 2019–2021, zone 1.9, U171/178: <https://www.peeters-leuven.be/download_OA.php?id=9789042953055&name=Old+Dongola%3A+Development%2C+Heritage%2C+Archaeology.+Fieldwork+in+2019-2021#page=161>
497. Artur Obłuski and Dorota Dzierbicka, “Starting anew at Old Dongola,” Funj houses and comparison with Makurian dwellings: <https://www.sudarchrs.org.uk/wp-content/uploads/2023/08/SARS_SN25_ObluskiDzierbicka.pdf#page=5>
498. *Medieval Nubia*, “Towns, villages and houses,” changes in domestic plans and roofs: <https://www.medievalnubia.info/dev/index.php/Towns,_villages_and_houses>
499. Nowotnick, Wolf, Wöss, Büchner and Minow, *Hamadab: Urban Living at the Nile in Meroitic Times*, domestic quarters: <https://www.academia.edu/24517138/>
500. Mohamed Bashir, “Meroitic North and South,” Hamadab domestic block and floor reconstruction: <https://www.researchgate.net/publication/369765866_Meroitic_North_and_South_a_structural_comparison_between_the>
501. Włodzimierz Godlewski, Old Dongola excavation report, House A.106, plan and sections: <https://bazhum.muzhp.pl/media/texts/polish-archaeology-in-the-mediterranean/1999-tom-10/polish_archaeology_in_the_mediterranean-r1999-t10-s197-206.pdf#page=3>
502. Mark Lehner, “Shareholders,” Giza temple-court apartments and the houses of Khentkawes Town: <https://gizamedia.rc.fas.harvard.edu/documents/lehner_hes_1_2015.pdf#page=62>
503. Giza Plateau Mapping Project, 2009–2010 annual report, Building E dimensions and phase plans: <https://oi.uchicago.edu/sites/default/files/uploads/shared/docs/09_10_Giza.pdf#page=10>
504. Pillai HOC College of Architecture, *Hastavem*, Madanpura household workshops and “Typical weaver spaces.” <https://phcoa.ac.in/wp-content/uploads/2023/07/hastavem-2019-20.pdf#page=17>
505. S. Jamal, R. Hazarika and A. Sen, *Household Morphology of Varanasi Weavers*, 2020. <https://www.ijstr.org/final-print/feb2020/Household-Morphology-Of-Varanasi-Weavers.pdf#page=1>
506. L. A. Verma and F. Bano, *Socio-Environmental Sustainability of Traditional Courtyard Houses of Lucknow and Varanasi*, 2023, houses 3 and 4, figures 5, 6, 29 and 30. <https://journalsojs3.fe.up.pt/index.php/upjeng/article/download/2183-6493_009-001_001438/737/10114#page=26>
507. *Dainik Jagran*, Hindi report on Kashmiri Mal's house, 2022. <https://www.jagran.com/uttar-pradesh/varanasi-city-varanasi-kashmiri-mal-ki-haveli-a-feature-of-luxurious-architecture-and-carved-pillars-and-arches-jagran-special-22793190.html>
508. Tamil Nadu rural housing study, chapter 7, “Local building skills and materials as a basis for self-reliance,” figure 7.1, WZB copy. <https://bibliothek.wzb.eu/pdf/1992/ii92-303.pdf#page=136>
509. UNESCO World Heritage Centre, Indian tentative-list dossier, *Chettinad, Village Clusters of the Tamil Merchants*. <https://whc.unesco.org/en/tentativelists/5920>
510. MIDAS architecture journal, passive design cases, dimensioned Chettinad plan and Nathmal Ji haveli drawing. <https://www.iiacd.org/projects/vernacular/Vernacular_Journal-of-MIDAS-architecture-college.pdf#page=68>
511. M.N.M. Jain School of Architecture, Pudaiyalur rural survey, sections 6.3.1–6.3.4. <https://mnmjsa.ac.in/wp-content/uploads/2019/12/RURALS-REPORT.pdf#page=31>
512. R. Nagaswamy, *Tamil Nadu, The Land of the Vedas*, chapter 22, especially Tippirajapuram. <https://tamilartsacademy.com/books/TTLV/chapter_22.html>
513. B. Vedhajanani, L. R. Amirtham and M. A. Kamal, *Impact of Courtyards on Climatic and Spatial Attributes in a Vernacular House: Case of Kumbakonam in Tamil Nadu, India*, 2025, table 2. <https://www.researchgate.net/publication/395112770_Impact_of_Courtyards_on_Climatic_and_Spatial_Attributes_in_a_Vernacular_House_Case_of_Kumbakonam_in_Tamil_Nadu_India>
514. Jadavpur University, *Chettinad House*, architectural field and measured drawings, zones 1–6 and zone 4 sections. <https://jadavpuruniversity.in/storage/2024/10/Chettinad-House.pdf#page=2>
515. V. Gupta, *Natural Cooling Systems of Jaisalmer*, 1985, figures 5–8. <https://www.researchgate.net/publication/237407717_Natural_Cooling_Systems_of_Jaisalmer>
516. Rajasthan Tourism, Hindi inventory descriptions of the Patwa houses and other Jaisalmer havelis. <https://www.tourism.rajasthan.gov.in/hi/jaisalmer.html>
517. Indira Gandhi National Centre for the Arts, architectural inventory RJ/JSL-094, Nathmal Ji Ki Haveli. <https://ignca.gov.in/asi_reports/rjjsl_094.pdf#page=1>
518. J. Matthews, doctoral thesis on the thermal performance of Jaisalmer courtyard houses, University of East London, 2000, chapter 3. <https://www.scribd.com/doc/299973516/Thermal-Comfort-in-the-Havelis-of-Jaisalmer>
519. K. N. Dikshit, *Prehistoric Civilization of the Indus Valley*, Sir William Meyer Lectures, housing section. <https://www.scribd.com/document/435140046/Sir-William-Meyer-Lectures-K-N-Dikshit-Prehistoric-Civilization-of-the-Indus-Valley-Indus-Publications-1988>
520. D. Miller, *The Indus Civilization*, discussion of Sarcina's Mohenjo-daro house-size study. <https://www.columbia.edu/itc/anthropology/v3922/pdfs/miller.pdf#page=8>
521. J. Marshall, *Mohenjo-daro and the Indus Civilization*, vol. I, chapter II, HR House VIII and small dwellings. <https://telibrary.com/wp-content/uploads/2022/08/Mohenjo-Daro-And-The-Indus-Civilization.pdf#page=50>
522. J. M. Kenoyer, chapter on the Indus civilisation in *The Cambridge World Prehistory*, 2014, architecture and domestic crafts. <https://www.societyforasianart.org/sites/default/files/2%20Kenoyer2014%20Indus%20Civilization%20Cambridge%20U%20Press.pdf#page=11>
523. E. J. H. Mackay, *Further Excavations at Mohenjo-daro*, vol. I, House III and adjoining lanes. <https://ignca.gov.in/Asi_data/18225.pdf#page=119>
524. A. Alexander, Leh conservation thesis, residential typologies, pages 100–101. <https://www.tibetheritagefund.org/media/download/leh_conservation_aa.pdf#page=100>
525. National Institute of Disaster Management, *Mainstreaming Disaster Risk Reduction in Housing Sector*, Leh housing description. <https://www.nidm.mha.gov.in/pdf/pubs/DRR-housing.pdf#page=42>
526. *Sustainable Potentiality of Achieving Thermal Comfort in Vernacular Ladakhi Dwellings in Cold Desert of India*, ISVS 12, table 4. <https://www.researchgate.net/publication/378267845_Sustainable_potentiality_of_achieving_thermal_comfort_in_vernacular_Ladakhi_dwellings_in_cold_desert_of_India_Case_study_of_Ladakhi_houses_in_Leh_Ladakh>
527. M. Ahmed, *The Old Town Leh, Ladakh*, Sahapedia, houses and rabsal photographs. <https://www.sahapedia.org/the-old-town-leh-ladakh-0>
528. *Rural Energy Planning for the Indian Himalaya*, ICIMOD copy, figure 7 and text on the Ladakh house. <https://lib.icimod.org/records/r8dbt-r8q52/files/Rural%20Energy%20Planning%20for%20the%20Indian%20Himalaya.pdf?download=1#page=30>
529. Tibet Heritage Fund, Barkhor house typology in *Tibet Geographic*, 2006, Zim-sha, Gora and Khang-pa sections. <https://www.tibetheritagefund.org/_obj/?c=3&cc=0&o=0&r=107#page=3>
530. L. Liangqi, Chinese report on the survey of the historic Barkhor courtyards, *China Culture Daily*, 2012. <https://gj.yuanlin.com/Html/Detail/2012-3/14500.html>
531. *Tibet Daily*, Chinese account of Tibetan domestic construction and dimensions, 2015. The dimensional passage describes Tibetan houses generally. <https://www.xzxw.com/lyrw/2015-03/21/content_1288073.html>
532. Tibet Heritage Fund, Tadongshar conservation record, plans, section and arga roof. <https://www.asianart.com/lhasa_restoration/76houses/tadongshar/index.html>
533. Zhou Daguan, *A Record of Cambodia*, dwellings and trade excerpts at the National Library of Australia. [The way of life in the Khmer Empire](https://www.library.gov.au/learn/digital-classroom/angkorkhmer-empire-802-1431/way-life-khmer-empire)
534. Miriam T. Stark and colleagues, *The Angkorian City*, residential archaeology and fig. 12. [Chapter PDF](https://angkordatabase.asia/libs/docs/Stark-Carter-Heng-Chhay-Evans-2018-Angkorian-City-Hariharalaya-to-Yashodhapura.pdf#page=9)
535. UN-Habitat Cambodia, *Coastal Cambodia Building Style Observations*, annex to the Adaptation Fund project revision. [Survey observations](https://www.adaptation-fund.org/wp-content/uploads/2024/04/AFB.PPRC_.33.44_Request-for-project-change_UN-Habitat_Cambodia.pdf#page=191)
536. A. I. Che-Ani and colleagues, *Assessing the Condition of Traditional Khmer Timber Houses in Cambodia*, 2008, tables 1 and 2. [Article PDF](https://link.springer.com/content/pdf/10.1057/jba.2008.33.pdf#page=5)
537. Phin Vicheasachara, APSARA Authority, *Wooden Architecture*, 2011, section III and figs. 11–15. [ACCU training report](https://www.nara.accu.or.jp/img/report/grouptraining/2011.pdf#page=51)
538. Sarah Klassen and colleagues, *Diachronic Modeling of the Population Within the Medieval Greater Angkor Region Settlement Complex*, 2021, mound method. [Science Advances article](https://researchnow.flinders.edu.au/files/37926315/eabf8441.full.pdf#page=6)
539. Talis Talving-Loza, *Ethnoarchaeology in the Traditional Villages of Bagan, Myanmar*, Trent University, 2020, figs. 2.7–2.8, chapters 4 and 5. [Thesis PDF](https://batadora.trentu.ca/_flysystem/fedora/2022-04/Ethnoarchaeology_in_the_Traditional_Villages_of_Bagan_Myanmar_Some_Insights_for_Settlement_Archaeology.pdf)
540. IRAW at Bagan, 2019 field season report, excavations at Shwe Creek and Otein Taung. [Field report](https://www.academia.edu/43203043/Integrated_Socio_Ecological_History_of_Residential_Patterning_Agricultural_Practices_and_Water_Management_at_the_Classical_Burmese_Bama_Capital_of_Bagan_Myanmar_11_th_to_14_th_Century_CE_Report_on_the_2019_IRAW_at_Bagan_Field_Season_Edited_By)
541. J. E. Bridges, *Burmese Manual*, 1915, p. 67. [Manual PDF](https://www.tuninst.net/BkCnd-LIB/JEBridges-BurGramm-1915.pdf#page=113)
542. Myanmar: Nandar Linn, *Integration of Traditional Architectural Identities with Contemporary Myanmar Houses in Central Myanmar*, Kyoto University, 2018, section 2.4 (posts and spans) and chapter 6 (roof height). [Dissertation](https://repository.kulib.kyoto-u.ac.jp/server/api/core/bitstreams/a001eb3d-d094-44e5-81e3-27590215f41a/content). Java: Jogja Heritage Society and UNESCO, *Homeowner's Manual, Kotagede*, 2007, building heights and bamboo walls. [Manual](https://webarchive.unesco.org/web/20160711151013/http:/www.unescobkk.org/fileadmin/user_upload/culture/Publications/Kotagede_Yogyakarta.pdf)
543. San San, *Study on architectural aspect of traditional Bamar timber houses*, IJIRMF 3(8), 2017. [PDF](https://www.ijirmf.com/wp-content/uploads/IJIRMF201708031.pdf)
544. Yogyakarta Special Region Culture Office, *Mengenal Bangunan Berarsitektur Tradisional Jawa: Bangunan Kampung*. [Heritage article](https://budaya.jogjaprov.go.id/artikel/detail/Mengenal-Bangunan-Berarsitektur-Tradisional-Jawa-Bangunan-Kampung)
545. Lelono and Taniardi, *Tengger*, 2019, section on dwelling forms. [Indonesian government repository](https://repositori.kemendikdasmen.go.id/17011/1/Lelono%20dan%20Taniardi_Tengger_2019.pdf#page=70)
546. *Kotagede*, Indonesian government cultural guide, house forms and fabric. [Guide PDF](https://repositori.kemendikdasmen.go.id/14295/1/Kotagede.pdf#page=64)
547. Yogyakarta Special Region Culture Office, *Mayangkara* 12, inventory of the Widyosusanto houses in Wates. [Inventory PDF](https://budaya.jogjaprov.go.id/attachment/view?filename=Mayangkara+12_compressed.pdf&id=4119#page=11)
548. Bantul Culture Office, *Rumah Tradisional Milik UGM*, inventory of the Kotagede compound. [Survey PDF](https://disbud.bantulkab.go.id/storage/disbud/menu/407/97.-Rumah-Tradisional-Milik-UGM.pdf#page=3)
549. Noriko Takiyama and colleagues, *Seismic Performance Evaluation of Indonesian Traditional Wooden Structures Damaged by 2006 Central Java Earthquake*, 2012, tables 1 and 2 and fig. 6. [Measured survey](https://www.jstage.jst.go.jp/article/aijs/77/675/77_739/_pdf/-char/en#page=2)
550. Jogjacagar heritage record, [Kotagede house, Alun-alun KG III/771](https://jogjacagar.jogjaprov.go.id/detail/4969/x): lot about 600 m², house 225 m², open hall 90 m².
551. Jogjacagar, [Kotagede house KG III/723](https://jogjacagar.jogjaprov.go.id/detail/4967/x).
552. Jogjacagar, [Kotagede limasan KG III/774](https://jogjacagar.jogjaprov.go.id/detail/4970/x): the limasan form of these houses; it gives no dimensions.
553. *Pergeseran Interpretasi terhadap Nilai-Nilai Keagamaan di Kawasan Industri Kotagede, Yogyakarta*, residential yards, trades and enclosures. [Indonesian government repository](https://repositori.kemendikdasmen.go.id/14168/1/Pergeseran%20interpretasi%20terhadap%20nilai%20nilai%20keagamaan%20di%20kawasan%20industri%20kotagede%20yogyakarta.pdf#page=28)
554. Museum Sønderjylland, Styding excavation report HBV 1340 IV, Vikingvej, p. 6 and fig. 4. <https://vejentilviden.dk/Kulturhistoriske%20rapporter/HBV%201340%20IV_Kulturhistorisk%20rapport.pdf>
555. Museum Burg Bederkesa, Feddersen Wierde settlement and household economy. <https://www.burg-bederkesa.de/archaeologie-im-museum/feddersen-wierde>
556. Wikipedia in German, *Feddersen Wierde*, and in English, *Trelleborg (Slagelse)*: house size, mounds, number of people; block and house lengths. <https://de.wikipedia.org/wiki/Feddersen_Wierde> <https://en.wikipedia.org/wiki/Trelleborg_(Slagelse)>
557. W.-R. Teegen and M. Schultz, study of the Feddersen Wierde population, p. 115, citing Haarnagel's excavation monograph on house heights and openings. <https://www.gapa-kn.de/GAPA_Band1_PDFs/12.pdf#page=5>
558. Steen Hvass, Vorbasse excavation synthesis in *Diakrone bebyggelsesundersøgelser*, pp. 55–56 and fig. 3. <https://www.sdu.dk/-/media/files/om_sdu/institutter/iks/arkiv/ihks/kdc/symposieberetninger/shi_34_1987.pdf#page=58>
559. Helena Hamerow, *Early Medieval Settlements*, pp. 83–84, Vorbasse farmstead structure and sunken buildings. <https://ndl.ethernet.edu.et/bitstream/123456789/51955/1/7.HELENA%20HAMEROW.pdf>
560. Steen Hvass, settlement account in *Vejle Amts Årbog 1990*, Haugsted and the farmhouses near Jelling. <https://slaegtsbibliotek.dk/807127.pdf#page=72>
561. Viborg Museum, *Vikinger på Vestermarken*, excavated grubehus and comparative wall heights. <https://viborgmuseum.dk/leksikon/v/vikinger-paa-vestermarken>
562. Anna-Elisabeth Jensen, Museum Lolland-Falster, *Vikingeborgen Trelleborg*. <https://lex.dk/Vikingeborgen_Trelleborg>
563. Nordjyske Museer, Trelleborg and its garrison households. <https://nordjyskemuseer.dk/en/trelleborg-the-world-of-the-viking-warrior/>
564. Slagelse Municipality, *Lokalplan 1224*, archaeological basis and proposed full-scale reconstruction, pp. 23–24. <https://en.natmus.dk/fileadmin/user_upload/Editor/natmus/Trelleborg/Vikinge_age_ring_fortresses/Trelleborg_districtplan_1224.pdf#page=23>
565. Cork County Council, *Heritage Houses of County Cork*, p. 12, houses from ringfort excavations. <https://www.corkcoco.ie/sites/default/files/2022-10/heritage_houses_of_county_cork_2014_-_text_version.pdf#page=12>
566. Gerry O'Keeffe, *Tullaroan Enclosures*, regional comparison of houses and farm enclosures. <https://kilkennyarchaeologicalsociety.ie/wp-content/uploads/2022/08/OKR2014-09-Gerry-OKeeffe-Tullaroan-Enclosures.pdf#page=13>
567. Robert M. Chapple's account of Jackie McDowell's excavation lecture on Deer Park Farms, with the wall, door and roof evidence. <https://rmchapple.blogspot.com/2016/04/jackie-mcdowell-on-dry-ground-early.html>
568. Corent 2008 excavation report, section 5.2, building H, residential use and high-status finds. <https://www.alesiajura.fr/8_Rapport%20de%20fouille-2008.pdf>
569. Corent 2007 excavation report, fig. 8 and pp. 20–22 on C6, fig. 62 and pp. 111–112 on the early plots, and pp. 116–119 on the market. <https://www.alesiajura.fr/7_Oppidum%20et%20sanctuaire.pdf>
570. *Oppidum de Corent (63): bilan provisoire des recherches consacrées à l'habitat (2005–2008)*, AFEAF bulletin 27. <https://www.persee.fr/doc/afeaf_1959-2248_2009_num_27_1_1931?pageId=T16_50>
571. Archaeological Services Inc., *The Archaeology of the Mantle Site*, village plan, phases and individual house descriptions. [Report](https://asiheritage.ca/wp-content/uploads/2020/06/Mantle-Final-Report.pdf#page=36)
572. D. A. Robertson and colleagues, *The Wiacek Site Revisited*, *Ontario Archaeology* 60, Table 1 and house spacing. [Article](https://ontarioarchaeology.org/wp-content/uploads/oa060-03_robertson.pdf#page=5)
573. G. M. Dawson, *On the Haida Indians of the Queen Charlotte Islands*, pp. 147–148, measured house at Ḵung and North Island comparison. [Survey](https://electriccanadian.com/history/first/haidaindians.pdf#page=51)
574. *Airflow Analysis of the Haida Plank House, a Breathing Envelope*, section 2.1, SGang Gwaay house 3 and reconstructed elevation. [Article](https://www.mdpi.com/1996-1073/14/16/4871)
575. A. P. Niblack, *The Coast Indians of Southern Alaska and Northern British Columbia*, 1890, passages on Haida houses and villages. [Extract](https://tota.world/article/515)
576. N. Levinton, *Vivienda y vida privada*, pp. 175–176, Guaraní dimensions in the historical literature. [Article](https://hispaniasacra.revistas.csic.es/index.php/hispaniasacra/article/download/666/664/661#page=5)
577. S. Villalba and colleagues, *Rescate de la arquitectura vernácula guaraní*, pp. 15–16, communal-house dimensions and construction. [Study](https://www.conacyt.gov.py/sites/default/files/upload_editores/u294/Rescate-de-la-arquitectura-vernacula-guarani-ENFOQUE-TERRITORIAL.pdf#page=16)
578. J. R. Rengger, observations from his 1818–1826 journey in Paraguay, French text pp. 116–117, chief's dwelling. [Account](https://upload.wikimedia.org/wikipedia/commons/c/c3/Reise_nach_Paraguay_in_den_jahren_1818_bis_1826_%28IA_reisenachparagua00reng%29.pdf#page=170)
579. W. Gumbley and colleagues, *Management of Wetland Archaeological Sites in New Zealand*, pp. 50–51, Mangakaware 2. [Department of Conservation report](https://www.doc.govt.nz/globalassets/documents/science-and-technical/SfC246a.pdf#page=11)
580. Winyama, *Ancient Aquaculture Sites in Budj Bim Cultural Landscape*, interview on wuurn construction and orientation. [Interview](https://www.winyama.com.au/news-room/ancient-aquaculture-sites-in-the-budj-bim-cultural-landscape)
581. Gunditj Mirring Traditional Owners Aboriginal Corporation, *Cultural Features of the Budj Bim Landscape*, house dimensions and materials. [Fact sheet](https://www.gunditjmirring.com/_files/ugd/b5965f_afb540680f114f079881c69cd76ab4f8.pdf#page=2)
582. Canal house: <https://en.wikipedia.org/wiki/Canal_house>
583. Getty Conservation Institute, Our Lord in the Attic, construction: <https://getty.edu/conservation/publications_resources/teaching/case/olita/building/construction_building.html>
584. West Heslerton, *Internet Archaeology* 5: <https://intarch.ac.uk/journal/issue5/westhes/3-6-2.htm>
585. Roger B. Ulrich, *Contignatio, Vitruvius, and the Campanian Builder*, pp. 144 and 150. [American Journal of Archaeology](https://www.ostia-antica.org/fulltext/ulrich/ulrich-1996.pdf).
586. OpenStreetMap contributors, western Pompeii, 117 outlines, measured on 2027-01-01. Short side at 10, 25, 50, 75, 90 %: 4.0, 4.8, 6.5, 11.9, 20.0 m; long side 5.5, 7.0, 11.4, 20.3, 29.5 m. <https://www.openstreetmap.org/#map=18/40.7505/14.4840>
587. Herculaneum, Insula Orientalis II, shop mezzanines and upper dwellings, including the account attributed to M. P. Guidobaldi. [Herculaneum in Pictures](https://herculaneuminpictures.com/Ins%20Or%202/Herculaneum%20Ins%20Or%202%2001.htm).
588. *Shops and Shopping in Ancient Rome*, *Pegasus* 56, taberna entrances and the shutter cast. [University of Exeter](https://sites.exeter.ac.uk/pegasus/wp-content/uploads/sites/609/2013/06/Issue-56-2013.pdf#page=19).
589. Marina Weilguni, *Streets, Spaces and Places: Three Pompeiian Movement Axes Analysed*, section 7.3. [DiVA](https://www.diva-portal.org/smash/get/diva2%3A416740/fulltext01.pdf#page=266).
590. G. Milne and A. Wardle, "Early Roman development at Leadenhall Court, London", *Transactions of LAMAS* 44: <https://archaeologydataservice.ac.uk/catalogue/adsdata/arch-4072-1/dissemination/pdf/LAMAS_Vol44_23-169_EarlyRomanDevelopmentLeadenhallCourtLondonAndRelatedResearch.pdf>
591. *Ercolano*, entry 35, Casa a Graticcio. [Parco Archeologico di Ercolano](https://ercolano.cultura.gov.it/wp-content/uploads/2024/10/ercolano_ita.pdf#page=42).
592. *Casa a Graticcio*, secondary visitor description. [AroundUs](https://it.aroundus.com/p/8152283-casa-a-graticcio).
593. *Caseggiato di Diana*, panel on the site, and the page of Ostia Antica: <https://www.hmdb.org/m.asp?m=281395>, <https://www.ostia-antica.org/regio1/3/3-3.htm>
594. OpenStreetMap contributors, Ostia Antica, 102 outlines, measured on 2027-01-01. Short side 5.4, 7.2, 10.5, 16.4, 24.9 m; long side 9.2, 13.1, 21.2, 33.4, 63.2 m. <https://www.openstreetmap.org/#map=17/41.7545/12.2890>
595. Philip Perkins and Elizabeth Fentress, *Cosa and the Ager Cosanus*, section 19.1.3. [Open Research Online](https://oro.open.ac.uk/48148/1/PerkinsFentress%20postprint.pdf#page=3).
596. David L. Stone, *A Fishy Business at Pompeii: The House of the Sarno Lararium*, pp. 301–303 and fig. 2. [Journal of Roman Archaeology](https://www.cambridge.org/core/services/aop-cambridge-core/content/view/DBC1C341C45AC442715F1344B62ADAA9/S1047759426100865a.pdf/fishy_business_at_pompeii_the_house_of_the_sarno_lararium.pdf).
597. OpenStreetMap contributors, Herculaneum, 107 outlines, measured on 2027-01-01. Short side 4.5, 5.1, 8.6, 13.1, 22.7 m; long side 6.2, 10.2, 17.2, 23.2, 34.4 m. <https://www.openstreetmap.org/#map=18/40.8060/14.3478>
598. August Mau, *Pompeii, Its Life and Art*, chapters VI and XXXIII, especially figs. 117–118. [Project Gutenberg](https://www.gutenberg.org/files/42715/42715-h/42715-h.htm).
599. *Roman Housing (Houses and Villas)*, atrium, compluvium, impluvium and rear peristyle. [Parco Archeologico di Pompei](https://pompeiisites.org/en/pompeii-map/analysis/roman-housing/).
600. Thomas Staub, *The Casa del Torello di Bronzo (V 1,7) in Pompeii*, chapters 3, 5 and 7, Appendix 3 and table 1. [Dissertation text](https://www.academia.edu/41288290/The_Casa_del_Torello_di_Bronzo_V_1_7_in_Pompeii_Investigating_a_residential_house_and_its_complex_water_system).
601. *Villa Regina, Boscoreale*, Parco Archeologico di Pompei: <https://pompeiisites.org/en/boscoreale-en/villa-regina-boscoreale/>
602. Julio Navarro Palazón and Pedro Jiménez Castillo, *Estudio sobre once casas andalusíes de Siyâsa*, especially nos. 3 and 17. [Patrimonio Cultural de la Región de Murcia](https://patrimoniocultural.carm.es/documents/1806272/1815020/36-SIYASA_Siyasa.ps.pdf/723aeef2-3c9a-41a3-b702-591918a8e0bf).
603. Antonio Orihuela, *La casa andalusí: un recorrido a través de su evolución*, *Artigrama* 22, 2007, on Siyâsa and Mértola. [Universidad de Zaragoza](https://papiro.unizar.es/ojs/index.php/artigrama/article/download/7902/6603/28100)
604. Antonio Almagro and Antonio Orihuela, *De la casa andalusí a la casa morisca: la evolución de un tipo arquitectónico*, pp. 51–59. [Universidad de Castilla-La Mancha repository](https://ruidera.uclm.es/xmlui/bitstream/handle/10578/4983/EST_076_CAP3.pdf%3Bsequence%3D1#page=5).
605. Antonio Orihuela, *Palacios y viviendas urbanas*, section 3.2. [Universidad de Granada](https://abierta.ugr.es/pluginfile.php/74049/mod_resource/content/7/3_2_ES.pdf).
606. *La casa de Zafra*, plot and patio. A secondary web page: <http://granadanazari.blogspot.com/2009/03/la-casa-de-zafra.html>
607. *Casa de Zafra*, description of the layout and phases. [Agencia Albaicín Granada](https://www.albaicin-granada.com/casa-de-zafra/).
608. P. Jiménez Castillo and J. L. Simón García, "El poblamiento andalusí en las tierras de secano", *Al-Qantara* 38, 2017, p. 240: <https://al-qantara.revistas.csic.es/index.php/al-qantara/article/download/386/381/380>
609. Camilo Álvarez de Morales, *La Casa del Chapiz*, early shop leases and the 1552 survey. [Editorial Universidad de Granada](https://editorial.ugr.es/media/ugr/files/sample-136868.pdf#page=10).
610. María Espinar Jiménez and Manuel Espinar Moreno, *Nuevos datos sobre tiendas en Granada (1510–1512)*, pp. 435–437 and note 35. [Universidad de Granada repository](https://digibug.ugr.es/bitstream/handle/10481/63043/revista18-2completa.pdf?isAllowed=y&sequence=1#page=35).
611. Juan Antonio Sánchez Muñoz, *A Historic Case Study: The Alcaiceria of Granada (Spain)*, pp. 30–31. [Shoppingscapes proceedings](https://shoppingscapes.ulusofona.pt/wp-content/uploads/sites/121/2017/06/sShoppingscapes_abstracts.pdf#page=30).
612. Strangers' Hall, Norwich. [A history of Strangers' Hall](https://www.strangershall.norfolk.gov.uk/article/30450/A-history-of-Strangers-Hall); [Historic England, list entry 1372755](https://historicengland.org.uk/listing/the-list/list-entry/1372755).
613. Wharram Percy. [English Heritage, description](https://english-heritage.org.uk/visit/places/wharram-percy-deserted-medieval-village/history/description).
614. Hallenhaus of Maxdorf, open-air museum of Diesdorf. [museum-digital](https://st.museum-digital.de/pdf/object/2500.pdf?lang=en), read in a search summary.
615. Palazzo Davanzati. [Visit Tuscany](https://www.visittuscany.com/it/attrazioni/il-museo-di-palazzo-davanzati-a-firenze/); [Wikipedia](https://en.wikipedia.org/wiki/Palazzo_Davanzati), read in a search summary.
616. *La mezzadria toscana*. [Rivista di Agraria](https://www.rivistadiagraria.org/articoli/anno-2021/la-mezzadria-toscana-sintesi-storica-paesaggistica/?print=pdf), read in a search summary.
617. Agency for Cultural Affairs of Japan. [Nakamura house](https://online.bunka.go.jp/heritages/detail/400458); [Hirata house](https://online.bunka.go.jp/db/heritages/detail/121714).
618. *Règlements d'urbanisme de Paris*. [Techno-Science](https://www.techno-science.net/fr/definitions/reglements-d-urbanisme-de-paris), read in a search summary.
619. City of Paris, protected buildings of the local plan. [List 1](https://plubioclimatique.paris.fr/projet/datas/pdf/REG2A10_1DE2.pdf); [list 2](https://plubioclimatique.paris.fr/projet/datas/pdf/REG2A10_2DE2.pdf), read in a search summary.
620. Osawa house, Kawagoe. [Serai](https://serai.jp/house/220025); [Tabi-mag](https://tabi-mag.jp/sa0028), read in a search summary.
621. Kawaramachi, Tamba-Sasayama. [Tabi-mag](https://tabi-mag.jp/hg0188/); [Agency for Cultural Affairs](https://www.bunka.go.jp/seisaku/bunkazai/shokai/hozonchiku/pdf/94428201_69.pdf), read in a search summary.
622. Shops of Jongno. [Hanyang University, thesis](https://repository.hanyang.ac.kr/handle/20.500.11754/177133); [article](https://koreascience.kr/article/JAKO202226362020127.do), read in a search summary.
623. Square houses. [Encyclopedia of Korean Culture](https://encykorea.aks.ac.kr/Article/E0017271), read in a search summary.
624. Saint-Louis, safeguarding plan, types of houses. [UNESCO document](https://whc.unesco.org/document/139707), read in a search summary.
625. Saint-Louis, inventory sheets. [UNESCO document](https://whc.unesco.org/document/135050), read in a search summary.
626. Lagos rooming houses. [Bloomberg CityLab](https://www.bloomberg.com/news/newsletters/2022-05-06/citylab-daily-the-history-and-design-of-lagos-face-me-i-face-you-homes), read in a search summary.
627. Grand Concourse Historic District, National Register. [Nomination](https://s3.amazonaws.com/NARAprodstorage/lz/electronic-records/rg-079/NPS_NY/87001388.pdf), read in a search summary.
