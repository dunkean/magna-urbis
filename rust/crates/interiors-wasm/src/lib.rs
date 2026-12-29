//! Floor plans for the browser: one building card in, one plan out, as JSON. Run it in a worker: a very large building
//! takes seconds.
use magna_urbis_interiors::{Card, furnish_rooms, plan};
use wasm_bindgen::prelude::*;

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
