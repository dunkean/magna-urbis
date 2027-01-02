//! Buildings by purpose. `functions.json` is the registry: every building role belongs to one function, and a function is
//! shared (each culture serves it with a building of its own: town hall, yamen, kallanka), a trade (the same building
//! everywhere, raised in the manner of the people) or special (some cultures have it; the others use the nearest thing).
//! Asked for a building it never raised, a culture answers with its own of the same purpose. A rule of the generator
//! that concerns what a building is for asks `serves`, never one culture's name for it.
use super::roles;
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};
use std::sync::OnceLock;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Shared,
    Trade,
    Special,
}

#[derive(Deserialize)]
struct Function {
    kind: Kind,
    own: Vec<String>,
    near: Vec<String>,
}

struct Registry {
    by_name: BTreeMap<String, Function>,
    of_role: HashMap<String, String>,
}

fn registry() -> &'static Registry {
    static REGISTRY: OnceLock<Registry> = OnceLock::new();
    REGISTRY.get_or_init(|| {
        #[derive(Deserialize)]
        struct File {
            functions: BTreeMap<String, Function>,
        }
        let by_name = serde_json::from_str::<File>(include_str!("functions.json")).expect("functions.json").functions;
        let of_role = by_name.iter().flat_map(|(name, f)| f.own.iter().map(move |role| (role.clone(), name.clone()))).collect();
        Registry { by_name, of_role }
    })
}

/// What a building is for, None for a home or an open place.
pub fn function(role: &str) -> Option<&'static str> {
    registry().of_role.get(role).map(String::as_str)
}

/// The buildings raised for this purpose, over all cultures.
pub fn built_for(name: &str) -> impl Iterator<Item = &'static str> {
    registry().by_name.get(name).into_iter().flat_map(|f| f.own.iter().map(String::as_str))
}

/// Whether the building is raised for this purpose, whatever its culture calls it.
pub fn serves(role: &str, name: &str) -> bool {
    function(role) == Some(name)
}

/// The building that serves in `culture` where another people would raise `role`: `role` itself when it is the culture's own,
/// a trade every people practises, no public building, or when the culture had nothing of the kind.
pub fn equivalent<'a>(role: &'a str, culture: &str) -> &'a str {
    let Some(f) = function(role).map(|name| &registry().by_name[name]) else { return role };
    if f.kind == Kind::Trade { return role; }
    let own = roles::public_roles(culture);
    if own.contains(&role) { return role; }
    let trade = |r: &str| function(r).is_some_and(|name| registry().by_name[name].kind == Kind::Trade) || r.starts_with("dwelling.");
    // A building is answered by a building: a souk or a tank is a place. Without one the people raises the building in its own manner.
    let place = |r: &str| matches!(roles::role_function(r), Some("market" | "common" | "open_space"));
    f.own.iter().chain(&f.near).find(|r| !place(r) && (own.contains(&r.as_str()) || trade(r))).map_or(role, |r| r.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_culture_never_answers_with_a_building_it_refuses() {
        for (role, culture) in [("commerce.skyscraper", "garden-city"), ("civic.power-plant", "solarpunk"), ("housing.tower", "american-suburbia")] {
            assert!(!roles::public_roles(culture).contains(&role), "{role} in {culture}");
        }
    }

    #[test]
    fn a_culture_answers_with_its_own_building_of_the_function() {
        for (role, culture, own) in [
            ("civic.townhall", "chinese", "civic.yamen"), ("civic.townhall", "inca", "civic.kallanka"), ("civic.townhall", "barbarian-norse", "civic.longhall"),
            ("civic.townhall", "mongol-ordu", "civic.khan-tent"), ("civic.townhall", "european-organic", "civic.townhall"), ("civic.yamen", "hanseatic", "civic.townhall"),
            ("worship.cathedral", "medina", "worship.mosque.friday"), ("commerce.inn", "medina", "commerce.caravanserai"), ("civic.bathhouse", "medina", "civic.hammam"),
            ("civic.university", "chinese", "civic.academy"), ("defence.keep", "japanese-jokamachi", "defence.castle"), ("craft.smithy", "chinese", "craft.smithy"),
            ("craft.factory", "medina", "craft.workshop"), ("civic.station", "medina", "commerce.caravanserai"), ("housing.tower", "european-organic", "dwelling.tenement"),
            ("craft.smithy", "global-high-rise", "craft.smithy"), ("dwelling.house", "medina", "dwelling.house"),
        ] {
            assert_eq!(equivalent(role, culture), own, "{role} in {culture}");
        }
    }

    #[test]
    fn every_building_has_one_purpose_and_every_living_culture_serves_the_shared_ones() {
        let registry = registry();
        assert_eq!(registry.of_role.len(), registry.by_name.values().map(|f| f.own.len()).sum::<usize>(), "a role stands in two functions");
        for (name, f) in &registry.by_name {
            for role in f.own.iter().chain(&f.near) { assert!(roles::known(role).is_some(), "{name}: {role}"); }
        }
        for culture in roles::cultures() {
            if culture == "necropolis" { continue; }
            for role in roles::public_roles(culture).into_iter().filter(|r| roles::is_public(r) && !matches!(roles::role_function(r), Some("market" | "common" | "open_space"))) {
                assert!(function(role).is_some(), "{culture}: {role} has no purpose in functions.json");
            }
            let seat = equivalent("civic.townhall", culture);
            assert!(roles::public_roles(culture).contains(&seat), "{culture}: {seat}");
        }
    }
}
