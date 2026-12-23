//! Declared architecture and preferred house recipes by urban culture.

use std::collections::BTreeMap;
use std::sync::OnceLock;

use serde::Deserialize;

// Every UI culture has a deliberate entry (`culture_mappings.json`, a data document a
// pack can extend). Fantasy borrowing is a declaration; the last field declares the
// architectural layout independently of land family. Shared compound land can contain
// individual houses or native platforms. This is not a lexical guess and is rejected
// by strict mode in the programme stage.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MappingRow {
    family: String,
    pack: String,
    borrowed: bool,
    functional_profile: String,
    architecture_family: String,
}
#[derive(Deserialize)]
struct MappingTable {
    cultures: BTreeMap<String, MappingRow>,
}
fn rows() -> &'static BTreeMap<String, MappingRow> {
    static ROWS: OnceLock<BTreeMap<String, MappingRow>> = OnceLock::new();
    ROWS.get_or_init(|| crate::data::typed::<MappingTable>("culture_mappings").expect("culture mappings table").cultures)
}
/// The cultures that have a row, in id order.
pub(super) fn mapped_cultures() -> impl Iterator<Item = &'static str> {
    rows().keys().map(String::as_str)
}
/// A culture's row: (id, land family, architecture pack, borrowed, functional profile, architecture family).
#[allow(clippy::type_complexity)]
pub(super) fn mapping_row(culture: &str) -> Option<(&'static str, &'static str, &'static str, bool, &'static str, &'static str)> {
    let (id, r) = rows().get_key_value(culture)?;
    Some((id, &r.family, &r.pack, r.borrowed, &r.functional_profile, &r.architecture_family))
}
/// Culture → native recipe to use as the default route when the land-family
/// heuristic of `recipe_profile` would pick a less specific house of the same pack
/// (smallest envelope first). Ignored when unsupported for the requested period.
pub(super) const PREFERRED: &[(&str, &str)] = &[
    ("italian-comune", "EUR-MED-B09"),
    ("flemish-cloth-town", "EUR-MED-B11"),
    ("rynek-town", "EUR-MED-B03"),
    ("slavic-gord", "EUR-EAST-B01"),
    ("caucasian-highland", "EUR-EAST-B03"),
    ("hadhrami-tower", "AS-MIDE-B13"),
    ("dravidian-temple", "AS-IND-B01"),
    ("vietnamese-citadel", "AS-SEA-B04"),
    ("giant-hold", "EUR-NOR-B01"),
    ("goblin-warren", "AS-SIB-B08"),
    ("guarani-village", "AM-SOUTH-B03"),
    ("budj-bim", "OC-AUS-B03"),
];
