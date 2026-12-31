//! Floor plans for the browser: one building card in, one plan out, as JSON. Run it in a worker: a very large building
//! takes seconds.
use magna_urbis_interiors::{Card, furnish_rooms, plan};
use wasm_bindgen::prelude::*;

/// Built in the separate workshop package. Not needed by the map's floor-plan worker.
#[cfg(feature = "pilot")]
#[wasm_bindgen]
pub fn pilot_plan_json(card: &str, seed: &str) -> Result<String, String> {
    let card: Card = serde_json::from_str(card).map_err(|e| e.to_string())?;
    let plan = magna_urbis_interiors::pilot::plan(&card, seed)?;
    serde_json::to_string(&plan).map_err(|e| e.to_string())
}

#[cfg(feature = "pilot")]
#[wasm_bindgen]
pub fn pilot_walk_json(storeys: &str, ground: usize, partitions: Option<Vec<f64>>) -> Result<String, String> {
    let floors = serde_json::from_str(storeys).map_err(|e| e.to_string())?;
    let issues = magna_urbis_interiors::pilot::check_edit(floors, ground, &partitions.unwrap_or_default())?;
    serde_json::to_string(&issues).map_err(|e| e.to_string())
}

#[cfg(feature = "pilot")]
#[wasm_bindgen]
pub fn pilot_reroll_json(card: &str, seed: &str, core_seed: &str, fixed: &str) -> Result<String, String> {
    let card: Card = serde_json::from_str(card).map_err(|e| e.to_string())?;
    let floors = serde_json::from_str(fixed).map_err(|e| e.to_string())?;
    let plan = magna_urbis_interiors::pilot::reroll(&card, seed, core_seed, floors)?;
    serde_json::to_string(&plan).map_err(|e| e.to_string())
}

#[cfg(feature = "pilot")]
#[wasm_bindgen]
pub fn pilot_extension_json(card: &str, seed: &str, core: &str, floor: i32, top: bool) -> Result<String, String> {
    let card: Card = serde_json::from_str(card).map_err(|e| e.to_string())?;
    let storey = magna_urbis_interiors::pilot::extension(&card, seed, core, floor, top)?;
    serde_json::to_string(&storey).map_err(|e| e.to_string())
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
