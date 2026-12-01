//! Temperate land snow accumulation and melt.

use super::land::{Site, pattern, rotate};
use super::{Point, length, mix, smooth};

pub(super) fn snow_cover(temperature: f32, supply: f32, slope: f32, valley: f32) -> f32 {
    smooth(2.0, -5.0, temperature - 0.8 * valley)
        * smooth(0.12, 0.7, supply)
        * (1.0 - smooth(0.45, 1.25, slope))
}

pub(super) fn perennial_snow(warmest: f32, supply: f32, slope: f32) -> f32 {
    smooth(2.5, -2.5, warmest) * smooth(0.12, 0.7, supply) * (1.0 - smooth(0.45, 1.25, slope))
}

// v2EvaluateDomains and the open-ground fields from v2Local. Temperate's
// table has no geomorphic units or treeline shift.
// The relief-dependent threshold, fine drifts, and snow left on cliff ledges.
#[allow(clippy::too_many_arguments)]
pub(super) fn snow_distribution(
    site: Site,
    snow: f32,
    [warmest, temperature]: Point,
    supply: f32,
    exposure: f32,
    rock: f32,
    seed: u32,
) -> (f32, f32) {
    let Site {
        world,
        surface,
        tpi,
        footprint: fp,
        ..
    } = site;
    let valley = smooth(0.0, -0.10, tpi);
    let ridge = smooth(0.0, 0.10, tpi);
    let slope = length(surface.gradient);
    let window = smooth(0.0, 0.2, snow) * (1.0 - smooth(0.85, 1.0, snow));
    let (mut bend, mut spread) = (0.0, 0.0);
    if window > 0.0 {
        let broad = [
            (640.0, [0.80, 0.60], 0.55),
            (300.0, [0.31, -0.95], 0.30),
            (140.0, [-0.70, 0.71], 0.15),
        ];
        let drift = broad
            .into_iter()
            .enumerate()
            .map(|(i, (scale, rotation, weight))| {
                weight
                    * pattern(
                        rotate(world, rotation),
                        scale,
                        fp,
                        seed.wrapping_add(723 + i as u32),
                    )
            })
            .sum::<f32>();
        let fine = [
            (60.0, [0.54, 0.84], 0.044),
            (24.0, [-0.91, 0.41], 0.035),
            (10.0, [0.28, -0.96], 0.027),
            (4.2, [-0.66, -0.75], 0.020),
        ];
        let ragged = mix(0.85, 1.3, rock); // 0.5 + 1.25 * default snow patchiness (0.4)
        let mut noise = 0.0;
        for (i, (scale, rotation, amplitude)) in fine.into_iter().enumerate() {
            let keep = 1.0 - smooth(scale * 0.12, scale * 0.3, fp);
            if keep > 0.0 {
                let a = amplitude * ragged;
                noise += a * pattern(
                    rotate(world, rotation),
                    scale,
                    fp,
                    seed.wrapping_add(1793 + i as u32),
                );
                spread += a * a * keep * keep;
            }
        }
        let relief = mix(0.16, 0.24, smooth(0.35, 0.9, slope)) * (valley - ridge)
            - 0.08 * surface.gradient[1] / 0.2_f32.max(slope) * (1.0 - smooth(0.35, 0.8, slope));
        bend = (mix(0.12, 0.30, 0.4) * drift + relief + noise) * window;
    }
    let cut = (0.015625_f32 - 4.6 * spread).max(0.0004).sqrt();
    let pack = snow + bend;
    let mut snow = smooth(0.45 - cut, 0.45 + cut, pack);
    let shed = smooth(0.6, 1.25, slope);
    if shed > 0.0 {
        let level = snow_cover(temperature, supply, 0.0, valley).max(perennial_snow(
            warmest + 0.65 * (exposure - 0.5),
            supply,
            0.0,
        ));
        let cover = smooth(0.325, 0.575, level);
        let share = cover
            * mix(0.34, 0.12, smooth(1.25, 2.8, slope))
            * (1.0 + 0.9 * valley - 0.6 * ridge - 0.5 * (exposure - 0.5)).clamp(0.3, 1.8);
        if share > 0.002 {
            let (mut patches, mut variance) = (0.0, 0.0);
            for (i, (scale, rotation, a)) in [
                (90.0, [0.62, 0.78], 0.75),
                (36.0, [-0.83, 0.56], 0.5),
                (14.0, [0.17, -0.99], 0.3),
            ]
            .into_iter()
            .enumerate()
            {
                let keep = 1.0 - smooth(scale * 0.12, scale * 0.3, fp);
                if keep > 0.0 {
                    patches += a * pattern(
                        rotate(world, rotation),
                        scale,
                        fp,
                        seed.wrapping_add(1841 + i as u32),
                    );
                    variance += a * a * keep * keep;
                }
            }
            let sd = variance.sqrt();
            let p = share.clamp(0.001, 0.999);
            let above = 0.5 * ((1.0 - p) / p).ln() * sd;
            let edge = 0.01 + 0.12 * sd;
            let ledges = mix(
                share,
                smooth(above - edge, above + edge, patches),
                sd / 0.95,
            );
            snow = snow.max((ledges * shed).min(cover));
        }
    }
    let thin = (1.0 - smooth(0.45, 0.56, pack)) * (1.0 - smooth(2.0, 12.0, fp));
    (snow, thin)
}
