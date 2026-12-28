//! What the walls of an ordinary home are built of. A tissue declares one
//! material for its whole street; the region's ways of building
//! (`dresses.json`) make neighbours differ, as they do in a real town. Plan,
//! storeys and roof stay those of the lot.
use super::kit::CultureTraits;
use crate::rng::Rng;
use serde::Deserialize;
use std::{collections::HashMap, sync::OnceLock};

#[derive(Deserialize)]
#[serde(default, deny_unknown_fields)]
struct Way {
    wall: String,
    share: f64,
    /// Catalogue model this way of building comes from.
    #[allow(dead_code)]
    model: String,
    storeys: [u32; 2],
    wealth: [f64; 2],
    mixed: bool,
    openness: f64,
}
impl Default for Way {
    fn default() -> Self {
        Way { wall: String::new(), share: 1.0, model: String::new(), storeys: [1, u32::MAX], wealth: [0.0, 1.0], mixed: false, openness: 1.0 }
    }
}
#[derive(Deserialize)]
struct Ways {
    own: f64,
    packs: HashMap<String, Vec<Way>>,
}
fn ways() -> &'static Ways {
    static DATA: OnceLock<Ways> = OnceLock::new();
    DATA.get_or_init(|| crate::data::typed("dresses").unwrap_or_else(|e| panic!("dresses.json: {e}")))
}

fn light(wall: &str) -> bool {
    matches!(wall, "timber" | "wood" | "wattle" | "bamboo")
}

/// Wall and openness (against the culture's) of a home whose tissue is built of `own`.
/// `pack`: the region's own architecture pack, None for a people that borrows one.
pub(in crate::urban) fn walls(own: &'static str, pack: Option<&str>, traits: &CultureTraits, storeys: u32, wealth: f64, rng: &mut Rng) -> (&'static str, f64) {
    let keep = (own, 1.0);
    if !light(own) && !matches!(own, "stone" | "brick" | "plaster" | "earth" | "coral") {
        return keep;
    }
    let data = ways();
    let Some(list) = pack.and_then(|p| data.packs.get(p)) else { return keep };
    let usable = |w: &&Way| {
        (w.storeys[0]..=w.storeys[1]).contains(&storeys)
            && (w.wealth[0]..=w.wealth[1]).contains(&wealth.clamp(0.0, 1.0))
            && (!light(&w.wall) || light(own) || w.mixed && !traits.mediterranean)
    };
    let total = data.own + list.iter().filter(usable).map(|w| w.share).sum::<f64>();
    let mut x = rng.float() * total - data.own;
    if x < 0.0 {
        return keep;
    }
    for w in list.iter().filter(usable) {
        if x < w.share {
            return (w.wall.as_str(), w.openness);
        }
        x -= w.share;
    }
    keep
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_street_mixes_the_ways_of_building_of_its_region() {
        let mut seen = HashMap::<&str, usize>::new();
        for i in 0..1000 {
            let mut rng = Rng::new(&format!("lot-{i}"));
            let wealth = rng.float();
            *seen.entry(walls("timber", Some("EUR-MED"), &CultureTraits::default(), 2, wealth, &mut rng).0).or_default() += 1;
        }
        assert!(seen["timber"] > 400 && seen["plaster"] > 120 && seen["stone"] > 50 && seen["brick"] > 40, "{seen:?}");
    }

    #[test]
    fn a_warm_town_of_stone_takes_no_timber_and_a_borrowed_style_keeps_its_wall() {
        let warm = CultureTraits { mediterranean: true, ..Default::default() };
        for i in 0..300 {
            let mut rng = Rng::new(&format!("lot-{i}"));
            assert!(!light(walls("stone", Some("EUR-MED"), &warm, 2, 0.5, &mut rng).0));
            assert_eq!(walls("concrete", Some("EUR-MED"), &warm, 2, 0.5, &mut rng), ("concrete", 1.0));
            assert_eq!(walls("stone", None, &warm, 2, 0.5, &mut rng), ("stone", 1.0));
        }
    }
}
