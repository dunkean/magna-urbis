//! The plates of `plates.rs`, by purpose and people. Each line is one building as that people built it; several lines are as many
//! buildings of the kind, and the seed takes one. Written from documented examples; the peoples of legend follow their own houses.
use super::Brief;
use super::plates::P::{self, *};
use super::plates_modern;

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Purpose {
    Play,
    Worship,
    GreatWorship,
    Bathe,
    Bury,
    Hold,
    Retreat,
    Confine,
    TellTime,
    WatchFire,
    Lodge,
    BuildShips,
    Trade,
}
impl Purpose {
    pub(super) fn of(q: &Brief) -> Option<Self> {
        let r = |names: &[&str]| q.any(names);
        Some(if r(&["civic.theatre", "civic.amphitheatre", "civic.arena", "civic.war-pit", "civic.stadium"]) {
            Self::Play
        } else if r(&["worship.temple.major", "worship.hof", "worship.cathedral", "worship.precinct", "worship.pyramid-precinct", "worship.mortuary-temple"]) || q.role == "worship.temple" && q.landmark {
            Self::GreatWorship
        } else if r(&["worship.temple", "worship.shrine", "worship.parish", "worship.church", "worship.chapel"]) {
            Self::Worship
        } else if r(&["civic.bathhouse", "civic.hammam", "civic.thermae"]) {
            Self::Bathe
        } else if r(&["funerary.mausoleum"]) {
            Self::Bury
        } else if r(&["defence.keep", "defence.castle", "defence.fort", "defence.fortress", "defence.kasbah"]) {
            Self::Hold
        } else if r(&["worship.monastery"]) {
            Self::Retreat
        } else if r(&["civic.prison"]) {
            Self::Confine
        } else if r(&["civic.clocktower"]) {
            Self::TellTime
        } else if r(&["civic.fire-station"]) {
            Self::WatchFire
        } else if r(&["commerce.hotel"]) {
            Self::Lodge
        } else if r(&["craft.shipyard"]) {
            Self::BuildShips
        } else if r(&["commerce.market.hall", "commerce.fishmarket"]) {
            Self::Trade
        } else {
            return None;
        })
    }
}
pub(super) type Plates = &'static [&'static [P]];

pub(super) fn plates(purpose: Purpose, culture: &str) -> Plates {
    match purpose {
        Purpose::Play => play(culture),
        Purpose::GreatWorship => great_worship(culture),
        Purpose::Worship => worship(culture),
        Purpose::Bathe => bathe(culture),
        Purpose::Bury => bury(culture),
        Purpose::Hold => hold(culture),
        Purpose::Retreat => retreat(culture),
        Purpose::Confine => confine(culture),
        Purpose::TellTime => tell_time(culture),
        Purpose::WatchFire => watch_fire(culture),
        Purpose::Lodge => plates_modern::hotel(culture),
        Purpose::BuildShips => plates_modern::shipyard(culture),
        Purpose::Trade => plates_modern::trade(culture),
    }
}

/// Where a people shut its prisoners in.
fn confine(culture: &str) -> Plates {
    match culture {
        // A tower of the old wall given to the gaoler, his house and a walled yard.
        "european-organic" | "hanseatic" | "bastide" | "rynek-town" | "flemish-cloth-town" => &[&[Yard(1.2, 3.4, "gaol-yard"), Box(0.0, 1.0, 5.4, 5.4, "folk-belltower"), Box(1.0, 1.0, 5.6, 6.4, "folk-cells")], &[Front(1.0, 5.0, "folk-hall"), Back(1.0, 4.2, "folk-cells"), Sides(1.2, "gaol-yard")]],
        // The round stone lock-up of a village green.
        "halfling" | "garden-city" => &[&[Round(0.5, 0.5, 2.2, "gaol-round")], &[Round(0.3, 0.6, 2.0, "gaol-round"), Box(1.0, 0.8, 4.4, 5.0, "folk-house")]],
        // Cells in two tiers round a deep court.
        "italian-comune" | "venetian-lagoon" | "byzantine-greek" | "mediterranean-modern" | "latin-american-grid" => &[&[Front(1.0, 4.6, "folk-casemate"), Back(1.0, 4.4, "folk-cells"), Sides(4.0, "folk-cells"), Round(0.5, 0.5, 1.0, "folk-dais")]],
        // A sunken vault beside the forum, its antechamber above.
        "roman-core" => &[&[Box(0.5, 1.0, 7.0, 8.0, "folk-casemate"), Box(0.5, 0.0, 5.0, 3.6, "folk-tomb")]],
        // Vaulted cells behind the one guarded gate.
        "medina" | "al-andalus" | "ksar-oasis" | "oasis-caravan" | "hadhrami-tower" | "persian" | "ottoman" | "swahili-stone-town" | "sahel" | "hausa-kano" => &[&[Yard(1.2, 3.0, "folk-high-wall"), Back(1.0, 4.0, "folk-cell"), Box(0.0, 0.0, 4.6, 4.6, "folk-dome")], &[Front(0.4, 4.4, "folk-gate"), Sides(3.4, "folk-cell"), Back(1.0, 1.3, "folk-high-wall")]],
        // The wards of the magistrate, a shrine of the gaol god, a low door.
        "chinese" | "korean" | "vietnamese-citadel" => &[&[Yard(1.1, 2.4, "folk-high-wall"), Back(1.0, 4.4, "folk-veranda"), Box(0.0, 0.3, 4.0, 7.0, "folk-veranda"), Box(1.0, 0.1, 2.4, 2.4, "folk-pavilion")]],
        "japanese-jokamachi" => &[&[Yard(1.1, 2.6, "folk-stockade"), Back(0.9, 5.0, "folk-long"), Box(0.1, 0.1, 4.0, 4.4, "folk-house")]],
        // The corner of a fort: casemates under the walls and a watch over them.
        "indian-temple" | "rajput-fort" | "dravidian-temple" | "newar" | "himalayan-terraces" | "tibetan-monastery" => &[&[Back(1.0, 4.4, "folk-casemate"), Sides(3.4, "folk-cell"), Front(0.4, 3.6, "folk-gate")], &[Yard(1.2, 3.0, "folk-high-wall"), Box(0.5, 0.8, 7.0, 6.0, "folk-casemate"), Box(0.0, 0.0, 3.0, 3.0, "folk-pavilion")]],
        "khmer" | "bagan" | "javanese-courts" | "stilt-town" | "southeast-asian-tropical" => &[&[Yard(1.0, 2.6, "folk-stockade"), Row(0.9, 3, 2.6, 3.4, "folk-crib"), Box(0.5, 0.1, 3.6, 3.6, "folk-pavilion")]],
        // A pit house inside a stockade, and the post.
        "norse-ringfort" | "barbarian-norse" | "barbarian" | "barbarian-celtic" | "celtic-oppidum" | "slavic-gord" | "russian-kremlin" | "native-iroquoian" => &[&[Yard(1.0, 2.4, "folk-stockade"), Box(0.5, 0.8, 4.0, 4.6, "folk-crib"), Box(0.5, 0.1, 0.5, 0.5, "folk-pole")], &[Round(0.5, 0.7, 2.6, "folk-lodge"), Box(0.1, 0.1, 3.4, 3.4, "folk-watch")]],
        "nomad-camp" | "mongol-ordu" | "siberian-camp" | "native-plains" | "inuit-camp" => &[&[Round(0.5, 0.8, 2.3, "folk-tent"), Row(0.1, 3, 0.5, 0.5, "folk-pole")]],
        // The house of cages on its platform.
        "aztec" | "maya" | "mississippian" => &[&[Step(0.1, "folk-step-1"), Row(0.9, 3, 2.3, 3.0, "folk-crib"), Box(0.5, 0.1, 2.0, 1.4, "folk-dais")]],
        // The pit of the snakes: a walled shaft with no door.
        "inca" => &[&[Yard(1.2, 2.6, "folk-high-wall"), Round(0.5, 0.7, 2.4, "folk-chullpa"), Box(0.0, 0.0, 3.2, 4.0, "folk-cells")]],
        "kraal" | "yoruba" | "great-zimbabwe" | "ethiopian-highland" | "guarani-village" | "budj-bim" => &[&[Yard(1.0, 2.2, "folk-stockade"), Round(0.3, 0.8, 1.9, "folk-round"), Round(0.9, 0.5, 1.7, "folk-round"), Box(0.1, 0.1, 0.5, 0.5, "folk-pole")]],
        "maori-pa" | "pnw-plank-village" => &[&[Yard(1.0, 2.6, "folk-stockade"), Box(0.5, 0.8, 3.6, 4.6, "folk-crib"), Box(0.1, 0.0, 2.6, 2.6, "folk-watch")]],
        "egyptian-planned" | "nubian-fortified" | "mesopotamian" | "levantine-tell" | "indus-planned" | "native-pueblo" => &[&[Yard(1.2, 2.6, "folk-high-wall"), Back(1.0, 3.6, "folk-cell"), Box(0.0, 0.2, 3.2, 5.0, "folk-cell"), Box(1.0, 0.0, 3.0, 3.0, "folk-casemate")]],
        // Cells cut in the rock.
        "dwarven" | "duergar-hold" | "drow-enclave" | "giant-hold" => &[&[Back(1.0, 0.44, "folk-hewn-cells"), Row(0.1, 2, 1.8, 1.8, "folk-pillar")]],
        "orcish" | "goblin-warren" | "lizardfolk-swamp" => &[&[Yard(1.0, 2.2, "folk-stockade"), Row(0.9, 3, 2.3, 2.3, "folk-crib"), Box(0.0, 0.1, 2.6, 2.6, "folk-watch")]],
        "merfolk-tidal" => &[&[Round(0.3, 0.7, 2.6, "folk-dome-seat"), Round(0.9, 0.3, 2.0, "folk-dome-seat"), Front(0.6, 1.2, "folk-high-wall")]],
        // Wings of cells that meet under the eye of one warder.
        "industrial-victorian" | "haussmannian" | "belle-epoque" | "american-grid" => &[&[Yard(1.2, 2.6, "gaol-brick"), Round(0.5, 0.5, 2.9, "gaol-hub"), Box(0.0, 0.5, 0.3, 3.8, "gaol-wing"), Box(1.0, 0.5, 0.3, 3.8, "gaol-wing"), Box(0.5, 1.0, 3.8, 0.28, "gaol-wing")]],
        // Blocks in parallel, a fence and a watch tower.
        "american-suburbia" | "modernist-functionalist" | "soviet-socialist" | "post-socialist-european" | "european-contemporary" | "global-high-rise" | "gulf-contemporary" | "middle-eastern-contemporary" | "north-african-contemporary" | "chinese-megacity" | "korean-high-rise" | "japanese-contemporary" | "australian-suburban" | "dystopian-brutalism" | "art-deco-metropolis" | "dieselpunk" | "eco-city" | "solarpunk" | "south-asian-metropolis" => {
            &[&[Yard(1.0, 3.6, "folk-court-wall"), Row(1.0, 2, 0.34, 0.62, "folk-barrack"), Box(0.0, 0.0, 3.0, 3.0, "folk-post")], &[Front(0.6, 5.0, "folk-bath-front"), Back(1.0, 5.0, "folk-barrack"), Box(0.0, 0.4, 5.0, 0.4, "folk-barrack"), Box(1.0, 0.3, 3.0, 3.0, "folk-post")]]
        }
        "informal-urban-expansion" | "latin-american-hillside" | "sub-saharan-african-metropolis" | "post-apocalyptic-ruins" => &[&[Yard(1.0, 2.8, "folk-high-wall"), Box(0.5, 1.0, 7.0, 4.0, "folk-casemate"), Box(0.0, 0.1, 2.8, 2.8, "folk-watch")]],
        "cyberpunk" | "corporate-arcology" | "atompunk-retrofuturist" | "futuristic-space-colony" => &[&[Ring(1.0, 2.4, 12, 46.0, "folk-archive-low"), Round(0.5, 0.5, 2.2, "folk-spire")], &[Back(1.0, 0.4, "folk-archive"), Front(0.5, 3.4, "folk-bath-front")]],
        _ => &[],
    }
}

