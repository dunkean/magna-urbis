use crate::material::{cavern::fbm, smooth};

use super::math::rgb;

pub(super) fn pigment(world: [f32; 2], footprint: f32, depth: f32, coverage: f32) -> [f32; 3] {
    let color = rgb(
        [0.04, 0.11, 0.12],
        [0.016, 0.055, 0.065],
        smooth(0.0, 4.0, depth),
    );
    let [x, y] = world;
    let ripples = 1.0
        + 0.3 * fbm([x + 77.0, y + 301.0], 40.0, footprint)
        + 0.25 * fbm([x + 13.0, 2.3 * y + 5.0], 9.0, footprint);
    let rim = 1.0 - smooth(0.0, 0.9, coverage) * smooth(0.0, 3.0, depth);
    let glow = [0.04, 0.17, 0.18];
    std::array::from_fn(|i| color[i] * ripples + glow[i] * rim)
}
