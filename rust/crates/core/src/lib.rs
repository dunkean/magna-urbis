//! Magna Urbis generation core. Terrain, erosion and hydrology live in `magna-urbis-terrain`
//! (re-exported here, so `magna_urbis_core::TerrainGenerator` etc. keep working);
//! resources, settlements and urban stay in this crate.
mod decks;
mod hairpins;
mod rng;
pub mod data;
pub mod landuse;
pub mod render_geometry;
pub mod resources;
pub mod settlements;
pub mod site;
mod slices;
#[cfg(not(target_arch = "wasm32"))]
pub mod threads;
pub mod urban;

pub use magna_urbis_terrain::*;
