//! Where the bodies of a documented house stand (`house_types.json`, fields `porch`, `yard` and `court`).
use super::house_types::{Roof, Ways};
use serde::Deserialize;
use std::collections::BTreeMap;

/// A gallery, a roof on posts: in front of the street wall, which stands back by its depth, or round the court.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::urban) struct Porch {
    pub depth: [f64; 2],
    pub on: PorchPlace,
    /// What its posts are made of: `wood` or `stone`.
    pub posts: String,
    /// Its storeys, as many as the house has at most.
    #[serde(default = "one")]
    pub floors: u32,
    /// Shape of the arches between its posts.
    pub arch: Option<String>,
}

/// Round the whole house, it is on the street side only.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(in crate::urban) enum PorchPlace { Street, Court, Round }

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(in crate::urban) enum Plan { #[default] Row, Yard, Court }

/// A house that stands in its yard: its main body first, on the street against a side of its lot with the gate beside it, or
/// back from the street behind the whole front of its yard; then the others, each where the lot holds it.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::urban) struct Yard {
    enclosure: Enclosure,
    #[serde(default, rename = "gate")]
    _gate: GatePlace,
    pub set: Vec<Body>,
    /// Least way between two bodies (m).
    #[serde(default = "gap")]
    pub gap: f64,
    /// On the street, its house stands clear of both sides of the lot.
    #[serde(default)]
    pub free: bool,
}
fn gap() -> f64 { 1.5 }

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::urban) struct Body {
    pub id: String,
    /// `front`, `middle`, `back`, `left`, `right`, `ring` (round the edge) or `behind:` another body; `|` between two choices.
    pub at: String,
    /// Width along the street and depth (m).
    pub size: [[f64; 2]; 2],
    /// Without it the house is not this type.
    #[serde(default)]
    pub must: bool,
    #[serde(default = "always")]
    pub chance: f64,
    #[serde(default = "once")]
    pub count: [u32; 2],
    #[serde(default)]
    pub shape: Outline,
    /// What it has of its own; the rest is the type's.
    pub roof: Option<Roof>,
    pub floors: Option<u32>,
    pub walls: Option<Ways>,
}
fn always() -> f64 { 1.0 }
fn once() -> [u32; 2] { [1, 1] }
fn one() -> u32 { 1 }
fn all() -> u32 { 4 }

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(in crate::urban) enum Outline { #[default] Rect, Round }

#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Enclosure { Wall, Hedge, Fence, Palisade, None }
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum GatePlace { #[default] Side, Middle }

impl Yard {
    /// What closes it, by its name among the boundaries of the page.
    pub fn enclosure(&self) -> &'static str {
        match self.enclosure { Enclosure::Wall => "wall", Enclosure::Hedge => "hedge", Enclosure::Fence | Enclosure::Palisade => "fence", Enclosure::None => "none" }
    }
    /// Whether its house stands on the street.
    pub fn on_street(&self) -> bool { self.set[0].at == "front" }
    /// Whether its house stands clear of its neighbours, seen from every side.
    pub fn apart(&self) -> bool { self.free || !self.on_street() }
}

/// A house round its court: a range on the street or the wall of the court, then the others in the order the lot has room for them.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::urban) struct Court {
    /// Least and greatest side of the court (m).
    pub side: [f64; 2],
    /// `front`, `back` and `side`, twice at most.
    pub ranges: Vec<String>,
    /// Storeys of its ranges where they are not as high as the house.
    #[serde(default)]
    pub floors: BTreeMap<String, u32>,
    /// How many of its walls have the gallery of a porch `on` the court: the back first, then the front, then its sides.
    #[serde(default = "all")]
    pub gallery: u32,
}

impl Court {
    pub fn has(&self, range: &str) -> bool { self.ranges.iter().any(|r| r == range) }
    pub fn sides(&self) -> usize { self.ranges.iter().filter(|r| *r == "side").count().min(2) }
}
