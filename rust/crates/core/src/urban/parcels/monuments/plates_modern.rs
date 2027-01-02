//! The plates of the last two centuries and of those to come, and the shipyards of every people: see `plates_table.rs`.
use super::plates::P::*;
use super::plates_table::Plates;

/// Where a people builds its ships; the water is at the back.
pub(super) fn shipyard(culture: &str) -> Plates {
    match culture {
        // The arsenal: covered docks side by side behind a wall and its towers.
        "venetian-lagoon" | "italian-comune" | "byzantine-greek" | "roman-core" | "ottoman" => &[&[Towers(4.6, 4.6, "folk-belltower"), Row(1.0, 5, 8.0, 0.8, "ship-dock-brick")], &[Front(1.0, 5.0, "folk-hall"), Row(1.0, 4, 9.0, 0.86, "ship-dock-brick")]],
        // The stone vaults of a dar al-sina'a.
        "medina" | "al-andalus" | "persian" | "ksar-oasis" | "levantine-tell" => &[&[Arms(1.1, "folk-high-wall"), Row(1.0, 4, 7.0, 0.66, "ship-vault"), Box(0.5, 0.0, 5.0, 4.4, "folk-gate")], &[Box(0.0, 0.0, 6.0, 5.0, "folk-house"), Row(1.0, 4, 7.0, 0.7, "ship-vault")]],
        // Slips in the open, the keel on its stocks; the mould loft and the timber store behind.
        "european-organic" | "bastide" | "flemish-cloth-town" | "hanseatic" | "rynek-town" | "russian-kremlin" | "slavic-gord" => {
            &[&[Box(0.0, 0.0, 9.0, 7.0, "mould-loft"), Box(0.1, 1.0, 4.4, 0.62, "ship-stocks"), Box(1.0, 1.0, 9.0, 0.7, "slip-shed"), Box(1.0, 0.0, 6.0, 4.4, "store-shed")], &[Front(0.8, 7.0, "mould-loft"), Row(1.0, 3, 4.4, 0.7, "ship-stocks")]]
        }
        // Boathouses of turf and plank, one for each ship.
        "barbarian-norse" | "norse-ringfort" | "barbarian" | "barbarian-celtic" | "celtic-oppidum" => &[&[Row(1.0, 3, 6.4, 0.8, "ship-naust"), Box(0.2, 0.0, 5.0, 3.8, "folk-house")], &[Box(0.2, 1.0, 7.0, 0.9, "ship-naust"), Box(1.0, 1.0, 5.4, 0.6, "ship-stocks"), Box(1.0, 0.0, 5.0, 3.8, "folk-house")]],
        // Sheds of posts and tiles over the building slips.
        "chinese" | "korean" | "japanese-jokamachi" | "vietnamese-citadel" => &[&[Front(0.7, 5.6, "folk-hall"), Row(1.0, 3, 8.4, 0.74, "ship-tiled")], &[Sides(6.0, "ship-tiled"), Box(0.5, 1.0, 4.6, 0.7, "ship-stocks"), Box(0.5, 0.0, 5.0, 4.4, "folk-house")]],
        // Hulls sewn or pegged on the beach under palm roofs.
        "swahili-stone-town" | "hadhrami-tower" | "oasis-caravan" | "indian-temple" | "dravidian-temple" | "rajput-fort" | "indus-planned" | "bagan" | "khmer" | "javanese-courts" | "mesopotamian" | "egyptian-planned" | "nubian-fortified" | "stilt-town" => {
            &[&[Box(0.1, 0.9, 9.0, 0.6, "ship-palm"), Box(1.0, 1.0, 4.2, 0.56, "ship-stocks"), Box(0.9, 0.0, 5.0, 4.4, "folk-house"), Scatter(2, 4.0, 3.2, "folk-shade")], &[Row(1.0, 2, 8.0, 0.66, "ship-palm"), Box(0.2, 0.0, 5.4, 4.4, "folk-house"), Box(1.0, 0.0, 4.0, 3.2, "folk-shade")]]
        }
        // Canoe houses, their gable to the water.
        "maori-pa" | "pnw-plank-village" | "guarani-village" | "yoruba" | "sahel" | "hausa-kano" | "native-iroquoian" | "mississippian" | "lizardfolk-swamp" | "maya" | "aztec" | "inca" | "budj-bim" => {
            &[&[Box(0.3, 1.0, 6.4, 0.84, "ship-canoe"), Row(0.1, 3, 1.3, 5.6, "ship-stocks")], &[Row(1.0, 2, 5.4, 0.7, "ship-canoe"), Box(0.5, 0.0, 4.2, 3.4, "folk-shade")]]
        }
        // Iron sheds over the slips, a plate shop on the street.
        "industrial-victorian" | "haussmannian" | "belle-epoque" | "garden-city" | "american-grid" | "dieselpunk" | "art-deco-metropolis" => &[&[Front(1.0, 7.0, "fire-doors"), Row(1.0, 3, 12.0, 0.9, "ship-iron")], &[Box(0.0, 1.0, 14.0, 1.0, "ship-iron"), Box(1.0, 1.0, 9.0, 0.7, "ship-stocks"), Box(1.0, 0.0, 10.0, 7.0, "fire-arches")]],
        // One great hall, a dock under its portal crane.
        "modernist-functionalist" | "soviet-socialist" | "post-socialist-european" | "european-contemporary" | "global-high-rise" | "gulf-contemporary" | "chinese-megacity" | "korean-high-rise" | "japanese-contemporary" | "corporate-arcology" | "cyberpunk"
        | "dystopian-brutalism" | "american-suburbia" | "australian-suburban" | "mediterranean-modern" | "latin-american-grid" | "middle-eastern-contemporary" | "north-african-contemporary" | "eco-city" => {
            &[&[Box(0.0, 1.0, 0.5, 0.8, "ship-hall"), Box(1.0, 0.9, 0.34, 0.6, "ship-dock"), Box(1.0, 0.0, 0.4, 7.0, "logi-office")], &[Back(1.0, 0.5, "ship-hall"), Front(0.4, 7.0, "logi-office"), Box(1.0, 0.0, 3.0, 3.0, "ship-crane")]]
        }
        // Wooden and steel boats mended in a yard of boxes and sheets.
        "informal-urban-expansion" | "latin-american-hillside" | "sub-saharan-african-metropolis" | "south-asian-metropolis" | "southeast-asian-tropical" | "post-apocalyptic-ruins" => {
            &[&[Row(1.0, 3, 4.2, 0.5, "ship-stocks"), Box(0.0, 0.0, 9.0, 6.0, "ship-tin"), Box(1.0, 0.0, 2.6, 6.2, "crate-low")], &[Box(0.1, 1.0, 9.0, 0.7, "ship-tin"), Box(1.0, 1.0, 4.2, 0.6, "ship-stocks"), Box(0.9, 0.0, 6.2, 2.6, "crate-low")]]
        }
        _ => &[],
    }
}