/// What tells a town its hours.
fn tell_time(culture: &str) -> Plates {
    match culture {
        // The belfry over its hall, or alone on the square.
        "european-organic" | "hanseatic" | "flemish-cloth-town" | "bastide" | "rynek-town" | "garden-city" => &[&[Box(0.5, 0.2, 5.0, 5.0, "folk-belltower"), Back(0.8, 5.0, "folk-hall")], &[Box(0.5, 0.5, 5.6, 5.6, "folk-belltower")]],
        "italian-comune" | "venetian-lagoon" | "byzantine-greek" | "mediterranean-modern" | "latin-american-grid" => &[&[Box(0.1, 0.9, 4.6, 4.6, "folk-belltower"), Box(1.0, 0.2, 6.0, 4.0, "folk-loggia")]],
        // The tower of the winds, with a dial on each of its faces.
        "roman-core" => &[&[Round(0.5, 0.6, 2.9, "folk-drum"), Row(0.0, 4, 0.5, 0.5, "folk-stone")]],
        // The house of the timekeeper, a lodge with its instruments.
        "medina" | "al-andalus" | "ksar-oasis" | "oasis-caravan" | "hadhrami-tower" | "persian" | "ottoman" | "swahili-stone-town" | "sahel" | "hausa-kano" => &[&[Box(0.5, 0.7, 5.0, 5.0, "folk-dome"), Yard(1.0, 2.6, "folk-wall"), Box(0.1, 0.1, 1.4, 1.4, "folk-dais")], &[Box(0.5, 0.6, 3.6, 3.6, "folk-belltower"), Box(0.5, 0.0, 4.4, 2.6, "folk-loggia")]],
        // The drum above its gate.
        "chinese" | "korean" | "vietnamese-citadel" | "japanese-jokamachi" => &[&[Box(0.5, 0.6, 8.0, 7.0, "folk-stage"), Row(0.0, 2, 2.4, 2.4, "folk-pavilion")], &[Yard(1.0, 2.6, "folk-wall"), Box(0.5, 0.6, 4.4, 4.4, "folk-pavilion")]],
        // Instruments of masonry one walks up: a ramp for a dial, round wells for the sky.
        "indian-temple" | "rajput-fort" | "dravidian-temple" | "newar" | "south-asian-metropolis" => &[&[Back(1.0, 1.4, "folk-step-3"), Back(0.8, 1.4, "folk-step-2"), Back(0.6, 1.4, "folk-step-1"), Round(0.0, 0.0, 1.6, "folk-dais"), Round(1.0, 0.0, 1.6, "folk-dais")], &[Box(0.5, 0.6, 4.2, 4.2, "folk-belltower")]],
        "himalayan-terraces" | "tibetan-monastery" | "bagan" | "khmer" | "javanese-courts" | "stilt-town" | "southeast-asian-tropical" => &[&[Box(0.5, 0.7, 4.0, 4.0, "folk-fane"), Row(0.0, 2, 0.5, 0.5, "folk-pole")]],
        // The shadow of a needle on a paved court.
        "egyptian-planned" | "nubian-fortified" | "mesopotamian" | "levantine-tell" | "indus-planned" | "ethiopian-highland" => &[&[Box(0.5, 0.3, 1.6, 1.6, "folk-stele"), Back(0.8, 3.6, "folk-cell")]],
        // The round house of the sky on its terrace.
        "aztec" | "maya" | "mississippian" => &[&[Step(0.12, "folk-step-1"), Round(0.5, 0.5, 0.56, "folk-dome")]],
        "inca" | "native-pueblo" => &[&[Step(0.16, "folk-step-1"), Box(0.5, 0.6, 1.3, 1.3, "folk-stone"), Box(0.0, 0.0, 2.6, 1.1, "folk-dais")]],
        // Stones set for the solstice.
        "celtic-oppidum" | "barbarian-celtic" | "norse-ringfort" | "barbarian-norse" | "barbarian" | "budj-bim" | "orcish" | "giant-hold" => &[&[Box(0.5, 0.5, 1.5, 1.2, "folk-dais"), Circle(1.0, 11, 40.0, 0.9, "folk-stone")]],
        "slavic-gord" | "russian-kremlin" | "caucasian-highland" => &[&[Box(0.5, 0.5, 4.4, 4.4, "folk-belltower"), Front(0.5, 2.6, "folk-shade")]],
        // The great drum under its roof.
        "kraal" | "yoruba" | "great-zimbabwe" | "guarani-village" | "maori-pa" | "pnw-plank-village" | "native-iroquoian" | "lizardfolk-swamp" | "goblin-warren" => &[&[Yard(1.1, 3.0, "folk-bank"), Box(0.5, 0.5, 3.4, 3.4, "folk-shade")], &[Box(0.5, 0.7, 3.0, 3.0, "folk-watch"), Row(0.0, 2, 0.5, 0.5, "folk-pole")]],
        "nomad-camp" | "mongol-ordu" | "siberian-camp" | "native-plains" | "inuit-camp" => &[&[Box(0.5, 0.5, 0.5, 0.5, "folk-pole"), Circle(0.9, 10, 40.0, 0.5, "folk-stone")]],
        "dwarven" | "duergar-hold" | "drow-enclave" => &[&[Box(0.5, 0.7, 4.6, 4.6, "folk-pylon"), Row(0.0, 2, 1.4, 1.4, "folk-pillar")]],
        "halfling" => &[&[Box(0.5, 0.6, 3.0, 3.0, "folk-belltower"), Yard(1.0, 2.4, "folk-bank")]],
        "merfolk-tidal" => &[&[Round(0.5, 0.6, 1.9, "folk-spire"), Circle(1.0, 8, 60.0, 0.9, "folk-stone")]],
        _ => plates_modern::tell_time(culture),
    }
}

