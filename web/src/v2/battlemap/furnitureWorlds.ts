/**
 * What the rooms hold where people do not live as in an old town of ours: the machine age, today, the futures and the
 * peoples of fantasy. A town furnished from here never falls back on benches, barrels and a hearth. Pure.
 */
import type { RoomUse } from '../interiors/contract';

export interface FurnitureWorld {
  rooms: Partial<Record<RoomUse, string>>;
  /** Of its houses of one trade, by a word of the role; before `rooms`. */
  trades?: readonly (readonly [RegExp, Partial<Record<RoomUse, string>>])[];
  /** Matter, light and floors of every piece. */
  matter: string;
  /** What stands where the plan marks a hearth. */
  fire: string;
  /** The old trades keep their own tools here. */
  crafts?: boolean;
}

const CONTEMPORARY: FurnitureWorld = {
  rooms: {
    hall: 'a sofa and armchairs around a coffee table, a television on a low unit, a dining table with chairs, a rug',
    parlour: 'a small sofa, a bookcase, a desk with a laptop, a floor lamp',
    kitchen: 'fitted units with a sink and a hob, a refrigerator, a table with chairs',
    buttery: 'shelves of tins and boxes, a chest freezer',
    store: 'metal shelving with cardboard boxes, a washing machine, a bicycle',
    shop: 'a counter with a till, display shelves, a glass refrigerator, a window display',
    workshop: 'a steel workbench with a vice, power tools on a pegboard, a tool trolley, metal shelving',
    host: 'a double bed with two bedside tables, a wardrobe, a desk',
    stable: 'a parked car, tyres on a rack, a workbench',
    tack: 'bicycles on a rack, garden tools, shelves',
    brewhouse: 'stainless steel tanks with pipes, kegs, a control panel',
    privy: 'a toilet, a washbasin, a shower',
    chamber: 'a bed with a bedside table, a wardrobe, a small desk with a chair',
    dormitory: 'metal bunk beds, lockers',
    closet: 'a fitted wardrobe, shelves, an ironing board',
    servants: 'a single bed, a wardrobe, a chair',
    lumber: 'cardboard boxes, suitcases, spare chairs',
    loft: 'cardboard boxes, suitcases, a water tank',
  },
  trades: [
    [/inn$|tavern|alehouse|hotel|cafe/, { hall: 'a bar counter with taps, shelves of bottles and stools, café tables with chairs, a menu board', store: 'beer kegs, crates of bottles, a refrigerator' }],
    [/smith|forge|garage/, { workshop: 'a welding bench with gas bottles, a pillar drill, a vehicle lift, racks of steel bars, a tool trolley' }],
    [/baker/, { workshop: 'a steel deck oven, a dough mixer, a floured steel table, trolleys of loaves' }],
  ],
  matter: 'plain furniture of today in painted wood, steel, glass and fabric, on tiles, parquet or polished concrete, with electric lamps',
  fire: 'a cooker, a stove or a radiator',
};
/** A world written over another: what it does not say stays that of `from`. */
const over = (from: FurnitureWorld, { rooms, trades, ...rest }: Partial<FurnitureWorld>): FurnitureWorld => ({ ...from, ...rest, rooms: { ...from.rooms, ...rooms }, trades: [...(trades ?? []), ...(from.trades ?? [])] });