/// The hotels of the last two centuries and of those to come.
pub(super) fn hotel(culture: &str) -> Plates {
    match culture {
        // The railway hotel: a long range under steep slates, a turret at its corner, wings over the yard.
        "industrial-victorian" => &[&[Flank(7.0, 8.5, "hotel-turret"), Front(1.0, 13.0, "hotel-mansard"), Wing(0.0, 8.0, 0.9, "hotel-mansard")], &[Front(1.0, 13.0, "hotel-mansard"), Wing(0.0, 8.0, 0.9, "hotel-mansard"), Wing(1.0, 8.0, 0.6, "hotel-mansard")]],
        // The grand hotel round its glazed court.
        "haussmannian" => &[&[Front(1.0, 12.0, "hotel-mansard"), Wing(0.0, 7.5, 1.0, "hotel-mansard"), Wing(1.0, 7.5, 1.0, "hotel-mansard"), Box(0.5, 0.0, 0.34, 0.5, "hotel-wintergarden")], &[Front(1.0, 12.5, "hotel-mansard"), Wing(0.5, 9.0, 1.0, "hotel-mansard")]],
        // The palace by the sea or the spa: domed pavilions at its ends, a veranda along its foot.
        "belle-epoque" => &[&[Front(0.9, 3.4, "hotel-veranda"), Flank(0.28, 12.0, "hotel-pavilion"), Front(1.0, 11.0, "hotel-white"), Wing(0.5, 10.0, 0.6, "hotel-white")], &[Front(1.0, 12.0, "hotel-white"), Wing(0.0, 9.0, 0.7, "hotel-pavilion"), Round(1.0, 0.6, 0.6, "hotel-rotunda")]],
        // The gabled inn of a garden suburb.
        "garden-city" => &[&[Flank(7.5, 10.0, "hotel-gabled"), Front(1.0, 8.0, "hotel-gabled-long"), Wing(0.0, 7.0, 0.8, "hotel-gabled")], &[Front(1.0, 8.5, "hotel-gabled-long"), Wing(0.0, 7.0, 0.9, "hotel-gabled"), Wing(1.0, 7.0, 0.5, "hotel-gabled")]],
        // Towers joined at the foot, their light courts open to the street or the back.
        "american-grid" => &[&[Front(1.0, 10.0, "hotel-arm"), Wing(0.0, 0.24, 1.0, "hotel-arm"), Wing(0.5, 0.2, 1.0, "hotel-arm"), Wing(1.0, 0.24, 1.0, "hotel-arm")], &[Step(4.0, "hotel-podium"), Fill(1.6, "hotel-arm")], &[Flank(0.3, 0.6, "hotel-arm"), Front(1.0, 0.4, "hotel-podium"), Back(1.0, 9.0, "hotel-arm")]],
        // A stepped tower over its ballroom.
        "art-deco-metropolis" | "dieselpunk" => &[&[Step(4.5, "hotel-podium"), Fill(1.3, "hotel-setback")], &[Flank(0.28, 0.7, "hotel-arm"), Front(1.0, 0.5, "hotel-setback"), Back(1.0, 6.0, "hotel-podium")]],
        // The motel: rooms in two storeys round the cars, the office and its sign by the road.
        "american-suburbia" | "australian-suburban" => &[&[Back(1.0, 6.4, "motel-rooms"), Box(0.0, 1.0, 6.4, 0.84, "motel-rooms"), Box(1.0, 0.0, 7.0, 6.0, "motel-office"), Round(0.7, 0.55, 2.3, "folk-pool")], &[Front(0.4, 7.0, "motel-office"), Sides(6.4, "motel-rooms"), Round(0.5, 0.6, 2.2, "folk-pool")]],
        // The same, bent round a pool under a saucer.
        "atompunk-retrofuturist" => &[&[Ring(1.0, 6.0, 9, 90.0, "motel-rooms"), Round(0.5, 0.5, 0.55, "hotel-saucer")], &[Back(1.0, 6.4, "motel-rooms"), Round(0.1, 0.1, 4.6, "hotel-saucer"), Box(1.0, 0.0, 6.4, 0.7, "motel-rooms")]],
        // A slab across the lot over its low lobby and dining hall.
        "modernist-functionalist" => &[&[Front(0.5, 7.0, "slab-lobby"), Back(1.0, 13.0, "slab-block")], &[Box(0.0, 0.5, 13.0, 1.0, "slab-block"), Box(1.0, 0.2, 0.5, 0.5, "slab-lobby")]],
        "soviet-socialist" | "post-socialist-european" => &[&[Front(1.0, 9.0, "hotel-podium"), Wing(0.5, 0.7, 0.9, "slab-block")], &[Back(1.0, 12.0, "slab-block"), Front(0.6, 9.0, "hotel-podium")]],
        // Service shafts standing clear of stacked rooms.
        "dystopian-brutalism" => &[&[Flank(5.0, 6.0, "hotel-core"), Front(1.0, 0.5, "slab-block"), Back(0.7, 6.0, "slab-lobby")], &[Box(0.0, 0.0, 5.5, 5.5, "hotel-core"), Back(1.0, 0.5, "slab-block"), Box(1.0, 0.0, 0.5, 0.5, "slab-lobby")]],
        // A glass front on the street, rooms behind.
        "european-contemporary" => &[&[Front(1.0, 0.46, "hotel-glass"), Wing(0.0, 0.36, 1.0, "hotel-rooms")], &[Front(1.0, 6.0, "slab-lobby"), Back(1.0, 0.6, "hotel-rooms")]],
        // The business hotel, a slice between two streets.
        "japanese-contemporary" => &[&[Box(0.5, 0.0, 0.6, 0.72, "hotel-slim"), Back(1.0, 4.0, "slab-lobby")], &[Box(0.0, 0.0, 0.56, 0.9, "hotel-slim"), Box(1.0, 0.0, 0.34, 0.5, "slab-lobby")]],
        // A podium of shops and halls, the rooms in a needle over it.
        "global-high-rise" | "corporate-arcology" => &[&[Step(5.0, "res-podium"), Fill(1.2, "hotel-needle")], &[Front(1.0, 0.36, "res-podium"), Wing(0.5, 0.6, 0.9, "hotel-needle")]],
        "chinese-megacity" | "korean-high-rise" => &[&[Front(1.0, 0.3, "res-podium"), Wing(0.0, 0.42, 1.0, "hotel-needle"), Wing(1.0, 0.42, 0.8, "hotel-slim")], &[Step(4.0, "res-podium"), Fill(2.0, "hotel-needle")]],
        // A sail of glass over its halls.
        "gulf-contemporary" => &[&[Front(1.0, 0.3, "res-podium"), Round(0.5, 1.0, 0.94, "hotel-sail")], &[Round(0.5, 0.0, 0.9, "hotel-sail"), Back(1.0, 0.3, "res-podium"), Round(0.0, 0.0, 2.4, "folk-pool")]],
        // Courts with a fountain behind a plain wall.
        "north-african-contemporary" | "middle-eastern-contemporary" => &[&[Front(1.0, 8.0, "hotel-white"), Wing(0.0, 7.0, 1.0, "hotel-terrace-house"), Wing(1.0, 7.0, 1.0, "hotel-terrace-house"), Round(0.5, 0.5, 1.8, "folk-pool")], &[Back(1.0, 9.0, "hotel-white"), Sides(7.0, "hotel-terrace-house"), Round(0.5, 0.5, 1.8, "folk-pool")]],
        "latin-american-grid" => &[&[Front(1.0, 7.0, "hotel-terrace-house"), Wing(0.0, 5.5, 1.0, "hotel-terrace-house"), Wing(1.0, 5.5, 1.0, "hotel-terrace-house"), Round(0.5, 0.5, 1.4, "folk-pool")], &[Front(1.0, 11.0, "hotel-white"), Wing(0.5, 8.0, 0.8, "hotel-rooms")]],
        // Terraces going down to the pool.
        "mediterranean-modern" => &[&[Back(1.0, 6.5, "hotel-step-high"), Back(1.0, 5.0, "hotel-step-mid"), Back(1.0, 5.0, "hotel-step-low"), Round(0.5, 0.3, 2.6, "folk-pool")], &[Back(1.0, 11.0, "hotel-white"), Box(0.0, 0.0, 0.5, 0.5, "hotel-step-low"), Round(1.0, 0.3, 2.6, "folk-pool")]],
        "eco-city" => &[&[Back(1.0, 0.3, "hotel-green-high"), Back(1.0, 0.4, "hotel-green-mid"), Back(1.0, 0.5, "hotel-green-low")], &[Sides(0.34, "hotel-green-high"), Back(1.0, 0.4, "hotel-green-mid"), Front(1.0, 0.5, "greenhouse")]],
        "solarpunk" => &[&[Ring(1.0, 6.4, 11, 90.0, "hotel-green-mid"), Round(0.5, 0.5, 0.8, "hotel-dome")], &[Ring(1.0, 7.0, 11, -110.0, "hotel-green-low"), Round(0.5, 0.4, 0.6, "hotel-dome")]],
        // A lodge and its bungalows in a garden.
        "southeast-asian-tropical" => &[&[Front(0.7, 7.0, "hotel-lodge"), Row(1.0, 4, 6.0, 5.4, "hotel-bungalow"), Round(0.5, 0.4, 2.6, "folk-pool"), Row(0.0, 3, 5.4, 5.0, "hotel-bungalow")], &[Box(0.5, 0.5, 9.0, 8.0, "hotel-lodge"), Scatter(6, 5.6, 5.2, "hotel-bungalow")]],
        "south-asian-metropolis" => &[&[Front(1.0, 10.0, "hotel-guest"), Wing(0.5, 7.0, 0.9, "hotel-guest-low")], &[Box(0.5, 0.0, 0.7, 0.6, "hotel-guest"), Back(1.0, 5.0, "hotel-guest-low")]],
        // The guest house that grew a storey at a time.
        "informal-urban-expansion" | "latin-american-hillside" | "sub-saharan-african-metropolis" => &[&[Box(0.0, 0.0, 0.56, 0.6, "hotel-guest"), Box(1.0, 0.0, 0.36, 0.5, "hotel-guest-low"), Back(1.0, 4.6, "hotel-guest-low")], &[Yard(0.9, 4.0, "folk-wall"), Back(1.0, 6.0, "hotel-guest-low"), Box(0.0, 0.0, 6.0, 0.9, "hotel-guest")]],
        // Cells stacked round their shafts.
        "cyberpunk" => &[&[Flank(0.34, 0.8, "hotel-capsule"), Front(1.0, 0.5, "hotel-core"), Back(1.0, 4.0, "slab-lobby")], &[Box(0.0, 0.0, 0.44, 0.5, "hotel-capsule"), Box(1.0, 1.0, 0.44, 0.6, "hotel-capsule"), Box(0.0, 1.0, 5.0, 5.0, "hotel-core")]],
        // Boxes let by the night inside a fence.
        "post-apocalyptic-ruins" => &[&[Yard(1.0, 4.0, "folk-stockade"), Row(1.0, 4, 2.6, 6.2, "crate-high"), Box(0.0, 0.1, 2.6, 6.2, "crate-low"), Box(1.0, 0.0, 2.8, 2.8, "folk-watch")], &[Ring(1.0, 2.6, 11, 60.0, "crate-low"), Box(0.5, 0.5, 5.5, 5.5, "hotel-guest-low")]],
        "biopunk-organic-city" => &[&[Round(0.5, 0.6, 0.5, "hive-cell"), Scatter(8, 6.4, 6.4, "hive-cell-low")], &[Ring(1.0, 5.0, 9, 70.0, "hive-cell-low"), Round(0.5, 0.5, 0.8, "hive-cell")]],
        _ => &[],
    }
}

