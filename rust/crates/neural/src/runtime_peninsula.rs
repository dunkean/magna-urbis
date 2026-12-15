//! The standalone Neural Earth runtime has no dependency on the city engine.
//! Compile the same ridge and seed stream as terrain inside its sketch module.
#[path = "../../random/src/lib.rs"]
#[allow(dead_code)]
mod random;
use random::Rng;

#[path = "../../terrain/src/peninsula.rs"]
mod peninsula;
pub(super) use peninsula::Peninsula;

fn smooth(t: f64) -> f64 {
    super::smoothstep(0.0, 1.0, t)
}