/// Who watches for fire, and with what: the towns of our time keep their engine halls.
fn watch_fire(culture: &str) -> Plates {
    match culture {
        // The watchman's tower, the shed of ladders and buckets.
        "european-organic" | "hanseatic" | "flemish-cloth-town" | "bastide" | "rynek-town" | "halfling" => &[&[Box(0.0, 0.8, 3.8, 3.8, "folk-belltower"), Box(1.0, 0.5, 6.0, 7.0, "folk-house")], &[Front(0.8, 5.0, "folk-loggia"), Box(0.5, 1.0, 3.4, 3.4, "folk-belltower")]],
        "italian-comune" | "venetian-lagoon" | "byzantine-greek" | "roman-core" => &[&[Front(0.4, 3.6, "folk-gate"), Sides(3.4, "folk-cell"), Back(1.0, 4.0, "folk-cell"), Box(0.5, 0.5, 2.0, 2.0, "folk-pool")]],
        // Water carriers round their cistern, a look-out over the roofs.
        "medina" | "al-andalus" | "ksar-oasis" | "oasis-caravan" | "hadhrami-tower" | "persian" | "ottoman" | "swahili-stone-town" | "sahel" | "hausa-kano" => &[&[Box(0.0, 0.9, 3.4, 3.4, "folk-belltower"), Box(1.0, 0.8, 5.0, 5.0, "folk-dome"), Box(0.6, 0.1, 2.0, 1.4, "folk-pool")]],
        // The ladder tower with its bell, the shed of the pump and the standards.
        "japanese-jokamachi" | "chinese" | "korean" | "vietnamese-citadel" => &[&[Box(0.0, 0.5, 2.8, 2.8, "folk-tent-tower"), Box(1.0, 0.6, 5.0, 5.0, "folk-house")], &[Box(1.0, 0.8, 2.8, 2.8, "folk-tent-tower"), Front(0.6, 3.6, "folk-veranda"), Box(0.1, 1.0, 1.8, 1.8, "folk-pool")]],
        "indian-temple" | "rajput-fort" | "dravidian-temple" | "newar" | "himalayan-terraces" | "tibetan-monastery" | "khmer" | "bagan" | "javanese-courts" | "stilt-town" => &[&[Box(0.1, 0.8, 3.0, 3.0, "folk-watch"), Box(1.0, 0.7, 3.4, 3.4, "folk-pool"), Box(0.5, 0.0, 4.0, 2.6, "folk-shade")]],
        "russian-kremlin" | "slavic-gord" | "caucasian-highland" => &[&[Box(0.5, 0.9, 4.4, 4.4, "folk-belltower"), Front(1.0, 4.4, "folk-long")]],
        "norse-ringfort" | "barbarian-norse" | "barbarian" | "barbarian-celtic" | "celtic-oppidum" | "native-iroquoian" | "orcish" | "goblin-warren" => &[&[Box(0.2, 0.8, 3.0, 3.0, "folk-watch"), Box(1.0, 0.4, 3.0, 4.4, "folk-crib"), Round(0.3, 0.0, 1.3, "folk-pool")]],
        "aztec" | "maya" | "inca" | "mississippian" | "native-pueblo" => &[&[Box(0.5, 1.0, 5.0, 4.0, "folk-dais"), Box(0.0, 0.2, 3.4, 3.4, "folk-house"), Round(1.0, 0.1, 1.4, "folk-pool")]],
        "egyptian-planned" | "nubian-fortified" | "mesopotamian" | "levantine-tell" | "indus-planned" | "ethiopian-highland" => &[&[Yard(1.0, 2.6, "folk-wall"), Box(0.5, 0.6, 3.0, 3.0, "folk-pool"), Box(0.0, 1.0, 3.0, 3.0, "folk-casemate")]],
        "kraal" | "yoruba" | "great-zimbabwe" | "guarani-village" | "budj-bim" | "maori-pa" | "pnw-plank-village" | "lizardfolk-swamp" => &[&[Box(0.2, 0.9, 2.6, 2.6, "folk-watch"), Round(1.0, 0.3, 1.4, "folk-pool"), Box(0.1, 0.0, 0.5, 0.5, "folk-pole")]],
        "nomad-camp" | "mongol-ordu" | "siberian-camp" | "native-plains" | "inuit-camp" => &[&[Round(0.6, 0.9, 2.2, "folk-tent"), Box(0.1, 0.1, 0.5, 0.5, "folk-pole")]],
        "dwarven" | "duergar-hold" | "drow-enclave" | "giant-hold" => &[&[Back(0.9, 0.4, "folk-hewn-cells"), Box(0.5, 0.1, 3.0, 3.0, "folk-pool")]],
        "merfolk-tidal" => &[&[Round(0.3, 0.7, 2.6, "folk-dome"), Round(1.0, 0.2, 1.3, "folk-spire")]],
        _ => plates_modern::watch_fire(culture),
    }
}

fn play(culture: &str) -> Plates {
    match culture {
        // The playhouse: galleries round an open yard, the stage before its tiring house. Or the yard of an inn.
        "european-organic" | "hanseatic" | "flemish-cloth-town" => &[&[Back(0.42, 5.0, "folk-stagehouse"), Ring(1.0, 4.0, 14, 42.0, "folk-ring"), Box(0.5, 1.0, 7.0, 5.0, "folk-stage")], &[Front(1.0, 5.4, "folk-hall"), Sides(3.6, "folk-gallery"), Back(0.7, 5.0, "folk-stagehouse"), Box(0.5, 1.0, 6.0, 4.0, "folk-stage")]],
        "bastide" | "rynek-town" => &[&[Front(1.0, 5.4, "folk-hall"), Sides(3.6, "folk-gallery"), Back(0.66, 6.0, "folk-stage")], &[Yard(1.1, 3.4, "folk-wall"), Back(1.0, 4.0, "folk-loggia"), Box(0.5, 0.2, 6.0, 5.0, "folk-stage")]],
        // The ball court with its long striking wall, and the theatre of a humanist's courtyard.
        "italian-comune" | "venetian-lagoon" => &[&[Back(1.0, 4.4, "folk-loggia"), Sides(1.4, "folk-court-wall"), Front(0.62, 5.0, "folk-hall")], &[Back(0.9, 6.0, "folk-stagehouse"), Ring(1.0, 5.0, 11, -150.0, "folk-stand")]],
        "roman-core" | "byzantine-greek" => &[&[Back(0.95, 4.6, "folk-stagehouse"), Ring(1.0, 6.0, 13, -160.0, "folk-stand")]],
        "russian-kremlin" | "slavic-gord" => &[&[Yard(1.1, 3.6, "folk-stockade"), Back(0.64, 6.0, "folk-hall"), Sides(2.4, "folk-bank"), Box(0.5, 0.4, 6.0, 5.0, "folk-stage")]],
        "norse-ringfort" | "barbarian-norse" | "barbarian" => &[&[Back(0.7, 6.4, "folk-long"), Ring(1.0, 2.4, 14, 46.0, "folk-bank"), Box(0.5, 0.5, 0.5, 0.5, "folk-pole")], &[Ring(1.0, 2.6, 16, 46.0, "folk-bank"), Box(0.5, 1.0, 5.0, 3.6, "folk-stage")]],
        "celtic-oppidum" | "barbarian-celtic" => &[&[Ring(1.0, 2.0, 16, 50.0, "folk-bank"), Round(0.5, 1.0, 3.4, "folk-hut"), Row(0.0, 3, 0.5, 0.5, "folk-pole")]],
        "caucasian-highland" => &[&[Yard(1.2, 3.0, "folk-high-wall"), Back(1.0, 2.6, "folk-stand"), Box(0.0, 0.3, 4.6, 4.6, "folk-gate"), May(0.6, &Box(1.0, 0.3, 4.0, 5.0, "folk-house"))]],
        // The house of strength under its dome; the walled ground of the passion plays with its stage in the middle.
        "persian" => &[&[Front(0.4, 4.0, "folk-gate"), Round(0.5, 0.1, 0.9, "folk-dome"), Row(1.0, 3, 4.4, 4.4, "folk-cell")], &[Yard(1.2, 3.4, "folk-high-wall"), Sides(2.8, "folk-loggia"), Round(0.5, 0.5, 4.0, "folk-dais"), Back(1.0, 4.0, "folk-loggia")]],
        "medina" | "al-andalus" | "ksar-oasis" | "oasis-caravan" | "hadhrami-tower" => &[&[Yard(1.2, 3.4, "folk-high-wall"), Back(1.0, 3.6, "folk-loggia"), Round(0.5, 0.35, 0.5, "folk-dais"), May(0.5, &Box(0.0, 0.0, 3.4, 3.4, "folk-cell"))]],
        "ottoman" | "swahili-stone-town" => &[&[Yard(1.1, 3.6, "folk-wall"), Sides(2.2, "folk-stand"), Box(0.5, 1.0, 9.0, 5.6, "folk-pavilion")]],
        "sahel" | "hausa-kano" => &[&[Ring(1.0, 1.8, 16, 60.0, "folk-wall"), Box(0.5, 1.0, 6.0, 4.0, "folk-gate"), Box(0.0, 0.3, 3.0, 2.4, "folk-shade")], &[Yard(1.1, 4.0, "folk-wall"), Back(1.0, 3.0, "folk-shade"), Sides(2.0, "folk-bank")]],
        "yoruba" => &[&[Yard(1.1, 3.6, "folk-wall"), Back(1.0, 4.6, "folk-veranda"), Sides(3.4, "folk-veranda")]],
        "kraal" | "great-zimbabwe" => &[&[Ring(1.0, 1.4, 18, 46.0, "folk-wall"), Round(0.5, 1.0, 3.2, "folk-hut"), Round(0.0, 0.7, 2.0, "folk-hut"), Round(1.0, 0.7, 2.0, "folk-hut")]],
        "ethiopian-highland" => &[&[Ring(1.0, 1.4, 16, 46.0, "folk-wall"), Box(0.5, 1.0, 8.0, 4.0, "folk-shade"), Round(0.0, 0.0, 2.4, "folk-hut")]],
        // A stage with upturned eaves faces the galleries across a court.
        "chinese" | "korean" | "vietnamese-citadel" => &[&[Front(1.0, 4.4, "folk-hall"), Back(0.5, 7.0, "folk-stage"), Sides(3.4, "folk-veranda")], &[Yard(1.1, 3.6, "folk-wall"), Box(0.5, 0.0, 8.0, 7.0, "folk-stage"), Back(1.0, 5.0, "folk-hall")]],
        "indian-temple" | "rajput-fort" | "dravidian-temple" => &[&[Yard(1.2, 3.6, "folk-wall"), Box(0.5, 0.8, 0.66, 0.5, "folk-mandapa"), Box(0.5, 0.0, 3.0, 3.0, "folk-shade")], &[Step(1.4, "folk-step-1"), Box(0.5, 1.0, 9.0, 6.0, "folk-mandapa"), Row(0.0, 2, 0.6, 0.6, "folk-pole")]],
        // The cockpit: one great roof in tiers over sunken steps.
        "javanese-courts" | "khmer" | "bagan" | "stilt-town" => &[&[Box(0.5, 0.7, 0.8, 0.62, "folk-pavilion"), Row(0.0, 3, 4.0, 3.0, "folk-shade")], &[Front(0.3, 2.0, "folk-gate"), Box(0.5, 0.5, 0.7, 0.66, "folk-pavilion"), Box(0.0, 1.0, 4.4, 4.0, "folk-house")]],
        // A stage of brick in the middle of its court, on an open square, or before the hall of the players.
        "newar" => &[&[Front(1.0, 5.0, "folk-hall"), Sides(3.8, "folk-hall"), Box(0.5, 0.6, 5.0, 5.0, "folk-dais"), Back(1.0, 4.4, "folk-hall")], &[Back(1.0, 5.0, "folk-hall"), Sides(3.8, "folk-hall"), Box(0.5, 0.4, 6.0, 6.0, "folk-dais"), Row(0.0, 2, 0.6, 0.6, "folk-pole")], &[Back(0.66, 5.4, "folk-hall"), Box(0.5, 0.5, 7.0, 7.0, "folk-dais"), May(0.6, &Box(0.0, 0.1, 4.2, 4.2, "folk-hall"))]],
        "himalayan-terraces" | "tibetan-monastery" => &[&[Back(1.0, 6.0, "folk-hall"), Sides(3.2, "folk-veranda"), Round(0.5, 0.4, 1.2, "folk-pole")]],
        // Festival courts: a gate between towers, benches down both sides, a kiosk for the god.
        "egyptian-planned" | "nubian-fortified" => &[&[Towers(0.38, 3.2, "folk-pylon"), Arms(1.3, "folk-high-wall"), Sides(2.4, "folk-stand"), Box(0.5, 0.8, 5.4, 6.0, "folk-court")]],
        "mesopotamian" | "levantine-tell" | "indus-planned" => &[&[Yard(1.6, 3.4, "folk-high-wall"), Back(1.0, 3.0, "folk-stand"), Sides(2.2, "folk-stand"), Box(0.5, 0.5, 5.0, 5.0, "folk-dais")]],
        "nomad-camp" | "mongol-ordu" | "siberian-camp" => &[&[Back(0.5, 2.0, "folk-bank"), Round(0.5, 1.0, 4.6, "folk-tent"), Round(0.0, 0.5, 2.6, "folk-tent"), Round(1.0, 0.5, 2.6, "folk-tent"), Row(0.0, 2, 0.5, 0.5, "folk-pole")]],
        "inuit-camp" => &[&[Box(0.5, 0.0, 2.0, 5.0, "folk-tunnel"), Round(0.5, 0.9, 0.66, "folk-lodge"), Round(0.0, 0.2, 2.0, "folk-lodge")]],
        "maori-pa" => &[&[Yard(1.1, 3.0, "folk-stockade"), Back(0.6, 9.0, "folk-long"), Box(0.0, 0.1, 3.4, 5.0, "folk-house"), Box(0.9, 0.0, 0.5, 0.5, "folk-pole")]],
        "pnw-plank-village" => &[&[Back(0.9, 0.52, "folk-hall"), Row(0.8, 4, 0.5, 0.5, "folk-pole"), May(0.5, &Box(0.1, 0.0, 4.0, 4.6, "folk-house"))]],
        "guarani-village" => &[&[Back(0.9, 7.0, "folk-long"), Sides(4.4, "folk-long"), Box(0.5, 0.5, 0.5, 0.5, "folk-pole")]],
        "budj-bim" => &[&[Ring(1.0, 1.6, 16, 60.0, "folk-bank"), Round(0.0, 0.8, 2.0, "folk-lodge"), Round(1.0, 0.8, 2.0, "folk-lodge")]],
        "mississippian" => &[&[Sides(3.6, "folk-bank"), Back(0.9, 7.0, "folk-step-1"), Box(0.5, 0.5, 0.5, 0.5, "folk-pole"), May(0.6, &Box(0.0, 0.0, 4.6, 5.0, "folk-house"))]],
        // Terraced roofs are the seats; the ground between is the dance plaza, with its round kiva.
        "native-pueblo" => &[&[Back(1.0, 3.6, "folk-step-3"), Back(1.0, 3.2, "folk-step-2"), Sides(3.0, "folk-step-1"), Round(0.5, 0.2, 0.7, "folk-dais")]],
        "inca" => &[&[Back(1.0, 2.6, "folk-step-3"), Back(1.0, 2.6, "folk-step-2"), Back(1.0, 2.6, "folk-step-1"), Box(0.2, 0.2, 4.4, 4.4, "folk-dais"), May(0.6, &Box(1.0, 0.0, 4.6, 7.0, "folk-house"))]],
        "dwarven" | "duergar-hold" => &[&[Yard(1.8, 3.6, "folk-high-wall"), Ring(1.0, 3.4, 8, 46.0, "folk-stand"), Box(0.5, 0.5, 3.0, 3.0, "folk-dais")]],
        "drow-enclave" => &[&[Ring(1.0, 3.0, 12, 46.0, "folk-stand"), Round(0.5, 1.0, 1.8, "folk-spire"), Round(0.0, 0.2, 1.4, "folk-spire"), Round(1.0, 0.2, 1.4, "folk-spire")]],
        "merfolk-tidal" => &[&[Ring(1.0, 2.8, 12, 70.0, "folk-dome-seat"), Round(0.5, 0.6, 0.6, "folk-pool")]],
        "lizardfolk-swamp" => &[&[Ring(1.0, 2.0, 14, 50.0, "folk-stockade"), Round(0.5, 0.5, 0.5, "folk-pool"), Round(0.5, 1.0, 2.2, "folk-hut")]],
        "wizard-city" => &[&[Ring(1.0, 3.6, 12, 46.0, "folk-ring"), Round(0.5, 0.5, 0.5, "folk-dais"), Round(0.5, 1.0, 1.3, "folk-spire")]],
        _ => &[],
    }
}