/// The great church, temple or meeting place of the last two centuries and of those to come. The Gothic revival keeps its own plan.
pub(super) fn great_worship(culture: &str) -> Plates {
    match culture {
        // A long nave behind a screen front, the dome over its choir.
        "haussmannian" => &[&[Flank(0.2, 0.16, "pray-turret"), Front(1.0, 0.5, "pray-nave"), Next(0.9, 0.34, "pray-dome"), Next(0.44, 0.12, "pray-apse")], &[Front(0.5, 0.16, "pray-tower"), Next(0.74, 0.56, "pray-nave"), Next(0.44, 0.16, "pray-apse")]],
        // White domes on a hill, four small ones round the great one.
        "belle-epoque" => &[&[Front(0.5, 0.14, "pray-porch"), Next(0.9, 0.56, "pray-white-dome"), Next(3.6, 3.6, "pray-campanile")], &[Flank(0.24, 0.2, "pray-cupola"), Front(1.0, 0.36, "pray-white"), Next(0.9, 0.44, "pray-white-dome")]],
        // Two bell towers, a white nave, a tiled dome.
        "latin-american-grid" => &[&[Flank(0.24, 0.18, "pray-bell"), Front(1.0, 0.56, "pray-white"), Next(0.9, 0.26, "pray-tiled-dome"), Next(0.6, 0.12, "pray-white")], &[Box(0.0, 0.0, 0.24, 0.18, "pray-bell"), Front(0.5, 0.6, "pray-white"), Next(0.5, 0.26, "pray-tiled-dome")]],
        "latin-american-hillside" | "informal-urban-expansion" => &[&[Box(1.0, 0.0, 0.26, 0.2, "pray-bell-low"), Front(0.44, 0.7, "pray-white-low")], &[Front(0.3, 0.14, "pray-bell-low"), Next(0.7, 0.6, "pray-white-low")]],
        // A plain basilica, its bell tower standing by itself.
        "mediterranean-modern" => &[&[Box(1.0, 0.1, 0.16, 0.14, "pray-campanile"), Front(0.6, 0.72, "pray-brick"), Next(0.4, 0.12, "pray-apse")], &[Box(0.0, 1.0, 0.16, 0.14, "pray-campanile"), Front(0.62, 0.6, "pray-white"), Next(0.44, 0.14, "pray-apse")]],
        // Roofs swept nearly to the ground round a broad crossing tower.
        "garden-city" => &[&[Front(0.66, 0.42, "pray-swept"), Next(0.5, 0.22, "pray-crossing"), Next(0.56, 0.24, "pray-swept")], &[Front(0.34, 0.16, "pray-crossing"), Next(0.72, 0.62, "pray-swept")]],
        "art-deco-metropolis" => &[&[Front(0.44, 0.24, "pray-deco"), Next(0.8, 0.52, "pray-brick"), Next(0.5, 0.14, "pray-apse")], &[Flank(0.2, 0.3, "pray-pylon"), Front(1.0, 0.7, "pray-brick")]],
        // Iron ribs and a pair of stacks for towers.
        "dieselpunk" => &[&[Flank(0.2, 0.2, "pray-pylon"), Front(1.0, 0.78, "pray-iron"), Next(0.6, 0.14, "pray-dome")], &[Front(0.4, 0.2, "pray-deco"), Next(0.8, 0.66, "pray-iron")]],
        // The hall under one steep roof, or a fan of seats with its parking beside it.
        "american-suburbia" | "australian-suburban" => &[&[Front(0.6, 0.66, "pray-aframe"), Box(1.0, 1.0, 0.3, 0.5, "pray-rooms"), Box(0.0, 0.0, 1.0, 1.0, "folk-pole")], &[Front(0.4, 0.14, "pray-rooms"), Next(0.84, 0.6, "pray-fan"), Box(1.0, 0.0, 1.3, 2.4, "pray-blade")]],
        // A crown of concrete ribs or a folded shell, the bells on a blade.
        "modernist-functionalist" | "european-contemporary" => &[&[Round(0.5, 0.6, 0.76, "pray-crown"), Box(0.0, 0.0, 1.3, 2.8, "pray-blade")], &[Front(0.7, 0.72, "pray-shell"), Box(1.0, 1.0, 1.3, 2.4, "pray-blade")]],
        // Blind blocks leaning on one another, light from shafts above.
        "dystopian-brutalism" => &[&[Back(0.9, 0.4, "pray-mass"), Box(0.1, 0.2, 0.4, 0.34, "pray-mass-low"), Box(0.9, 0.1, 2.6, 3.0, "pray-shaft")], &[Front(0.6, 0.6, "pray-mass"), Next(0.9, 0.24, "pray-mass-low"), Box(0.0, 0.1, 2.4, 3.4, "pray-shaft")]],
        // Onion domes kept among the slabs, or built again.
        "soviet-socialist" | "post-socialist-european" => &[&[Front(0.3, 0.18, "pray-onion-tower"), Next(0.44, 0.16, "pray-white-low"), Next(0.8, 0.42, "pray-onion"), Next(0.5, 0.12, "pray-apse")], &[Flank(3.0, 3.0, "pray-onion-tower"), Front(0.5, 0.14, "pray-porch"), Next(1.0, 0.56, "pray-onion")]],
        "atompunk-retrofuturist" => &[&[Round(0.5, 0.6, 0.72, "pray-saucer"), Box(1.0, 0.0, 1.3, 1.3, "pray-needle")], &[Front(0.66, 0.7, "pray-shell"), Box(0.0, 0.1, 1.3, 1.3, "pray-needle")]],
        // A tiered temple wedged between two slabs of rooms.
        "cyberpunk" => &[&[Sides(0.24, "hotel-capsule"), Back(0.96, 0.6, "pray-stack")], &[Back(0.8, 0.5, "pray-stack"), Front(0.4, 0.3, "hotel-capsule")]],
        "corporate-arcology" | "global-high-rise" => &[&[Step(0.14, "pray-rooms"), Fill(1.0, "pray-glass")], &[Front(0.6, 0.6, "pray-glass"), Box(1.0, 1.0, 1.4, 1.4, "pray-needle")]],
        "solarpunk" | "eco-city" => &[&[Ring(1.0, 3.2, 12, 60.0, "hotel-green-low"), Round(0.5, 0.5, 0.9, "pray-crown")], &[Front(0.6, 0.7, "pray-timber"), Round(1.0, 0.9, 0.3, "folk-pool")]],
        // Hull plates and sheets round a mast.
        "post-apocalyptic-ruins" => &[&[Ring(1.0, 1.2, 14, 60.0, "folk-stockade"), Box(0.5, 0.6, 0.56, 0.7, "pray-scrap"), Box(0.1, 0.1, 1.0, 1.0, "folk-pole")], &[Sides(2.6, "crate-high"), Back(0.94, 0.7, "pray-scrap")]],
        "futuristic-space-colony" => &[&[Round(0.5, 0.6, 0.66, "pray-crown"), Row(0.0, 2, 3.6, 5.0, "hab-module")], &[Round(0.5, 0.4, 0.7, "habitat-dome"), Box(0.5, 1.0, 1.4, 1.4, "pray-needle")]],
        _ => &[],
    }
}

