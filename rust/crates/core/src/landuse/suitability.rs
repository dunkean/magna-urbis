use super::{
    Input, Point, arr,
    geom::smooth,
    meadow_river_width, num, par, poly,
    raster::{blur, distance_field, near_line},
};

const MIN_QUALITY: f64 = 0.34;
pub(super) const FORBIDDEN: f32 = -1.0;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Climate {
    Desert,
    Steppe,
    Cold,
    Temperate,
}

impl Climate {
    pub(super) fn from_input(biome: &str, climate: &str) -> Self {
        match (biome, climate) {
            ("desert", _) | (_, "desert" | "arid") => Self::Desert,
            ("steppe", _) | (_, "steppe" | "savanna") => Self::Steppe,
            ("tundra", _) | (_, "cold" | "continental" | "nordic" | "alpine" | "arctic") => {
                Self::Cold
            }
            _ => Self::Temperate,
        }
    }

    /// Positive y is south. The north–south downhill grade vanishes on a level terrace.
    pub(super) fn aspect(self, height: &[f32], i: usize, n: usize, cell: f64) -> f64 {
        let north = if i >= n { i - n } else { i };
        let south = if i + n < height.len() { i + n } else { i };
        let run = ((south - north) / n) as f64 * cell;
        let grade = (height[north] - height[south]) as f64 / run;
        let weight = match self {
            Self::Desert | Self::Steppe => -0.035,
            Self::Cold => 0.06,
            Self::Temperate => 0.025,
        };
        if grade.is_finite() {
            (grade / 0.10).clamp(-1.0, 1.0) * weight
        } else {
            0.0
        }
    }
}

pub(super) fn drainage(distance: f64, above_water: f64, prominence: f64) -> f64 {
    if !distance.is_finite() || !above_water.is_finite() || !prominence.is_finite() {
        return f64::NAN;
    }
    let low = (1.0 - smooth(distance, 35.0, 155.0))
        * (1.0 - smooth(above_water, 0.6, 4.0))
        * (1.0 - 0.40 * smooth(prominence, -4.0, 2.0));
    let exposed = smooth(prominence, 5.0, 35.0) * smooth(distance, 90.0, 350.0);
    (1.0 - 0.88 * low - 0.15 * exposed).clamp(0.0, 1.0)
}

pub(super) fn quality(
    raw: f64,
    slope: f64,
    slope_reference: f64,
    cap: f64,
    fertility: f64,
    drainage: f64,
) -> f32 {
    if [raw, slope, fertility, drainage].iter().any(|value| !value.is_finite())
        || raw.max(slope) > cap
        || fertility < 0.12
        || drainage < 0.35
    {
        return FORBIDDEN;
    }
    // Soil, drainage and slope rank usable land independently. Multiplying
    // them discarded ordinary loam with moderate drainage on gentle slopes.
    let grade = 1.0 - 0.88 * smooth(slope, 0.5 * slope_reference, cap);
    let q = 0.45 * fertility.min(1.0) + 0.35 * drainage.min(1.0) + 0.20 * grade;
    if q >= MIN_QUALITY { q as f32 } else { FORBIDDEN }
}

/// Hard wet ground, independent of the smoothed cover labels. Only the coherent part of
/// a preliminary wet patch survives. An elevated floodplain terrace is left to its soil.
pub(super) fn wet_ground(input: &Input, slope: &[f32], broad_height: &[f32], field_max: f64) -> Vec<u8> {
    let n = input.w;
    let mut marsh = vec![0.0; input.height.len()];
    let mut damp = vec![0.0; input.height.len()];
    par::for_each2(&mut marsh, &mut damp, |i, marsh, damp| {
        let hab = input.hab[i] as f64;
        let slope = slope[i] as f64;
        let hollow = input.height[i] - broad_height[i];
        if input.d_water[i] < 70.0 && (-0.5..2.0).contains(&hab) && slope < 0.5 * field_max {
            *damp = 1.0;
            if hab < 0.35 && slope < 0.012 && hollow < -4.0 {
                *marsh = 1.0;
            }
        }
    });
    let radius = (40.0 / input.cell).round().max(1.0) as usize;
    let marsh = blur(&marsh, n, n, radius, 2);
    let damp = blur(&damp, n, n, radius, 2);
    marsh
        .iter()
        .zip(&damp)
        .map(|(&m, &d)| {
            if m > 0.55 { 7 } else if d > 0.5 { 2 } else { 0 }
        })
        .collect()
}