fn great_worship(culture: &str) -> Plates {
    match culture {
        "norse-ringfort" | "barbarian-norse" | "barbarian" => &[&[Box(0.5, 0.7, 7.4, 0.6, "folk-hof"), Row(0.0, 2, 0.5, 0.5, "folk-pole")], &[Yard(1.1, 3.0, "folk-stockade"), Box(0.5, 0.8, 7.0, 0.66, "folk-hof"), May(0.6, &Round(0.0, 0.0, 1.6, "folk-barrow"))]],
        "celtic-oppidum" | "barbarian-celtic" => &[&[Yard(1.2, 3.4, "folk-bank"), Box(0.5, 0.6, 0.62, 0.56, "folk-fane"), Row(0.0, 2, 0.5, 0.5, "folk-pole")], &[Ring(1.0, 1.6, 16, 46.0, "folk-bank"), Round(0.5, 0.6, 0.66, "folk-fane")]],
        // A court with its altar before a house under deep eaves.
        "yoruba" => &[&[Yard(1.1, 3.4, "folk-wall"), Back(1.0, 5.0, "folk-veranda"), Sides(3.8, "folk-veranda"), Round(0.5, 0.5, 1.2, "folk-dais")], &[Front(1.0, 4.4, "folk-veranda"), Sides(3.8, "folk-veranda"), Back(0.6, 6.0, "folk-hall")]],
        "kraal" => &[&[Ring(1.0, 1.4, 16, 50.0, "folk-wall"), Round(0.5, 1.0, 0.56, "folk-hut"), Round(0.0, 0.2, 1.3, "folk-cairn")]],
        "great-zimbabwe" => &[&[Ring(1.0, 2.4, 18, 30.0, "folk-high-wall"), Round(0.2, 0.9, 2.2, "folk-cone"), Round(0.9, 0.3, 2.4, "folk-hut"), May(0.6, &Box(0.0, 0.1, 3.0, 1.2, "folk-wall"))]],
        // Three circles one in the other under one roof.
        "ethiopian-highland" => &[&[Box(0.5, 0.0, 4.4, 4.0, "folk-gate"), Round(0.5, 0.9, 0.92, "folk-church")], &[Ring(1.0, 1.3, 18, 40.0, "folk-wall"), Round(0.5, 0.5, 1.0, "folk-church")]],
        "maori-pa" => &[&[Yard(1.1, 3.0, "folk-stockade"), Back(0.64, 11.0, "folk-long"), Box(0.0, 0.0, 0.5, 0.5, "folk-pole"), Box(1.0, 0.2, 2.4, 3.0, "folk-crib")]],
        "pnw-plank-village" => &[&[Back(0.94, 0.62, "folk-hall"), Row(0.9, 3, 0.6, 0.6, "folk-pole")]],
        "guarani-village" => &[&[Box(0.5, 0.8, 0.56, 0.72, "folk-long"), Row(0.0, 2, 0.5, 0.5, "folk-pole")]],
        "budj-bim" => &[&[Circle(1.0, 12, 70.0, 0.9, "folk-stone"), Box(0.5, 0.5, 0.9, 0.9, "folk-stone")]],
        // The temple on its flat-topped mound.
        "mississippian" => &[&[Step(0.12, "folk-step-1"), Step(0.12, "folk-step-2"), Step(0.1, "folk-step-3"), Fill(1.3, "folk-top")], &[Step(0.14, "folk-step-1"), Step(0.12, "folk-step-2"), Fill(1.3, "folk-top-2")]],
        "stilt-town" => &[&[Box(0.5, 0.0, 2.4, 3.0, "folk-tunnel"), Box(0.5, 0.8, 0.8, 0.62, "folk-pavilion")]],
        "lizardfolk-swamp" => &[&[Step(0.12, "folk-step-1"), Step(0.12, "folk-step-2"), Step(0.1, "folk-step-3"), Fill(1.2, "folk-top")], &[Round(0.5, 0.0, 0.6, "folk-pool"), Round(0.5, 1.0, 0.5, "folk-church")]],
        "orcish" => &[&[Circle(1.0, 14, 50.0, 0.9, "folk-stone"), Round(0.5, 0.6, 0.72, "folk-hut"), Row(0.0, 2, 0.5, 0.5, "folk-pole")], &[Ring(1.0, 1.8, 14, 50.0, "folk-stockade"), Box(0.5, 1.0, 5.0, 4.0, "folk-dais"), Box(0.5, 0.4, 0.9, 0.9, "folk-stone")]],
        // Each hall lower and darker than the last, behind the two towers of its gate.
        "egyptian-planned" => &[&[Towers(0.41, 3.4, "folk-pylon"), Arms(1.2, "folk-high-wall"), Back(0.56, 0.2, "folk-shrine"), Back(0.94, 0.42, "folk-nave"), Sides(2.2, "folk-court")]],
        "nubian-fortified" => &[&[Towers(0.38, 3.0, "folk-pylon"), Arms(1.1, "folk-high-wall"), Back(0.8, 0.46, "folk-nave"), Sides(2.0, "folk-court")]],
        "mesopotamian" => &[&[Yard(1.6, 3.6, "folk-high-wall"), Back(0.9, 0.5, "folk-nave"), Box(0.0, 0.2, 3.6, 4.4, "folk-cell"), Box(1.0, 0.2, 3.6, 4.4, "folk-cell")], &[Step(0.14, "folk-step-1"), Step(0.13, "folk-step-2"), Fill(1.3, "folk-top-2")]],
        // A long room behind two towers, or a broad one in its court.
        "levantine-tell" => &[&[Towers(0.3, 4.4, "folk-pylon"), Fill(1.8, "folk-nave")], &[Yard(1.3, 3.4, "folk-wall"), Back(0.9, 7.0, "folk-nave"), Box(0.2, 0.2, 2.4, 2.4, "folk-dais")]],
        "dwarven" => &[&[Back(0.95, 0.6, "folk-hewn"), Row(1.0, 4, 1.8, 1.8, "folk-pillar"), Box(0.5, 0.0, 3.0, 2.4, "folk-dais")], &[Towers(0.3, 4.4, "folk-pylon"), Back(0.9, 0.9, "folk-hewn")]],
        "duergar-hold" => &[&[Yard(1.8, 3.6, "folk-high-wall"), Box(0.5, 0.9, 0.7, 0.6, "folk-hewn"), Row(0.0, 2, 1.6, 1.6, "folk-stack")]],
        "drow-enclave" => &[&[Round(0.5, 0.6, 0.6, "folk-drum"), Round(0.0, 0.2, 1.8, "folk-spire"), Round(1.0, 0.2, 1.8, "folk-spire"), Round(0.0, 1.0, 1.5, "folk-spire"), Round(1.0, 1.0, 1.5, "folk-spire")]],
        _ => plates_modern::great_worship(culture),
    }
}

