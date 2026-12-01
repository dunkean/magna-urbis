use super::{Color, mix_color};

pub(super) type RampStop = (f32, Color);

pub(super) fn valid(stops: &[RampStop]) -> bool {
    stops.len() <= 8
        && stops
            .iter()
            .all(|(position, color)| unit_value(*position) && color.iter().copied().all(unit_value))
        && stops.windows(2).all(|pair| pair[0].0 < pair[1].0)
}

pub(super) fn unit_value(value: f32) -> bool {
    (0.0..=1.0).contains(&value)
}

pub(super) fn color_at(stops: &[RampStop], fallback: Color, t: f32) -> Color {
    let Some(&(mut low, mut color)) = stops.first() else {
        return fallback;
    };
    if t <= low {
        return color;
    }
    for &(high, next) in &stops[1..] {
        if t <= high {
            return mix_color(color, next, (t - low) / (high - low));
        }
        (low, color) = (high, next);
    }
    color
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_and_interpolates_in_display_space() {
        let colors = [(0.2, [0.0, 0.25, 0.5]), (0.8, [1.0, 0.75, 0.5])];
        assert!(valid(&colors));
        assert_eq!(color_at(&colors, [0.0; 3], 0.0), colors[0].1);
        let mid = color_at(&colors, [0.0; 3], 0.5);
        assert!(mid.into_iter().all(|c| (c - 0.5).abs() < 1e-6));
        assert_eq!(color_at(&colors, [0.0; 3], 1.0), colors[1].1);
        assert!(!valid(&[colors[0], colors[0]]));
    }
}