/// The dial of a town of the last two centuries, free of any house.
pub(super) fn tell_time(culture: &str) -> Plates {
    match culture {
        "american-grid" | "industrial-victorian" | "haussmannian" | "belle-epoque" => &[],
        "modernist-functionalist" | "european-contemporary" | "soviet-socialist" | "post-socialist-european" => &[&[Box(0.5, 0.6, 3.4, 1.3, "folk-pylon"), Box(0.5, 0.0, 5.0, 2.6, "folk-pool")], &[Box(0.2, 0.7, 2.2, 2.2, "folk-pylon"), Box(1.0, 0.3, 6.0, 3.6, "folk-shade")]],
        "dystopian-brutalism" => &[&[Box(0.3, 0.6, 2.2, 3.0, "pray-shaft"), Box(0.9, 0.7, 3.0, 2.4, "pray-mass-low")], &[Flank(1.8, 2.6, "pray-shaft"), Front(1.0, 2.0, "pray-mass-low")]],
        // A post by the road, its dial over the hedge; a shelter under it.
        "american-suburbia" | "australian-suburban" | "garden-city" => &[&[Box(0.5, 0.6, 2.6, 2.6, "clock-brick"), Box(0.5, 0.1, 5.0, 2.6, "folk-shade")], &[Row(0.5, 2, 1.2, 1.2, "clock-brick"), Box(0.5, 0.0, 4.0, 2.0, "folk-dais")]],
        "global-high-rise" | "chinese-megacity" | "korean-high-rise" | "gulf-contemporary" | "japanese-contemporary" | "corporate-arcology" => &[&[Box(0.5, 0.6, 1.5, 1.5, "clock-steel"), Round(0.5, 0.1, 2.0, "folk-pool")], &[Row(0.7, 3, 1.3, 1.3, "clock-steel"), Box(0.5, 0.0, 6.0, 2.4, "folk-pool")]],
        "art-deco-metropolis" | "dieselpunk" => &[&[Box(0.5, 0.6, 5.0, 5.0, "pray-deco"), Row(0.0, 2, 1.6, 1.6, "folk-stone")], &[Box(0.5, 0.9, 4.0, 4.0, "pray-deco"), Front(0.7, 3.4, "pray-rooms")]],
        "atompunk-retrofuturist" | "futuristic-space-colony" => &[&[Round(0.5, 0.6, 2.4, "pray-saucer"), Box(0.0, 0.1, 1.2, 1.2, "pray-needle")], &[Box(0.5, 0.6, 1.4, 1.4, "pray-needle"), Ring(1.0, 1.2, 12, 70.0, "folk-dais")]],
        "cyberpunk" | "post-apocalyptic-ruins" => &[&[Box(0.5, 0.7, 3.4, 3.4, "clock-frame"), Box(0.1, 0.1, 2.6, 2.2, "crate-low")], &[Box(0.1, 0.6, 2.6, 2.6, "clock-frame"), Box(1.0, 0.9, 5.0, 3.0, "pray-scrap")]],
        // A living gnomon over a round of benches.
        "solarpunk" | "eco-city" | "biopunk-organic-city" => &[&[Box(0.5, 0.6, 1.2, 1.2, "pray-needle"), Circle(1.0, 11, 60.0, 0.9, "folk-stone")], &[Round(0.5, 0.6, 2.6, "pray-crown"), Circle(1.0, 9, 60.0, 0.9, "folk-stone")]],
        // The white minaret of a clock, on the crossing of two avenues.
        "middle-eastern-contemporary" | "north-african-contemporary" => &[&[Box(0.5, 0.6, 3.4, 3.4, "clock-white"), Round(0.5, 0.0, 1.8, "folk-pool")], &[Box(0.2, 0.7, 3.0, 3.0, "clock-white"), Box(1.0, 0.4, 5.0, 4.0, "folk-loggia")]],
        "latin-american-hillside" | "informal-urban-expansion" | "sub-saharan-african-metropolis" => &[&[Box(0.5, 0.6, 2.4, 2.4, "clock-white"), Box(0.0, 0.1, 4.0, 2.6, "folk-shade")]],
        _ => &[],
    }
}

