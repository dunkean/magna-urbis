//! The public buildings a people lays on its own plan: every one stands whole on an ordinary lot, and every part has its rule.
use super::{palaces, seats, temples};
use crate::urban::Point;
use crate::urban::forms::roles;
use crate::urban::geometry::area;
use crate::urban::parcels::standalone;

fn laid(role: &str, culture: &str, width: f64, depth: f64, seed: &str) -> Vec<(f64, &'static str)> {
    let (u, n) = (Point { x: 1.0, y: 0.0 }, Point { x: 0.0, y: -1.0 });
    standalone::parts(role, culture, Point { x: 0.0, y: 0.0 }, u, n, width, depth, 0.7, seed).unwrap_or_default().into_iter().map(|(s, label)| (area(&s), label)).collect()
}

#[test]
fn every_people_lays_its_own_seat_and_temple_on_an_ordinary_lot() {
    for (role, cultures, main) in [("civic.townhall", seats::CULTURES, &["seat-hall", "seat-gable", "seat-round"][..]), ("worship.temple", temples::CULTURES, temples::PARTS), ("elite.palace", palaces::CULTURES, &["seat-hall"][..])] {
        let lots = if role == "elite.palace" { [(24.0, 26.0), (30.0, 36.0), (40.0, 52.0), (60.0, 80.0)] } else { [(16.0, 18.0), (24.0, 30.0), (40.0, 40.0), (60.0, 80.0)] };
        let mut wrong: Vec<String> = vec![];
        for culture in cultures {
            for (k, (width, depth)) in lots.into_iter().enumerate() {
                let parts = laid(role, culture, width, depth, &format!("own-{k}"));
                if !parts.iter().any(|(_, label)| main.contains(label)) { wrong.push(format!("{role} {culture} {width} x {depth}: {parts:?}")); continue; }
                assert!(parts.iter().any(|(_, label)| main.contains(label)), "{role} {culture} {width} x {depth}: {parts:?}");
                for (_, label) in &parts {
                    assert!(roles::rule(label, &[culture]).is_some(), "{culture}: no rule raises `{label}`");
                }
                // What stands on the ground fills a good share of it and never more than the lot.
                let built: f64 = parts.iter().map(|p| p.0).sum();
                assert!(built > 6.0 && built <= width * depth, "{role} {culture} {width} x {depth}: {built:.0} m2");
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }
}

/// `standalone` drops what overlaps another part: none of these plans may lose any.
#[test]
fn no_part_of_these_plans_stands_on_another() {
    let mut wrong = vec![];
    for (role, cultures) in [("civic.townhall", seats::CULTURES), ("worship.temple.major", temples::CULTURES), ("elite.palace", palaces::CULTURES)] {
        for culture in cultures {
            for (width, depth) in [(24.0, 30.0), (50.0, 60.0)] {
                let refused = standalone::refused(role, culture, width, depth, "whole");
                if !refused.is_empty() { wrong.push(format!("{role} {culture} {width} x {depth}: {}", refused.join(", "))); }
            }
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// Raised by `massing.rs` itself.
const BUILT_IN: &[&str] = &["building", "nave", "tower", "choir", "apse", "hall", "market-hall", "furnace"];

/// Strongholds and the public buildings of a quarter: each stands on a small lot and a large one, whole, with a rule for every part,
/// and two seeds do not give the same building.
#[test]
fn a_people_lays_its_strongholds_and_the_buildings_of_its_quarters() {
    let mut wrong = vec![];
    for (role, cultures, least) in [
        ("defence.castle", &["japanese-jokamachi", "italian-comune", "byzantine-greek", "venetian-lagoon"][..], (14.0, 16.0)),
        ("defence.kasbah", &["medina", "persian", "ottoman", "sahel", "hausa-kano", "ksar-oasis", "al-andalus", "swahili-stone-town", "hadhrami-tower", "oasis-caravan"][..], (14.0, 16.0)),
        ("defence.fort", &["indian-temple", "rajput-fort", "dravidian-temple", "khmer", "bagan", "newar", "himalayan-terraces", "tibetan-monastery"][..], (14.0, 16.0)),
        ("defence.fortress", &["inca"][..], (14.0, 16.0)),
        ("worship.parish", &["european-organic", "hanseatic", "italian-comune", "russian-kremlin", "byzantine-greek", "bastide"][..], (9.0, 12.0)),
        ("worship.masjid", &["medina", "ottoman", "persian", "swahili-stone-town", "al-andalus"][..], (9.0, 11.0)),
        ("worship.temple", &["roman-core"][..], (10.0, 14.0)),
        ("worship.temple.major", &["inca"][..], (14.0, 14.0)),
        ("commerce.market.hall", &["european-organic", "italian-comune", "medina", "chinese", "japanese-jokamachi", "inca", "sahel"][..], (10.0, 12.0)),
        ("civic.prison", &["european-organic", "medina", "haussmannian", "russian-kremlin"][..], (10.0, 12.0)),
        ("civic.hammam", &["medina", "ottoman", "persian"][..], (9.0, 14.0)),
    ] {
        for culture in cultures {
            let mut seen = vec![];
            for (k, (width, depth)) in [least, (24.0, 30.0), (46.0, 56.0)].into_iter().enumerate() {
                for seed in ["a", "b", "c"] {
                    let parts = laid(role, culture, width, depth, seed);
                    let built: f64 = parts.iter().map(|p| p.0).sum();
                    if built <= 6.0 || built > width * depth { wrong.push(format!("{role} {culture} {width} x {depth}: {built:.0} m2")); }
                    for (_, label) in &parts { if roles::rule(label, &[culture]).is_none() && !BUILT_IN.contains(label) { wrong.push(format!("{culture}: no rule raises `{label}`")); } }
                    let refused = standalone::refused(role, culture, width, depth, seed);
                    if !refused.is_empty() { wrong.push(format!("{role} {culture} {width} x {depth} {seed}: {}", refused.join(", "))); }
                    if k == 1 { seen.push(parts.iter().map(|p| (p.0 * 10.0).round() as i64).collect::<Vec<_>>()); }
                }
            }
            if seen[0] == seen[1] && seen[0] == seen[2] { wrong.push(format!("{role} {culture}: every seed lays the same building")); }
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

/// The plates of every people: each stands on a small lot and a large one, no piece on another, a rule for every part.
#[test]
fn every_plate_stands_whole_on_its_lot() {
    use super::plates_table::{Purpose, plates};
    let all: serde_json::Value = serde_json::from_str(include_str!("../../culture_mappings.json")).unwrap();
    let mut wrong = vec![];
    for (purpose, role) in [(Purpose::Play, "civic.theatre"), (Purpose::GreatWorship, "worship.temple.major"), (Purpose::Worship, "worship.temple"), (Purpose::Bathe, "civic.bathhouse"), (Purpose::Bury, "funerary.mausoleum"), (Purpose::Hold, "defence.castle"), (Purpose::Retreat, "worship.monastery"), (Purpose::Confine, "civic.prison"), (Purpose::TellTime, "civic.clocktower"), (Purpose::WatchFire, "civic.fire-station"), (Purpose::Lodge, "commerce.hotel"), (Purpose::BuildShips, "craft.shipyard"), (Purpose::Trade, "commerce.market.hall")] {
        for culture in all["cultures"].as_object().unwrap().keys() {
            if plates(purpose, culture).is_empty() {
                continue;
            }
            for (width, depth) in [(15.0, 18.0), (24.0, 30.0), (48.0, 60.0)] {
                for seed in ["plate-a", "plate-b", "plate-c"] {
                    let parts = laid(role, culture, width, depth, seed);
                    if parts.is_empty() { wrong.push(format!("{role} {culture} {width} x {depth}: nothing")); continue; }
                    for (_, label) in &parts {
                        if !BUILT_IN.contains(label) && roles::rule(label, &[culture]).is_none() { wrong.push(format!("{role} {culture}: no rule raises `{label}`")); }
                    }
                    let refused = standalone::refused(role, culture, width, depth, seed);
                    if !refused.is_empty() { wrong.push(format!("{role} {culture} {width} x {depth}: {}", refused.join(", "))); }
                }
            }
        }
    }
    wrong.sort();
    wrong.dedup();
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}