const INDUSTRIAL = over(CONTEMPORARY, {
  rooms: {
    hall: 'a round table with turned chairs, an upright piano, a sideboard, a patterned carpet',
    parlour: 'two upholstered armchairs, a writing desk, a glazed bookcase, a fern on a stand',
    kitchen: 'a cast-iron range, a scrubbed table, a stone sink, a dresser of plates',
    buttery: 'shelves of jars and tins, a zinc ice box',
    store: 'packing cases, coal sacks, a mangle, a tin bath',
    shop: 'a long counter with a brass till, glass cabinets, shelves of packets up to the ceiling',
    workshop: 'a bench with a cast-iron press and a lathe driven by belts from an overhead shaft, crates of parts',
    host: 'an iron or brass double bed, a wardrobe with a mirror, a washstand',
    stable: 'a delivery cart, oil cans, a workbench',
    brewhouse: 'riveted copper vats, pipes with brass valves, casks',
    chamber: 'an iron bed, a chest of drawers, a washstand',
    dormitory: 'rows of iron beds, a stove, lockers',
    servants: 'narrow iron beds, a trunk, a chair',
    privy: 'a high-cistern toilet, an enamel basin',
    lumber: 'trunks, a broken chair, crates',
    loft: 'trunks, hat boxes, a dressmaker’s dummy',
  },
  trades: [
    [/inn$|tavern|alehouse|hotel|cafe/, { hall: 'a long mahogany bar with beer pumps and a mirror, small marble tables with bentwood chairs, a billiard table' }],
    [/smith|forge/, { workshop: 'a brick forge under a hood, a steam hammer, an anvil, racks of iron bars and pipes' }],
  ],
  matter: 'dark varnished wood, cast iron, brass and patterned wallpaper, on boards or encaustic tiles, with gas or early electric lamps',
  fire: 'a cast-iron range or a tiled fireplace with coal',
});
const MODERNIST = over(CONTEMPORARY, {
  rooms: {
    hall: 'a low sofa bed, a wall unit of veneered wood, a folding table with four chairs, a small television',
    parlour: 'a tubular steel armchair, a low table, a radio cabinet, bookshelves',
    kitchen: 'a narrow fitted kitchen with an enamel cooker, a formica table with stools',
  },
  matter: 'plain mid-century furniture in veneer, tubular steel and formica, on linoleum or parquet, with globe lamps',
});
const INFORMAL = over(CONTEMPORARY, {
  rooms: {
    hall: 'plastic chairs around a small table, an old sofa, a television on a crate, a fan',
    kitchen: 'a gas ring on a bench, water cans, a basin, pots on nails',
    store: 'stacked bricks, sacks of cement, corrugated sheets, plastic drums',
    shop: 'a counter behind a wire grille, shelves of packets and drinks, a refrigerator',
    workshop: 'a motorcycle under repair, a welding set, scrap metal, tyres',
    chamber: 'a mattress on a frame, clothes on a line, a plastic chest',
    dormitory: 'mattresses side by side, bags hung on the wall',
  },
  matter: 'worn second-hand and home-made furniture, on bare concrete with worn mats, under bare bulbs',
  fire: 'a gas ring or a small charcoal stove',
});
const FUTURE = over(CONTEMPORARY, {
  rooms: {
    hall: 'a moulded curved sofa, a wall-sized screen, a low table with a holographic display, a slim dining bar with stools',
    parlour: 'a pod chair, a floating screen, a planter under a grow lamp',
    kitchen: 'a smooth food-printer wall, an induction counter with stools, a hydroponic herb rack',
    store: 'stacked plastic crates, a cleaning robot on its dock, battery packs',
    shop: 'lit display plinths, a self-service terminal, transparent shelves',
    workshop: 'a robotic arm over a bench, a 3D printer, screens, drawers of parts',
    host: 'a wide low bed with a lit headboard, a sliding wardrobe wall, a desk with screens',
    stable: 'an electric vehicle on its charger, a rack of drones',
    chamber: 'a bed in a lit alcove, a folding desk with a screen, a wardrobe wall',
    dormitory: 'sleeping capsules in two rows',
    privy: 'a one-piece wet cell with a toilet and a shower',
  },
  trades: [[/inn$|tavern|alehouse|hotel|cafe|bar/, { hall: 'a glowing curved bar with stools, booths with screens, a robot bartender' }]],
  matter: 'seamless composite, glass and brushed metal with built-in light strips, on smooth resin floors',
  fire: 'a glowing induction unit or a power unit',
});
const FANTASY = { crafts: true } as const;