/// The engine halls of the last two centuries.
pub(super) fn watch_fire(culture: &str) -> Plates {
    match culture {
        // Arched doors under a parapet, a drying tower like a belfry.
        "american-grid" | "industrial-victorian" => &[&[Front(0.7, 12.0, "fire-arches"), Wing(0.0, 3.4, 3.8, "hose-tower")], &[Box(1.0, 0.0, 3.4, 3.4, "hose-tower"), Box(0.0, 0.0, 8.0, 12.0, "fire-arches")]],
        // Barracks round a drill yard.
        "haussmannian" | "belle-epoque" | "mediterranean-modern" | "latin-american-grid" => &[&[Front(1.0, 7.0, "fire-barracks"), Wing(0.0, 5.0, 0.8, "fire-arches"), Box(1.0, 1.0, 3.4, 3.4, "hose-tower")], &[Back(1.0, 7.0, "fire-barracks"), Box(0.0, 0.0, 5.0, 0.7, "fire-arches"), Box(1.0, 0.2, 3.2, 3.2, "hose-tower")]],
        "garden-city" => &[&[Front(0.7, 9.0, "fire-cottage"), Box(1.0, 1.0, 2.8, 2.8, "hose-tower")], &[Box(0.0, 0.0, 7.0, 10.0, "fire-cottage"), Box(1.0, 0.3, 4.6, 6.0, "fire-cottage")]],
        "art-deco-metropolis" | "dieselpunk" => &[&[Box(0.0, 0.0, 3.6, 4.0, "fire-fin"), Box(1.0, 0.0, 0.6, 12.0, "fire-doors"), Back(0.7, 4.6, "slab-lobby")], &[Box(0.5, 0.0, 3.6, 4.0, "fire-fin"), Row(0.0, 2, 0.3, 9.0, "fire-doors"), Back(0.8, 5.0, "fire-doors")]],
        "modernist-functionalist" | "soviet-socialist" | "post-socialist-european" | "european-contemporary" | "dystopian-brutalism" => &[&[Front(0.9, 10.0, "fire-doors"), Box(0.0, 1.0, 3.0, 3.0, "fire-drill"), Box(1.0, 1.0, 0.5, 5.0, "slab-lobby")], &[Box(0.0, 0.0, 0.6, 12.0, "fire-doors"), Box(1.0, 0.0, 0.34, 0.6, "slab-lobby"), Box(0.1, 1.0, 3.0, 3.0, "fire-drill")]],
        // Drive-through bays beside the crew's house.
        "american-suburbia" | "australian-suburban" => &[&[Box(0.0, 0.2, 0.58, 13.0, "fire-bays"), Box(1.0, 0.0, 0.36, 10.0, "pray-rooms")], &[Box(1.0, 0.1, 0.5, 14.0, "fire-bays"), Box(0.0, 0.3, 0.44, 8.0, "fire-cottage")]],
        "global-high-rise" | "chinese-megacity" | "korean-high-rise" | "japanese-contemporary" | "gulf-contemporary" | "corporate-arcology" | "cyberpunk" => &[&[Front(0.8, 0.5, "fire-stack"), Box(0.9, 1.0, 3.0, 3.0, "fire-drill")], &[Box(0.0, 0.0, 0.44, 0.7, "fire-stack"), Box(1.0, 0.0, 0.48, 0.5, "fire-doors")]],
        "eco-city" | "solarpunk" | "biopunk-organic-city" => &[&[Front(0.8, 10.0, "fire-green"), Box(0.1, 1.0, 2.8, 2.8, "fire-drill")], &[Box(0.0, 0.0, 0.6, 11.0, "fire-green"), Box(1.0, 0.6, 0.34, 0.5, "greenhouse")]],
        "southeast-asian-tropical" | "south-asian-metropolis" | "middle-eastern-contemporary" | "north-african-contemporary" | "sub-saharan-african-metropolis" => &[&[Front(0.8, 6.0, "fire-shade"), Back(0.9, 6.0, "fire-barracks"), Box(0.0, 0.5, 2.6, 2.6, "folk-watch")], &[Box(0.0, 0.0, 0.56, 10.0, "fire-shade"), Box(1.0, 0.0, 0.36, 12.0, "fire-barracks")]],
        "latin-american-hillside" | "informal-urban-expansion" | "post-apocalyptic-ruins" => &[&[Box(0.0, 0.0, 6.0, 9.0, "ship-tin"), Box(1.0, 0.2, 5.0, 5.0, "hotel-guest-low"), Box(1.0, 1.0, 2.4, 2.4, "folk-watch")], &[Front(0.8, 7.0, "hotel-guest-low"), Box(0.0, 1.0, 2.4, 2.4, "folk-watch")]],
        "atompunk-retrofuturist" => &[&[Front(0.8, 10.0, "fire-wing"), Box(1.0, 1.0, 1.2, 1.2, "pray-needle")], &[Round(0.1, 0.6, 4.6, "pray-saucer"), Box(1.0, 0.0, 0.46, 11.0, "fire-wing")]],
        "futuristic-space-colony" => &[&[Row(0.0, 3, 4.4, 10.0, "hab-module"), Round(0.5, 1.0, 2.6, "habitat-dome")], &[Box(0.0, 0.2, 5.0, 12.0, "hab-module"), Round(1.0, 0.5, 4.0, "habitat-dome")]],
        _ => &[],
    }
}

