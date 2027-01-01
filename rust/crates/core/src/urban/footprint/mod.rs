//! Budgeted town footprints built from planned outlines, ribbons or accessible growth.

mod archetypes;
pub(in crate::urban) mod capacity;
mod contours;
pub(super) mod crossings;
mod epochs;
mod generate;
mod geometry;
mod growth;
mod hillside;
mod lattice;
mod ribbon;
mod site;
mod sparse;
mod survey;
mod terrain;

pub(super) use epochs::{enclosed, epoch_densities, epoch_zone, planned_land};
#[cfg(test)]
pub(super) use generate::generate;
pub(super) use generate::generate_on;
pub(super) use geometry::union;
pub(super) use site::orientation;
pub(super) use survey::prepare_capacity;
pub(super) use survey::{SlopeStart, slope_relax_ahead};

use crate::urban::{Shape, Street, Surface, UrbanStructure, geography, probe_cache};
use std::sync::{Arc, OnceLock};

/// A town's physical inputs and its retained growth windows. The shoreline
/// once derived here is also the surface every cached drawing receives.
pub(super) struct TownGrowth<'a> {
    surface: Surface<'a>,
    /// What tells this ground from another between two requests (`plan_memo::ground`, and whether the town stands on
    /// its stilt ground); `None` keeps nothing.
    pub(super) kept: Option<(u64, bool)>,
    shoreline: OnceLock<Option<geography::Geography>>,
    windows: probe_cache::Memo<Arc<growth::Preparation>>,
}

impl<'a> TownGrowth<'a> {
    pub(super) fn new(surface: Surface<'a>) -> Self {
        Self { surface, kept: None, shoreline: OnceLock::new(), windows: probe_cache::Memo::new() }
    }

    pub(super) fn kept(self, kept: Option<(u64, bool)>) -> Self {
        Self { kept, ..self }
    }

    fn drawn_surface(&self) -> Surface<'_> {
        self.shoreline
            .get_or_init(|| geography::raster_shoreline(&self.surface))
            .as_ref()
            .map_or(self.surface, |shore| shore.surface(self.surface))
    }
}

#[derive(Clone, Copy)]
pub(super) enum GrowthGround<'a> {
    #[cfg(test)]
    Direct(Surface<'a>),
    Town(&'a TownGrowth<'a>),
}

impl<'a> GrowthGround<'a> {
    /// The mark of the ground between two requests (`TownGrowth::kept`).
    pub(super) fn kept(self) -> Option<(u64, bool)> {
        match self {
            #[cfg(test)]
            Self::Direct(_) => None,
            Self::Town(town) => town.kept,
        }
    }
    pub(super) fn surface(self) -> Surface<'a> {
        match self {
            #[cfg(test)]
            Self::Direct(surface) => surface,
            Self::Town(town) => town.drawn_surface(),
        }
    }

    fn memo(self) -> Option<&'a TownGrowth<'a>> {
        match self {
            #[cfg(test)]
            Self::Direct(_) => None,
            Self::Town(town) => probe_cache::enabled().then_some(town),
        }
    }
}

pub(super) struct Footprint {
    pub structure: UrbanStructure,
    /// Orientation of the founding grid when its outer suburbs no longer
    /// describe the rectangle from which that grid was drawn.
    pub foundation_angle: Option<f64>,
    /// Chronological, disjoint attributed land. Earlier boundaries survive.
    pub phases: Vec<Vec<Shape>>,
    pub radius: f64,
    pub warnings: Vec<String>,
    /// Intended corridors are routed by the armature stage before acceptance.
    pub guides: Vec<Street>,
    /// Validated access through open land; never counted as an occupied ribbon.
    pub links: Vec<Street>,
    /// The cells of the first accepted growth, before any terrain correction.
    land: Option<(terrain::Survey, growth::Taken)>,
}

#[cfg(test)]
mod contour_tests;
#[cfg(test)]
mod generation_tests;
#[cfg(test)]
#[path = "../pnw_resolved_ribbon_tests.rs"]
mod pnw_resolved_ribbon_tests;