/** By the family of the culture (services.json). */
export const FAMILY_WORLDS: Readonly<Record<string, FurnitureWorld>> = { industrial: INDUSTRIAL, modernist: MODERNIST, contemporary: CONTEMPORARY, informal: INFORMAL, futuristic: FUTURE, alien: FUTURE };
/** By the culture itself, first. */
export const CULTURE_WORLDS: Readonly<Record<string, FurnitureWorld>> = {
  cyberpunk: over(FUTURE, {
    rooms: {
      hall: 'a worn sofa facing a wall of screens, a low table with cans and a console, neon strips along the walls, cables on the floor',
      parlour: 'a hacker’s desk with six monitors and server racks, a reclining chair with cables, a neon sign',
      kitchen: 'a cramped steel counter with an instant-noodle machine, a sink, stacked food packs, a flickering strip light',
      buttery: 'a vending machine, crates of cans',
      store: 'server racks, crates of electronic scrap, coils of cable, a drone on a shelf',
      shop: 'a glowing counter with implants and chips in cases, vending machines, holographic price signs',
      workshop: 'an operating chair under robotic arms, a soldering bench, racks of cybernetic limbs, screens',
      host: 'a low bed under magenta neon, a mirrored wardrobe, a desk with holographic screens, a safe',
      stable: 'a heavy motorcycle under repair, tyres, a tool wall, neon tubes',
      chamber: 'a bunk in a niche lit by a cyan strip, a fold-down desk with a screen, clothes on a rail',
      dormitory: 'stacked coffin-size sleeping capsules with lit rims',
      servants: 'two stacked bunks, a locker, a screen',
      lumber: 'dead screens, crates, bundles of cable',
      loft: 'air-conditioning units, cables, an antenna rack',
    },
    trades: [[/inn$|tavern|alehouse|hotel|cafe|bar/, { hall: 'a noodle bar with a steaming counter and a row of stools, booths under pink and blue neon, arcade machines, a small dance floor', store: 'kegs, crates of synthetic liquor, a refrigerator' }]],
    matter: 'scratched steel, black plastic, tangled cables and chequered plate or wet tiles, with magenta, cyan and amber neon strips and lit screens',
    fire: 'a humming power unit or a heater with glowing coils',
  }),
  solarpunk: over(FUTURE, {
    rooms: {
      hall: 'a round timber table with woven chairs, cushioned benches in a green wall, hanging planters',
      kitchen: 'a shared timber kitchen island, jars, hydroponic herbs, a solar oven',
      shop: 'open timber stalls of fruit, seeds and mended goods',
      workshop: 'a repair bench, looms and 3D printers, baskets of parts',
    },
    matter: 'pale curved timber, bamboo, linen and stained glass, plants on every wall, on wood and terracotta',
    fire: 'a solar cooker or a ceramic stove',
  }),
  'atompunk-retrofuturist': over(FUTURE, {
    rooms: { hall: 'a kidney-shaped table, a boomerang sofa, a round television on legs, a sputnik lamp', kitchen: 'chrome and turquoise units, a dinette with vinyl chairs, a robot maid', shop: 'a diner counter with chrome stools, a jukebox, a glass pie case' },
    matter: 'chrome, coral and turquoise vinyl, formica and plywood shells, on chequered linoleum',
    fire: 'a chrome atomic range',
  }),
  dieselpunk: over(INDUSTRIAL, { matter: 'riveted steel, dark leather, bakelite and brass gauges, on steel plate or black and white tiles, with caged sodium lamps', fire: 'a riveted boiler or an oil stove' }),
  'corporate-arcology': over(FUTURE, { matter: 'immaculate white composite, mirrored glass and pale stone, flush white ceiling lamps, a small logo on the wall' }),
  'futuristic-space-colony': over(FUTURE, {
    rooms: {
      hall: 'a bolted table with fixed seats, a hydroponic wall, storage lockers, a status screen',
      store: 'cargo containers, oxygen tanks, a water recycler',
      stable: 'a rover on a charging bay, space suits on racks',
      shop: 'a dispensing hatch, lockers of rations, a terminal',
      chamber: 'a compact bunk with drawers, a fold-down desk, a porthole',
    },
    matter: 'padded white panels, aluminium rails, orange labels without writing, on gridded deck plates',
    fire: 'a life-support unit with a warm light',
  }),
  'post-apocalyptic-ruins': over(INFORMAL, {
    rooms: {
      hall: 'car seats around an oil-drum fire, a table made of a door, jerrycans',
      store: 'scavenged tins, tyres, jerrycans, a rusty shopping trolley',
      shop: 'a barter counter of scrap metal, shelves of salvaged goods',
      workshop: 'an engine on blocks, scrap armour, a hand-cranked grinder',
      chamber: 'a mattress on pallets, a sleeping bag, a lantern',
    },
    matter: 'salvaged and rusted things patched with tarpaulin and wire, on cracked concrete with dust and weeds',
    fire: 'an oil drum with a fire',
  }),
  'dystopian-brutalism': over(MODERNIST, { matter: 'bare standard-issue steel and grey laminate, on raw concrete, under one harsh tube', fire: 'a cast radiator' }),
  'biopunk-organic-city': over(FUTURE, {
    rooms: {
      hall: 'grown seats of bone and membrane around a pulsing table, translucent sacs of light',
      kitchen: 'nutrient udders over a basin of chitin, jars of living culture',
      store: 'pods hung in rows, ribbed baskets',
      shop: 'offered pods on a ribbed counter',
      workshop: 'vats of growing tissue, a bone table, tendrils holding tools',
      chamber: 'a soft cocoon bed, a chitin chest',
      host: 'a large cocoon bed under a ribbed canopy',
    },
    matter: 'bone, chitin, resin and living membrane with a wet sheen, no metal and no wood, on a ribbed organic floor',
    fire: 'a warm glowing organ',
  }),
  'drow-enclave': {
    ...FANTASY,
    rooms: {
      hall: 'a long table of polished black stone with high thorn-backed chairs, a small spider altar, violet lamps, hangings of web silk',
      parlour: 'low divans in dark purple silk, a table with poison vials and a chess board, a cyan lamp',
      kitchen: 'a black stone counter with fungi, knives and crocks, baskets of mushrooms',
      buttery: 'racks of thin dark bottles, jars of pale fungi',
      store: 'lacquered black chests, rolls of spider silk, sealed jars',
      host: 'a four-poster bed with web-silk curtains, a black chest, a mirror, a violet lamp',
      chamber: 'a low bed with dark silk covers, a lacquered chest, a small faerie-fire lamp',
      dormitory: 'narrow stone bunks with dark blankets, a rack of blades',
      servants: 'mats on the stone, an iron ring in the wall, a bowl',
      stable: 'stalls webbed with silk for riding lizards, a trough of fungi',
      closet: 'shelves of scrolls, a cabinet of poisons',
      lumber: 'black crates, folded silk',
      loft: 'cocoons, folded silk, crates',
    },
    trades: [[/inn$|tavern|alehouse/, { hall: 'black stone tables with curved benches, a bar of carved obsidian with thin bottles, alcoves behind web curtains, violet lamps' }]],
    matter: 'black basalt, obsidian, dark lacquer, silver and spider silk, on wet black stone, with small violet, cyan and pale blue lamps, no wood in sight',
    fire: 'a brazier of cold violet faerie fire',
  },
  'duergar-hold': {
    ...FANTASY,
    rooms: {
      hall: 'an iron table with stone blocks for seats, chains, weapon racks',
      kitchen: 'an iron cauldron over slag heat, a stone counter',
      store: 'iron-bound crates, ore, ingots',
      chamber: 'a stone slab bed with a grey blanket, an iron box',
      dormitory: 'rows of stone bunks, weapon racks',
      shop: 'an iron counter, ranks of tools and blades',
    },
    matter: 'basalt and black iron without ornament, soot everywhere, with dull red lamps',
    fire: 'a slag furnace with a dull red glow',
  },
  'myconid-colony': {
    ...FANTASY,
    rooms: {
      hall: 'a ring of soft mushroom seats around a glowing pool, hanging mycelium',
      kitchen: 'basins of compost broth, shelves of small fungi',
      store: 'baskets of spores, dried caps',
      chamber: 'a bed of moss, small glowing fungi',
      dormitory: 'hollows filled with moss',
      workshop: 'beds of growing fungi, a dripping basin',
      shop: 'caps offered on root shelves',
    },
    matter: 'living mushroom flesh, moss, roots and mycelium, on soft earth, lit by blue, green and pink fungi',
    fire: 'a cluster of brightly glowing fungi',
  },
  elven: {
    ...FANTASY,
    rooms: {
      hall: 'a flowing table grown from a living root, curved seats, moss cushions, small hanging lanterns, a harp',
      parlour: 'a window seat of woven branches, a low leaf-shaped table, scrolls, ferns',
      kitchen: 'a pale stone basin, bowls of fruit and herbs, hanging dried flowers',
      store: 'baskets of nuts and apples, linen bundles, clay jars',
      shop: 'a carved pale counter, silk scarves, silver jewels, flower vases',
      workshop: 'a slender workbench with bows and carving tools, wood shavings, a loom with silver thread',
      host: 'a canopied bed of grown wood with green silk, a carved chest, a silver mirror',
      chamber: 'a bed woven of living branches with moss and linen, a small carved chest, a lantern',
      dormitory: 'hammocks and moss beds between living posts',
      stable: 'open stalls of woven branches, ferns, a stone trough',
    },
    trades: [[/inn$|tavern|alehouse/, { hall: 'round tables of pale wood with curved seats, a root counter with slender bottles, garlands, floating lanterns' }]],
    matter: 'pale grown wood in flowing curves, white stone, silver, silk and moss, on smooth wood with leaf inlays, with small golden lanterns',
    fire: 'a small white stone hearth with a gentle flame',
  },
  dwarven: {
    ...FANTASY,
    rooms: {
      hall: 'a massive stone table with block seats, ale kegs, shields and axes on the wall, brass lamps, a carved throne-like chair',
      kitchen: 'a stone oven, iron pots, hanging hams',
      store: 'iron-bound chests, ingots, ale kegs',
      host: 'a carved stone box bed with furs, an iron strongbox, a rune-carved cabinet',
      chamber: 'a stone box bed with furs, an iron-bound chest',
      dormitory: 'box beds cut in the wall, tool racks',
      shop: 'a granite counter, gems and axes in cases',
    },
    matter: 'squared granite, bronze, brass and thick oak with geometric rune bands, on polished stone, with brass lamps',
    fire: 'a great square hearth of carved granite',
  },
  gnomish: {
    ...FANTASY,
    rooms: {
      hall: 'a round table with small chairs, clocks on every wall, a mechanical orchestra, brass lamps',
      kitchen: 'a copper steam cooker with pipes, a rotating shelf, a tiny table',
      store: 'drawers of gears, springs and bottles',
      workshop: 'a crowded bench of clockwork, lenses and brass tools, a half-built automaton, blueprints',
      shop: 'a counter of ticking toys, spyglasses and lamps',
      chamber: 'a round bed with a pulley lamp, a chest of many drawers',
      host: 'a brass bed that folds, a telescope, a desk of blueprints',
    },
    matter: 'polished brass, copper pipes, bright painted wood and round shapes at a small scale, on chequered tiles',
    fire: 'a copper stove with pipes and a puff of steam',
  },
  'wizard-city': {
    ...FANTASY,
    rooms: {
      hall: 'a round table with star charts, high-backed chairs, an orrery, floating candles',
      parlour: 'tall bookcases, a reading desk, a globe, a crystal ball',
      workshop: 'an alchemy bench with glowing flasks, a summoning circle inlaid in the floor, shelves of jars',
      store: 'crates of scrolls, jars with strange things, crystals',
      shop: 'a counter of potions, wands in a rack, scrolls',
      chamber: 'a bed under a starry canopy, a desk with books, a glowing lamp',
      host: 'a four-poster with a starry canopy, an astrolabe, a locked bookcase',
    },
    matter: 'dark wood, blue velvet, brass instruments and books everywhere, on inlaid paving, with violet and teal lamps',
    fire: 'a hearth with a teal flame',
  },
  orcish: {
    ...FANTASY,
    rooms: {
      hall: 'a fire pit with roasting meat, logs and hides to sit on, trophy skulls, a war drum',
      store: 'heaps of loot, bone clubs, sacks',
      chamber: 'heaps of furs, a crude chest, weapons',
      host: 'a big heap of furs under tusks, a chest of loot',
      dormitory: 'furs on the ground, weapons',
      kitchen: 'a blackened cauldron, a butcher’s block, hanging meat',
      workshop: 'a crude forge, scrap iron, jagged blades',
      shop: 'loot spread on hides',
    },
    matter: 'rough logs, hide, bone and scrap iron, on trodden mud',
    fire: 'an open fire pit',
  },
  'goblin-warren': {
    ...FANTASY,
    rooms: {
      hall: 'crooked stools around a mushroom stew pot, junk heaps, a stolen armchair',
      store: 'heaps of junk, stolen signs, bottles',
      chamber: 'nests of rags, a candle stump',
      dormitory: 'nests of rags in every corner',
      shop: 'a plank of dubious goods, jars',
      workshop: 'a crackling contraption, fuses, scrap',
    },
    matter: 'crooked scrap wood, rope and patched rags, on dirt, under greenish lanterns',
    fire: 'a smoky pot over a small fire',
  },
  'lizardfolk-swamp': {
    ...FANTASY,
    rooms: { hall: 'reed mats around a warm stone, bone racks of fish, clay bowls', store: 'smoked fish, woven baskets, shells', chamber: 'a reed nest, a turtle-shell chest', dormitory: 'reed nests in a row', host: 'a large nest under a bone canopy' },
    matter: 'woven reed, bone, shell and hide, on damp planks',
    fire: 'a clay bowl of embers',
  },
  'merfolk-tidal': {
    ...FANTASY,
    rooms: {
      hall: 'a shallow pool with coral seats, a giant clam table, pearl lamps',
      store: 'baskets of shells and kelp',
      chamber: 'a clam-shell bed with kelp covers',
      shop: 'pearls and corals on a shell counter',
      kitchen: 'a basin of oysters and seaweed',
      host: 'a great clam-shell bed under coral arches',
    },
    matter: 'coral, mother-of-pearl, shell and sea-worn stone, wet floors with small pools, with turquoise pearl lamps',
    fire: 'a cluster of glowing anemones',
  },
  'giant-hold': {
    ...FANTASY,
    rooms: { hall: 'a table made of one huge slab, boulders for seats, whole tree-trunk logs', chamber: 'a huge bed of bear furs, a stone chest', store: 'boulder jars, whole carcasses' },
    matter: 'rough megaliths, whole trunks and furs, every piece twice the size of a man’s, on bare rock',
    fire: 'a bonfire in a ring of boulders',
  },
  necropolis: {
    ...FANTASY,
    rooms: {
      hall: 'a stone offering table, urns, statues along the walls',
      chamber: 'a sarcophagus with a carved lid, urns',
      host: 'a great sarcophagus on steps, canopic jars',
      dormitory: 'rows of burial niches',
      store: 'urns, folded shrouds',
      kitchen: 'an embalming table, jars of salt and resin',
      shop: 'garlands, oil lamps, small statues',
      workshop: 'a mason’s bench with carved stelae',
    },
    matter: 'worn stone, dust, withered garlands, with a few oil lamps',
    fire: 'a guttering oil bowl',
  },
  halfling: {
    ...FANTASY,
    rooms: { hall: 'a round table laden with food, plump armchairs by the fire, shelves of teacups, a round rug', kitchen: 'a big stove, pies on the sill, strings of onions', store: 'jars of jam, cheeses, apples', chamber: 'a quilted small bed, a round-topped chest' },
    matter: 'warm honey-coloured wood, quilts and round shapes at a small scale, on polished boards',
    fire: 'a round brick fireplace',
  },
  'stilt-town': {
    ...FANTASY,
    rooms: { hall: 'a low plank table with mats, fishing nets on the wall, amber lamps', store: 'fish traps, ropes, oars, drying fish' },
    matter: 'weathered planks, rope, reed and netting, dark water glimpsed between the boards',
    fire: 'a clay stove on a sand tray',
  },
};