fn worship(culture: &str) -> Plates {
    match culture {
        "norse-ringfort" | "barbarian-norse" | "barbarian" => &[&[Box(0.5, 0.5, 6.4, 9.0, "folk-hof"), May(0.7, &Box(0.1, 0.0, 0.5, 0.5, "folk-pole"))], &[Circle(1.0, 9, 60.0, 0.9, "folk-stone"), Box(0.5, 0.7, 4.6, 5.4, "folk-hof")]],
        "celtic-oppidum" | "barbarian-celtic" => &[&[Box(0.5, 0.6, 8.4, 8.4, "folk-fane")], &[Ring(1.0, 1.4, 14, 50.0, "folk-bank"), Box(0.5, 0.5, 0.6, 0.6, "folk-pole"), Box(0.5, 1.0, 3.4, 3.0, "folk-fane")]],
        "yoruba" => &[&[Box(0.5, 0.7, 9.0, 8.0, "folk-veranda"), Round(0.2, 0.0, 1.2, "folk-dais")]],
        "kraal" | "great-zimbabwe" => &[&[Round(0.5, 0.7, 3.4, "folk-hut"), Round(0.0, 0.1, 1.3, "folk-cairn"), May(0.5, &Round(1.0, 0.2, 2.0, "folk-hut"))]],
        "ethiopian-highland" => &[&[Round(0.5, 0.5, 6.4, "folk-church"), May(0.5, &Box(0.0, 0.0, 3.0, 3.0, "folk-gate"))]],
        "maori-pa" => &[&[Box(0.5, 0.6, 4.6, 7.4, "folk-long"), Box(0.1, 0.0, 0.5, 0.5, "folk-pole")]],
        "pnw-plank-village" => &[&[Box(0.5, 0.8, 8.0, 9.4, "folk-hall"), Box(0.5, 0.0, 0.6, 0.6, "folk-pole")]],
        "guarani-village" => &[&[Box(0.5, 0.5, 6.0, 10.0, "folk-long")]],
        "budj-bim" => &[&[Circle(0.8, 10, 80.0, 0.9, "folk-stone")]],
        "mississippian" => &[&[Step(0.13, "folk-step-1"), Fill(1.5, "folk-top-1")]],
        "stilt-town" => &[&[Box(0.5, 0.6, 8.0, 8.0, "folk-pavilion")]],
        "lizardfolk-swamp" => &[&[Round(0.5, 0.2, 2.4, "folk-pool"), Round(0.5, 1.0, 3.4, "folk-hut")]],
        "orcish" => &[&[Circle(0.9, 10, 60.0, 0.9, "folk-stone"), Round(0.5, 0.7, 2.6, "folk-hut")]],
        "egyptian-planned" | "nubian-fortified" => &[&[Box(0.5, 0.0, 8.0, 2.0, "folk-gate"), Box(0.5, 1.0, 8.0, 8.0, "folk-nave")]],
        "mesopotamian" | "levantine-tell" => &[&[Yard(1.1, 2.6, "folk-wall"), Back(0.8, 6.0, "folk-nave"), Box(0.3, 0.0, 2.0, 2.0, "folk-dais")]],
        "dwarven" | "duergar-hold" => &[&[Box(0.5, 1.0, 9.0, 9.0, "folk-hewn"), Row(0.1, 2, 1.6, 1.6, "folk-pillar")]],
        "drow-enclave" => &[&[Round(0.5, 0.7, 4.0, "folk-drum"), Round(0.0, 0.1, 1.5, "folk-spire"), May(0.6, &Round(1.0, 0.1, 1.5, "folk-spire"))]],
        _ => &[],
    }
}

fn bathe(culture: &str) -> Plates {
    match culture {
        // The stew with its tubs under one roof and its furnace behind.
        "european-organic" | "hanseatic" | "flemish-cloth-town" | "rynek-town" | "bastide" => &[&[Box(0.5, 0.3, 11.0, 9.0, "folk-bathhall"), Box(0.2, 1.0, 5.0, 4.4, "folk-house"), Box(0.9, 1.0, 1.6, 1.6, "folk-stack")], &[Front(1.0, 7.0, "folk-bathhall"), Sides(3.6, "folk-veranda"), Box(0.5, 1.0, 1.6, 1.6, "folk-stack")]],
        "italian-comune" | "venetian-lagoon" | "roman-core" | "byzantine-greek" => &[&[Front(1.0, 6.0, "folk-bathhall"), Round(0.0, 0.0, 3.0, "folk-dome"), Round(1.0, 0.0, 3.6, "folk-dome"), Back(0.6, 3.4, "folk-cell"), Box(0.5, 0.5, 4.0, 4.0, "folk-pool")]],
        // The sweat house, low under turf, its porch towards the water.
        "norse-ringfort" | "barbarian-norse" | "barbarian" | "slavic-gord" | "russian-kremlin" => &[&[Box(0.3, 0.8, 5.4, 7.4, "folk-steam"), Box(1.0, 0.3, 4.0, 4.0, "folk-pool"), May(0.6, &Box(0.0, 0.0, 3.0, 3.0, "folk-house"))], &[Row(0.9, 2, 5.0, 6.4, "folk-steam"), Box(0.5, 0.0, 0.6, 3.0, "folk-pool")]],
        "celtic-oppidum" | "barbarian-celtic" | "mississippian" | "kraal" | "great-zimbabwe" | "ethiopian-highland" | "yoruba" => &[&[Round(0.2, 0.8, 2.8, "folk-hut"), Round(1.0, 0.9, 1.8, "folk-lodge"), Box(0.6, 0.1, 4.4, 3.4, "folk-pool")]],
        "aztec" | "maya" => &[&[Round(0.3, 0.8, 2.6, "folk-lodge"), Box(1.0, 1.0, 4.4, 5.0, "folk-house"), Box(0.4, 0.0, 4.6, 3.6, "folk-pool"), May(0.5, &Round(0.0, 0.1, 1.8, "folk-lodge"))]],
        "inca" => &[&[Back(1.0, 2.2, "folk-step-2"), Box(0.2, 1.0, 3.4, 3.4, "folk-pool"), Box(0.9, 1.0, 3.4, 3.4, "folk-pool"), Box(0.5, 0.0, 6.0, 4.4, "folk-house")]],
        "pnw-plank-village" | "maori-pa" | "guarani-village" | "budj-bim" | "inuit-camp" => &[&[Round(0.2, 0.7, 2.0, "folk-lodge"), Box(1.0, 0.9, 4.4, 5.6, "folk-long"), Round(0.6, 0.1, 1.8, "folk-pool")]],
        "native-pueblo" => &[&[Back(1.0, 4.0, "folk-step-2"), Round(0.3, 0.6, 2.6, "folk-dais"), Box(1.0, 0.3, 3.4, 3.4, "folk-pool")]],
        "nomad-camp" | "mongol-ordu" => &[&[Round(0.3, 0.8, 3.2, "folk-tent"), Round(1.0, 0.5, 2.2, "folk-tent"), Box(0.3, 0.0, 3.4, 2.4, "folk-pool")]],
        "chinese" | "korean" | "vietnamese-citadel" => &[&[Front(1.0, 4.4, "folk-hall"), Sides(3.6, "folk-veranda"), Back(0.56, 8.0, "folk-bathhall"), Box(0.5, 0.6, 1.5, 1.5, "folk-stack")]],
        "javanese-courts" | "stilt-town" => &[&[Yard(1.1, 2.6, "folk-wall"), Box(0.5, 0.7, 0.6, 0.5, "folk-pool"), Row(0.0, 2, 3.2, 3.0, "folk-shade"), Back(0.5, 3.0, "folk-pavilion")]],
        // The great bath: a pool in its court between two ranges of cells.
        "egyptian-planned" | "nubian-fortified" | "mesopotamian" | "levantine-tell" | "indus-planned" => &[&[Front(1.0, 3.4, "folk-cell"), Sides(3.2, "folk-cell"), Back(1.0, 3.6, "folk-cell"), Fill(1.7, "folk-pool")]],
        "caucasian-highland" => &[&[Round(0.2, 0.3, 2.8, "folk-dome"), Round(1.0, 0.3, 2.8, "folk-dome"), Round(0.5, 1.0, 3.4, "folk-dome"), Front(0.4, 3.4, "folk-gate")]],
        "dwarven" | "duergar-hold" => &[&[Front(1.0, 6.0, "folk-hewn"), Sides(2.4, "folk-high-wall"), Box(0.5, 0.6, 0.8, 0.5, "folk-pool"), Row(1.0, 2, 1.6, 1.6, "folk-stack")]],
        "drow-enclave" => &[&[Ring(1.0, 2.6, 10, 60.0, "folk-court"), Round(0.5, 0.5, 0.9, "folk-pool")]],
        "merfolk-tidal" | "lizardfolk-swamp" => &[&[Round(0.5, 0.6, 0.6, "folk-pool"), Round(0.0, 0.1, 2.0, "folk-dome"), Round(1.0, 0.9, 2.2, "folk-dome")]],
        // The swimming hall: one wide roof over the water, the cabins in a low range before it.
        "industrial-victorian" | "belle-epoque" | "haussmannian" | "garden-city" | "american-grid" => &[&[Front(1.0, 5.4, "folk-bath-front"), Box(0.5, 0.2, 0.9, 0.9, "folk-span"), May(0.7, &Box(1.0, 1.0, 1.8, 1.8, "folk-stack"))], &[Front(0.66, 6.0, "folk-bath-front"), Sides(0.44, "folk-span")]],
        "art-deco-metropolis" | "dieselpunk" | "modernist-functionalist" | "soviet-socialist" | "post-socialist-european" | "dystopian-brutalism" => &[&[Front(1.0, 4.4, "folk-bath-front"), Back(0.94, 0.8, "folk-span")], &[Box(0.0, 0.5, 0.3, 1.0, "folk-bath-front"), Box(1.0, 0.5, 0.62, 0.9, "folk-span")]],
        "australian-suburban" | "american-suburbia" | "mediterranean-modern" | "latin-american-grid" | "latin-american-hillside" | "sub-saharan-african-metropolis" | "informal-urban-expansion" | "southeast-asian-tropical" | "south-asian-metropolis" | "post-apocalyptic-ruins" => {
            &[&[Front(1.0, 4.4, "folk-bath-front"), Box(0.4, 0.5, 0.56, 0.8, "folk-pool"), Box(1.0, 0.5, 2.4, 0.6, "folk-shade")], &[Front(0.6, 5.0, "folk-bath-front"), Box(0.3, 0.3, 0.7, 0.4, "folk-pool"), Round(0.9, 1.0, 2.6, "folk-pool"), Box(0.0, 1.0, 4.0, 2.6, "folk-shade")]]
        }
        "european-contemporary" | "global-high-rise" | "gulf-contemporary" | "middle-eastern-contemporary" | "north-african-contemporary" | "chinese-megacity" | "korean-high-rise" | "japanese-contemporary" | "eco-city" | "solarpunk" => &[&[Front(1.0, 5.0, "folk-bath-front"), Back(1.0, 0.95, "folk-span")], &[Back(1.0, 0.56, "folk-span"), Box(0.2, 0.5, 0.56, 0.7, "folk-pool"), Box(1.0, 0.5, 4.4, 0.9, "folk-bath-front")]],
        "cyberpunk" | "corporate-arcology" | "atompunk-retrofuturist" | "futuristic-space-colony" => &[&[Round(0.5, 0.9, 0.84, "folk-span-dome"), Front(0.6, 4.0, "folk-bath-front")], &[Round(0.1, 0.9, 0.6, "folk-span-dome"), Round(1.0, 0.4, 0.5, "folk-span-dome"), Front(0.5, 3.6, "folk-bath-front")]],
        _ => &[],
    }
}

