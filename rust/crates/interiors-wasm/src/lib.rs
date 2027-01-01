//! Floor plans for the browser: one building card in, one plan out, as JSON. Run it in a worker: a very large building
//! takes seconds.
use magna_urbis_interiors::{Card, furnish_rooms, plan};
use wasm_bindgen::prelude::*;

/// The bare plan of a street house or shop, for the workshop.
#[wasm_bindgen]
pub fn street_plan_json(card: &str, seed: &str) -> Result<String, String> {
    let card: Card = serde_json::from_str(card).map_err(|e| e.to_string())?;
    let plan = magna_urbis_interiors::street::plan(&card, seed)?;
    serde_json::to_string(&plan).map_err(|e| e.to_string())
}

/// The rooms nobody can walk to, as [storey, room], after an edit in the workshop.
#[wasm_bindgen]
pub fn walk_plan_json(
    storeys: &str,
    ground: usize,
    partitions: Option<Vec<f64>>,
) -> Result<String, String> {
    let floors = serde_json::from_str(storeys).map_err(|e| e.to_string())?;
    let issues =
        magna_urbis_interiors::street::check_edit(floors, ground, &partitions.unwrap_or_default())?;
    serde_json::to_string(&issues).map_err(|e| e.to_string())
}

#[wasm_bindgen]
pub fn interior_plan_json(card: &str, seed: &str) -> Result<String, String> {
    let card: Card = serde_json::from_str(card).map_err(|e| e.to_string())?;
    serde_json::to_string(&plan(&card, seed)).map_err(|e| e.to_string())
}

/// New fittings for the requested rooms only. The caller retains pinned
/// fittings and furniture outside the selection.
#[wasm_bindgen]
pub fn furnish_rooms_json(json: &str) -> Result<String, String> {
    let request = serde_json::from_str(json).map_err(|e| e.to_string())?;
    serde_json::to_string(&furnish_rooms(request)?).map_err(|e| e.to_string())
}