/// The market house of the peoples who trade under posts, mats and trees, each in the manner of its houses. The others keep their halls.
pub(super) fn trade(culture: &str) -> Plates {
    match culture {
        "barbarian-norse" | "norse-ringfort" | "barbarian" | "orcish" | "goblin-warren" => &[&[Box(0.5, 0.9, 7.0, 0.66, "folk-long"), Row(0.0, 3, 3.4, 3.0, "folk-shade")], &[Row(1.0, 2, 5.0, 0.6, "folk-long"), Box(0.5, 0.0, 0.5, 0.5, "folk-pole")]],
        "barbarian-celtic" | "celtic-oppidum" | "slavic-gord" => &[&[Yard(1.1, 3.4, "folk-bank"), Box(0.2, 1.0, 5.0, 0.6, "folk-long"), Round(1.0, 0.8, 2.6, "folk-hut"), Row(0.1, 2, 3.0, 2.6, "folk-shade")], &[Row(0.0, 3, 3.4, 3.0, "folk-shade"), Back(0.8, 5.0, "folk-long")]],
        "kraal" | "great-zimbabwe" | "ethiopian-highland" => &[&[Scatter(5, 3.6, 3.0, "folk-shade"), Round(1.0, 1.0, 2.6, "folk-hut")], &[Ring(1.0, 1.2, 14, 70.0, "folk-wall"), Scatter(3, 3.4, 3.0, "folk-shade"), Round(0.5, 0.9, 2.4, "folk-hut")]],
        "yoruba" | "hausa-kano" | "sahel" | "swahili-stone-town" => &[&[Yard(1.0, 3.4, "folk-wall"), Row(0.1, 3, 3.6, 4.4, "folk-shade"), Back(1.0, 4.0, "folk-veranda")], &[Sides(3.6, "folk-veranda"), Row(0.5, 2, 3.2, 0.5, "folk-shade"), Back(0.8, 4.4, "folk-house")]],
        "stilt-town" | "javanese-courts" | "merfolk-tidal" | "lizardfolk-swamp" => &[&[Row(0.1, 3, 4.6, 4.6, "folk-pavilion"), Box(0.5, 1.0, 0.7, 5.0, "folk-shade")], &[Box(0.5, 0.5, 0.56, 0.5, "folk-pavilion"), Row(0.0, 3, 3.0, 2.6, "folk-shade"), Row(1.0, 3, 3.0, 2.6, "folk-shade")]],
        "maori-pa" | "pnw-plank-village" | "guarani-village" | "budj-bim" | "native-iroquoian" | "mississippian" => &[&[Box(0.3, 0.9, 6.0, 0.6, "folk-long"), Scatter(3, 3.2, 2.8, "folk-shade")], &[Row(0.1, 3, 3.4, 3.0, "folk-shade"), Box(0.7, 1.0, 9.0, 5.4, "folk-long"), Box(0.0, 0.5, 0.5, 0.5, "folk-pole")]],
        "nomad-camp" | "mongol-ordu" | "siberian-camp" | "inuit-camp" | "native-plains" => &[&[Row(1.0, 3, 5.0, 4.6, "folk-house"), Row(0.0, 3, 3.0, 2.6, "folk-shade")], &[Scatter(4, 3.4, 3.0, "folk-shade"), Box(0.5, 1.0, 5.4, 5.0, "folk-house")]],
        "native-pueblo" | "inca" | "indus-planned" => &[&[Back(1.0, 4.4, "folk-casemate"), Sides(3.4, "folk-shade"), Box(0.5, 0.3, 3.0, 3.0, "folk-dais")], &[Row(0.1, 3, 3.4, 4.4, "folk-shade"), Back(0.8, 5.0, "folk-house")]],
        "egyptian-planned" | "nubian-fortified" | "mesopotamian" | "levantine-tell" | "oasis-caravan" => &[&[Yard(1.2, 3.6, "folk-wall"), Back(1.0, 4.0, "folk-cell"), Sides(3.2, "folk-shade")], &[Back(0.9, 4.4, "folk-casemate"), Row(0.2, 3, 3.4, 3.4, "folk-shade")]],
        // A hall of pillars cut wide for carts, the scales in its middle.
        "dwarven" | "duergar-hold" | "drow-enclave" => &[&[Back(0.95, 0.5, "folk-hewn"), Row(1.0, 4, 1.8, 1.8, "folk-pillar"), Row(0.0, 2, 3.0, 2.6, "folk-dais")], &[Arms(4.0, "folk-casemate"), Box(0.5, 0.5, 2.4, 2.4, "folk-dais")]],
        _ => &[],
    }
}