fn bury(culture: &str) -> Plates {
    match culture {
        "european-organic" | "hanseatic" | "flemish-cloth-town" | "rynek-town" | "bastide" | "garden-city" => &[&[Yard(1.1, 3.0, "folk-wall"), Box(0.5, 1.0, 6.4, 10.0, "folk-chapel"), Row(0.1, 3, 2.0, 2.6, "folk-tomb")], &[Yard(1.1, 3.0, "folk-wall"), Back(1.0, 3.2, "folk-loggia"), Box(0.5, 0.4, 2.4, 2.4, "folk-lantern"), Row(0.0, 4, 1.8, 2.4, "folk-tomb")]],
        // Houses for the dead along their lanes, and a chapel at the end.
        "italian-comune" | "venetian-lagoon" | "byzantine-greek" | "mediterranean-modern" | "latin-american-grid" | "belle-epoque" | "haussmannian" => &[&[Yard(1.1, 3.4, "folk-wall"), Back(0.4, 6.0, "folk-chapel"), Row(1.0, 4, 2.6, 3.4, "folk-tomb"), Row(0.5, 4, 2.6, 3.4, "folk-tomb"), Row(0.0, 4, 2.6, 3.4, "folk-tomb")]],
        "norse-ringfort" | "barbarian-norse" | "barbarian" | "slavic-gord" | "russian-kremlin" => &[&[Round(0.4, 0.7, 0.76, "folk-barrow"), Round(1.0, 0.1, 2.0, "folk-barrow"), Box(0.1, 0.0, 0.9, 0.9, "folk-stone")], &[Circle(1.0, 14, 50.0, 0.9, "folk-stone"), Round(0.5, 0.5, 0.8, "folk-barrow")]],
        "celtic-oppidum" | "barbarian-celtic" => &[&[Circle(1.0, 14, 46.0, 0.9, "folk-stone"), Round(0.5, 0.5, 0.86, "folk-barrow")], &[Round(0.5, 1.0, 0.66, "folk-barrow"), Box(0.5, 0.0, 2.0, 3.2, "folk-tunnel")]],
        "nomad-camp" | "mongol-ordu" | "siberian-camp" => &[&[Circle(1.0, 12, 40.0, 0.9, "folk-stone"), Round(0.5, 0.5, 0.9, "folk-cairn")]],
        // The offering hall before the mound, or the mounds of a couple; in Korea the hall is small and no wall closes the slope.
        "chinese" | "vietnamese-citadel" => &[&[Yard(1.1, 3.4, "folk-wall"), Box(0.5, 0.0, 9.0, 5.4, "folk-hall"), Round(0.5, 1.0, 0.8, "folk-barrow")], &[Box(0.5, 0.0, 7.6, 5.0, "folk-hall"), Row(0.2, 2, 0.6, 0.6, "folk-pole"), Round(0.0, 1.0, 0.44, "folk-barrow"), Round(1.0, 1.0, 0.44, "folk-barrow")]],
        "korean" => &[&[Box(0.5, 0.0, 5.4, 6.4, "folk-hall"), Round(0.5, 1.0, 0.7, "folk-barrow")], &[Box(0.3, 0.0, 5.0, 6.0, "folk-hall"), Round(0.0, 1.0, 0.46, "folk-barrow"), Round(1.0, 1.0, 0.46, "folk-barrow")]],
        "mississippian" | "guarani-village" | "pnw-plank-village" => &[&[Round(0.5, 0.7, 0.72, "folk-barrow"), Row(0.0, 3, 0.5, 0.5, "folk-pole")]],
        "maori-pa" | "inuit-camp" | "budj-bim" | "kraal" | "great-zimbabwe" => &[&[Round(0.3, 0.7, 3.4, "folk-cairn"), Round(0.9, 0.9, 2.2, "folk-cairn"), Round(0.8, 0.1, 1.7, "folk-cairn"), May(0.6, &Round(0.0, 0.0, 1.4, "folk-cairn"))]],
        "ethiopian-highland" => &[&[Row(1.0, 3, 2.2, 1.6, "folk-stele"), Box(0.5, 0.3, 6.0, 5.0, "folk-dais")]],
        "yoruba" | "swahili-stone-town" => &[&[Yard(1.1, 2.6, "folk-wall"), Box(0.5, 0.9, 4.0, 4.4, "folk-tomb"), Box(0.5, 0.2, 1.3, 1.3, "folk-lantern")]],
        // The chapel at the foot of its steep pyramid; the shaft tomb behind its court.
        "nubian-fortified" => &[&[Box(0.3, 0.9, 8.4, 8.4, "folk-pyramid"), Box(0.2, 0.0, 2.6, 2.6, "folk-tomb"), Box(1.0, 0.7, 4.6, 4.6, "folk-pyramid")]],
        "egyptian-planned" => &[&[Towers(0.36, 2.4, "folk-pylon"), Arms(1.1, "folk-high-wall"), Back(0.9, 6.0, "folk-mastaba"), Box(0.5, 0.6, 4.4, 4.4, "folk-court")], &[Box(0.5, 0.7, 0.6, 0.6, "folk-mastaba"), Box(0.1, 0.0, 3.0, 4.0, "folk-mastaba"), Box(0.9, 0.0, 3.0, 4.0, "folk-mastaba")]],
        "mesopotamian" | "levantine-tell" | "indus-planned" => &[&[Yard(1.2, 2.8, "folk-wall"), Box(0.5, 0.9, 7.0, 6.0, "folk-tomb"), Box(0.1, 0.1, 2.6, 3.4, "folk-tomb"), Box(0.9, 0.1, 2.6, 3.4, "folk-tomb")]],
        "aztec" | "maya" => &[&[Step(0.14, "folk-step-1"), Step(0.13, "folk-step-2"), Step(0.1, "folk-step-3"), Fill(1.2, "folk-top")]],
        "inca" => &[&[Round(0.2, 0.8, 2.6, "folk-chullpa"), Round(0.9, 0.9, 2.0, "folk-chullpa"), Box(0.7, 0.1, 3.0, 3.0, "folk-chullpa")]],
        "caucasian-highland" => &[&[Row(1.0, 3, 3.0, 3.6, "folk-crypt"), Row(0.1, 2, 2.6, 3.2, "folk-crypt")]],
        "native-pueblo" | "goblin-warren" | "stilt-town" => &[&[Yard(1.1, 2.6, "folk-wall"), Round(0.5, 0.7, 0.6, "folk-barrow"), Row(0.0, 2, 0.5, 0.5, "folk-pole")]],
        "orcish" => &[&[Circle(1.0, 12, 50.0, 0.9, "folk-stone"), Box(0.5, 0.6, 5.0, 4.0, "folk-dais"), Row(0.0, 2, 0.5, 0.5, "folk-pole")]],
        "halfling" => &[&[Yard(1.1, 2.6, "folk-bank"), Row(0.9, 3, 3.4, 4.0, "folk-barrow-long"), May(0.6, &Box(0.5, 0.0, 0.9, 0.9, "folk-stone"))]],
        "dwarven" | "duergar-hold" => &[&[Back(1.0, 0.5, "folk-hewn"), Row(0.8, 3, 1.8, 1.8, "folk-pillar"), Row(0.0, 2, 2.4, 3.4, "folk-tomb")]],
        "drow-enclave" => &[&[Round(0.5, 0.7, 3.4, "folk-drum"), Round(0.0, 0.2, 1.5, "folk-spire"), Round(1.0, 0.2, 1.5, "folk-spire")]],
        "merfolk-tidal" => &[&[Round(0.5, 0.5, 0.42, "folk-dome"), Circle(1.0, 8, 60.0, 0.9, "folk-stone")]],
        "industrial-victorian" | "american-grid" | "american-suburbia" | "australian-suburban" => &[&[Box(0.5, 0.9, 7.0, 11.0, "folk-chapel"), Row(0.1, 3, 2.4, 3.2, "folk-tomb")], &[Box(0.5, 0.8, 7.0, 6.0, "folk-temple"), Row(0.0, 3, 1.4, 1.4, "folk-lantern")]],
        // The hall of farewell, and walls of niches round a lawn.
        "art-deco-metropolis" | "dieselpunk" | "modernist-functionalist" | "soviet-socialist" | "post-socialist-european" | "dystopian-brutalism" | "european-contemporary" | "global-high-rise" | "eco-city" | "solarpunk" | "japanese-contemporary" | "chinese-megacity" | "korean-high-rise" => {
            &[&[Back(0.7, 9.0, "folk-farewell"), Sides(1.4, "folk-niches"), Box(0.5, 0.3, 0.6, 0.4, "folk-pool")], &[Box(0.1, 1.0, 9.0, 10.0, "folk-farewell"), Box(1.0, 1.0, 1.4, 0.8, "folk-niches"), Row(0.0, 3, 4.0, 1.3, "folk-niches")]]
        }
        "sub-saharan-african-metropolis" | "north-african-contemporary" | "latin-american-hillside" | "informal-urban-expansion" | "post-apocalyptic-ruins" => &[&[Yard(1.1, 3.0, "folk-wall"), Row(1.0, 5, 1.8, 2.6, "folk-tomb"), Row(0.5, 5, 1.8, 2.6, "folk-tomb"), Row(0.0, 5, 1.8, 2.6, "folk-tomb")]],
        "cyberpunk" | "corporate-arcology" | "atompunk-retrofuturist" | "futuristic-space-colony" => &[&[Ring(1.0, 1.2, 12, 60.0, "folk-niches"), Box(0.5, 0.6, 0.62, 0.62, "folk-archive")], &[Ring(1.0, 1.2, 16, 50.0, "folk-niches"), Round(0.5, 0.5, 0.8, "folk-span-dome")]],
        _ => &[],
    }
}

