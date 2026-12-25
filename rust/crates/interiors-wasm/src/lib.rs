//! Floor plans for the browser: one building card in, one plan out, as JSON. Run it in a worker: a very large building
//! takes seconds.
use magna_urbis_interiors::{Card, plan};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn interior_plan_json(card: &str, seed: &str) -> Result<String, String> {
    let card: Card = serde_json::from_str(card).map_err(|e| e.to_string())?;
    serde_json::to_string(&plan(&card, seed)).map_err(|e| e.to_string())
}