/// Usable water on an arid surface: a short lift from a river trunk, a mapped spring or
/// a lake outlet. Width is the conservative perimeter proxy when persistence is unknown.
pub(super) fn fresh_supply(input: &Input) -> Vec<u8> {
    let n = input.w;
    let cell = input.cell;
    let mut source = vec![0; n * n];
    let mut supply = vec![0; n * n];
    let mut oasis_seeds = Vec::new();
    let terrain = &input.geometry["terrain"];
    for river in arr(&terrain["rivers"]) {
        if river["seasonal"].as_bool() == Some(true) || river["perennial"].as_bool() == Some(false) {
            continue;
        }
        let path = poly(&river["path"]);
        let width = arr(&river["width"]);
        if width.len() != path.len() {
            continue;
        }
        let established = river["perennial"].as_bool() == Some(true)
            || width.iter().any(|w| num(w) > meadow_river_width("desert"));
        if established && river["source"].as_str() == Some("lake") {
            if let Some(&outlet) = path.first() {
                let i = super::raster::idx(outlet, n, n, cell);
                // The retained hydrology identifies a draining inland lake. The outlet
                // spot can rasterize as lake or river water at this resolution.
                if matches!(input.water[i], 2 | 3) && input.height[i].is_finite() {
                    oasis_seeds.push(i);
                }
            }
        }
        for (segment, widths) in path.windows(2).zip(width.windows(2)) {
            let width = 0.5 * (num(&widths[0]) + num(&widths[1]));
            if river["perennial"].as_bool() == Some(true) || width > meadow_river_width("desert") {
                near_line(segment, n, n, cell, 0.75 * cell, |i| {
                    if input.water[i] != 1 && input.water[i] != 2 && input.height[i].is_finite() {
                        source[i] = 1;
                    }
                });
            }
        }
    }
    spread_supply(input, &source, &mut supply, 140.0, 1);
    source.fill(0);
    for i in oasis_seeds {
        source[i] = 1;
    }
    for spring in arr(&terrain["springs"]) {
        let Ok(Point { x, y }) = serde_json::from_value(spring.clone()) else {
            continue;
        };
        if (0.0..n as f64 * cell).contains(&x) && (0.0..n as f64 * cell).contains(&y) {
            let i = (y / cell) as usize * n + (x / cell) as usize;
            if input.water[i] != 1 && input.water[i] != 2 && input.height[i].is_finite() {
                source[i] = 1;
            }
        }
    }
    spread_supply(input, &source, &mut supply, 220.0, 2);
    supply
}

fn spread_supply(input: &Input, source: &[u8], supply: &mut [u8], reach: f32, kind: u8) {
    if !source.contains(&1) {
        return;
    }
    let (distance, level) = distance_field(source, input.w, input.h, input.cell, Some(&input.height));
    par::for_each(supply, |i, supply| {
        if distance[i] <= reach && (0.0..=12.0).contains(&(input.height[i] - level[i])) {
            *supply = kind;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fertile_dry_terrace_beats_saturated_ground_and_a_steep_bank() {
        let terrace = quality(0.025, 0.022, 0.1, 0.15, 0.85, drainage(48.0, 5.0, -0.5));
        let poor = quality(0.025, 0.022, 0.1, 0.15, 0.3, drainage(180.0, 8.0, 1.0));
        assert!(terrace > poor && poor > 0.0);
        assert!(quality(0.065, 0.06, 0.06, 0.15, 0.45, 0.60) > 0.0);
        for (raw, drain) in [(0.151, 1.0), (0.025, 0.15), (0.025, f64::NAN)] {
            assert_eq!(quality(raw, 0.022, 0.1, 0.15, 0.85, drain), FORBIDDEN);
        }
    }

    #[test]
    fn southerly_exposure_has_opposite_effects_in_cold_and_dry_climates() {
        let height = [2.0, 2.0, 0.0, 0.0];
        assert_eq!(Climate::Cold.aspect(&[5.0; 4], 0, 2, 10.0), 0.0);
        assert_eq!(Climate::Cold.aspect(&height, 0, 2, 10.0), 0.06);
        assert_eq!(Climate::Desert.aspect(&height, 0, 2, 10.0), -0.035);
    }
}
