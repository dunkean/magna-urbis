//! Seasonal parameters for temperate land.

use super::{Color, mix, mix_color};

#[derive(Clone, Copy)]
pub(super) struct Season {
    pub date: f32,
    pub broadleaf: f32,
    pub thaw: f32,
    pub herb: Color,
}

impl Season {
    pub fn new(date: f32) -> Self {
        let date = date.rem_euclid(1.0);
        let phase = date * 4.0;
        let quarter = (phase as usize).min(3);
        let next = (quarter + 1) % 4;
        let mix_t = phase - quarter as f32;
        let leaf = [0.0, 0.62, 1.0, 0.85];
        let thaw = [0.0, 5.3, 0.0, 3.0];
        let herb = [
            [0.86, 0.8, 0.7],
            [0.98, 1.12, 0.9],
            [0.96, 1.06, 0.92],
            [1.06, 0.96, 0.78],
        ];
        let broadleaf = mix(leaf[quarter], leaf[next], mix_t);
        Self {
            date,
            broadleaf: if broadleaf < 0.5 { 0.0 } else { broadleaf },
            thaw: mix(thaw[quarter], thaw[next], mix_t),
            herb: mix_color(herb[quarter], herb[next], mix_t),
        }
    }
}