fn hold(culture: &str) -> Plates {
    match culture {
        // Rampart, stockade and hall: the ring of a chief.
        "norse-ringfort" | "barbarian-norse" | "barbarian" => &[&[Ring(1.0, 2.6, 18, 26.0, "folk-rampart"), Box(0.5, 0.8, 0.62, 7.0, "folk-long"), Box(0.1, 0.1, 4.0, 5.0, "folk-house"), May(0.6, &Box(1.0, 0.1, 3.4, 3.4, "folk-watch"))], &[Yard(1.6, 3.4, "folk-stockade"), Back(0.8, 7.0, "folk-long"), Row(0.0, 2, 3.4, 3.4, "folk-watch"), Scatter(5, 5.0, 7.0, "folk-house")]],
        "celtic-oppidum" | "barbarian-celtic" => &[&[Ring(1.0, 2.8, 18, 30.0, "folk-rampart"), Round(0.4, 0.9, 4.0, "folk-hut"), Round(1.0, 0.1, 2.4, "folk-hut"), Round(0.0, 0.1, 2.0, "folk-hut"), Scatter(4, 4.6, 4.6, "folk-round")]],
        "slavic-gord" => &[&[Yard(1.8, 3.4, "folk-rampart"), Box(0.1, 0.1, 4.6, 4.6, "folk-watch"), Back(0.9, 6.0, "folk-hall"), Scatter(6, 5.0, 6.4, "folk-house")]],
        // Log or brick walls between tent-roofed towers.
        "russian-kremlin" => &[&[Box(0.0, 0.0, 5.0, 5.0, "folk-tent-tower"), Box(1.0, 0.0, 5.0, 5.0, "folk-tent-tower"), Box(0.0, 1.0, 5.0, 5.0, "folk-tent-tower"), Box(1.0, 1.0, 5.0, 5.0, "folk-tent-tower"), Box(0.5, 0.0, 0.5, 2.0, "folk-gate"), Box(0.0, 0.5, 1.8, 0.5, "folk-high-wall"), Box(1.0, 0.5, 1.8, 0.5, "folk-high-wall"), Box(0.5, 1.0, 0.5, 1.8, "folk-high-wall"), Box(0.5, 0.5, 0.5, 0.3, "folk-hall")]],
        // Ditches, banks and fighting stages on a hill of terraces.
        "maori-pa" => &[&[Yard(1.1, 2.4, "folk-stockade"), Yard(1.6, 2.4, "folk-rampart"), Box(0.1, 0.0, 3.0, 3.0, "folk-watch"), Box(0.6, 1.0, 5.0, 7.4, "folk-long"), Box(1.0, 0.1, 2.4, 3.0, "folk-crib"), Scatter(8, 4.6, 6.4, "folk-house")]],
        "pnw-plank-village" | "guarani-village" | "mississippian" => &[&[Yard(1.1, 3.0, "folk-stockade"), Back(0.9, 7.0, "folk-hall"), Row(0.0, 2, 3.0, 3.0, "folk-watch"), Scatter(5, 5.0, 7.0, "folk-house")], &[Ring(1.0, 1.4, 18, 30.0, "folk-stockade"), Box(0.5, 0.9, 7.0, 6.0, "folk-hall"), Box(0.0, 0.1, 3.0, 3.0, "folk-watch")]],
        "great-zimbabwe" => &[&[Ring(1.0, 2.6, 20, 24.0, "folk-high-wall"), Round(0.1, 0.9, 2.0, "folk-cone"), Round(0.8, 0.8, 2.6, "folk-hut"), Round(0.7, 0.0, 2.0, "folk-hut"), Scatter(5, 4.4, 4.4, "folk-round")]],
        "kraal" | "yoruba" => &[&[Ring(1.0, 1.8, 18, 30.0, "folk-rampart"), Round(0.5, 0.9, 3.2, "folk-hut"), Round(0.0, 0.3, 2.2, "folk-hut"), Round(1.0, 0.3, 2.2, "folk-hut"), Scatter(4, 4.0, 4.0, "folk-round")]],
        "budj-bim" | "inuit-camp" => &[&[Ring(1.0, 1.6, 16, 40.0, "folk-wall"), Round(0.3, 0.8, 2.4, "folk-lodge"), Round(1.0, 0.3, 2.0, "folk-lodge")]],
        "lizardfolk-swamp" => &[&[Ring(1.0, 1.4, 16, 40.0, "folk-stockade"), Round(0.5, 0.7, 0.7, "folk-church"), Box(0.0, 0.0, 2.8, 2.8, "folk-watch")]],
        "merfolk-tidal" => &[&[Ring(1.0, 2.2, 14, 40.0, "folk-high-wall"), Round(0.5, 0.6, 0.9, "folk-dome"), Round(0.0, 0.0, 1.6, "folk-spire")]],
        "gnomish" => &[&[Yard(1.6, 3.4, "folk-high-wall"), Round(0.3, 0.9, 3.4, "folk-drum"), Round(1.0, 0.3, 2.2, "folk-drum"), Box(0.0, 0.0, 1.6, 1.6, "folk-stack")]],
        "orcish" => &[&[Ring(1.0, 2.0, 16, 34.0, "folk-stockade"), Round(0.5, 0.9, 0.6, "folk-hut"), Box(0.0, 0.0, 3.2, 3.2, "folk-watch"), Box(1.0, 0.1, 3.2, 3.2, "folk-watch"), Scatter(4, 5.0, 5.0, "folk-round")]],
        "dwarven" | "duergar-hold" => &[&[Towers(0.26, 5.0, "folk-pylon"), Arms(1.8, "folk-high-wall"), Back(0.94, 0.5, "folk-hewn"), Scatter(3, 5.0, 6.0, "folk-house")]],
        "drow-enclave" => &[&[Ring(1.0, 2.2, 14, 36.0, "folk-high-wall"), Round(0.5, 0.7, 0.7, "folk-drum"), Round(0.0, 0.1, 1.6, "folk-spire"), Round(1.0, 0.1, 1.6, "folk-spire")]],
        "caucasian-highland" => &[&[Box(0.0, 0.9, 5.4, 5.4, "folk-koshki"), Box(1.0, 0.7, 7.0, 8.0, "folk-house"), Box(0.5, 0.0, 0.8, 1.3, "folk-wall")]],
        "native-pueblo" => &[&[Back(1.0, 4.0, "folk-step-3"), Back(1.0, 3.6, "folk-step-2"), Yard(1.2, 2.6, "folk-high-wall"), Round(0.5, 0.5, 2.4, "folk-dais")]],
        // A low fort of earth and brick, its barracks round the parade.
        "industrial-victorian" | "american-grid" | "belle-epoque" | "haussmannian" | "garden-city" | "latin-american-grid" | "mediterranean-modern" | "australian-suburban" | "american-suburbia" => &[&[Ring(1.0, 4.0, 5, 20.0, "folk-casemate"), Box(0.5, 1.0, 0.9, 4.6, "folk-barrack"), May(0.7, &Box(0.0, 0.0, 3.6, 3.6, "folk-barrack"))], &[Yard(3.2, 3.6, "folk-casemate"), Sides(4.0, "folk-barrack"), Back(0.9, 4.6, "folk-barrack")]],
        // The bunker: a slab on battered walls, its tower blind.
        "modernist-functionalist" | "soviet-socialist" | "post-socialist-european" | "dystopian-brutalism" | "art-deco-metropolis" | "dieselpunk" | "atompunk-retrofuturist" | "post-apocalyptic-ruins" => &[&[Yard(1.1, 4.0, "folk-wall"), Box(0.4, 0.8, 0.66, 0.56, "folk-bunker"), Box(1.0, 0.0, 3.0, 3.0, "folk-post"), Scatter(2, 6.0, 10.0, "folk-barrack")], &[Box(0.5, 0.9, 0.9, 0.5, "folk-bunker"), Box(0.1, 0.1, 5.0, 5.0, "folk-bunker-tower"), Box(1.0, 0.1, 3.0, 3.0, "folk-post")]],
        "european-contemporary" | "global-high-rise" | "gulf-contemporary" | "middle-eastern-contemporary" | "north-african-contemporary" | "chinese-megacity" | "korean-high-rise" | "japanese-contemporary" | "eco-city" | "solarpunk" | "south-asian-metropolis" | "southeast-asian-tropical" | "sub-saharan-african-metropolis" | "latin-american-hillside"
        | "informal-urban-expansion" | "cyberpunk" | "corporate-arcology" | "futuristic-space-colony" => &[&[Yard(1.1, 4.4, "folk-wall"), Back(0.9, 0.4, "folk-command"), Box(0.0, 0.1, 3.0, 3.0, "folk-post"), Box(1.0, 0.2, 0.3, 0.4, "folk-barrack")], &[Yard(1.1, 4.4, "folk-wall"), Box(0.5, 0.7, 0.56, 0.5, "folk-command"), Row(0.0, 2, 3.0, 3.0, "folk-post")]],
        _ => &[],
    }
}

