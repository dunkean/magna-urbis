//! Once-per-world material products that stay in Rust: the illustration brush stamp plan over the retained world
//! grids. The ground material itself is baked on the GPU (web/src/render/ground).

pub mod brushes;
mod forest;
mod raster;
mod sampling;
mod source;

pub use forest::ForestField;
pub use raster::ScalarGrid;
pub use source::{MaterialSourceBuilder, RegisteredSource};

use sampling::{Point, length, mix, smooth};
use std::fmt;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum MaterialError {
    InvalidSource,
    InvalidGrid,
    UnknownRaster,
    InvalidOptions,
    InvalidAddress,
    Cancelled,
}

impl fmt::Display for MaterialError {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        out.write_str(match self {
            Self::InvalidSource => "Invalid material source registration",
            Self::InvalidGrid => "Invalid material grid",
            Self::UnknownRaster => "Unknown material raster",
            Self::InvalidOptions => "Invalid brush stamp options or clearance geometry",
            Self::InvalidAddress => "Brush stamp lattice out of range",
            Self::Cancelled => "Brush stamp plan cancelled",
        })
    }
}

impl std::error::Error for MaterialError {}
