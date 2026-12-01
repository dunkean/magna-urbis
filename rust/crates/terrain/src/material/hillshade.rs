use super::{Color, HeightPyramid, Point, mix, relief::Surface, unit};

pub(super) struct PaperRelief<'a> {
    field: &'a HeightPyramid,
    lod: f32,
}

impl<'a> PaperRelief<'a> {
    pub(super) fn new(field: &'a HeightPyramid, metres_per_texel: f32) -> Self {
        let lod = field.lod(metres_per_texel);
        Self { field, lod }
    }

    pub(super) fn sample(&self, world: Point) -> Surface {
        self.field.filtered(world, self.lod)
    }

    pub(super) fn height(&self, world: Point) -> f32 {
        let level = self.lod as usize;
        let blend = self.lod.fract();
        let low = self.field.height_level(world, level);
        if blend <= 0.001 {
            return low;
        }
        mix(low, self.field.height_level(world, level + 1), blend)
    }
}

/// Tune the slope response for the live paper light's linear-to-display gain.
/// A level surface has unit gain and can be re-lit with any sun direction.
pub(super) fn normal([east, south]: Point, shade: f32) -> Color {
    let response = 4.0 * shade;
    unit([-east * response, -south * response, 1.0])
}