/// Where a community keeps its rule apart from the town. The abbeys of the Latin West are built by `medieval.rs`.
fn retreat(culture: &str) -> Plates {
    match culture {
        // Cells against the outer wall, the church free in the middle of the court, a tower to hold out in.
        "byzantine-greek" | "russian-kremlin" | "slavic-gord" | "caucasian-highland" => &[&[Front(0.24, 5.0, "folk-gate"), Sides(4.0, "folk-cells"), Back(1.0, 4.6, "folk-cells"), Round(0.5, 0.55, 0.62, "folk-katholikon"), May(0.6, &Box(0.0, 0.0, 3.4, 3.4, "folk-belltower"))], &[Towers(0.3, 4.6, "folk-cells"), Arms(3.6, "folk-cells"), Round(0.5, 0.7, 0.6, "folk-katholikon"), Box(0.1, 0.0, 3.6, 3.6, "folk-belltower")]],
        "ethiopian-highland" => &[&[Yard(1.1, 3.0, "folk-wall"), Round(0.5, 0.6, 0.62, "folk-church"), Round(0.0, 0.0, 2.0, "folk-hut"), Round(1.0, 0.0, 2.0, "folk-hut"), Round(0.0, 1.0, 1.9, "folk-hut"), Round(1.0, 1.0, 1.9, "folk-hut")]],
        // The lodge of an order: cells round a court, the founder's dome at its end.
        "medina" | "al-andalus" | "ksar-oasis" | "oasis-caravan" | "hadhrami-tower" | "persian" | "ottoman" | "swahili-stone-town" | "sahel" | "hausa-kano" | "gulf-contemporary" | "middle-eastern-contemporary" | "north-african-contemporary" => {
            &[&[Front(1.0, 3.6, "folk-cell"), Sides(3.4, "folk-cell"), Back(0.36, 7.0, "folk-dome"), Round(0.5, 0.3, 1.3, "folk-dais")], &[Yard(1.2, 3.2, "folk-wall"), Back(1.0, 4.0, "folk-loggia"), Box(0.0, 0.5, 6.0, 6.0, "folk-dome"), Box(1.0, 0.2, 4.0, 9.0, "folk-cell")]]
        }
        // Gate, hall and hall again on one axis, galleries down the sides.
        "chinese" | "korean" | "vietnamese-citadel" | "japanese-jokamachi" => &[&[Front(0.34, 4.0, "folk-gate"), Sides(3.0, "folk-veranda"), Back(0.9, 7.0, "folk-hall"), Back(0.7, 6.0, "folk-stage")], &[Yard(1.1, 3.6, "folk-wall"), Back(0.8, 8.0, "folk-stage"), Box(0.0, 0.3, 4.4, 8.0, "folk-hall"), Box(1.0, 0.3, 4.4, 8.0, "folk-hall")]],
        // Cells round a court, a stupa or an image house before them.
        "indian-temple" | "rajput-fort" | "dravidian-temple" | "newar" | "south-asian-metropolis" => &[&[Sides(3.6, "folk-cells"), Back(1.0, 4.4, "folk-cells"), Round(0.5, 0.5, 0.5, "folk-stupa"), May(0.7, &Front(0.3, 3.0, "folk-gate"))], &[Front(0.3, 2.6, "folk-gate"), Box(0.5, 1.0, 0.56, 0.5, "folk-pavilion"), Row(0.1, 3, 4.0, 4.6, "folk-house")]],
        // The image house among the huts of the monks, each on its own ground under the trees.
        "bagan" | "khmer" | "javanese-courts" | "southeast-asian-tropical" | "stilt-town" => &[&[Front(0.24, 2.6, "folk-gate"), Box(0.5, 0.85, 0.44, 0.5, "folk-hall"), Box(0.0, 0.3, 5.0, 5.0, "folk-stupa"), Scatter(6, 3.6, 4.2, "folk-house")], &[Yard(1.0, 1.6, "folk-wall"), Box(0.5, 0.5, 0.4, 0.44, "folk-hall"), Box(0.5, 0.0, 4.4, 4.4, "folk-pavilion"), Scatter(6, 3.6, 4.2, "folk-house")]],
        "norse-ringfort" | "barbarian-norse" | "barbarian" | "celtic-oppidum" | "barbarian-celtic" => &[&[Ring(1.0, 1.6, 16, 40.0, "folk-bank"), Box(0.5, 0.5, 5.0, 7.4, "folk-hof"), Scatter(5, 4.0, 4.0, "folk-beehive")]],
        "yoruba" | "kraal" | "great-zimbabwe" | "sub-saharan-african-metropolis" => &[&[Ring(1.0, 1.4, 16, 40.0, "folk-wall"), Round(0.5, 0.8, 3.4, "folk-hut"), Scatter(5, 4.0, 4.0, "folk-round")]],
        "nomad-camp" | "mongol-ordu" | "siberian-camp" => &[&[Round(0.5, 0.7, 0.5, "folk-tent"), Scatter(6, 4.4, 4.4, "folk-tent"), May(0.7, &Row(0.0, 2, 0.5, 0.5, "folk-pole"))]],
        "maori-pa" | "pnw-plank-village" | "guarani-village" | "mississippian" | "inuit-camp" | "budj-bim" | "lizardfolk-swamp" | "native-pueblo" => &[&[Yard(1.1, 2.6, "folk-stockade"), Box(0.5, 0.9, 0.5, 9.0, "folk-long"), Scatter(4, 4.0, 5.0, "folk-house")], &[Box(0.3, 0.8, 6.0, 9.0, "folk-long"), Scatter(5, 3.8, 3.8, "folk-round")]],
        "aztec" | "maya" | "inca" => &[&[Front(0.4, 4.0, "folk-house"), Sides(4.0, "folk-cell"), Back(1.0, 5.0, "folk-cell"), Round(0.5, 0.5, 0.4, "folk-dais")]],
        "egyptian-planned" | "nubian-fortified" | "mesopotamian" | "levantine-tell" | "indus-planned" | "roman-core" => &[&[Yard(1.3, 3.0, "folk-high-wall"), Sides(3.4, "folk-cell"), Back(0.9, 6.4, "folk-nave"), Round(0.5, 0.3, 0.5, "folk-pool")]],
        "dwarven" | "duergar-hold" => &[&[Towers(0.28, 4.0, "folk-pylon"), Back(0.94, 0.42, "folk-hewn"), Sides(3.0, "folk-hewn-cells"), Box(0.5, 0.4, 2.4, 2.4, "folk-dais")]],
        "drow-enclave" => &[&[Ring(1.0, 3.0, 12, 40.0, "folk-cells"), Round(0.5, 0.5, 0.7, "folk-drum"), Round(0.0, 0.0, 1.3, "folk-spire")]],
        "orcish" | "goblin-warren" => &[&[Circle(1.0, 12, 50.0, 0.9, "folk-stone"), Scatter(5, 4.4, 4.4, "folk-round")]],
        "merfolk-tidal" => &[&[Ring(1.0, 2.6, 12, 50.0, "folk-dome-seat"), Round(0.5, 0.5, 0.8, "folk-dome")]],
        // New communities: low wings round a garden, a plain chapel with its slab of bells.
        "modernist-functionalist" | "soviet-socialist" | "post-socialist-european" | "dystopian-brutalism" | "european-contemporary" | "global-high-rise" | "eco-city" | "solarpunk" | "japanese-contemporary" | "chinese-megacity" | "korean-high-rise" | "art-deco-metropolis" | "mediterranean-modern" | "post-apocalyptic-ruins" => {
            &[&[Back(1.0, 6.0, "folk-barrack"), Sides(4.6, "folk-barrack"), Box(0.5, 0.0, 7.0, 9.0, "folk-farewell"), Box(1.0, 0.0, 1.4, 2.6, "folk-niches")], &[Box(0.0, 1.0, 0.36, 0.9, "folk-barrack"), Box(1.0, 1.0, 0.44, 0.44, "folk-farewell"), Box(0.8, 0.1, 5.0, 4.0, "folk-pool")]]
        }
        "cyberpunk" | "corporate-arcology" | "atompunk-retrofuturist" | "futuristic-space-colony" | "dieselpunk" => &[&[Ring(1.0, 4.0, 10, 50.0, "folk-archive-low"), Round(0.5, 0.5, 0.9, "folk-span-dome")], &[Back(0.9, 7.0, "folk-archive-low"), Round(0.2, 0.3, 0.6, "folk-span-dome"), Round(1.0, 0.2, 0.4, "folk-span-dome")]],
        _ => &[],
    }
}
